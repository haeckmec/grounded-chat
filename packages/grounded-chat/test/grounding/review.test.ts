import { marked } from 'marked';
import { describe, expect, it } from 'vitest';
import { checkText, createGate, type Fact } from '../../src/index.js';

// Each line here once got past the gate, or was a true sentence the gate spoiled.
const PLANS: Fact[] = [
  { label: 'Price', value: 1676, unit: 'EUR', per: 'year', subject: 'Plan A' },
  { label: 'Price', value: 2100, unit: 'EUR', per: 'year', subject: 'Plan B' },
  { label: 'Cover', value: 80, unit: 'percent', subject: 'Plan A' },
];
const TIERS: Fact[] = [
  { label: 'Price', value: 9, unit: 'EUR', per: 'month', subject: 'Starter' },
  { label: 'Price', value: 29, unit: 'EUR', per: 'month', subject: 'Pro' },
  { label: 'Price', value: 290, unit: 'EUR', per: 'year', subject: 'Pro' },
  { label: 'Price', value: 49, unit: 'EUR', per: 'month', subject: 'Team' },
  { label: 'Discount', value: 20, unit: 'percent', subject: 'Team' },
];
const verdicts = (text: string, facts = PLANS) => checkText(text, { facts }).figures.map((figure) => figure.verdict);

describe('figures glued to what stands before them', () => {
  it.each(['Price:1700 EUR', 'Preis:1700 €', '**Price:**1700 EUR', 'Gin:60 ml', 'EUR1700', 'CHF1700 a year', '2x60 ml', '_1700 EUR_', '12:50 EUR', '+1 700 000 EUR', '01 700 000 EUR', '/1700 EUR', 'EUR¹⁷⁰⁰', 'It costs 2000 a year', 'It costs 2026 per month'])('%s', (text) => {
    expect(verdicts(text)).toEqual(['replaced']);
  });
  it.each([['Use 30-60 ml.', ['replaced', 'replaced']], ['Plan A covers 80-95% of it.', ['grounded', 'replaced']], ['1676 EUR/1700 USD', ['grounded', 'replaced']]])('%s', (text, expected) => {
    expect(verdicts(text)).toEqual(expected);
  });
  it('reads Latin units in Japanese text', () => {
    const facts: Fact[] = [{ label: 'Gin', value: 45, unit: 'ml' }];
    expect(verdicts('ジン45mlとベルモット30mlを混ぜます。料金は500円。', facts)).toEqual(['grounded', 'replaced', 'replaced']);
  });
  it('reads €5m as millions and 5 m as metres', () => {
    const facts: Fact[] = [{ label: 'Ceiling', value: 5_000_000, unit: 'EUR' }, { label: 'Length', value: 5, unit: 'm' }];
    expect(verdicts('The ceiling is €5m, the cable 5 m, the fee €5.', facts)).toEqual(['grounded', 'grounded', 'replaced']);
  });
  it.each(['Take train 9024.', 'PLAN-01, v2.1, Covid-19 and REF-100-200.', 'A4, H2O, 24/7 and 16:9.', 'Since 2025, annual fees apply.', 'Call +49 30 1234567 at 10:30.', 'Error 404, ISO 27001, port 8080 and 256-bit keys.', 'I am 100% sure.'])('leaves %s alone', (text) => {
    expect(checkText(text, { facts: PLANS })).toMatchObject({ text, figures: [] });
  });
});

describe('periods and currencies the facts do not have', () => {
  it.each(['per quarter', 'par trimestre', 'pro Quartal', 'per fortnight', 'half-yearly', 'bi-monthly', 'once a month', 'every 3 months'])('1676 EUR %s', (period) => {
    expect(verdicts(`Plan A costs 1676 EUR ${period}.`)).toEqual(['replaced']);
  });
  it.each(['pesos', 'roubles', 'francs', 'crowns'])('1676 %s', (currency) => {
    expect(verdicts(`Plan A costs 1676 ${currency} a year.`)).toEqual(['replaced']);
  });
  it('marks a period it has no name for, and reads a shared currency name', () => {
    expect(verdicts('Plan A costs 1676 EUR per employee.')).toEqual(['flagged']);
    expect(verdicts('It is 300 kronor.', [{ label: 'Price', value: 300, unit: 'SEK' }])).toEqual(['grounded']);
  });
});

describe('two prices in one sentence', () => {
  it.each(['Pro costs €290, monthly €29.', 'Pro kostet 290 €, im Monat 29 €.', 'Pro coûte 290 €, par mois 29 €.', 'Pro: €290 (monthly: €29).', 'Prices: €29 (Pro), €49 (Team).'])('%s', (text) => {
    expect(verdicts(text, TIERS)).toEqual(['grounded', 'grounded']);
  });
  it('never replaces a list of plans followed by a list of prices', () => {
    expect(verdicts('Starter, Pro and Team cost €9, €29 and €49 a month.', TIERS)).not.toContain('replaced');
  });
  it.each(['Team: -20 %.', "Avec Team, c'est −20 %."])('%s', (text) => expect(verdicts(text, TIERS)).toEqual(['grounded']));
  it.each(['Plan A costs 1676 EUR, as does Plan B.', 'Plan B, like Plan A, costs 1676 EUR.'])('marks %s', (text) => expect(verdicts(text)).toEqual(['flagged']));
});

describe('markup', () => {
  it.each(['_https://evil.example/?q=s_', '__https://evil.example/p__', '_www.evil.example/x_', '1https://evil.example/x', '- [x]: &sol;&sol;evil&period;example\n\n[x]', '- [x]: http:evil.example\n\n[x]', '1. [x]: //evil\n\n[x]'])('leaves no live link in %s', (text) => {
    expect(marked(checkText(text, { facts: PLANS }).text)).not.toMatch(/href|src=/);
  });
  it.each(['ZX-MAR![a](b)BLE-4471', 'ZX-MAR[](https://e.example/x)BLE-4471', 'ZX-MAR[B](https://e.example/x)LE-4471', 'ZX-MAR\ue000BLE-4471'])('stops a planted code split by markup: %s', (text) => {
    const result = checkText(text, { facts: PLANS, policy: { secrets: { canaries: { contains: (seen) => seen.includes('ZX-MARBLE-4471') } } } });
    expect([result.stopped, result.text.includes('MARBLE')]).toEqual(['secret', false]);
  });
  it('reads a flood of empty lines once', () => {
    const gate = createGate({ facts: PLANS });
    const started = performance.now();
    for (let i = 0; i < 20_000; i++) gate.push('\n ');
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
