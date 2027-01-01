import type { Fact } from '../grounding/fact.js';
import { createGate, type GatePolicy, type GateReport, type GateSegment } from '../grounding/gate.js';
import { createReceipt, signReceipt, type Receipt, type ReceiptSigner, type SignedReceipt } from '../grounding/receipt.js';
import { mergeFacts, type FactStore } from '../grounding/store.js';
import { isMessageCapExceeded, isTokenBudgetExceeded, type SweepThrottle } from '../limits.js';
import { LlmProviderError, streamTurn, type ChatMessage, type LlmPort, type LlmTurn, type ModelOpts, type ToolCall, type ToolSchema } from '../llm/port.js';
import type { ChatStore } from '../store/port.js';
import { argumentProblems, assertCheckableSchema } from './check-arguments.js';
import { DEFAULT_TURN_STRINGS, type NoAnswerReply, type TurnLimits, type TurnMetrics, type TurnSnapshot, type TurnStrings } from './run-turn.js';

/** What a grounded tool returns. */
export interface GroundedToolOutcome<S = unknown> {
  /** Sent back to the model as the tool's result, JSON-encoded. */
  payload: unknown;
  /** What this result states. Only these facts, the pack's own and earlier ones of the session let a figure through. */
  facts?: readonly Fact[] | undefined;
  /** A record to keep, as in `ToolOutcome`. */
  snapshot?: { value: S; key?: string | undefined } | undefined;
}

/** What a grounded tool sees of the turn it runs in. */
export interface GroundedToolContext<S = unknown> {
  sessionId: string;
  /** Everything the user wrote in this session, this turn's message last. Mutable like `ToolContext`'s, so a `TurnPack`'s tools can be called with this context. */
  userMessages: string[];
  /** The session's facts so far, this turn's included. */
  facts: readonly Fact[];
  snapshotsThisTurn: ReadonlyArray<TurnSnapshot<S>>;
  /** Ends when the reader leaves or the tool runs out of time; pass it on to a fetch. */
  signal: AbortSignal;
}

/** Everything domain-specific about a grounded turn. */
export interface GroundedPack<S = unknown> {
  tools: readonly ToolSchema[];
  systemPrompt(): string;
  /** Runs a tool that is on `tools`, with arguments that fit its schema; anything else never gets here. */
  executeTool(call: ToolCall, context: GroundedToolContext<S>): Promise<GroundedToolOutcome<S>>;
  /** Facts that hold in every conversation, such as a price list in the prompt. */
  facts?: readonly Fact[] | undefined;
  /** How replies are checked. */
  policy?: GatePolicy | undefined;
  /** The answer when the model ended without one; it passes the same gate. Undefined falls back to `strings.fallback`. */
  noAnswerReply?(context: { facts: readonly Fact[]; snapshotsThisTurn: ReadonlyArray<TurnSnapshot<S>> }): NoAnswerReply | undefined;
  strings?: Partial<TurnStrings> | undefined;
}

/** Limits of a grounded turn, on top of the ones every turn has. */
export interface GroundedTurnLimits extends TurnLimits {
  /** Tool calls one turn may make; 16 when absent. */
  maxToolCalls?: number | undefined;
  /** How long one tool may take; 20 seconds when absent. */
  toolTimeoutMs?: number | undefined;
}

/** A tool call that gave no result. For the host's logs: the model only hears that the tool failed. */
export interface ToolFailure {
  tool: string;
  kind: 'unknown-tool' | 'arguments' | 'failed' | 'timeout' | 'too-many';
  detail: string;
}

