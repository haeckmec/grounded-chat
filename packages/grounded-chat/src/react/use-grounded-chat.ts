import { useCallback, useRef, useState } from 'react';
import { streamTurn } from '../client/turn.js';
import type { ReceiptFigure } from '../grounding/receipt.js';
import type { QuickReply } from '../intake/plan.js';

/** A text message on screen. `streamId` marks what one streamed turn added. */
export interface TextMessageView {
  type: 'text';
  role: 'user' | 'assistant';
  content: string;
  /** What the figures in `content` rest on, when the endpoint runs grounded turns. */
  figures?: readonly ReceiptFigure[] | undefined;
  /** True when a wrong figure was written again before this was shown. */
  corrected?: boolean | undefined;
  streamId?: number | undefined;
  /** Set by `resume`: from an earlier visit. */
  kept?: boolean | undefined;
}

/** A message a pack renders itself, such as a result card, named after the stream event that carried it. */
export interface CustomMessageView<D = unknown> {
  type: 'custom';
  name: string;
  data: D;
  streamId?: number | undefined;
}

/** Any message on screen: text, or a custom message a pack renders. */
export type ChatMessageView = TextMessageView | CustomMessageView;

/** The `done` event's payload. */
export interface ChatDoneEvent {
  sessionId: string;
  reply: string;
  /** The figures of a grounded turn's receipt; offsets point into `reply`. */
  figures?: ReceiptFigure[] | undefined;
  /** The receipt's `corrected`. */
  corrected?: boolean | undefined;
  suggestedReplies?: QuickReply[] | undefined;
}

/** Options for `useGroundedChat`. */
export interface UseGroundedChatOptions {
  /** The host's streaming chat endpoint; `/api/chat` when absent. */
  endpoint?: string;
  /**
   * Extra fields sent with every turn, such as the language or a page context. Read when a message
   * is sent, so it may change between turns.
   */
  body?: () => Record<string, unknown>;
  /**
   * Stream events besides `delta`, `done` and `error`, mapped to the data of a custom message. The
   * message sits after this turn's text; a second event of the same name in the turn replaces it.
   * Returning undefined ignores the event.
   */
  customEvents?: Record<string, (data: unknown) => unknown>;
  /** The error text to show for a failed turn; `status` is the HTTP or provider status when known. */
  errorText: (status: number | undefined) => string;
  /** Messages a new or reset conversation starts with, such as a welcome. */
  initialMessages?: () => ChatMessageView[];
  /**
   * The host's fetch, usually the global one. Passed in so the package itself makes no network
   * call, and so tests can stub the endpoint.
   */
  fetch: typeof fetch;
}

/** The chat state and actions `useGroundedChat` returns. */
export interface GroundedChat {
  messages: ChatMessageView[];
  sessionId: string | undefined;
  suggestedReplies: QuickReply[] | undefined;
  /** True from sending until the turn ends. */
  loading: boolean;
  /** True once the current turn's first text has arrived. */
  streaming: boolean;
  /** True while a reply waits for a wrong figure to be written again. */
  correcting: boolean;
  error: string | undefined;
  /** True once the user has sent something in this conversation: the moment to swap starters for suggestions. */
  started: boolean;
  sendMessage(text: string): Promise<void>;
  /** Asks the failed question again, in its place. Does nothing unless the last turn failed. */
  retry(): Promise<void>;
  /** Goes on with a conversation the server kept: later turns carry its id. Ignored once the user has started one. */
  resume(sessionId: string, messages: ChatMessageView[]): void;
  /** Starts over: aborts a turn in flight, forgets the session, and shows the given or initial messages. */
  reset(messages?: ChatMessageView[]): void;
  /** Replaces the transcript only while it is empty, such as a welcome that loaded after mount. */
  seedIfEmpty(messages: ChatMessageView[]): void;
}

/**
 * Chat state and streaming for any UI: sends a turn to the host's endpoint as a stream request, fills
 * the assistant's reply in as guarded deltas arrive, shows custom messages from named events, and
 * removes a failed turn's partial reply, since the server persisted nothing for it. A reset while a
 * turn is in flight aborts it, and a late response for a superseded conversation is dropped.
 */
