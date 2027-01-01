import { describe, expect, it } from 'vitest';
import { calculate, checkText, createAnswerRecord, findAffected, quantities, type Fact } from '../../src/index.js';

const price = (subject: string, value: number): Fact => ({ key: subject, label: 'Annual price', value, unit: 'EUR', per: 'year', subject });
const before = [price('Plan A', 1676), price('Plan B', 2100), price('Plan X', 1676)];
const gap = calculate({ op: 'difference', figures: [{ value: 1676, of: 'Plan A' }, { value: 2100 }] }, { facts: before, reader: quantities(), userMessages: [] }) as { fact: Fact };
function answer(text: string, sessionId = 's1') {
  const { figures } = checkText(text, { facts: [...before, gap.fact] });
  return createAnswerRecord({ sessionId, turn: 2, at: new Date(0), figures });
}
const change = (facts: Fact[], name: string, value: number) => facts.map((fact) => (fact.subject === name ? { ...fact, value } : fact));

describe('findAffected', () => {
  const plain = answer('Plan A costs 1676 EUR a year.');
  const derived = answer('Plan A is 424 EUR cheaper than Plan B.', 's2');
  const other = answer('Plan B costs 2100 EUR.', 's3');
  const open = answer('It costs 1676 EUR.', 's4');
  const all = [plain, derived, other, open];

  it('finds the stated and the calculated figure, with the new result', () => {
    const found = findAffected(all, change(before, 'Plan A', 1750));
    expect(found.map(({ record, status, certain, recalculated }) => ({ id: record.sessionId, status, certain, recalculated }))).toEqual([
      { id: 's1', status: 'changed', certain: true, recalculated: undefined },
      { id: 's2', status: 'changed', certain: true, recalculated: 350 },
      { id: 's4', status: 'changed', certain: false, recalculated: undefined },
    ]);
    expect(found[0]!.changes).toEqual([{ was: { key: 'Plan A', label: 'Annual price', subject: 'Plan A', value: 1676, unit: 'EUR', per: 'year' }, now: [1750] }]);
  });

  it('is not fooled by another plan that still has the old price, or by units written another way', () => {
    expect(findAffected([plain], change(before, 'Plan A', 1750))).toHaveLength(1);
    expect(findAffected(all, before.map((fact) => ({ ...fact, unit: '€', label: fact.label.toUpperCase() })))).toEqual([]);
  });

  it('says when a difference turned around, and stays quiet when it still holds', () => {
    expect(findAffected([derived], change(before, 'Plan A', 2500))).toMatchObject([{ recalculated: 400, reversed: true }]);
    expect(findAffected([derived], change(change(before, 'Plan A', 1776), 'Plan B', 2200))).toEqual([]);
  });

  it('tells a fact that is gone only when the list is complete', () => {
    const without = before.filter((fact) => fact.subject !== 'Plan B');
    expect(findAffected([other], without)).toEqual([]);
    expect(findAffected([other], without, { complete: true })).toMatchObject([{ status: 'missing', changes: [{ now: [] }] }]);
  });

  it('survives JSON, and keeps no figure the gate replaced', () => {
    expect(findAffected(JSON.parse(JSON.stringify(all)) as typeof all, change(before, 'Plan B', 2200), { reader: quantities() }).map((entry) => entry.text)).toEqual(['424 EUR', '2100 EUR']);
    expect(answer('Plan B costs 1900 EUR.').figures).toEqual([]);
  });
});
