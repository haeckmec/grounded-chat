import { compute } from './calculate.js';
import type { CalculationOp, Fact } from './fact.js';
import { canonicalFact } from './fact.js';
import type { CheckedFigure } from './gate.js';
import { quantities, type QuantityReader } from './quantities.js';

/** A fact as an answer record keeps it. */
export interface RecordedFact {
  key?: string | undefined;
  label: string;
  subject?: string | undefined;
  aspect?: string | undefined;
  value: number;
  unit?: string | undefined;
  per?: string | undefined;
}

/** One shown figure of an answer and every fact it may rest on. */
export interface RecordedFigure {
  text: string;
  /** One entry for a figure the text made clear; several when it fits more than one fact equally well. For a calculation, its parts. */
  facts: RecordedFact[];
  calculation?: { op: CalculationOp; count?: number | undefined } | undefined;
}

/**
 * What one answer rested on, kept by the host so that it can be found again when a source changes. It
 * holds the facts' keys and the session id, so it is for the host's own storage and never for a reader.
 */
export interface AnswerRecord {
  v: 1;
  sessionId: string;
  turn: number;
  at: string;
  figures: RecordedFigure[];
}

const recorded = ({ key, label, subject, aspect, value, unit, per }: Fact): RecordedFact => ({
  ...(key === undefined ? {} : { key }),
  label,
  ...(subject === undefined ? {} : { subject }),
  ...(aspect === undefined || [aspect].flat().length === 0 ? {} : { aspect: [aspect].flat()[0]! }),
  value,
  ...(unit === undefined ? {} : { unit }),
  ...(per === undefined ? {} : { per }),
});

/** Writes the record of one finished answer. */
export function createAnswerRecord(input: { sessionId: string; turn: number; at: Date; figures: readonly CheckedFigure[] }): AnswerRecord {
  const figures = input.figures.flatMap(({ text, fact, alsoFits }): RecordedFigure[] => {
    if (!fact) return [];
    if (!fact.derived) return [{ text, facts: [fact, ...(alsoFits ?? [])].map(recorded) }];
    const { op, count, from } = fact.derived;
    return [{ text, facts: from.map(recorded), calculation: { op, ...(count === undefined ? {} : { count }) } }];
  });
  return { v: 1, sessionId: input.sessionId, turn: input.turn, at: input.at.toISOString(), figures };
}

/** What happened to one fact behind an answer. */
export interface FactChange {
  was: RecordedFact;
  /** The values the source gives now; empty when it no longer has the fact. */
  now: number[];
}

/** A figure a reader was given that the sources no longer back. */
export interface AffectedFigure {
  record: AnswerRecord;
  text: string;
  /** `missing` when the source no longer has the fact; only told apart from "not passed" with `complete`. */
  status: 'changed' | 'missing';
  /** False when the answer left open which fact it meant, and not all of them changed. */
  certain: boolean;
  changes: FactChange[];
  /** For a changed calculation: what it would be now, when every part has exactly one value. */
  recalculated?: number | undefined;
  /** Set when a difference now goes the other way: what was cheaper is dearer. */
  reversed?: true | undefined;
}

/** Options of `findAffected`. */
export interface FindAffectedOptions {
  /** True when `facts` is everything the sources state today, so a fact that is not among them is gone. */
  complete?: boolean | undefined;
  /** The pack's reader, so units it defines are compared the same way. */
  reader?: QuantityReader | undefined;
}

const low = (text: string | undefined) => text?.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Finds the answers a change of the sources reaches, calculated figures included. Pass the records of
 * one tenant and the facts as they are today. A fact is the same one when label, subject, aspect, unit
 * and period agree, so rename those only when they mean something else. Records are the host's to
 * choose: leave out answers that were only valid until a date that has passed.
 */
export function findAffected(records: readonly AnswerRecord[], facts: readonly Fact[], options: FindAffectedOptions = {}): AffectedFigure[] {
  const reader = options.reader ?? quantities();
  const identity = (fact: RecordedFact) => {
    const { unit, per } = canonicalFact(fact as Fact, reader);
    return JSON.stringify([low(fact.label), low(fact.subject), low(fact.aspect), unit, per]);
  };
  const today = new Map<string, number[]>();
  for (const fact of facts.map(recorded)) today.set(identity(fact), [...(today.get(identity(fact)) ?? []), fact.value]);

  const check = (was: RecordedFact): FactChange | undefined => {
    const now = today.get(identity(was));
    if (!now) return options.complete ? { was, now: [] } : undefined;
    return now.includes(was.value) ? undefined : { was, now };
  };
  return records.flatMap((record) =>
    record.figures.flatMap((figure): AffectedFigure[] => {
      const checked = figure.facts.map(check);
      const changes = checked.filter((change) => change !== undefined);
      if (changes.length === 0) return [];
      const values = figure.facts.map((fact, index) => (checked[index] ? (checked[index].now.length === 1 ? checked[index].now[0]! : undefined) : fact.value));
      const whole = figure.calculation && values.every((value): value is number => value !== undefined) ? values : undefined;
      const calculated = (from: readonly number[]) => compute(figure.calculation!.op, from, figure.calculation!.count, canonicalFact(figure.facts[0]! as Fact, reader).unit);
      const result = whole && calculated(whole);
      const reversed = figure.calculation?.op === 'difference' && whole !== undefined && whole[0]! < whole[1]!;
      // Both prices went up by the same amount: the difference the reader was told still holds.
      if (whole && !reversed && result === calculated(figure.facts.map((fact) => fact.value))) return [];
      return [
        {
          record,
          text: figure.text,
          status: changes.some((change) => change.now.length === 0) ? 'missing' : 'changed',
          certain: figure.calculation !== undefined || changes.length === figure.facts.length,
          changes,
          ...(result === undefined ? {} : { recalculated: result }),
          ...(reversed ? { reversed: true as const } : {}),
        },
      ];
    }),
  );
}
