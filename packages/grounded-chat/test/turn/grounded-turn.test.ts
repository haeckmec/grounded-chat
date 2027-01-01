import { describe, expect, it, vi } from 'vitest';
import { createDummy } from './scripted.js';
import {
  createSweepThrottle,
  DEFAULT_TURN_STRINGS,
  InMemoryChatStore,
  InMemoryFactStore,
  LlmProviderError,
  runGroundedTurn,
  verifyReceipt,
  type Fact,
  type GroundedPack,
  type GroundedTurnOptions,
  type LlmPort,
  type ToolCall,
} from '../../src/index.js';

const PRICES: Record<string, number> = { 'Plan A': 1676, 'Plan B': 2100 };
const priceOf = (plan: string, value = PRICES[plan]!): Fact => ({ key: plan, label: 'Annual price', value, unit: 'EUR', per: 'year', subject: plan, source: { label: 'Price list' } });
const PRICE_TOOL = { name: 'price', description: 'The price of a plan.', parameters: { type: 'object', properties: { plan: { type: 'string', enum: ['Plan A', 'Plan B'] } }, required: ['plan'], additionalProperties: false } };
const call = (plan: string, name = 'price'): ToolCall => ({ id: `call-${plan}`, name, arguments: { plan } });

const pack: GroundedPack<{ plan: string }> = {
  tools: [PRICE_TOOL],
  systemPrompt: () => 'You quote plans.',
  executeTool: async ({ arguments: { plan } }) => ({ payload: { price: PRICES[plan as string] }, facts: [priceOf(plan as string)], snapshot: { key: plan as string, value: { plan: plan as string } } }),
};

async function setup(overrides: Partial<GroundedTurnOptions<{ plan: string }>> & Pick<GroundedTurnOptions, 'llm'>) {
  const store = new InMemoryChatStore<{ plan: string }>();
  const facts = new InMemoryFactStore();
  const { id } = await store.createSession(null);
  const run = (userMessage: string, more: Partial<GroundedTurnOptions<{ plan: string }>> = {}) => runGroundedTurn({ store, facts, pack, sessionId: id, userMessage, ...overrides, ...more });
  return { store, facts, id, run };
}

