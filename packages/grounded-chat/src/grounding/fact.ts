import type { QuantityReader } from './quantities.js';
import { PERIODS, periodId } from './units.js';

/** What the turn can work out from facts: `a - b`, a total, a figure times a count, a figure split by a count. */
export type CalculationOp = 'difference' | 'sum' | 'times' | 'divide';

/** How a calculated fact came about. */
export interface Derivation {
  op: CalculationOp;
  /** The facts it rests on; for a difference, the larger one first. */
  from: readonly Fact[];
  /** What `times` and `divide` counted with. */
  count?: number | undefined;
}

/** Something a tool or a document states: the only thing a figure in a reply can rest on. */
export interface Fact {
  /**
   * Facts saved under a key replace the ones saved under it before, so a corrected price does not
   * leave the old one standing. Without a key a fact stays until it is pruned.
   */
  key?: string | undefined;
  /** What the value is, in words a reader understands: "Annual price". */
  label: string;
  value: number;
  /** `EUR`, `ml`, `percent`, or what is counted: `guest`. */
  unit?: string | undefined;
  /** What it is counted over: `month`, `year`, `person`. */
  per?: string | undefined;
  /** The thing it is true of: "Plan A". A reply that gives it to another subject is stopped. */
  subject?: string | undefined;
  /** Other names of the subject. */
  aliases?: readonly string[] | undefined;
  /**
   * Which of the subject's amounts this is, when it has several in one unit: "deductible", or an
   * ingredient. The first name counts as its identity, further ones are other ways to write it, in any
   * language. A reply that puts the figure next to another known aspect is stopped.
   */
  aspect?: string | readonly string[] | undefined;
  /**
   * True when this is only a part of a larger amount, such as the base price in a total with options. A reply
   * may state it only where the same sentence names its `aspect`; "it costs 1600 EUR" with the part of
   * 1600 is stopped. Needs an `aspect`; without one, no reply may state the figure. Choose names that can't
   * also mean the whole: for a "Care plan", "care part" and not "care".
   */
  part?: boolean | undefined;
  /** Set by the turn's own calculation: what it was worked out from. A tool never fills this in. */
  derived?: Derivation | undefined;
  /** Where it comes from; shown on the receipt, and its address becomes one a reply may link to. */
  source?: { label: string; url?: string | undefined } | undefined;
}

/**
 * The facts a text states, one per figure: the short way for a tool that returns prose. `subject` and
 * `label` apply to every figure in the text, so split a text that talks about several things. A number
 * that can be read two ways ("1,500") counts as grouped thousands; build the fact yourself where a source means 1.5.
 */
export function factsFromText(text: string, reader: QuantityReader, about: Omit<Fact, 'value' | 'unit' | 'per'> & { per?: string | undefined }): Fact[] {
  return reader.read(text).flatMap((quantity) => {
    const [value] = quantity.values;
    if (value === undefined) return [];
    return [{ ...about, value, ...(quantity.unit === undefined ? {} : { unit: quantity.unit }), ...(quantity.per === undefined ? {} : { per: quantity.per }) }];
  });
}

/** The fact in the form figures are compared in. */
export function canonicalFact(fact: Fact, reader: QuantityReader): Fact {
  return {
    ...fact,
    ...(fact.unit === undefined ? {} : { unit: reader.unitId(fact.unit) }),
    ...(fact.per === undefined ? {} : { per: PERIODS[periodId(fact.per)] ? periodId(fact.per) : reader.unitId(fact.per) }),
  };
}