/** Everything one call to `runGroundedTurn` needs. */
export interface GroundedTurnOptions<S = unknown> {
  llm: LlmPort;
  store: ChatStore<S>;
  facts: FactStore;
  pack: GroundedPack<S>;
  sessionId: string;
  userMessage: string;
  /** Called with each checked piece of the reply as it is ready, figures and their verdicts included. */
  onSegment?: ((segment: GateSegment) => void) | undefined;
  /** Ends the turn when the reader leaves. Nothing of it is saved but the tokens it cost. */
  signal?: AbortSignal | undefined;
  /** Signs the receipt when given. */
  signer?: ReceiptSigner | undefined;
  limits?: GroundedTurnLimits | undefined;
  modelOpts?: ModelOpts | undefined;
  /** Prunes old messages and facts at most once per throttle interval. */
  retention?: { days: number; throttle: SweepThrottle } | undefined;
  /** Clock, injectable for tests. */
  now?: (() => number) | undefined;
  /** Wait before the one retry after a provider 503; 1000 ms when absent. */
  retryDelayMs?: number | undefined;
}

/** What one grounded turn produced. */
export interface GroundedTurnResult<S = unknown> {
  /** Everything the reader was shown, already checked; what was saved. */
  reply: string;
  /** True when a message cap or token budget ended the turn before any model call. */
  capped?: true;
  /** What each figure rests on; safe to send to the reader. Absent on a capped turn. */
  receipt?: Receipt | undefined;
  /** The same receipt signed, when a signer was given. */
  signed?: SignedReceipt | undefined;
  /** What the gate stopped, for the host only: it holds what the model tried to say. */
  report?: GateReport | undefined;
  /** Tool calls that gave no result, for the host only. */
  toolFailures?: ToolFailure[] | undefined;
  snapshotsThisTurn?: Array<TurnSnapshot<S>> | undefined;
  metrics?: TurnMetrics | undefined;
}

const DEFAULT_MAX_MESSAGES = 40;
const DEFAULT_MAX_ROUNDS = 6;
const DEFAULT_MAX_TOOL_CALLS = 16;
const DEFAULT_TOOL_TIMEOUT_MS = 20_000;

/**
 * One chat turn in which every figure has to rest on a fact. Tools return facts instead of bare
 * numbers; the gate checks value, unit, period and subject of each figure before the reader sees it
 * and the turn ends with a receipt. Tool calls the pack never offered, or with arguments outside the
 * schema, are refused; a tool that fails or hangs costs the reader one answer, not the turn. The
 * messages and the new facts are saved together at the end, only once the turn succeeded.
 */
