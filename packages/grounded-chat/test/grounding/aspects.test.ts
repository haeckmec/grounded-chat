import { describe, expect, it } from 'vitest';
import { checkText, type Fact } from '../../src/index.js';

const amount = (subject: string, aspect: Fact['aspect'], value: number, unit = 'ml'): Fact => ({ label: 'Amount', subject, aspect, value, unit });
const SYRUP = ['syrup', 'sirop', 'Sirup', 'シロップ'];
const FACTS = [amount('House punch', SYRUP, 20), amount('House punch', ['tea', 'thé', 'Tee', '茶'], 60), amount('Garden cooler', SYRUP, 60), amount('Garden cooler', 'mint tea', 22)];
const first = (text: string, facts = FACTS) => checkText(text, { facts }).figures[0];

describe('aspects', () => {
  it('knows a name with a Japanese particle against it', () => {
    expect(first('House punchの茶は60mlです。')).toMatchObject({ verdict: 'grounded' });
    expect(checkText('House punchの茶は60mlです。', { facts: FACTS }).figures[0]!.unstated).toBeUndefined();
  });

  it.each(['House punch takes 20 ml syrup.', 'House punch takes 2 cl of syrup.', 'House punch: 60 ml tea, 20 ml syrup.', 'House punch\n- syrup: 20 ml\n- tea: 60 ml', 'House punch has 20 ml de sirop.', 'House punchは、シロップ20mlです。', 'The Garden cooler takes 22 ml mint tea.', 'House punch takes 60 ml.'])(
    'lets the right one through: %s',
    (text) => {
      expect(checkText(text, { facts: FACTS }).blocked).toEqual([]);
    },
  );

  it.each(['House punch takes 60 ml syrup.', 'House punch: syrup 60 ml.', 'House punch takes 60 ml de sirop.', 'House punchは、シロップ60mlです。', 'House punch, syrup (60 ml).', 'The Garden cooler takes 60 ml of mint tea.', 'The syrup is 22 ml.'])('stops a figure of the same subject under another name: %s', (text) => {
    expect(checkText(text, { facts: FACTS }).blocked).toHaveLength(1);
  });

  it('names the reason', () => {
    expect(first('The syrup is 22 ml.')).toMatchObject({ verdict: 'replaced', reason: 'aspect' });
    expect(first('House punch takes 60 ml syrup.')).toMatchObject({ verdict: 'replaced', reason: 'subject' });
  });

  it('works for the parts of a price', () => {
    const facts: Fact[] = [
      { label: 'Price', subject: 'Plan A', aspect: ['price', 'total'], value: 1676, unit: 'EUR', per: 'year' },
      { label: 'Deductible', subject: 'Plan A', aspect: ['deductible', 'franchise'], value: 500, unit: 'EUR', per: 'year' },
    ];
    expect(first('With Plan A the deductible is 500 EUR.', facts)?.verdict).toBe('grounded');
    expect(first('With Plan A the deductible is 1676 EUR.', facts)).toMatchObject({ verdict: 'replaced', reason: 'aspect' });
  });

  it('leaves alone what it can not compare: another kind of unit, a name inside a name, an ambiguous list', () => {
    expect(first('The syrup is 45 percent sugar.', [...FACTS, { label: 'Sugar', value: 45, unit: 'percent' }])?.verdict).toBe('grounded');
    expect(first('Syrup special: 40 ml.', [...FACTS, { label: 'Size', value: 40, unit: 'ml', subject: 'Syrup special' }])?.verdict).toBe('grounded');
    expect(first('A serving has 40 ml syrup.', [...FACTS, { label: 'Serving', value: 40, unit: 'ml' }])).toMatchObject({ verdict: 'flagged', reason: 'aspect' });
  });

  it('finds the name across the subject, in a list under its heading, and after it', () => {
    for (const text of ['The syrup for the House punch is 60 ml.', '**House punch**\n- syrup: 60 ml', 'Add 60 ml of syrup to the House punch.']) expect(checkText(text, { facts: FACTS }).blocked, text).toHaveLength(1);
    expect(checkText('Unlike the House punch, it takes 60 ml of syrup.', { facts: FACTS }).blocked).toEqual([]);
    expect(first('The co-payment is 6 ml.', [amount('X', 'co payment', 5), amount('X', 'fee', 6)])).toMatchObject({ verdict: 'replaced', reason: 'aspect' });
  });

  it('stays fast with many names', () => {
    const many = Array.from({ length: 2000 }, (_, index) => amount(`Item ${index}`, `part ${index}`, index + 1));
    const start = performance.now();
    expect(first('Item 7 takes 8 ml part 7.', many)?.verdict).toBe('grounded');
    expect(performance.now() - start).toBeLessThan(1500);
  });

  it('takes odd names as they come', () => {
    const facts = [amount('X', '', 5), amount('X', ['a(b', '.*'], 6), amount('X', 'n'.repeat(100), 7)];
    expect(first('That is 5 ml anything.', facts)?.verdict).toBe('grounded');
    expect(first('a(b: 6 ml.', facts)?.verdict).toBe('grounded');
  });
});

