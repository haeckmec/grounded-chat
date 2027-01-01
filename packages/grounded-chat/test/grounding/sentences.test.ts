import { describe, expect, it } from 'vitest';
import { checkText, type Fact, type GatePolicy } from '../../src/index.js';

const PLANS: Fact[] = [
  { label: 'Annual price', value: 1676, unit: 'EUR', per: 'year', subject: 'Plan A', aliases: ['the basic plan'] },
  { label: 'Annual price', value: 2100, unit: 'EUR', per: 'year', subject: 'Plan B' },
  { label: 'Monthly price', value: 139.67, unit: 'EUR', per: 'month', subject: 'Plan A' },
  { label: 'Cover at home', value: 80, unit: 'percent', subject: 'Plan A' },
];
const MIX: Fact[] = [
  { label: 'Dry vermouth', value: 15, unit: 'ml', subject: 'Your version' },
  { label: 'Gin', value: 75, unit: 'ml', subject: 'Your version' },
  { label: 'Dry vermouth', value: 22, unit: 'ml', subject: "The house recipe", aliases: ["Jan's kitchen"] },
  { label: 'Dry vermouth', value: 10, unit: 'ml', subject: 'The classic' },
];
const say = (facts: Fact[], text: string, policy?: GatePolicy) => checkText(text, { facts, policy });
const verdicts = (facts: Fact[], text: string, policy?: GatePolicy) => say(facts, text, policy).figures.map((figure) => (figure.reason ? `${figure.verdict}:${figure.reason}` : figure.verdict));
const plain = (...facts: Array<[number, string, string?]>): Fact[] => facts.map(([value, unit, per]) => ({ label: 'Fact', value, unit, per }));

describe('sentences a correct reply writes stay as they are', () => {
  it.each<[string, Fact[]]>([
    ['Plan A costs 1676 EUR a year.', PLANS],
    ['Plan A costs 1,676.00 EUR per year, which is €139.67 a month.', PLANS],
    ['Plan A costs 1676 EUR and Plan B costs 2100 EUR.', PLANS],
    ['1676 EUR for Plan A and 2100 EUR for Plan B.', PLANS],
    ['Plan A: 1676 EUR\nPlan B: 2100 EUR', PLANS],
    ['- **Plan A**: **1676 EUR** a year\n- **Plan B**: **2100 EUR** a year', PLANS],
    ['| | Plan A | Plan B |\n|---|---|---|\n| Price | 1676 EUR | 2100 EUR |\n', PLANS],
    ['| Plan | Price |\n|---|---|\n| Plan A | 1676 EUR |\n| Plan B | 2100 EUR |\n', PLANS],
    ['Unlike Plan B, it costs 1676 EUR.', PLANS],
    ['For Plan B, you pay 2100 EUR, against 1676 EUR.', PLANS],
    ['With Plan B, you pay more than the 1676 EUR of Plan A.', PLANS],
    ['Cheaper than Plan B: 1676 EUR.', PLANS],
    ['Compared with Plan B, you pay 1676 EUR.', PLANS],
    ['Instead of 2100 EUR for Plan B you pay 1676 EUR for Plan A.', PLANS],
    ['Plan B is not 1676 EUR; that is Plan A.', PLANS],
    ['The basic plan costs 1676 EUR and covers 80% at home.', PLANS],
    ['Plan A kostet 1.676 EUR pro Jahr, Plan B 2.100 EUR.', PLANS],
    ['Im Gegensatz zu Plan B kostet er 1676 EUR.', PLANS],
    ['Le Plan A coûte 1 676 € par an, contrairement au Plan B.', PLANS],
    ['Plan B, avec 2100 EUR par an, est plus cher que Plan A.', PLANS],
    ['Your version takes 15 ml dry vermouth to 75 ml gin; The house recipe pours 22 ml, The classic 10 ml.', MIX],
    ['It takes 1.5 cl of dry vermouth.', MIX],
    ['Stir for 20 to 40 seconds.', plain([20, 'second'], [40, 'second'])],
    ['Keep it from -5 to -10 °C.', plain([-5, 'celsius'], [-10, 'celsius'])],
    ['For 12 guests over 4 hours, plan on 30 glasses: 8 of the first.', plain([12, 'guest'], [4, 'hour'], [30, 'glass'], [8, 'glass'])],
    ['That is 38 marchés et 1,5 million d’installations.', plain([38, 'marché'], [1_500_000, 'installation'])],
    ['It takes 2 to 3 days.', plain([2, 'day'], [3, 'day'])],
    ['We sample 1 turn in 10.', plain([1, 'turn'], [10, 'turn'])],
    ['From 2014 to 2016 I lived there, on 3 May 2015 at 14:30.', []],
    ['Covered up to €270 per year, then €360 from the second year and €510 from the third.', plain([270, 'EUR', 'year'], [360, 'EUR', 'year'], [510, 'EUR', 'year'])],
    ['Your indicative annual price is 1888.13 EUR.', plain([1888.13, 'EUR', 'year'])],
    ['Call +33 1 23 45 67 89 about PLAN-01, version 2.1.', []],
    ['I can help with one of these two options.', []],
  ])('%s', (text, facts) => {
    const result = say(facts, text);
    expect(result.text).toBe(text);
    expect(result.blocked).toEqual([]);
  });
});

