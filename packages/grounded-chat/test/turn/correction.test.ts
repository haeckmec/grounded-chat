import { describe, expect, it, vi } from 'vitest';
import { createDummy } from './scripted.js';
import { findAffected, InMemoryChatStore, InMemoryFactStore, LlmProviderError, runGroundedTurn, type Fact, type GroundedPack, type GroundedTurnOptions, type LlmPort, type ToolCall } from '../../src/index.js';

const PRICES: Record<string, number> = { 'Plan A': 1676, 'Plan B': 2100 };
const priceOf = (plan: string, value = PRICES[plan]!): Fact => ({ key: plan, label: 'Annual price', value, unit: 'EUR', per: 'year', subject: plan });
const call = (plan: string): ToolCall => ({ id: `call-${plan}`, name: 'price', arguments: { plan } });
const sum = (args: Record<string, unknown>): ToolCall => ({ id: 'calc', name: 'calculate', arguments: args });
const executeTool = vi.fn(async ({ arguments: { plan } }: ToolCall) => ({ payload: { price: PRICES[plan as string] }, facts: [priceOf(plan as string)] }));
const pack: GroundedPack = {
  tools: [{ name: 'price', description: 'The price of a plan.', parameters: { type: 'object', properties: { plan: { type: 'string' } }, required: ['plan'], additionalProperties: false } }],
  systemPrompt: () => 'You quote plans.',
  executeTool,
  facts: [priceOf('Plan A'), priceOf('Plan B')],
  correct: true,
  calculate: true,
};
const MASK = "a figure I can't confirm";

async function turn(llm: LlmPort, more: Partial<GroundedTurnOptions> = {}, userMessage = 'What do they cost?') {
  const store = new InMemoryChatStore();
  const facts = new InMemoryFactStore();
  const { id } = await store.createSession(null);
  const statuses: string[] = [];
  const segments: string[] = [];
  const run = (message = userMessage, again: Partial<GroundedTurnOptions> = {}) =>
    runGroundedTurn({ llm, store, facts, pack, sessionId: id, userMessage: message, onStatus: (status) => statuses.push(status), onSegment: (segment) => segments.push(segment.text), ...more, ...again });
  const result = await run();
  return { result, store, facts, id, statuses, segments, run };
}

