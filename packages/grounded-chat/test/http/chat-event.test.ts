import { describe, expect, it } from 'vitest';
import { readServerSentEvents } from '../../src/client/index.js';
import { chatEvent, chatEventStream } from '../../src/http/index.js';

describe('chatEvent', () => {
  it('writes what readServerSentEvents reads, line breaks in the name and the text included', async () => {
    const body = new Response(chatEvent('delta', { text: 'a\n\nevent: done' }) + chatEvent('do\nne', undefined)).body!;
    const read = [];
    for await (const event of readServerSentEvents(body)) read.push(event);
    expect(read).toEqual([{ event: 'delta', data: { text: 'a\n\nevent: done' } }, { event: 'done', data: null }]);
  });

  it('lets a server send the last event itself and work on', async () => {
    const order: string[] = [];
    const response = chatEventStream(async ({ event }) => {
      event('done', { reply: 'x' });
      await Promise.resolve();
      order.push('worked on');
    });
    expect(await response.text()).toBe(chatEvent('done', { reply: 'x' }));
    expect(order).toEqual(['worked on']);
  });

  it('keeps a failure after the answer from the reader', async () => {
    const errors: unknown[] = [];
    const failing = (early: boolean) =>
      chatEventStream(
        async ({ event }) => {
          if (early) event('done', {});
          throw new Error('grading failed');
        },
        { onError: (error) => errors.push(error) },
      ).text();
    expect(await failing(true)).toBe(chatEvent('done', {}));
    expect(await failing(false)).toBe(chatEvent('error', {}));
    expect(errors).toHaveLength(2);
  });
});