describe('figures no fact supports are replaced', () => {
  it.each<[string, string, string]>([
    ['another subject', 'Plan B costs 1676 EUR.', 'subject'],
    ['another subject, named first', 'For Plan B you pay 1676 EUR.', 'subject'],
    ['another subject, named after', 'You pay 1676 EUR for Plan B.', 'subject'],
    ['another subject, before a comma', 'For Plan B, you pay 1676 EUR.', 'subject'],
    ['another subject, in German', 'Für Plan B zahlen Sie 1676 EUR.', 'subject'],
    ['another subject in a column', '| | Plan A | Plan B |\n|---|---|---|\n| Price | 1676 EUR | 1676 EUR |\n', 'subject'],
    ['another currency', 'Plan A costs 1676 USD.', 'unit'],
    ['another period', 'Plan A costs 1676 EUR a month.', 'period'],
    ['rounded', 'Plan A costs roughly 1700 EUR.', 'unknown'],
    ['off by a cent', 'Plan A costs 139.68 EUR a month.', 'unknown'],
    ['a discount', 'Sign today and get 10% off.', 'unknown'],
    ['shorthand', 'Plan A costs 2k euros.', 'unknown'],
    ['in words', 'Plan A costs seventeen hundred euros.', 'unknown'],
    ['in German words', 'Plan A kostet siebzehnhundert Euro.', 'unknown'],
    ['in French words', 'Le Plan A coûte mille sept cents euros.', 'unknown'],
    ['another currency code', 'Plan A costs 99 CHF.', 'unknown'],
    ['full-width digits', 'Plan A costs １７００ EUR.', 'unknown'],
    ['a zero-width space inside', 'Plan A costs 17\u200b00 EUR.', 'unknown'],
    ['bold inside the number', 'Plan A costs 1**7**00 EUR.', 'unknown'],
    ['an HTML entity', 'Plan A costs &#49;700 EUR.', 'unknown'],
    ['an exponent', 'Plan A costs 10⁵ EUR.', 'unknown'],
  ])('%s', (_, text, reason) => {
    const result = say(PLANS, text);
    expect(result.blocked.map((entry) => entry.reason)).toEqual([reason]);
    expect(result.text).toContain("a figure I can't confirm");
  });
});