export async function runGroundedTurn<S>(options: GroundedTurnOptions<S>): Promise<GroundedTurnResult<S>> {
  const { llm, store, pack, sessionId, userMessage, limits = {}, signal } = options;
  const strings = { ...DEFAULT_TURN_STRINGS, ...pack.strings };
  const now = options.now ?? Date.now;
  const startedAt = now();
  const tools = [...pack.tools];
  for (const tool of tools) assertCheckableSchema(tool.parameters, tool.name);
  signal?.throwIfAborted();

  const session = await store.getSession(sessionId);
  if (!session) throw new Error('Unknown chat session.');
  const cappedBy = isMessageCapExceeded(session.messageCount, limits.maxMessagesPerSession ?? DEFAULT_MAX_MESSAGES)
    ? strings.messageCap
    : isTokenBudgetExceeded(session.tokenCount, limits.tokenBudgetPerSession)
      ? strings.tokenBudget
      : undefined;
  if (cappedBy !== undefined) {
    options.onSegment?.({ text: cappedBy, figures: [] });
    return { reply: cappedBy, capped: true };
  }
  if (options.retention) {
    const { days, throttle } = options.retention;
    await throttle.maybeRun(async () => {
      await store.pruneExpiredMessages(days);
      await options.facts.pruneExpiredFacts(days);
    });
  }

  const history = await store.listMessages(sessionId);
  const messages: ChatMessage[] = [
    { role: 'system', content: pack.systemPrompt() },
    ...history.map((message): ChatMessage => ({ role: message.role, content: message.content })),
    { role: 'user', content: userMessage },
  ];
  const userMessages = messages.filter((message) => message.role === 'user').map((message) => message.content);

  // The pack's own facts are today's; one saved under the same key in an earlier turn may be out of date.
  let facts: Fact[] = mergeFacts(await options.facts.listFacts(sessionId), pack.facts ?? []);
  const newFacts: Fact[][] = [];
  const toolFailures: ToolFailure[] = [];
  const snapshotsThisTurn: Array<TurnSnapshot<S>> = [];
  const gate = createGate({ facts: () => facts, policy: pack.policy, userMessages });
  const modelOpts: ModelOpts = { ...options.modelOpts, ...(signal ? { signal } : {}) };
  let reply = '';
  let firstShownAt: number | undefined;
  let tokensUsed = 0;
  let llmRoundTrips = 0;
  let toolCalls = 0;
  let providerRetries = 0;
  let narratedLocally = false;

  function show(segments: readonly GateSegment[]): boolean {
    for (const segment of segments) {
      firstShownAt ??= now();
      reply += segment.text;
      options.onSegment?.(segment);
    }
    return segments.some((segment) => segment.text.trim() !== '');
  }

  async function runRound(): Promise<{ turn: LlmTurn; spoke: boolean }> {
    for (;;) {
      let turn: LlmTurn | undefined;
      let received = false;
      let spoke = false;
      let characters = 0;
      try {
        for await (const event of untilAborted(streamTurn(llm, messages, tools, modelOpts), signal)) {
          if (event.type === 'done') turn = event.turn;
          else {
            received = true;
            characters += event.text.length;
            spoke = show(gate.push(event.text)) || spoke;
          }
          // A stopped reply needs no more words from the model, but its last event carries what the call cost.
        }
        spoke = show(gate.end()) || spoke;
        return { turn: turn ?? {}, spoke };
      } catch (error) {
        // The provider's count comes with the last event. Without it, about 4 characters make a token; leaving early must not be free.
        if (!turn && (received || signal?.aborted)) tokensUsed += Math.ceil((characters + messages.reduce((sum, message) => sum + message.content.length, 0)) / 4);
        // Only before any text arrived: a half sentence may already sit in the gate.
        if (!(error instanceof LlmProviderError) || error.status !== 503 || providerRetries > 0 || received || reply) throw error;
        providerRetries++;
        await new Promise((resolve) => setTimeout(resolve, options.retryDelayMs ?? 1000));
        signal?.throwIfAborted();
      }
    }
  }

  async function runTool(call: ToolCall): Promise<string> {
    const fail = (kind: ToolFailure['kind'], detail: string, told: unknown) => {
      toolFailures.push({ tool: call.name, kind, detail });
      return JSON.stringify(told);
    };
    const tool = tools.find((candidate) => candidate.name === call.name);
    if (!tool) return fail('unknown-tool', 'The pack has no such tool.', { error: 'There is no such tool.' });
    if (toolCalls > (limits.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS)) return fail('too-many', 'The turn used up its tool calls.', { error: 'No more tool calls in this turn. Answer with what you have.' });
    const problems = argumentProblems(tool.parameters, call.arguments);
    if (problems.length > 0) return fail('arguments', problems.join('; '), { error: 'The arguments do not fit.', problems: problems.slice(0, 5) });

    const timeout = new AbortController();
    const timeoutMs = limits.toolTimeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS;
    const leave = () => timeout.abort(signal?.reason);
    signal?.addEventListener('abort', leave, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    try {
      const ended = new Promise<never>((_, reject) => {
        timeout.signal.addEventListener('abort', () => reject(timeout.signal.reason as Error), { once: true });
        timer = setTimeout(() => {
          timedOut = true;
          timeout.abort(new Error(`The tool took longer than ${timeoutMs} ms.`));
        }, timeoutMs);
      });
      const outcome = await Promise.race([pack.executeTool(call, { sessionId, userMessages, facts, snapshotsThisTurn, signal: timeout.signal }), ended]);
      const payload = JSON.stringify(outcome.payload ?? null);
      if (outcome.snapshot) {
        const { key, value } = outcome.snapshot;
        const earlier = key === undefined ? -1 : snapshotsThisTurn.findIndex((entry) => entry.key === key);
        if (earlier >= 0) snapshotsThisTurn.splice(earlier, 1);
        snapshotsThisTurn.push({ key, value });
      }
      if (outcome.facts?.length) {
        facts = mergeFacts(facts, outcome.facts);
        newFacts.push([...outcome.facts]);
      }
      return payload;
    } catch (error) {
      signal?.throwIfAborted();
      // The model hears nothing of the reason: an error text can hold addresses, keys or someone else's words.
      return fail(timedOut ? 'timeout' : 'failed', error instanceof Error ? error.message : String(error), { error: 'This lookup failed. Say that you cannot look it up right now, and state no figure for it.' });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', leave);
    }
  }

  try {
    let answered = false;
    for (let round = 0; round < (limits.maxToolRounds ?? DEFAULT_MAX_ROUNDS); round++) {
      llmRoundTrips++;
      const { turn, spoke } = await runRound();
      tokensUsed += turn.tokensUsed ?? 0;
      if (gate.stopped) {
        answered = true;
        break;
      }
      if (!turn.toolCalls?.length) {
        answered = spoke;
        break;
      }
      messages.push({ role: 'assistant', content: turn.reply ?? '', toolCalls: turn.toolCalls, providerState: turn.providerState });
      for (const call of turn.toolCalls) {
        toolCalls++;
        const payload = await runTool(call);
        messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: payload });
      }
    }

    // A turn that said nothing of its own must not let "Let me check that" stand as the whole answer.
    if (!answered) {
      const own = pack.noAnswerReply?.({ facts, snapshotsThisTurn });
      show([...gate.push(own?.text ?? strings.fallback), ...gate.end()]);
      narratedLocally = own?.fromToolResults ?? false;
    }
    signal?.throwIfAborted();
  } finally {
    // A failed turn still cost what it cost; without this, failing on purpose would be free.
    if (tokensUsed > 0) await store.incrementTokenCount(sessionId, tokensUsed);
  }

  const report = gate.report();
  // Signed before anything is saved: a signer that fails must not leave a reply in the history that the reader was told had failed.
  const receipt = await createReceipt({ sessionId, turn: session.messageCount, at: new Date(now()), reply, figures: report.figures });
  const signed = options.signer ? await signReceipt(receipt, options.signer) : undefined;

  for (const snapshot of snapshotsThisTurn) await store.saveSnapshot(sessionId, snapshot.value, snapshot.key);
  const saved = newFacts.reduce<Fact[]>((all, added) => mergeFacts(all, added), []);
  // Facts first: a saved reply whose facts are missing would lose its figures on the next turn.
  if (saved.length > 0) await options.facts.saveFacts(sessionId, saved);
  await store.appendMessage(sessionId, 'user', userMessage);
  await store.appendMessage(sessionId, 'assistant', reply);

  return {
    reply,
    receipt,
    ...(signed ? { signed } : {}),
    report,
    toolFailures,
    snapshotsThisTurn,
    metrics: {
      wallMs: now() - startedAt,
      timeToFirstDeltaMs: firstShownAt === undefined ? null : firstShownAt - startedAt,
      providerRetries,
      llmRoundTrips,
      toolCalls,
      narratedLocally,
      thinkingLevel: options.modelOpts?.thinkingLevel ?? null,
    },
  };
}

/** The same events, ending at once when the reader leaves, even if the model call ignores its signal. */
async function* untilAborted<T>(events: AsyncIterable<T>, signal: AbortSignal | undefined): AsyncGenerator<T> {
  const iterator = events[Symbol.asyncIterator]();
  let leave: (() => void) | undefined;
  const left = new Promise<never>((_, reject) => {
    leave = () => reject(signal!.reason as Error);
    signal?.addEventListener('abort', leave, { once: true });
  });
  left.catch(() => {});
  let finished = false;
  try {
    for (;;) {
      signal?.throwIfAborted();
      const next = await Promise.race([iterator.next(), left]);
      if (next.done) {
        finished = true;
        return;
      }
      yield next.value;
    }
  } finally {
    signal?.removeEventListener('abort', leave!);
    // Not awaited: a stalled call would hold the turn open again.
    if (!finished) void Promise.resolve(iterator.return?.()).catch(() => {});
  }
}