describe('a part of a larger amount', () => {
  const share = (subject: string, value: number): Fact => ({ label: 'Healthcare share', subject, aspect: ['healthcare', 'soins'], value, unit: 'EUR', per: 'year', part: true });
  const facts: Fact[] = [{ label: 'Premium', subject: 'Plan A', value: 1888, unit: 'EUR', per: 'year' }, share('Plan A', 1600), { label: 'Premium', subject: 'Plan B', value: 1600, unit: 'EUR', per: 'year' }];
  const read = (text: string) => checkText(text, { facts }).figures[0]!;

  it('may not stand for the whole', () => {
    for (const text of ['Plan A costs 1600 EUR a year.', 'You pay 1600 EUR a year for Plan A.', 'La formule « Plan A » coûte 1600 EUR par an.']) expect(read(text).verdict, text).toBe('replaced');
    expect(checkText('You pay 1600 EUR a year.', { facts: [facts[0]!, facts[1]!] }).figures[0]).toMatchObject({ verdict: 'replaced', reason: 'aspect' });
  });

  it('may be said by its name, and leaves an equal whole alone', () => {
    for (const text of ['The healthcare share of Plan A is 1600 EUR a year.', 'Plan A: 1600 EUR a year go to healthcare.', 'Plan A : 1600 EUR par an pour les soins.', 'Plan B costs 1600 EUR a year.']) expect(read(text).verdict, text).toBe('grounded');
  });

  it('is not named by a subject that only sounds like it', () => {
    const basic: Fact[] = [{ label: 'Price', subject: 'Plan Base', value: 1888, unit: 'EUR' }, { label: 'Base price', subject: 'Plan Base', aspect: ['base price', 'base'], value: 1600, unit: 'EUR', part: true }];
    expect(checkText('Plan Base costs 1,600 EUR.', { facts: basic }).figures[0]!.verdict).toBe('replaced');
    expect(checkText('The base price of Plan Base is 1,600 EUR.', { facts: basic }).figures[0]!.verdict).toBe('grounded');
  });

  it('keeps that rule for what is calculated from parts', () => {
    const derived: Fact = { label: 'Difference', value: 300, unit: 'EUR', per: 'year', derived: { op: 'difference', from: [share('Plan A', 1600), share('Plan B', 1300)] } };
    const all = [...facts, share('Plan B', 1300), derived];
    const verdict = (text: string) => checkText(text, { facts: all }).figures[0]!.verdict;
    expect(verdict('Plan A is 300 EUR more expensive a year than Plan B.')).toBe('replaced');
    expect(verdict('Plan A costs 300 EUR more a year for healthcare than Plan B.')).toBe('calculated');
  });
});