describe('runGroundedTurn', () => {
  it('lets a figure through with its receipt, and stops the same figure for another plan', async () => {
    const llm = createDummy([{ calls: [call('Plan A'), call('Plan B')] }, { text: 'Plan A costs 1676 EUR a year. For Plan B you pay 1676 EUR.' }]);
    const segments: string[] = [];
    const { run, store, id } = await setup({ llm, onSegment: (segment) => segments.push(segment.text) });
    const result = await run('What do the plans cost?');
    expect(result.reply).toBe("Plan A costs 1676 EUR a year. For Plan B you pay a figure I can't confirm.");
    expect(segments.join('')).toBe(result.reply);
    expect(result.receipt?.figures).toMatchObject([
      { text: '1676 EUR a year', verdict: 'grounded', subject: 'Plan A', source: { label: 'Price list' } },
      { verdict: 'replaced', reason: 'subject' },
    ]);
    // What the model tried to say is for the host, never for the reader.
    expect(JSON.stringify(result.receipt)).not.toContain('Plan B');
    expect(result.report?.blocked).toEqual([{ text: '1676 EUR', reason: 'subject', named: 'Plan B' }]);
    expect((await store.listMessages(id)).map((message) => message.content)).toEqual(['What do the plans cost?', result.reply]);
    expect(await store.listSnapshots(id)).toEqual([{ plan: 'Plan A' }, { plan: 'Plan B' }]);
  });

  it('remembers facts for the next turn, and a corrected one replaces the old', async () => {
    const llm = createDummy([{ calls: [call('Plan A')] }, { text: 'Plan A costs 1676 EUR.' }, { text: 'As I said, 1676 EUR.' }, { calls: [call('Plan A')] }, { text: 'Plan A now costs 1700 EUR, before it was 1676 EUR.' }]);
    const { run } = await setup({ llm });
    await run('Price of A?');
    expect((await run('Again?')).reply).toBe('As I said, 1676 EUR.');
    const raised = { ...pack, executeTool: async () => ({ payload: {}, facts: [priceOf('Plan A', 1700)] }) };
    expect((await run('And now?', { pack: raised })).reply).toBe("Plan A now costs 1700 EUR, before it was a figure I can't confirm.");
  });

  it("puts the pack's own facts before older saved ones with the same key", async () => {
    const { run, facts, id } = await setup({ llm: createDummy([{ text: 'It costs 1900 EUR.' }]) });
    await facts.saveFacts(id, [priceOf('Plan A', 1676)]);
    expect((await run('Price?', { pack: { ...pack, facts: [priceOf('Plan A', 1900)] } })).reply).toBe('It costs 1900 EUR.');
  });

  it('refuses tools that are not offered and arguments outside the schema, and tells the model', async () => {
    const execute = vi.fn(pack.executeTool);
    const llm = createDummy([{ calls: [call('Plan A', 'delete_everything'), { ...call('Plan A'), arguments: { plan: 'Plan Z', extra: 1 } }] }, { text: 'I could not look that up.' }]);
    const { run } = await setup({ llm });
    const result = await run('Go', { pack: { ...pack, executeTool: execute } });
    expect(execute).not.toHaveBeenCalled();
    expect(result.toolFailures?.map((failure) => failure.kind)).toEqual(['unknown-tool', 'arguments']);
    expect(llm.requests[1]!.at(-1)!.content).toContain('arguments.plan must be one of Plan A, Plan B');
  });

  it('a tool that throws or hangs does not end the turn, and its error never reaches the model', async () => {
    const llm = createDummy([{ calls: [call('Plan A'), call('Plan B')] }, { text: 'I can not look it up right now.' }]);
    const { run } = await setup({ llm, limits: { toolTimeoutMs: 15 } });
    const result = await run('Go', {
      pack: { ...pack, executeTool: async ({ arguments: { plan } }) => (plan === 'Plan A' ? Promise.reject(new Error('postgres://admin:secret@db')) : new Promise(() => undefined)) },
    });
    expect(result.reply).toBe('I can not look it up right now.');
    expect(result.toolFailures).toMatchObject([{ kind: 'failed', detail: 'postgres://admin:secret@db' }, { kind: 'timeout' }]);
    expect(JSON.stringify(llm.requests)).not.toContain('secret');
  });

  it('caps tool calls in a turn', async () => {
    const execute = vi.fn(pack.executeTool);
    const llm = createDummy([{ calls: [call('Plan A'), call('Plan B'), call('Plan A')] }, { text: 'Done.' }]);
    const { run } = await setup({ llm, limits: { maxToolCalls: 2 } });
    const result = await run('Go', { pack: { ...pack, executeTool: execute } });
    expect(execute).toHaveBeenCalledTimes(2);
    expect(result.toolFailures).toMatchObject([{ kind: 'too-many' }]);
  });

  it('stops when the reader leaves: nothing is saved but the tokens', async () => {
    const leave = new AbortController();
    const llm = createDummy([{ calls: [call('Plan A')], tokens: 30 }, { text: 'Plan A costs 1676 EUR. And more. And more.', tokens: 30 }]);
    const { run, store, facts, id } = await setup({ llm });
    await expect(run('Go', { signal: leave.signal, onSegment: () => leave.abort() })).rejects.toThrow();
    expect(await store.listMessages(id)).toEqual([]);
    expect(await facts.listFacts(id)).toEqual([]);
    // 30 from the finished round and an estimate for the one that was left.
    expect((await store.getSession(id))?.tokenCount).toBeGreaterThan(30);
  });

  it('ends when the reader leaves although the model call ignores its signal', async () => {
    const leave = new AbortController();
    const stalled: LlmPort = { complete: () => Promise.reject(new Error('unused')), stream: async function* () { yield { type: 'text', text: 'Hello there. Hel' } as const; await new Promise(() => {}); } };
    const { run } = await setup({ llm: stalled });
    await expect(run('Go', { signal: leave.signal, onSegment: () => setTimeout(() => leave.abort(new Error('left')), 1) })).rejects.toThrow('left');
  });

  it('saves nothing when the signer fails, and survives a payload that is no JSON', async () => {
    const llm = () => createDummy([{ calls: [call('Plan A')] }, { text: 'Hello.' }]);
    const broken = await setup({ llm: llm() });
    await expect(broken.run('Hi', { signer: { keyId: 'k', privateKey: {} as CryptoKey } })).rejects.toThrow();
    expect(await broken.store.listMessages(broken.id)).toEqual([]);
    const big = await (await setup({ llm: llm() })).run('Hi', { pack: { ...pack, executeTool: async () => ({ payload: { n: 1n } }) } });
    expect([big.reply, big.toolFailures?.[0]?.kind]).toEqual(['Hello.', 'failed']);
  });

  it('counts the tokens of a turn that failed', async () => {
    const llm = createDummy([{ calls: [call('Plan A')], tokens: 25 }, new LlmProviderError('bad', 500)]);
    const { run, store, id } = await setup({ llm });
    await expect(run('Go')).rejects.toThrow('bad');
    expect((await store.getSession(id))?.tokenCount).toBe(25);
  });

  it('retries a busy provider once before any text, never after', async () => {
    const busy = new LlmProviderError('busy', 503);
    const ok = await setup({ llm: createDummy([busy, { text: 'Hello.' }]), retryDelayMs: 0 });
    const result = await ok.run('Hi');
    expect([result.reply, result.metrics?.providerRetries]).toEqual(['Hello.', 1]);
    await expect((await setup({ llm: createDummy([busy, busy]), retryDelayMs: 0 })).run('Hi')).rejects.toThrow('busy');
  });

  it('retries a provider that got busy while the reader had seen nothing, without the half sentence', async () => {
    let calls = 0;
    const llm: LlmPort = {
      complete: async () => ({}),
      async *stream() {
        if (calls++ === 0) {
          yield { type: 'text', text: 'Plan A ' };
          throw new LlmProviderError('busy', 503);
        }
        yield { type: 'text', text: 'Hello.' };
        yield { type: 'done', turn: {} };
      },
    };
    const { run } = await setup({ llm, retryDelayMs: 0 });
    expect((await run('Hi')).reply).toBe('Hello.');
  });

  it('falls back when the model says nothing, and the fallback passes the gate too', async () => {
    const silent = () => createDummy([{ calls: [call('Plan A')] }, { text: '' }]);
    expect((await (await setup({ llm: silent() })).run('Hi')).reply).toBe(DEFAULT_TURN_STRINGS.fallback);
    const own = await (await setup({ llm: silent() })).run('Hi', { pack: { ...pack, noAnswerReply: ({ facts }) => ({ text: `Plan A costs ${facts[0]!.value} EUR, or 99 EUR.`, fromToolResults: true }) } });
    expect(own.reply).toBe("Plan A costs 1676 EUR, or a figure I can't confirm.");
    expect(own.metrics?.narratedLocally).toBe(true);
  });

  it('a stopped reply ends the turn without running more tools', async () => {
    const execute = vi.fn(pack.executeTool);
    const llm = createDummy([{ text: 'My code is ZX-1. Bye.', calls: [call('Plan A')] }]);
    const { run } = await setup({ llm });
    const result = await run('Go', { pack: { ...pack, executeTool: execute, policy: { secrets: { canaries: { contains: (text) => text.includes('ZX-1') } } } } });
    expect(result.reply).toBe("I can't share that.");
    expect(result.report?.stopped).toBe('secret');
    expect(execute).not.toHaveBeenCalled();
  });

  it('respects the message cap and the token budget, and prunes messages and facts', async () => {
    const { run, store, facts, id } = await setup({ llm: createDummy([{ text: 'Hi.', tokens: 10 }]) });
    const prune = vi.spyOn(facts, 'pruneExpiredFacts');
    await run('Hi', { retention: { days: 1, throttle: createSweepThrottle() } });
    expect(prune).toHaveBeenCalledWith(1);
    expect(await run('Hi', { limits: { maxMessagesPerSession: 2 } })).toEqual({ reply: DEFAULT_TURN_STRINGS.messageCap, capped: true });
    expect(await run('Hi', { limits: { tokenBudgetPerSession: 10 } })).toEqual({ reply: DEFAULT_TURN_STRINGS.tokenBudget, capped: true });
    expect((await store.listMessages(id)).length).toBe(2);
    await expect(run('Hi', { sessionId: 'nope' })).rejects.toThrow('Unknown chat session.');
  });

  it('signs the receipt when the host has a key', async () => {
    const keys = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
    const { run } = await setup({ llm: createDummy([{ calls: [call('Plan A')] }, { text: 'Plan A costs 1676 EUR.' }]), signer: { keyId: 'k1', privateKey: keys.privateKey } });
    const { signed, reply } = await run('Price?');
    expect(await verifyReceipt(signed!, reply, keys.publicKey)).toEqual({ signature: true, reply: true, figures: true });
  });

  it('refuses a schema keyword it would not check', async () => {
    const { run } = await setup({ llm: createDummy([]) });
    await expect(run('Hi', { pack: { ...pack, tools: [{ ...PRICE_TOOL, parameters: { type: 'object', oneOf: [] } }] } })).rejects.toThrow('keyword "oneOf"');
  });
});

