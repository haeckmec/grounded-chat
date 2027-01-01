// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatEventStream } from '../../src/http/index.js';
import { calculate, checkText, InMemoryChatStore, InMemoryFactStore, LlmProviderError, quantities, receiptFigure, runGroundedTurn, type Fact } from '../../src/index.js';
import { ChatWidget, DEFAULT_GROUNDED_TEXT_STRINGS, FRENCH_GROUNDED_TEXT_STRINGS, GroundedText } from '../../src/react/index.js';
import { createDummy } from '../turn/scripted.js';

afterEach(cleanup);

const FACTS: Fact[] = [
  { label: 'Annual price', value: 1676, unit: 'EUR', per: 'year', subject: 'Plan A', source: { label: 'Price list', url: 'https://docs.example/prices' } },
  { label: 'Annual price', value: 2100, unit: 'EUR', per: 'year', subject: 'Plan B', source: { label: 'Price list', url: 'javascript:alert(1)' } },
];
const checked = (text: string) => {
  const result = checkText(text, { facts: FACTS });
  return { text: result.text, figures: result.figures.map(receiptFigure) };
};

describe('GroundedText', () => {
  it('marks each figure and opens the receipt at the one that was pressed', async () => {
    const { container } = render(<GroundedText {...checked('Plan A costs 1676 EUR. Plan B costs 1676 EUR, or 2100 EUR.')} />);
    const toggle = screen.getByRole('button', { name: '3 figures checked, 1 replaced' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.keyDown(screen.getByRole('button', { name: "a figure I can't confirm, Replaced, show what it is based on" }), { key: 'Enter' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const entries = screen.getAllByRole('listitem');
    await waitFor(() => expect(document.activeElement).toBe(entries[1]));
    expect(entries[0]!.textContent).toBe('Matches the source · 1676 EURPlan A, Annual price: 1,676 EUR per yearThe sentence leaves out the period.Source: Price list');
    expect(entries[1]!.textContent).toBe('ReplacedThe source gives this number to something else.');
    expect(container.textContent).toContain("Plan B costs a figure I can't confirm, or 2100 EUR.");
    // A source address is data: only web and site addresses become links.
    expect([...container.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual(['https://docs.example/prices']);
  });

  it('shows a reply without figures as it is', () => {
    const { container } = render(<GroundedText text="Hello there." figures={[]} />);
    expect(container.innerHTML).toBe('Hello there.');
  });

  it('words its summary in English and French', () => {
    const words = (strings: typeof DEFAULT_GROUNDED_TEXT_STRINGS) => strings.summary({ checked: 1, replaced: 0, flagged: 1 });
    expect(words(DEFAULT_GROUNDED_TEXT_STRINGS)).toBe('1 figure checked, 1 to double-check');
    expect(words(FRENCH_GROUNDED_TEXT_STRINGS)).toBe('1 chiffre vérifié, 1 à revérifier');
    expect(FRENCH_GROUNDED_TEXT_STRINGS.fact({ start: 0, end: 1, text: '', verdict: 'grounded', value: 80, unit: 'percent', per: 'month' })).toBe('80 % par mois');
    expect(FRENCH_GROUNDED_TEXT_STRINGS.unstated(['unit', 'subject'])).toBe("La phrase ne précise pas l'unité ni ce qu'il concerne.");
  });
});

describe('a calculated or corrected reply', () => {
  const [a, b] = FACTS as [Fact, Fact];
  const gap = (calculate({ op: 'difference', figures: [{ value: 1676 }, { value: 2100 }] }, { facts: [a, b], reader: quantities(), userMessages: [] }) as { fact: Fact }).fact;
  const { text, figures } = checkText('Plan A is 424 EUR cheaper than Plan B.', { facts: [a, b, gap] });

  it('opens up the sum behind a figure, and says it was rechecked', () => {
    render(<GroundedText text={text} figures={figures.map(receiptFigure)} corrected />);
    expect(screen.getByText(/Rechecked before you saw it/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '1 figure checked' }));
    expect(screen.getByRole('listitem').textContent).toBe('Calculated from the source · 424 EUR2,100 − 1,676 = 424Plan B, Annual price: 2,100 EUR per yearPlan A, Annual price: 1,676 EUR per yearThe sentence leaves out the period.');
  });

  it('speaks French, and falls back to English for strings written before these existed', () => {
    const figure = receiptFigure(figures[0]!);
    expect(FRENCH_GROUNDED_TEXT_STRINGS.calculation!(figure).replace(/\s/gu, ' ')).toBe('2 100 − 1 676 = 424');
    const verdict = { ...DEFAULT_GROUNDED_TEXT_STRINGS.verdict, calculated: undefined };
    const old = { ...DEFAULT_GROUNDED_TEXT_STRINGS, corrected: undefined, calculation: undefined };
    const { container } = render(<GroundedText text={text} figures={[figure]} corrected strings={{ ...old, verdict }} />);
    expect(container.textContent).toContain('Calculated from the source');
    expect(container.textContent).not.toContain('undefined');
  });
});

describe('from model to screen', () => {
  const start = (text: string) => {
    const store = new InMemoryChatStore();
    return vi.fn(async () => {
      const { id } = await store.createSession(null);
      return chatEventStream(async ({ segment, signal }) => {
        const turn = await runGroundedTurn({ llm: createDummy([{ text }]), store, facts: new InMemoryFactStore(), pack: { tools: [], systemPrompt: () => '', facts: FACTS, executeTool: async () => ({ payload: null }) }, sessionId: id, userMessage: 'hi', onSegment: segment, signal });
        return { sessionId: id, reply: turn.reply, figures: turn.receipt?.figures };
      });
    }) as unknown as typeof fetch;
  };

  it('a streamed grounded turn arrives in the widget with its receipt', async () => {
    render(<ChatWidget languages={['en']} fetch={start('Plan A costs 1676 EUR. Plan B costs 1676 EUR.')} />);
    fireEvent.change(screen.getByPlaceholderText('Type a message…'), { target: { value: 'hello' } });
    fireEvent.submit(screen.getByPlaceholderText('Type a message…').closest('form')!);
    await waitFor(() => expect(screen.getByRole('button', { name: '2 figures checked, 1 replaced' })).toBeTruthy());
    expect(screen.getByRole('log').textContent).not.toContain('Plan B costs 1676');
  });
});

describe('a reply that is corrected', () => {
  it('never shows the wrong figure and ends with the line that it was rechecked', async () => {
    const store = new InMemoryChatStore();
    const { id } = await store.createSession(null);
    const seen: string[] = [];
    const fetch = (async () =>
      chatEventStream(async ({ segment, status, signal }) => {
        const llm = createDummy([{ text: 'Plan B costs 1676 EUR.' }, { text: 'Plan B costs 2100 EUR.' }]);
        const pack = { tools: [], systemPrompt: () => '', facts: FACTS, correct: true, executeTool: async () => ({ payload: null }) };
        const turn = await runGroundedTurn({ llm, store, facts: new InMemoryFactStore(), pack, sessionId: id, userMessage: 'hi', signal, onSegment: (piece) => (seen.push(piece.text), segment(piece)), onStatus: (now) => (seen.push(now), status(now)) });
        return { sessionId: id, reply: turn.reply, figures: turn.receipt?.figures, corrected: turn.receipt?.corrected };
      })) as unknown as typeof globalThis.fetch;
    render(<ChatWidget languages={['en']} fetch={fetch} />);
    fireEvent.change(screen.getByPlaceholderText('Type a message…'), { target: { value: 'hello' } });
    fireEvent.submit(screen.getByPlaceholderText('Type a message…').closest('form')!);
    await waitFor(() => expect(screen.getByText(/Rechecked before you saw it/)).toBeTruthy());
    expect(seen).toEqual(['correcting', 'answering', 'Plan B costs 2100 EUR.']);
  });

  it('says what the wait is for, outside the log, once it is long enough to notice', async () => {
    let finish = () => {};
    const fetch = (async () =>
      chatEventStream(async ({ status }) => {
        status('correcting');
        await new Promise<void>((resolve) => (finish = resolve));
        return { sessionId: 's', reply: 'Done.' };
      })) as unknown as typeof globalThis.fetch;
    render(<ChatWidget languages={['en']} fetch={fetch} />);
    fireEvent.change(screen.getByPlaceholderText('Type a message…'), { target: { value: 'hello' } });
    fireEvent.submit(screen.getByPlaceholderText('Type a message…').closest('form')!);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Checking a figure…'));
    expect(screen.getByRole('log').contains(screen.getByRole('status'))).toBe(false);
    finish();
    await waitFor(() => expect(screen.getByText('Done.')).toBeTruthy());
    await waitFor(() => expect(screen.queryByText('Checking a figure…')).toBeNull());
  });
});

describe('chatEventStream', () => {
  it('sends a failure without its message, and tells the host', async () => {
    const onError = vi.fn();
    const error = new LlmProviderError('key=secret', 503);
    const response = chatEventStream(async ({ event }) => {
      event('card', { a: 1 });
      throw error;
    }, { onError, headers: { 'x-test': '1' } });
    expect(await response.text()).toBe('event: card\ndata: {"a":1}\n\nevent: error\ndata: {"status":503}\n\n');
    expect(response.headers.get('x-test')).toBe('1');
    expect(onError).toHaveBeenCalledWith(error);
  });

  it('aborts the turn when the reader leaves', async () => {
    let signal: AbortSignal | undefined;
    const response = chatEventStream(async (sink) => {
      signal = sink.signal;
      await new Promise((resolve) => sink.signal.addEventListener('abort', resolve));
      sink.event('late', 1);
      return {};
    });
    await response.body!.cancel();
    expect(signal?.aborted).toBe(true);
  });
});
