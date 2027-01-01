import { describe, expect, it } from 'vitest';
import { calculate, checkText, formula, quantities, receiptFigure, type CalculateOptions, type CalculationRequest, type Fact } from '../../src/index.js';

const price = (subject: string, value: number, more: Partial<Fact> = {}): Fact => ({ label: 'Annual price', value, unit: 'EUR', per: 'year', subject, ...more });
const A = price('Plan A', 1676);
const B = price('Plan B', 2100);
const C = price('Plan C', 2600);
const TICKET: Fact = { label: 'Ticket', value: 50, unit: 'EUR', per: 'person', subject: 'Evening tour' };
const SEAT: Fact = { label: 'Seat', value: 9, unit: 'EUR', per: 'month', subject: 'Team' };
const BILL: Fact = { label: 'Bill', value: 100, unit: 'EUR' };
const ALL = [A, B, C, TICKET, SEAT, BILL];

const run = (request: CalculationRequest, more: Partial<CalculateOptions> = {}) => calculate(request, { facts: ALL, reader: quantities(), userMessages: ['We are 3 people'], ...more });
function result(request: CalculationRequest, more: Partial<CalculateOptions> = {}): Fact {
  const outcome = run(request, more);
  if ('error' in outcome) throw new Error(outcome.error);
  return outcome.fact;
}
const error = (request: CalculationRequest, more: Partial<CalculateOptions> = {}) => (run(request, more) as { error: string }).error;