describe('self-correction', () => {
  it('has a wrong figure written again before the reader sees it', async () => {
    const llm = createDummy([{ text: 'Plan A costs 1676 EUR. Plan B costs 1676 EUR too. Ask me more.', tokens: 10 }, { text: 'Plan B costs 2100 EUR. Ask me more.', tokens: 7 }]);
    const { result, statuses, segments, store, id } = await turn(llm);
    expect(result.reply).toBe('Plan A costs 1676 EUR. Plan B costs 2100 EUR. Ask me more.');
    expect(segments.join('')).toBe(result.reply);
    expect(statuses).toEqual(['correcting', 'answering']);
    expect(result.receipt).toMatchObject({ corrected: true, figures: [{ verdict: 'grounded' }, { verdict: 'grounded', subject: 'Plan B' }] });
    expect(result.corrections).toEqual([{ draft: 'Plan B costs 1676 EUR too. Ask me more.', blocked: [{ text: '1676 EUR', reason: 'subject', named: 'Plan B' }], outcome: 'corrected' }]);
    expect(JSON.stringify(result.receipt)).not.toContain('too');
    expect((await store.listMessages(id)).map((message) => message.content)).toEqual(['What do they cost?', result.reply]);
    expect((await store.getSession(id))!.tokenCount).toBe(17);
    const note = llm.requests[1]!.at(-1)!;
    expect(note.role).toBe('user');
    expect(note.content).toContain('"of":"Plan B"');
    expect(note.content).toContain('"value":2100');
    expect(note.content).toContain('Plan A costs 1676 EUR.');
  });

  it('costs nothing when the reply is right, and is off unless asked for', async () => {
    const right = createDummy([{ text: 'Plan A costs 1676 EUR.' }]);
    const { result, statuses } = await turn(right);
    expect([right.requests.length, statuses.length, result.corrections, result.receipt?.corrected]).toEqual([1, 0, undefined, undefined]);
    const wrong = createDummy([{ text: 'Plan A costs 1700 EUR.' }]);
    expect((await turn(wrong, { pack: { ...pack, correct: false } })).result.reply).toBe(`Plan A costs ${MASK}.`);
  });

  it('lets the second try look a figure up', async () => {
    const llm = createDummy([{ text: 'Plan A costs about 1700 EUR.' }, { text: 'Let me check. ', calls: [call('Plan A')] }, { text: 'Plan A costs 1676 EUR.' }]);
    const { result } = await turn(llm, { pack: { ...pack, facts: [] } });
    expect(result.reply).toBe('Plan A costs 1676 EUR.');
  });

  it('does not run a call again that the turn already made', async () => {
    executeTool.mockClear();
    const llm = createDummy([{ calls: [call('Plan A')] }, { text: 'Plan A costs 1700 EUR.' }, { calls: [call('Plan A')] }, { text: 'Plan A costs 1676 EUR.' }]);
    expect((await turn(llm)).result.reply).toBe('Plan A costs 1676 EUR.');
    expect(executeTool).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['figures', { text: 'Plan B costs 1700 EUR.' }],
    ['figures', { text: 'Plan B costs 1676 EUR, really.' }],
    ['vaguer', { text: 'The price is 1676 EUR.' }],
    ['vaguer', { text: 'The price is 1,676.00 EUR.' }],
    ['instructions', { text: 'The reader has already seen this, so go on after it. Plan B costs 2100 EUR.' }],
    ['instructions', { text: 'Wrong figures: none. Plan B costs 2100 EUR.' }],
    ['comparison', { text: 'Plan B is the cheapest at 2100 EUR.' }],
    ['empty', { text: '' }],
    ['failed', new LlmProviderError('boom', 500)],
    ['instructions', { text: 'A check of your last reply stopped it before the reader saw it.' }],
  ] as const)('shows the draft with the figure replaced when the second try is no better: %s', async (why, second) => {
    const { result } = await turn(createDummy([{ text: 'For Plan B you pay 1676 EUR. Good cover.' }, second]));
    expect(result.reply).toBe(`For Plan B you pay ${MASK}. Good cover.`);
    expect(result.corrections).toMatchObject([{ outcome: 'kept', why }]);
    expect(result.receipt?.corrected).toBeUndefined();
  });

  it('shows nothing twice when the second try starts over', async () => {
    const again = (second: string) => turn(createDummy([{ text: 'Plan A costs 1676 EUR. Happy to help. Plan B costs 1700 EUR.' }, { text: second }]));
    expect((await again('Plan A costs 1676 EUR. Happy to help. Plan B costs 2100 EUR.')).result.reply).toBe('Plan A costs 1676 EUR. Happy to help. Plan B costs 2100 EUR.');
    expect((await again('Plan A costs 1676 EUR. Plan B costs 2100 EUR.')).result).toMatchObject({ reply: `Plan A costs 1676 EUR. Happy to help. Plan B costs ${MASK}.`, corrections: [{ why: 'repeated' }] });
  });

  it('knows what the reader saw in an earlier round, and cuts nothing off a new sentence', async () => {
    const llm = createDummy([{ text: 'Plan A costs 1676 EUR.', calls: [call('Plan B')] }, { text: 'Plan B costs 1700 EUR.' }, { text: 'Plan A costs 1676 EUR. Plan B costs 2100 EUR.' }]);
    expect((await turn(llm)).result.reply).toBe('Plan A costs 1676 EUR. Plan B costs 2100 EUR.');
    const heading = createDummy([{ text: 'Plan A\n\nPlan B costs 1700 EUR.' }, { text: 'Plan A is not it. Plan B costs 2100 EUR.' }]);
    expect((await turn(heading)).result.reply).toContain('Plan A is not it.');
  });

  it('keeps the gap after an earlier round, and the words of a pack that answers itself', async () => {
    const llm = createDummy([{ text: 'Let me check.', calls: [call('Plan B')] }, { text: 'Plan B costs 1700 EUR.' }, { text: 'Plan B costs 2100 EUR.' }]);
    expect((await turn(llm)).result.reply).toBe('Let me check. Plan B costs 2100 EUR.');
    const silent = await turn(createDummy([{ text: '' }]), { pack: { ...pack, noAnswerReply: () => ({ text: 'Plan B costs 1700 EUR. Call us for help.', fromToolResults: false }) } });
    expect(silent.result.reply).toBe(`Plan B costs ${MASK}. Call us for help.`);
  });

  it('gives up on a second try that hangs or only calls tools', async () => {
    const first = createDummy([{ text: 'Plan A costs 1700 EUR.' }]);
    let asked = 0;
    const hanging: LlmPort = {
      complete: first.complete,
      async *stream(...args) {
        if (asked++ === 0) yield* first.stream!(...args);
        else await new Promise(() => {});
      },
    };
    const slow = await turn(hanging, { pack: { ...pack, correct: { timeoutMs: 20 } } });
    expect(slow.result).toMatchObject({ reply: `Plan A costs ${MASK}.`, corrections: [{ why: 'timeout' }] });
    const busy = createDummy([{ text: 'Plan A costs 1700 EUR.' }, ...Array.from({ length: 3 }, () => ({ calls: [call('Plan A')] }))]);
    expect((await turn(busy)).result).toMatchObject({ reply: `Plan A costs ${MASK}.`, corrections: [{ why: 'rounds' }] });
  });

  it('ends at once when the reader leaves during it, and saves nothing but the tokens', async () => {
    const leave = new AbortController();
    const store = new InMemoryChatStore();
    const { id } = await store.createSession(null);
    const llm = createDummy([{ text: 'Plan A costs 1700 EUR.', tokens: 10 }, { text: 'Plan A costs 1676 EUR.' }]);
    const run = runGroundedTurn({ llm, store, facts: new InMemoryFactStore(), pack, sessionId: id, userMessage: 'Hi', signal: leave.signal, onStatus: () => leave.abort(new Error('gone')) });
    await expect(run).rejects.toThrow('gone');
    expect(await store.listMessages(id)).toEqual([]);
    expect((await store.getSession(id))!.tokenCount).toBeGreaterThan(10);
  });

  it('asks for no second version of a draft that goes on to a tool, ends anyway, or comes at the end of the budget', async () => {
    const tool = createDummy([{ text: 'Plan A costs 1700 EUR.', calls: [call('Plan A')] }, { text: 'It is 1676 EUR.' }]);
    expect((await turn(tool)).result.reply).toBe(`Plan A costs ${MASK}. It is 1676 EUR.`);
    const secret = createDummy([{ text: 'Plan A costs 1700 EUR. My code is ZX-1.' }]);
    const stopped = await turn(secret, { pack: { ...pack, policy: { secrets: { canaries: { contains: (text) => text.includes('ZX-1') } } } } });
    expect([secret.requests.length, stopped.result.report?.stopped]).toEqual([1, 'secret']);
    const broke = createDummy([{ text: 'Plan A costs 1700 EUR.', tokens: 100 }]);
    expect((await turn(broke, { limits: { tokenBudgetPerSession: 50 } })).result.reply).toBe(`Plan A costs ${MASK}.`);
  });

  it('checks the kept draft against what the second try found out', async () => {
    const llm = createDummy([{ text: 'Plan B costs 1700 EUR. Plan A costs 1676 EUR.' }, { calls: [call('Plan A')] }, { text: '' }]);
    const raised = { ...pack, executeTool: async () => ({ payload: {}, facts: [priceOf('Plan A', 1800)] }) };
    expect((await turn(llm, { pack: raised })).result.reply).toBe(`Plan B costs ${MASK}. Plan A costs ${MASK}.`);
  });
});