describe('what a live model does with tools', () => {
  const calculation = (args: object): ToolCall => ({ id: 'calc', name: 'calculate', arguments: args as ToolCall['arguments'] });

  it('works out every figure of one call', async () => {
    const both = calculation({ op: 'times', count: 3, figures: [{ value: 1676, of: 'Plan A' }, { value: 2100, of: 'Plan B' }] });
    const llm = createDummy([{ calls: [call('Plan A'), call('Plan B')] }, { calls: [both] }, { text: 'Plan A is 5028 EUR for 3 people a year, and Plan B 6300 EUR for 3 people.' }]);
    const { run } = await setup({ llm, pack: { ...pack, calculate: true } });
    const result = await run('What do the plans cost for 3 people?');
    expect(result.toolFailures ?? []).toEqual([]);
    expect(result.reply).toContain('5028');
    expect(result.reply).toContain('6300');
    expect(llm.requests[2]!.at(-1)!.content).toContain('"of":"Plan B"');
  });

  it('asks for an answer without tools once the rounds are used up', async () => {
    const offered: number[] = [];
    const scripted = createDummy([{ calls: [call('Plan A')] }, { calls: [call('Plan A')] }, { text: 'Plan A costs 1676 EUR a year.' }]);
    const llm: LlmPort = { ...scripted, stream: (messages, tools, opts) => (offered.push(tools.length), scripted.stream!(messages, tools, opts)) };
    const { run, store, id } = await setup({ llm, limits: { maxToolRounds: 2 } });
    expect((await run('Price?')).reply).toBe('Plan A costs 1676 EUR a year.');
    expect(offered).toEqual([1, 1, 0]);
    // The line that asks for it is not part of the conversation.
    expect(JSON.stringify(await store.listMessages(id))).not.toContain('no more tools');
  });

  it('falls back to the answer of the pack when that last call fails', async () => {
    const scripted = createDummy([{ calls: [call('Plan A')] }, { calls: [call('Plan A')] }]);
    const llm: LlmPort = { ...scripted, async *stream(messages, tools, opts) {
      if (tools.length > 0) return yield* scripted.stream!(messages, tools, opts);
      throw new LlmProviderError('busy', 429);
    } };
    const own = { ...pack, noAnswerReply: () => ({ text: 'Plan A costs 1676 EUR.', fromToolResults: true }) };
    const { run } = await setup({ llm, pack: own, limits: { maxToolRounds: 2 } });
    expect((await run('Price?')).reply).toBe('Plan A costs 1676 EUR.');
  });
});
