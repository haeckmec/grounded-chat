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
