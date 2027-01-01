import { describe, expect, it } from 'vitest';
import { quantities } from '../../src/index.js';

describe('a reader of some units', () => {
  it('leaves figures in other known units alone, and still reads a large number without one', () => {
    const reader = quantities({ families: ['money', 'percent'] });
    const read = (text: string) => reader.read(text).map((quantity) => quantity.values[0]);
    expect(read('365 days, 180 jours, 1200 hours, 15 000 km and a 250-gram bag')).toEqual([]);
    for (const text of ['It costs 2500 to insure a family', 'Das kostet 2500 an Beitrag', 'You pay 2500 a year']) expect(read(text), text).toEqual([2500]);
    expect(read('365 EUR, 80% and 1500 in all')).toEqual([365, 80, 1500]);
  });
});
