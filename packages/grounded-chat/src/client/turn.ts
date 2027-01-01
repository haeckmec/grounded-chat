import { readServerSentEvents } from './sse.js';

/** One turn to send: where to, what, and who hears its events. */
export interface StreamTurnOptions {
  /** The host's streaming chat endpoint; `/api/chat` when absent. */
  endpoint?: string | undefined;
  /** Sent as JSON, such as `{ sessionId, message }`. */
  body: Record<string, unknown>;
  /** Every event in order, `done` included. An `error` event is the turn's end instead. */
  onEvent: (event: string, data: unknown) => void;
  /** Aborting it ends the turn as `aborted`. No event arrives after that. */
  signal?: AbortSignal | undefined;
  /** The host's fetch, usually the global one; the package makes no network call of its own. */
  fetch: typeof fetch;
}

/** How a turn ended. `code` is the HTTP or provider status when one is known. */
export type StreamTurnEnd = { status: 'done' } | { status: 'failed'; code?: number | undefined } | { status: 'aborted' };

/**
 * Sends one turn and reads its stream, for a UI that keeps its own state; `useGroundedChat` runs on it.
 * It resolves as soon as `done` arrives; an event the server sends after that still reaches `onEvent`.
 * It never throws for the network: a refused request, a lost connection and a stream that stops before
 * `done` all end as `failed`, so half an answer is never taken for a whole one.
 */
export async function streamTurn(options: StreamTurnOptions): Promise<StreamTurnEnd> {
  const { endpoint = '/api/chat', body, onEvent, signal, fetch: doFetch } = options;
  const aborted = () => signal?.aborted === true;
  const events = async (): Promise<StreamTurnEnd | { status: 'open'; stream: ReadableStream<Uint8Array> }> => {
    try {
      const response = await doFetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), ...(signal ? { signal } : {}) });
      return response.ok && response.body ? { status: 'open', stream: response.body } : { status: 'failed', code: response.status };
    } catch {
      return { status: 'failed' };
    }
  };
  const opened = await events();
  if (aborted()) return { status: 'aborted' };
  if (opened.status !== 'open') return opened;

  const reader = readServerSentEvents(opened.stream);
  /** Hands over events until `done`, an error or the stream's end; called again, it goes on from there. */
  const read = async (answered: boolean): Promise<StreamTurnEnd> => {
    for (;;) {
      let next: Awaited<ReturnType<typeof reader.next>>;
      try {
        next = await reader.next();
      } catch {
        return aborted() ? { status: 'aborted' } : { status: 'failed' };
      }
      if (aborted()) return { status: 'aborted' };
      if (next.done) return { status: 'failed' };
      const { event, data } = next.value;
      if (event === 'error') {
        if (answered) continue;
        return { status: 'failed', code: (data as { status?: number } | null)?.status };
      }
      // Outside the try: a mistake in the UI's own handler is not a failed turn.
      try {
        onEvent(event, data);
      } catch (error) {
        void reader.return(undefined);
        throw error;
      }
      if (event === 'done' && !answered) return { status: 'done' };
    }
  };
  const end = await read(false);
  // The server may still be at work, such as grading the reply: leaving now would end that too.
  if (end.status === 'done') read(true).catch(() => undefined);
  return end;
}
