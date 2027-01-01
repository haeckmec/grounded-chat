// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { chatEvent } from '../../src/http/index.js';
import { useGroundedChat } from '../../src/react/index.js';

/** An endpoint that answers, or fails with a status, in the given order. */
function endpoint(...turns: Array<string | number>) {
  const sent: Array<Record<string, unknown>> = [];
  const fetch = (async (_url: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    const turn = turns.shift();
    return typeof turn === 'number' ? new Response('{}', { status: turn }) : new Response(chatEvent('done', { sessionId: 's1', reply: turn }));
  }) as typeof globalThis.fetch;
  return { sent, chat: renderHook(() => useGroundedChat({ fetch, errorText: (status) => `failed ${status}` })).result };
}
const texts = (chat: ReturnType<typeof useGroundedChat>) => chat.messages.map((message) => (message.type === 'text' ? message.content : message.name));

describe('useGroundedChat', () => {
  it('asks a failed question again in its place', async () => {
    const { chat, sent } = endpoint('Hello.', 503, 'Better.');
    await act(() => chat.current.sendMessage('one'));
    await act(() => chat.current.retry());
    expect(sent).toHaveLength(1);
    await act(() => chat.current.sendMessage('two'));
    expect(chat.current.error).toBe('failed 503');
    await act(() => chat.current.retry());
    expect(texts(chat.current)).toEqual(['one', 'Hello.', 'two', 'Better.']);
    expect(chat.current.error).toBeUndefined();
    expect(sent[2]).toMatchObject({ sessionId: 's1', message: 'two' });
  });

  it('stays usable when the host\'s own code fails', async () => {
    let broken = true;
    const fetch = (async () => new Response(chatEvent('card', {}) + chatEvent('done', { sessionId: 's', reply: 'Fine.' }))) as unknown as typeof globalThis.fetch;
    const card = () => {
      if (broken) throw new Error('mapper');
      return undefined;
    };
    const { result: chat } = renderHook(() => useGroundedChat({ fetch, errorText: () => 'failed', customEvents: { card } }));
    await act(() => chat.current.sendMessage('one'));
    expect(chat.current).toMatchObject({ error: 'failed', loading: false });
    broken = false;
    await act(() => chat.current.retry());
    expect(texts(chat.current)).toEqual(['one', 'Fine.']);
  });

  it('goes on with a kept conversation, and only before the user has started one', async () => {
    const { chat, sent } = endpoint('Again.');
    act(() => chat.current.resume('old', [{ type: 'text', role: 'user', content: 'earlier' }]));
    expect(chat.current.started).toBe(false);
    await act(() => chat.current.sendMessage('now'));
    expect(sent[0]).toMatchObject({ sessionId: 'old' });
    expect(chat.current.started).toBe(true);
    act(() => chat.current.resume('late', []));
    expect(texts(chat.current)).toEqual(['earlier', 'now', 'Again.']);
  });
});