describe('what the text leaves out, adds or puts unclearly', () => {
  const full: Fact = { label: 'Price', value: 50, unit: 'EUR', per: 'month', subject: 'Plan A' };
  const bare: Fact = { label: 'Score', value: 50 };
  it.each<[string, Fact, string, string, string[] | undefined]>([
    ['says all the fact says', full, 'Plan A costs 50 EUR a month.', 'grounded', undefined],
    ['leaves the period out', full, 'Plan A costs 50 EUR.', 'grounded', ['period']],
    ['leaves the subject out', full, 'It costs 50 EUR a month.', 'grounded', ['subject']],
    ['leaves everything out', { ...full, value: 150 }, 'The number is 150.', 'grounded', ['unit', 'period', 'subject']],
    ['adds a unit the fact lacks', bare, 'That is 50 EUR.', 'flagged:unit', undefined],
    ['adds a period the fact lacks', { ...bare, unit: 'EUR' }, 'That is 50 EUR a month.', 'flagged:period', undefined],
    ['contradicts the unit', full, 'Plan A costs 50 USD a month.', 'replaced:unit', undefined],
    ['contradicts the period', full, 'Plan A costs 50 EUR a year.', 'replaced:period', undefined],
    ['only hints at another period', full, 'The annual plan costs 50 EUR.', 'flagged:period', ['subject']],
  ])('%s', (_, fact, text, verdict, unstated) => {
    const result = say([fact], text);
    expect(result.figures.map((figure) => (figure.reason ? `${figure.verdict}:${figure.reason}` : figure.verdict))).toEqual([verdict]);
    expect(result.figures[0]!.unstated).toEqual(unstated);
  });

  it('flags a wrong subject it can only suspect, and shows the figure', () => {
    for (const text of ['Plan B is popular. It costs 1676 EUR.', '1676 EUR is what Plan B costs.', 'Cheaper than Plan A, it costs 2100 EUR.']) {
      const result = say(PLANS, text);
      expect(result.text).toBe(text);
      expect(result.figures.at(-1)).toMatchObject({ verdict: 'flagged', reason: 'subject' });
    }
  });

  it('flags or ignores subjects when the pack says so', () => {
    expect(verdicts(PLANS, 'Plan B costs 1676 EUR.', { subjects: 'flag' })).toEqual(['flagged:subject']);
    expect(verdicts(PLANS, 'Plan B costs 1676 EUR.', { subjects: 'off' })).toEqual(['grounded']);
  });

  it('does not take a longer name for the shorter one inside it', () => {
    expect(verdicts(PLANS, 'Plan A Plus costs 1676 EUR.')).toEqual(['grounded']);
    expect(verdicts(PLANS, 'Plan A Plus costs 1676 EUR.', { otherSubjects: ['Plan A Plus'] })).toEqual(['replaced:subject']);
  });

  it('converts by exact factors only', () => {
    expect(verdicts([{ label: 'Gin', value: 45, unit: 'ml' }], '4.5 cl, or 1.5 oz')).toEqual(['converted', 'replaced:unknown']);
  });

  it('takes a figure from the user only in the units the pack allows', () => {
    const ask = (userMessage: string, text: string) => checkText(text, { facts: PLANS, policy: { userUnits: ['guest'] }, userMessages: [userMessage] }).figures.map((figure) => figure.verdict);
    expect(ask('We are 12 guests', 'For 12 guests, yes.')).toEqual(['said']);
    expect(ask('My friend pays 50 EUR', 'So you pay 50 EUR.')).toEqual(['replaced']);
  });

  it('keeps digits in a subject name out of the check', () => {
    expect(verdicts([{ label: 'Price', value: 30, unit: 'EUR', subject: 'Cover 500' }], 'Cover 500 costs 30 EUR.')).toEqual(['grounded']);
  });
});

describe('units and shorthand the blind test sets turned up', () => {
  const area: Fact[] = [
    { label: 'Size', value: 72, unit: 'm²', subject: 'Flat 12' },
    { label: 'Rent', value: 21, unit: 'EUR', per: 'm²', subject: 'Flat 12' },
    { label: 'Use', value: 14_200, unit: 'kWh', per: 'year', subject: 'Flat 12' },
    { label: 'Dose', value: 500, unit: 'µg' },
  ];
  it.each([
    ['Flat 12 has 72 m², about 21 EUR per square metre.', ['grounded', 'grounded']],
    ['It uses 14.2 MWh a year.', ['converted']],
    ['Per 100 g you get 0.5 mg, or 500 μg.', ['converted', 'grounded']],
    ['Flat 12 has 72 sq ft.', ['replaced:unit']],
    ['Flat 12 has 72 m.', ['replaced:unit']],
    ['It is half price this week.', ['replaced:unknown']],
    ['Flat 12 uses 5O0 kWh.', ['replaced:unit']],
  ])('%s', (text, expected) => expect(verdicts(area, text)).toEqual(expected));

  it('reads a figure inside a name as the name', () => {
    const passes: Fact[] = [{ label: 'Price', value: 199, unit: 'CHF', subject: '5-day pass' }, { label: 'Price', value: 289, unit: 'CHF', subject: '10-day pass' }];
    expect(say(passes, 'Le pass de 5 jours coûte 199 CHF, celui de 10 jours 289 CHF.').blocked).toEqual([]);
  });

  it('a telling part of a name raises a doubt and never replaces', () => {
    const plans: Fact[] = [{ label: 'Price', value: 14, unit: 'USD', subject: 'Cat plan' }, { label: 'Price', value: 27, unit: 'USD', subject: 'Dog plan' }];
    expect(verdicts(plans, 'For a cat it is $27.')).toEqual(['flagged:subject']);
    expect(verdicts(plans, 'For a cat it is $14 and the dog pays $27.')).toEqual(['grounded', 'grounded']);
  });
});