describe('calculate', () => {
  it('works out the four kinds and remembers the parts', () => {
    const difference = result({ op: 'difference', figures: [{ value: 1676, of: 'plan a' }, { value: 2100 }] });
    expect(difference).toMatchObject({ value: 424, unit: 'EUR', per: 'year', label: 'Annual price', derived: { op: 'difference', from: [B, A] } });
    expect(difference.subject).toBeUndefined();
    expect(formula(difference.derived!, difference.value)).toBe('2100 − 1676 = 424');
    expect(result({ op: 'sum', figures: [{ value: 1676 }, { value: 2100 }] }).value).toBe(3776);
    expect(result({ op: 'times', figures: [{ value: 50 }], count: 3 })).toMatchObject({ value: 150, derived: { count: 3 } });
    expect(result({ op: 'times', figures: [{ value: 50 }], count: 3 }).per).toBeUndefined();
    expect(result({ op: 'times', figures: [{ value: 9 }], count: 3 })).toMatchObject({ value: 27, per: 'month' });
    const split = result({ op: 'divide', figures: [{ value: 100 }], count: 3 });
    expect(split.value).toBe(33.33);
    expect(formula(split.derived!, split.value)).toBe('100 ÷ 3 = 33.33');
    expect(result({ op: 'sum', figures: [{ value: 0.1 }, { value: 0.2 }] }, { facts: [{ label: 'Fee', value: 0.1 }, { label: 'Fee', value: 0.2 }] }).value).toBe(0.3);
  });

  it('refuses figures nobody stated, mixtures, and counts nobody gave', () => {
    expect(error({ op: 'difference', figures: [{ value: 1700 }, { value: 2100 }] })).toMatch(/No source states 1700/);
    expect(error({ op: 'difference', figures: [{ value: 1676, of: 'Plan B' }, { value: 2100 }] })).toMatch(/No source states 1676 of Plan B/);
    expect(error({ op: 'difference', figures: [{ value: 1676 }, { value: 9 }] })).toMatch(/periods/);
    expect(error({ op: 'sum', figures: [{ value: 100 }, { value: 45 }] }, { facts: [BILL, { label: 'Bill', value: 45, unit: 'USD' }] })).toMatch(/units/);
    expect(error({ op: 'sum', figures: [{ value: 1676 }, { value: 1676 }] })).toMatch(/twice/);
    expect(error({ op: 'times', figures: [{ value: 9 }], count: 12 })).toMatch(/Neither the user nor a source/);
    expect(error({ op: 'times', figures: [{ value: 9 }], count: 12 }, { userMessages: ['What is it for 12 months?'] })).toMatch(/Neither the user/);
    expect(error({ op: 'times', figures: [{ value: 50 }], count: 3 }, { userMessages: ['We come on 3 March'] })).toMatch(/Neither the user/);
    expect(result({ op: 'divide', figures: [{ value: 0.02 }], count: 5 }, { facts: [{ label: 'Salt', value: 0.02, unit: 'kg' }], userMessages: ['We are 5'] }).value).toBe(0.004);
    expect(error({ op: 'divide', figures: [{ value: 0.02 }], count: 5 }, { facts: [{ label: 'Fee', value: 0.02, unit: 'EUR' }], userMessages: ['We are 5'] })).toMatch(/too small/);
    expect(error({ op: 'divide', figures: [{ value: 50 }], count: 3 })).toMatch(/already per person/);
    expect(error({ op: 'times', figures: [{ value: 50 }], count: 1.5 })).toMatch(/whole count/);
    expect(error({ op: 'difference', figures: [{ value: 1676 }] })).toMatch(/exactly 2/);
    expect(error({ op: 'difference', figures: [{ value: 1676 }, { value: 1676, of: 'Plan X' }] }, { facts: [A, price('Plan X', 1676)] })).toMatch(/several|twice/);
  });

  it('asks which figure is meant when several fit, and takes an aspect to tell', () => {
    const facts = [price('Plan A', 50, { aspect: 'deductible', label: 'Deductible' }), price('Plan A', 50, { aspect: 'co-payment', label: 'Co-payment' }), price('Plan B', 80, { aspect: 'deductible', label: 'Deductible' })];
    expect(error({ op: 'difference', figures: [{ value: 50, of: 'Plan A' }, { value: 80 }] }, { facts })).toMatch(/Plan A, deductible; Plan A, co-payment/);
    expect(result({ op: 'difference', figures: [{ value: 50, what: 'deductible' }, { value: 80 }] }, { facts }).value).toBe(30);
    expect(error({ op: 'sum', figures: [{ value: 50, what: 'co-payment' }, { value: 80 }] }, { facts })).toMatch(/different kinds/);
    expect(result({ op: 'sum', figures: [{ value: 50, what: 'co-payment' }, { value: 80 }] }, { facts, allow: (calculation) => calculation.op === 'sum' || 'Only totals.' }).value).toBe(130);
  });

  it('never calculates with a result, and a difference of percentages is in points', () => {
    const gap = result({ op: 'difference', figures: [{ value: 1676 }, { value: 2100 }] });
    expect(error({ op: 'times', figures: [{ value: 424 }], count: 3 }, { facts: [...ALL, gap] })).toMatch(/424 is already a result/);
    const cover = (value: number): Fact => ({ label: 'Cover', value, unit: 'percent' });
    expect(result({ op: 'difference', figures: [{ value: 80 }, { value: 90 }] }, { facts: [cover(80), cover(90)] })).toMatchObject({ value: 10, unit: 'percentage point' });
    expect(error({ op: 'sum', figures: [{ value: 80 }, { value: 90 }] }, { facts: [cover(80), cover(90)] })).toMatch(/Percentages/);
  });
});