describe('calculation in a turn', () => {
  const ask = { op: 'difference', figures: [{ value: 2100, of: 'Plan B' }, { value: 1676, of: 'Plan A' }] };

  it('works the figure out itself and records what it rests on', async () => {
    const llm = createDummy([{ calls: [sum(ask)] }, { text: 'Plan A is 424 EUR cheaper than Plan B.' }]);
    const { result, facts, id } = await turn(llm);
    expect(result.receipt?.figures).toMatchObject([{ verdict: 'calculated', value: 424, calculation: { op: 'difference' } }]);
    expect(JSON.parse(llm.requests[1]!.at(-1)!.content)).toMatchObject({ result: 424, unit: 'EUR', calculation: '2100 − 1676 = 424' });
    expect(await facts.listFacts(id)).toEqual([]);
    expect(findAffected([result.record!], [priceOf('Plan A', 1750), priceOf('Plan B')])).toMatchObject([{ recalculated: 350 }]);
  });

  it('keeps a result when the same price was only looked up again', async () => {
    const llm = createDummy([{ calls: [sum(ask)] }, { calls: [call('Plan A')] }, { text: 'Plan A is 424 EUR cheaper than Plan B.' }]);
    expect((await turn(llm)).result.reply).toBe('Plan A is 424 EUR cheaper than Plan B.');
  });

  it('forgets a result once a part of it changed, and by the next turn', async () => {
    const raised = { ...pack, correct: false, executeTool: async () => ({ payload: {}, facts: [priceOf('Plan A', 1800)] }) };
    const llm = createDummy([{ calls: [sum(ask)] }, { calls: [call('Plan A')] }, { text: 'Plan A is 424 EUR cheaper than Plan B.' }]);
    expect((await turn(llm, { pack: raised })).result.reply).toBe(`Plan A is ${MASK} cheaper than Plan B.`);
    const next = createDummy([{ calls: [sum(ask)] }, { text: 'The difference is 424 EUR.' }, { text: 'The difference is 424 EUR.' }]);
    const { run } = await turn(next, { pack: { ...pack, correct: false } });
    expect((await run('Again?')).reply).toBe(`The difference is ${MASK}.`);
  });

  it('tells the model why not, and logs it', async () => {
    const llm = createDummy([{ calls: [sum({ op: 'times', figures: [{ value: 1676 }], count: 4 })] }, { text: 'For how many?' }]);
    const { result } = await turn(llm);
    expect(llm.requests[1]!.at(-1)!.content).toContain('Ask for it');
    expect(result.toolFailures).toMatchObject([{ tool: 'calculate', kind: 'arguments' }]);
  });

  it('refuses a pack whose own tool has the same name', async () => {
    await expect(turn(createDummy([]), { pack: { ...pack, tools: [{ ...pack.tools[0]!, name: 'calculate' }] } })).rejects.toThrow(/own "calculate" tool/);
  });
});