export function useGroundedChat(options: UseGroundedChatOptions): GroundedChat {
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessageView[]>(() => options.initialMessages?.() ?? []);
  const [suggestedReplies, setSuggestedReplies] = useState<QuickReply[] | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  // A reset bumps the generation and aborts the request in flight; a response for an older
  // generation is ignored, so it can neither append to nor re-attach the session of a conversation
  // the user already left.
  const generationRef = useRef(0);
  const inFlightRef = useRef<AbortController | null>(null);
  const streamCounterRef = useRef(0);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const reset = useCallback((next?: ChatMessageView[]) => {
    generationRef.current += 1;
    inFlightRef.current?.abort();
    inFlightRef.current = null;
    setSessionId(undefined);
    setMessages(next ?? optionsRef.current.initialMessages?.() ?? []);
    setSuggestedReplies(undefined);
    setError(undefined);
    setLoading(false);
    setStreaming(false);
    setCorrecting(false);
  }, []);

  const seedIfEmpty = useCallback((next: ChatMessageView[]) => {
    setMessages((prev) => (prev.length === 0 ? next : prev));
  }, []);

  const isQuestion = (message: ChatMessageView) => message.type === 'text' && message.role === 'user';
  const started = messages.some((message) => isQuestion(message) && !(message as TextMessageView).kept);
  const startedRef = useRef(started);
  startedRef.current = started || loading;

  const resume = useCallback((id: string, kept: ChatMessageView[]) => {
    if (startedRef.current) return;
    setSessionId(id);
    setMessages(kept.map((message) => (message.type === 'text' ? { ...message, kept: true } : message)));
  }, []);

  const retry = async () => {
    const at = messages.map(isQuestion).lastIndexOf(true);
    if (error === undefined || loading || at < 0) return;
    setMessages((prev) => prev.filter((_, index) => index !== at));
    await sendMessage((messages[at] as TextMessageView).content);
  };

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    const current = optionsRef.current;

    const generation = generationRef.current;
    const controller = new AbortController();
    inFlightRef.current = controller;

    setMessages((prev) => [...prev, { type: 'text', role: 'user', content: trimmed }]);
    setSuggestedReplies(undefined);
    setLoading(true);
    setError(undefined);

    const streamId = ++streamCounterRef.current;
    let streamedText = '';
    let streamedFigures: readonly ReceiptFigure[] = [];
    // Every update rebuilds from `streamedText` rather than appending to state, so a state updater
    // that React runs twice still produces the same transcript.
    const showText = (content: string, figures: readonly ReceiptFigure[], corrected = false) =>
      setMessages((prev) => {
        const index = prev.findIndex((m) => m.type === 'text' && m.streamId === streamId);
        const message: TextMessageView = { type: 'text', role: 'assistant', content, streamId, ...(figures.length > 0 ? { figures } : {}), ...(corrected ? { corrected } : {}) };
        if (index === -1) return [...prev, message];
        const next = [...prev];
        next[index] = message;
        return next;
      });
    const dropTurn = () => setMessages((prev) => prev.filter((m) => m.streamId !== streamId));

    try {
      const end = await streamTurn({
        endpoint: current.endpoint,
        body: { sessionId, message: trimmed, ...current.body?.(), stream: true },
        signal: controller.signal,
        fetch: current.fetch,
        onEvent(event, data) {
          // After `done` the next turn may already run: a late card still finds its place, a late status or text has none.
          const late = streamCounterRef.current !== streamId;
          if (generationRef.current !== generation || (late && ['delta', 'done', 'status'].includes(event))) return;
          if (event === 'delta') {
            const delta = data as { text: string; figures?: ReceiptFigure[] };
            streamedText += delta.text;
            if (delta.figures) streamedFigures = [...streamedFigures, ...delta.figures];
            setStreaming(true);
            setCorrecting(false);
            showText(streamedText, streamedFigures);
          } else if (event === 'done') {
            const done = data as ChatDoneEvent;
            setSessionId(done.sessionId);
            showText(done.reply, done.figures ?? (done.reply === streamedText ? streamedFigures : []), done.corrected);
            setSuggestedReplies(done.suggestedReplies);
          } else if (event === 'status' && !current.customEvents?.status) {
            setCorrecting((data as { status?: string } | null)?.status === 'correcting');
          } else {
            const custom = current.customEvents?.[event]?.(data);
            if (custom === undefined) return;
            // The custom message sits right after this turn's reply, which fills in above it.
            setMessages((prev) => {
              const without = prev.filter((m) => !(m.type === 'custom' && m.name === event && m.streamId === streamId));
              const last = without.map((m) => m.streamId === streamId).lastIndexOf(true);
              const textEntry: ChatMessageView[] = last >= 0 ? [] : [{ type: 'text', role: 'assistant', content: streamedText, streamId }];
              const at = last >= 0 ? last + 1 : without.length;
              return [...without.slice(0, at), ...textEntry, { type: 'custom', name: event, data: custom, streamId }, ...without.slice(at)];
            });
          }
        },
      });
      // The conversation was reset, or another one is on screen now: nothing of this turn belongs there.
      if (end.status === 'aborted' || generationRef.current !== generation) return;
      if (end.status === 'failed') {
        dropTurn();
        setError(current.errorText(end.code));
      }
    } catch {
      // The host's own code failed, such as a card's mapper: the chat has to stay usable.
      if (generationRef.current !== generation) return;
      dropTurn();
      setError(current.errorText(undefined));
    } finally {
      if (generationRef.current === generation) {
        setLoading(false);
        setStreaming(false);
        setCorrecting(false);
      }
    }
  };

  return { messages, sessionId, suggestedReplies, loading, streaming, correcting, error, started, sendMessage, retry, resume, reset, seedIfEmpty };
}