describe('a calculated figure in a reply', () => {
  const gap = result({ op: 'difference', figures: [{ value: 1676 }, { value: 2100 }] });
  const sum = result({ op: 'sum', figures: [{ value: 1676 }, { value: 2100 }] });
  const three = result({ op: 'times', figures: [{ value: 50 }], count: 3 });
  const split = result({ op: 'divide', figures: [{ value: 100 }], count: 3 });
  const verdict = (text: string, ...derived: Fact[]) => checkText(text, { facts: [...ALL, ...derived] }).figures.at(-1)!;

  it.each([
    'Plan A is 424 EUR cheaper than Plan B.',
    'Plan A is 424 EUR a year cheaper than Plan B.',
    'Plan B costs 424 EUR more than Plan A.',
    'With Plan A you save 424 EUR a year.',
    'You save 424 EUR with Plan A.',
    'Choosing Plan A over Plan B saves 424 EUR.',
    'The difference is 424 EUR.',
    'The difference between Plan A and Plan B is **424 EUR** a year.',
    'Plan A is cheaper by 424 EUR.',
    'Plan A costs 1676 EUR, 424 EUR less than Plan B.',
    'Compared with Plan B, Plan A saves you 424 EUR.',
    'Plan A ist 424 EUR günstiger als Plan B.',
    'Plan B ist um 424 EUR teurer als Plan A.',
    'Plan A coûte 424 EUR de moins que Plan B.',
    'Der Unterschied beträgt 424 EUR.',
    'Moving up from Plan A to Plan B adds 424 EUR a year.',
    "You'd pay an extra 424 EUR for Plan B compared with Plan A.",
    'If you switch from Plan B to Plan A, you save 424 EUR.',
    'Choosing Plan A over Plan B cuts your price by 424 EUR a year.',
    'Mit Plan A sparst du gegenüber Plan B 424 EUR im Jahr.',
    'Plan AはPlan Bより424ユーロ安くなります。',
  ])('passes a difference said rightly: %s', (text) => {
    expect(verdict(text, gap)).toMatchObject({ verdict: 'calculated' });
  });

  it.each([
    'Plan B is 424 EUR cheaper than Plan A.',
    'Plan A costs 424 EUR more than Plan B.',
    'With Plan B you save 424 EUR.',
    'Plan A is 424 EUR cheaper than Plan C.',
    'Plan C saves you 424 EUR.',
    'Plan A costs 424 EUR.',
    'Plan A costs less than 424 EUR.',
    'You pay 424 EUR a year.',
    'Plan B ist 424 EUR günstiger als Plan A.',
    'Plan B costs 424 EUR plus VAT.',
    'Plan B costs 424 EUR over the year.',
    'Plan A saves you money and costs 424 EUR.',
    'The difference between Plan A and Plan B is that both cost 424 EUR.',
    'Plan A is not 424 EUR cheaper than Plan B.',
    'If you switch from Plan A to Plan B, you save 424 EUR.',
    "You'd pay 424 EUR more per year for Plan A than for Plan B.",
  ])('stops a difference said wrongly: %s', (text) => {
    expect(verdict(text, gap)).toMatchObject({ verdict: 'replaced', reason: 'calculation' });
  });

  it('stops a difference given as the price of one of the two', () => {
    expect(checkText('Plan A costs 424 EUR, Plan B 2100 EUR.', { facts: [...ALL, gap] }).figures).toMatchObject([{ verdict: 'replaced', reason: 'calculation' }, { verdict: 'grounded' }]);
  });

  it('takes the name of what is compared after "more"', () => {
    const water = (subject: string, value: number): Fact => ({ label: 'Amount', aspect: ['water', 'eau'], value, unit: 'ml', subject });
    const facts = [water('Plan A', 190), water('Plan B', 250)];
    const more = result({ op: 'difference', figures: [{ value: 190 }, { value: 250 }] }, { facts });
    const read = (text: string) => checkText(text, { facts: [...facts, more] }).figures[0]!.verdict;
    expect(read('Plan B takes 60 ml more water than Plan A.')).toBe('calculated');
    expect(read('Plan B prend 60 ml de plus que Plan A.')).toBe('calculated');
    expect(read('Plan A takes 60 ml more water than Plan B.')).toBe('replaced');
  });

  it('counts the subject itself, and keeps a multiplied amount with its own name', () => {
    const facts: Fact[] = [{ label: 'Amount', aspect: 'syrup', value: 20, unit: 'ml', subject: 'House punch' }, { label: 'Amount', aspect: 'tea', value: 60, unit: 'ml', subject: 'House punch' }];
    const six = result({ op: 'times', figures: [{ value: 20, what: 'syrup' }], count: 6 }, { facts, userMessages: ['I make 6 House punches'] });
    const read = (text: string) => checkText(text, { facts: [...facts, six] }).figures[0]!.verdict;
    for (const text of ['For 6 House punches you need 120 ml syrup.', 'You need 120 ml syrup for 6 House punches.', 'Six House punches take 120 ml of syrup.']) expect(read(text), text).toBe('calculated');
    expect(read('For 6 House punches you need 120 ml tea.')).toBe('replaced');
    expect(read('House punch takes 120 ml syrup.')).toBe('replaced');
  });

  it('marks a comparison that does not say between what', () => {
    expect(verdict('You save 424 EUR.', gap)).toMatchObject({ verdict: 'flagged', reason: 'calculation' });
  });

  it.each([
    'Plan B costs 424 EUR more or less.',
    'Plan B is 424 EUR more affordable than Plan A.',
    'Plan B adds 424 EUR of travel cover.',
    'Plan B raised its price by 424 EUR.',
    'Plan A cannot save you 424 EUR.',
    'Without Plan A you save 424 EUR.',
  ])('never confirms what only sounds like a comparison: %s', (text) => {
    expect(verdict(text, gap).verdict).not.toBe('calculated');
  });

  it.each(['Plan A has no deductible and is 424 EUR cheaper than Plan B.', 'Der Preisunterschied beträgt 424 EUR.'])('passes %s', (text) => {
    expect(verdict(text, gap).verdict).toBe('calculated');
  });

  it('knows the parts of a total under a list, in a table and across sentences', () => {
    for (const text of ['- Plan A: 1676 EUR\n- Plan B: 2100 EUR\n- Total: 3776 EUR', '| Plan | Price |\n|---|---|\n| Plan A | 1676 EUR |\n| Plan B | 2100 EUR |\n| Total | 3776 EUR |', 'Plan A is 1676 EUR. Plan B is 2100 EUR. In total that is 3776 EUR.'])
      expect(verdict(text, sum), text).toMatchObject({ verdict: 'calculated' });
    for (const text of ['Plan A and Plan B both cost 3776 EUR.', 'Plan A or Plan B costs 3776 EUR in total.', 'Plan A und Plan B kosten je 3776 EUR.', 'The sum insured is 3776 EUR.']) expect(verdict(text, sum).verdict, text).toBe('replaced');
  });

  it('takes only a count of people or places, or "for 3", as the count', () => {
    for (const text of ['Pour vous trois, cela fait 150 EUR.', 'Zu dritt zahlen Sie 150 EUR.', 'All three of you pay 150 EUR.', '3 × 50 EUR = 150 EUR.']) expect(verdict(text, three).verdict, text).toBe('calculated');
    for (const text of ['The Evening tour has 3 stops and costs 150 EUR.', 'It visits three bars and costs 150 EUR.', 'The Evening tour costs 150 EUR, starting at 3 pm.']) expect(verdict(text, three).verdict, text).toBe('replaced');
    for (const text of ['Everyone together pays 33.33 EUR.', 'Each plan costs 33.33 EUR.', 'The bill is not 33.33 EUR each.']) expect(verdict(text, split).verdict, text).not.toBe('calculated');
  });

  it('does not confirm a total of some, of one, or a count that only limits', () => {
    const list = (...rows: string[]) => `${rows.map((row) => `- ${row} EUR`).join('\n')}\n- Total: 3776 EUR`;
    expect(verdict(list('Plan C: 2600', 'Plan A: 1676', 'Plan B: 2100'), sum)).toMatchObject({ verdict: 'flagged' });
    for (const text of ['Plan B is the larger one. Plan A is our best plan. In total it costs 3776 EUR a year.', 'Overall, Plan A is the best and Plan B costs 3776 EUR.', 'Plan A is the best and Plan B costs 3776 EUR in total.']) expect(verdict(text, sum).verdict, text).not.toBe('calculated');
    for (const text of ['A single ticket for the Evening tour costs 150 EUR in total.', 'One Evening tour ticket costs 150 EUR, for any of the three of you.', 'The Evening tour is limited to 3 people and costs 150 EUR.', 'The Evening tour needs at least 3 guests and costs 150 EUR.', 'The Evening tour costs 150 EUR, up to 3 people.']) expect(verdict(text, three).verdict, text).not.toBe('calculated');
    expect(verdict('Plan A (1676 EUR) plus Plan B (2100 EUR) adds up to 3776 EUR.', sum).verdict).toBe('calculated');
  });

  it('wants a total called a total', () => {
    expect(verdict('Plan A and Plan B cost 3776 EUR together.', sum).verdict).toBe('calculated');
    expect(verdict('In total that is 3776 EUR.', sum).verdict).toBe('calculated');
    expect(verdict('Plan A and Plan B cost 3776 EUR.', sum).verdict).toBe('calculated');
    expect(checkText('Plan A costs 3776 EUR, Plan B 2100 EUR.', { facts: [...ALL, sum] }).figures[0]).toMatchObject({ verdict: 'replaced' });
    expect(verdict('Plan A costs 3776 EUR in total.', sum).verdict).toBe('replaced');
    expect(verdict('Plan A and Plan B cost 3776 EUR each.', sum).verdict).toBe('replaced');
    expect(verdict('Plan A is our best plan. In total it costs 3776 EUR a year.', sum).verdict).toBe('replaced');
    expect(verdict('For Plan A, you pay 3776 EUR in total.', sum).verdict).toBe('replaced');
    expect(verdict('The difference between Plan A and Plan B works out at 3776 EUR.', sum).verdict).toBe('replaced');
    expect(verdict('If you add Plan A and Plan B together, you get 3776 EUR.', sum).verdict).toBe('calculated');
  });

  it('wants the count with a multiplied figure, and "each" with a divided one', () => {
    expect(verdict('The Evening tour is 150 EUR for 3 people.', three).verdict).toBe('calculated');
    expect(verdict('For the three of you that is 150 EUR.', three).verdict).toBe('calculated');
    expect(verdict('Each of you pays 150 EUR.', three).verdict).toBe('replaced');
    expect(verdict('The Evening tour costs 150 EUR per person.', three).verdict).toBe('replaced');
    expect(verdict('The Evening tour costs 150 EUR.', three).verdict).toBe('replaced');
    expect(verdict('The Evening tour costs 150 EUR for 3 months.', three).verdict).toBe('replaced');
    expect(verdict('The Evening tour on 3 March costs 150 EUR.', three).verdict).toBe('replaced');
    expect(verdict('The 3-course Evening tour costs 150 EUR.', three).verdict).toBe('replaced');
    expect(verdict('The Evening tour is 50 EUR in total for the three of you.', three)).toMatchObject({ verdict: 'flagged', reason: 'period' });
    expect(verdict('That is 33.33 EUR each.', split).verdict).toBe('calculated');
    expect(verdict('That is 33.33 EUR per person.', split).verdict).toBe('calculated');
    expect(verdict('The bill is 33.33 EUR.', split).verdict).toBe('replaced');
  });

  it('puts the parts on the receipt, and leaves a stated figure as it was', () => {
    const { calculation } = receiptFigure(verdict('The difference is 424 EUR.', gap));
    expect(calculation).toEqual({ op: 'difference', from: [{ label: 'Annual price', value: 2100, unit: 'EUR', per: 'year', subject: 'Plan B' }, { label: 'Annual price', value: 1676, unit: 'EUR', per: 'year', subject: 'Plan A' }] });
    expect(verdict('Plan A costs 1676 EUR a year.', gap).verdict).toBe('grounded');
  });
});
