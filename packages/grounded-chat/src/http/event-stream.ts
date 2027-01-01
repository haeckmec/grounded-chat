import { receiptFigure } from '../grounding/receipt.js';
import type { GateSegment } from '../grounding/gate.js';
import { LlmProviderError } from '../llm/port.js';

/** What a turn writes its stream through. */
export interface ChatEventSink {
  /** Sends a checked piece with its figures; pass it as `onSegment`. */
  segment(segment: GateSegment): void;
  /** Tells the reader what the wait is for; pass it as `onStatus`. */
  status(status: 'correcting' | 'answering'): void;
  /** Sends any other event, such as a card the chat renders itself. */
  event(name: string, data: unknown): void;
  /** Aborted when the reader leaves; pass it on as the turn's `signal`. */
  signal: AbortSignal;
}

/** Options for `chatEventStream`. */
export interface ChatEventStreamOptions {
  headers?: Record<string, string> | undefined;
  /** For the host's logs. The reader only gets a status: an error text can hold keys or addresses. */
  onError?: ((error: unknown) => void) | undefined;
}

/**
 * The server-sent event response `useGroundedChat` reads. `run` performs the turn and returns the
 * payload of the last event: session id, reply, and the receipt's figures. The reader leaving aborts
 * the turn, and a failure becomes an error event without its message.
 */
export function chatEventStream(run: (sink: ChatEventSink) => Promise<Record<string, unknown>>, options: ChatEventStreamOptions = {}): Response {
  const leave = new AbortController();
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const event = (name: string, data: unknown) => {
        if (!leave.signal.aborted) controller.enqueue(encoder.encode(`event: ${name.replace(/[\r\n]/g, '')}\ndata: ${JSON.stringify(data ?? null)}\n\n`));
      };
      try {
        const done = await run({
          signal: leave.signal,
          event,
          status: (status) => event('status', { status }),
          segment: ({ text, figures }) => event('delta', { text, ...(figures.length > 0 ? { figures: figures.map(receiptFigure) } : {}) }),
        });
        event('done', done);
      } catch (error) {
        if (!leave.signal.aborted) {
          options.onError?.(error);
          event('error', error instanceof LlmProviderError ? { status: error.status } : {});
        }
      }
      if (!leave.signal.aborted) controller.close();
    },
    cancel() {
      leave.abort(new Error('The reader left.'));
    },
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store, no-transform', ...options.headers } });
}
