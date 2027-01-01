import { describe, expect, it } from 'vitest';
import { calculate, checkText, quantities, type Fact } from '../../src/index.js';

// What a live model wrote that scripted replies never did.
const pours: Fact[] = [
  { label: 'line', subject: 'Blend', aspect: ['Oil', 'base oil'], value: 50, unit: 'ml' },
  { label: 'line', subject: 'Blend', aspect: 'Water', value: 20, unit: 'ml' },
  { label: 'line', subject: 'Créma', aspect: 'Water', value: 20, unit: 'ml' },
];
const reader = quantities({ bare: 'none' });
const policy = { reader, replacement: '[?]', links: { allow: () => true } };
const read = (text: string) => checkText(text, { facts: pours, policy });

describe('an amount inside a link', () => {
  it.each(['* [500 ml](/recipes/blend) oil', 'Take [500](/recipes/blend) ml of oil.', 'Take [**500** ml](/recipes/blend "Blend") of oil.'])('is checked: %s', (text) => {
    const checked = read(text);
    expect(checked.figures.map((figure) => figure.verdict)).toEqual(['replaced']);
    expect(checked.text).not.toContain('500');
    expect((checked.text.match(/\[(?!\?\])/g) ?? []).length).toBe((checked.text.match(/\]\(/g) ?? []).length);
  });

  it('is shown as written when a fact has it', () => {
    const text = '* [50 ml](/recipes/blend) oil';
    expect(read(text)).toMatchObject({ text, figures: [{ verdict: 'grounded' }] });
  });

  it('takes no name from an address nobody reads', () => {
    const plans: Fact[] = [['Blue', 500], ['Red', 600]].map(([subject, value]) => ({ label: 'Price', subject: String(subject), value: Number(value), unit: 'EUR' }));
    expect(checkText('Red costs [600 EUR](/plans/blue).', { facts: plans, policy: { links: { allow: () => true } } }).figures[0]!.verdict).toBe('grounded');
  });
});

describe('names and decades', () => {
  it('takes no short common word for a name that lost its accent', () => {
    const menu: Fact[] = [['Thé', 4], ['Café', 5]].map(([subject, value]) => ({ label: 'Price', subject: String(subject), value: Number(value), unit: 'EUR' }));
    expect(checkText('The Café is nice. The total is 5 EUR.', { facts: menu }).figures[0]!.verdict).not.toBe('replaced');
    const small = menu.map((fact) => ({ ...fact, subject: fact.subject!.toLowerCase() }));
    expect(checkText('A café at the bar costs 4 EUR.', { facts: small }).figures[0]!.verdict).toBe('replaced');
  });
  it('stops the second wrong amount of one link and keeps the link whole', () => {
    const result = checkText('The Blend takes [50 ml or 500](/r) ml of oil.', { facts: pours, policy: { ...policy, links: { allow: () => true } } });
    expect(result.figures.map((figure) => figure.verdict)).toEqual(['grounded', 'replaced']);
    expect(result.text).toBe('The Blend takes [50 ml or [?]](/r) of oil.');
  });
  it('knows a name without its accents, and keeps two that differ only there apart', () => {
    expect(checkText('The Crema (house) takes 50 ml of water, the Blend 20 ml.', { facts: pours, policy }).figures.map((figure) => figure.verdict)).toEqual(['replaced', 'grounded']);
    const two: Fact[] = [['Côte', 5], ['Coté', 6]].map(([subject, value]) => ({ label: 'Price', subject: String(subject), value: Number(value), unit: 'EUR' }));
    expect(checkText('Côte costs 6 EUR.', { facts: two }).figures[0]!.verdict).toBe('replaced');
  });
  it('reads "the 1870s" as a decade, and "1870 s" as seconds', () => {
    expect(quantities().read('It was made in the early 1870s.')).toEqual([]);
    for (const text of ['It took 1870 s.', 'It takes 1800s.', 'Charge for 1200s at most.']) expect(quantities().read(text)).toHaveLength(1);
  });
});

describe('euros and cents', () => {
  const price: Fact[] = [{ label: 'Price', value: 1888.13, unit: 'EUR', per: 'year' }];
  it.each(['It is one thousand eight hundred eighty-eight euros and thirteen cents annually.', 'It is 1888 euros and 13 cents a year.', 'Cela fait mille huit cent quatre-vingt-huit euros et treize centimes par an.'])('are one amount: %s', (text) => {
    expect(checkText(text, { facts: price })).toMatchObject({ text, figures: [{ verdict: 'grounded' }] });
  });
  it('are stopped when the cents are wrong', () => {
    expect(checkText('It is 1888 euros and 31 cents a year.', { facts: price }).figures.map((figure) => figure.verdict)).toEqual(['replaced']);
  });
  it('stay two amounts when they are two', () => {
    expect(reader.read('It is 1888 euros, and the fee is 13 cents.')).toHaveLength(2);
  });
});

describe('a calculation as a live model asks for it', () => {
  const ask = (of: string | undefined, count = 2, what: string | undefined = 'Water', said = 'For 4 Blends and 2 Margins?') => calculate({ op: 'times', count, figures: [{ value: 20, unit: 'ml', of, what }] }, { facts: pours, reader, userMessages: [said] });
  it.each(['Blend', "the house's version of a Blend", 'Blend (house)', 'crema', 'Créma (2027)'])('knows the name in "%s"', (of) => expect(ask(of)).toMatchObject({ fact: { value: 40 } }));
  it.each(['Blend Plus', 'Super Blend', 'Other'])('does not take "%s" for another', (of) => expect(ask(of)).toHaveProperty('error'));
  it('takes the part where the name goes, when only one has it', () => {
    expect(calculate({ op: 'times', count: 2, figures: [{ value: 50, unit: 'ml', of: 'base oil' }] }, { facts: pours, reader, userMessages: ['for 2'] })).toMatchObject({ fact: { value: 100 } });
  });
  it('reads alternatives, a count among the figures, and says where a figure stands', () => {
    expect(ask('Blend', 2, 'Water or Juice, chilled')).toMatchObject({ fact: { value: 40 } });
    const options = { facts: pours, reader, userMessages: ['for 4'] };
    expect(calculate({ op: 'times', figures: [{ value: 20, unit: 'ml', of: 'Blend' }, { value: 4, unit: 'count', what: 'count' }] }, options)).toMatchObject({ fact: { value: 80 } });
    expect(calculate({ op: 'times', figures: [{ value: 20, unit: 'ml', of: 'Blend' }, { value: 5, unit: 'count' }] }, options)).toMatchObject({ error: expect.stringMatching(/count 5/) });
    expect(calculate({ op: 'times', count: 4, figures: [{ value: 50, unit: 'ml', of: 'Mix' }] }, options)).toMatchObject({ error: 'No source states 50 ml of Mix. It is stated for: Blend, oil. Name it with "of" and "what".' });
  });
  it('reads "2 Margins" as a count and "2 March" as a date', () => {
    expect(ask('Blend', 2)).toHaveProperty('fact');
    expect(ask('Blend', 2, 'Water', 'on 2 March')).toHaveProperty('error');
  });
});
