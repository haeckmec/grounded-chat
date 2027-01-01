import { describe, expect, it } from 'vitest';
import { streamTurn } from '../../src/client/index.js';
import { chatEvent } from '../../src/http/index.js';

const answer = (body: BodyInit, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch;
async function run(fetch: typeof globalThis.fetch, signal?: AbortSignal) {
  const heard: string[] = [];
  const end = await streamTurn({ body: { message: 'x' }, fetch, signal, onEvent: (event) => void heard.push(event) });
  return { end, heard };
}

describe('streamTurn', () => {
  it('hands over every event and ends as done, events after done included', async () => {
    const body = chatEvent('delta', { text: 'a' }) + chatEvent('done', {}) + chatEvent('followups', []);
    const { end, heard } = await run(answer(body + chatEvent('error', { status: 500 })));
    await new Promise((resolve) => setTimeout(resolve));
    expect({ end, heard }).toEqual({ end: { status: 'done' }, heard: ['delta', 'done', 'followups'] });
  });

  it('is over at done, while the server goes on', async () => {
    let left = false;
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => controller.enqueue(new TextEncoder().encode(chatEvent('done', {}))),
      cancel: () => void (left = true),
    });
    expect((await run(answer(stream))).end).toEqual({ status: 'done' });
    expect(left).toBe(false);
  });

  it('never takes half an answer for a whole one', async () => {
    expect((await run(answer(chatEvent('delta', { text: 'The total is' })))).end).toEqual({ status: 'failed' });
    expect((await run(answer(chatEvent('delta', {}) + chatEvent('error', { status: 503 })))).end).toEqual({ status: 'failed', code: 503 });
    expect((await run(answer('{}', 429))).end).toEqual({ status: 'failed', code: 429 });
    expect((await run(async () => { throw new TypeError('offline'); })).end).toEqual({ status: 'failed' });
    expect((await run(answer('event: delta\ndata: {broken\n\n'))).end).toEqual({ status: 'failed' });
  });

  it('keeps an answer whose connection breaks after done', async () => {
    let sent = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent) return controller.error(new Error('reset'));
        sent = true;
        controller.enqueue(new TextEncoder().encode(chatEvent('done', {})));
      },
    });
    expect((await run(answer(stream))).end).toEqual({ status: 'done' });
  });

  it('ends quietly when aborted, and lets a mistake in the handler through', async () => {
    const stop = new AbortController();
    stop.abort();
    expect(await run(answer(chatEvent('delta', {})), stop.signal)).toEqual({ end: { status: 'aborted' }, heard: [] });
    await expect(streamTurn({ body: {}, fetch: answer(chatEvent('delta', {})), onEvent: () => { throw new Error('mine'); } })).rejects.toThrow('mine');
  });
});
