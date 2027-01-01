import type { CalculationOp, Derivation, Fact } from './fact.js';
import { canonicalFact } from './fact.js';
import { quantities, type QuantityReader } from './quantities.js';
import { isDate } from './relation.js';
import { withoutAccents } from './view.js';
import { PERIODS, periodId, UNITS } from './units.js';

/** A calculation a model asks for, as the host's `allow` sees it. */
export interface Calculation {
  op: CalculationOp;
  from: readonly Fact[];
  count?: number | undefined;
  /** True when all figures are the same aspect, or carry the same label when they have none. */
  sameKind: boolean;
}

/** What `calculate` needs besides the request. */
export interface CalculateOptions {
  facts: readonly Fact[];
  reader: QuantityReader;
  /** What the user wrote: a count has to come from here or from a fact. */
  userMessages: readonly string[];
  /** Decides what may be worked out; return the reason as text to refuse. Without it, only figures of the same kind may be compared or added. */
  allow?: ((calculation: Calculation) => true | string) | undefined;
}

/** The arguments of the calculation tool. A figure is named the way the model saw it. */
export interface CalculationRequest {
  op: CalculationOp;
  figures: ReadonlyArray<{ value: number; unit?: string | undefined; of?: string | undefined; what?: string | undefined }>;
  count?: number | undefined;
}

/** The tool a turn offers the model when its pack lets it calculate. */
export const CALCULATE_TOOL = {
  name: 'calculate',
  description:
    'Works out a figure from figures you were given: the difference of two, the sum of several, one times a count, or one divided by a count. For times and divide, list every figure in one call and each gets its own result. Use it for every figure no source states, and never calculate yourself. Name each figure exactly as you were given it, with what it is of. Only the exact result can be shown.',
  parameters: {
    type: 'object',
    properties: {
      op: { type: 'string', enum: ['difference', 'sum', 'times', 'divide'] },
      figures: {
        type: 'array',
        minItems: 1,
        maxItems: 20,
        items: {
          type: 'object',
          properties: {
            value: { type: 'number' },
            unit: { type: 'string' },
            of: { type: 'string', description: 'What it belongs to, such as the name of the plan.' },
            what: { type: 'string', description: 'Which of its figures it is, when it has several.' },
          },
          required: ['value'],
          additionalProperties: false,
        },
      },
      count: { type: 'number', description: 'For times and divide: a count the user gave or a source states.' },
    },
    required: ['op', 'figures'],
    additionalProperties: false,
  },
};

const MEASURES = new Set(UNITS.map((unit) => unit.id));
const MONEY = new Set(UNITS.filter((unit) => unit.family === 'money').map((unit) => unit.id));
const TIMES = new Set(Object.keys(PERIODS).filter((id) => id !== 'person' && id !== 'child'));
const low = (text: string) => withoutAccents(text).toLowerCase().replace(/\s+/g, ' ').trim();
/** A name without what a model writes around it: "the large version of Plan B" and "Plan B (2027)" are Plan B. */
const bare = (name: string) => low(name).replace(/\([^()]*\)/g, ' ').replace(/^.*\s(?:of|for|von|fur|de|du)\s(?:(?:an?|the|le|la|les|der|die|das|dem|den|un|une|ein|eine)\s)?/u, '').replace(/\s+/g, ' ').trim();
const tidy = (value: number) => Number(value.toPrecision(12));
const aspectOf = (fact: Fact) => (fact.aspect === undefined ? [] : [fact.aspect].flat()).map(low);

const nameOf = (fact: Fact) => [fact.subject, aspectOf(fact)[0] ?? fact.label].filter(Boolean).join(', ');
/** Whether the words name this part: its label or aspect, or one of several such as "oil or butter, melted". */
const isPart = (fact: Fact, words: string) => [words, ...words.split(/\s(?:or|oder|ou)\s|[,/]/iu)].map(low).some((word) => word !== '' && (word === low(fact.label) || aspectOf(fact).includes(word)));

/** Models often send the count as a second figure: "30 ml, 4 people". It is taken as the count when no source states it. */
export function withCount(request: CalculationRequest, facts: readonly Fact[]): CalculationRequest {
  const { op, count, figures } = request;
  if ((op !== 'times' && op !== 'divide') || count !== undefined || figures.length < 2) return request;
  const counts = figures.filter((figure) => Number.isInteger(figure.value) && !facts.some((fact) => fact.value === figure.value && (figure.unit === undefined || fact.unit === undefined || fact.unit === figure.unit)));
  return counts.length === 1 ? { ...request, count: counts[0]!.value, figures: figures.filter((figure) => figure !== counts[0]) } : request;
}

/** The result of an operation on plain values. A division is rounded to 2 decimals, or to 3 digits for a small amount that is no money. */
export function compute(op: CalculationOp, values: readonly number[], count = 1, unit?: string): number {
  const [first = 0] = values;
  if (op === 'difference') return tidy(Math.abs(first - (values[1] ?? 0)));
  if (op === 'sum') return tidy(values.reduce((sum, value) => sum + value, 0));
  if (op === 'times') return tidy(first * count);
  const share = first / count;
  return Math.abs(share) < 1 && !MONEY.has(unit ?? '') ? Number(share.toPrecision(3)) : Math.round((share + Number.EPSILON) * 100) / 100;
}

/**
 * Works out one figure from facts and returns it as a fact that remembers what it came from, or the
 * reason why not in words a model can act on. Figures must exist, and share unit and period; a count
 * must come from the user or a fact; a result is never calculated with again.
 */
export function calculate(request: CalculationRequest, options: CalculateOptions): { fact: Fact } | { error: string } {
  const { reader } = options;
  request = withCount(request, options.facts);
  const known = options.facts.filter((fact) => fact.derived === undefined).map((fact) => ({ fact, plain: canonicalFact(fact, reader) }));
  const from: Array<(typeof known)[number]> = [];
  const names = (fact: Fact) => (fact.subject === undefined ? [] : [fact.subject, ...(fact.aliases ?? [])].map(low));
  const subjects = new Set(known.flatMap(({ plain }) => names(plain)));
  for (const figure of request.figures) {
    const named = `${figure.value}${figure.unit ? ` ${figure.unit}` : ''}${figure.of ? ` of ${figure.of}` : ''}`;
    const of = figure.of === undefined ? undefined : subjects.has(low(figure.of)) ? low(figure.of) : bare(figure.of);
    const fits = known.filter(({ plain }) => {
      if (Math.abs(plain.value - figure.value) > 1e-9 * Math.max(1, Math.abs(plain.value))) return false;
      if (figure.unit !== undefined && plain.unit !== undefined && reader.unitId(figure.unit) !== plain.unit) return false;
      // Without a name of its own, "20 ml of Campari" names the part.
      const asPart = of !== undefined && !subjects.has(of) && isPart(plain, figure.of!);
      if (of !== undefined && plain.subject !== undefined && !names(plain).includes(of) && !asPart) return false;
      return figure.what === undefined || asPart || isPart(plain, figure.what);
    });
    const different = new Map(fits.map((fit) => [JSON.stringify([low(fit.plain.label), fit.plain.subject, aspectOf(fit.plain)[0], fit.plain.unit, fit.plain.per]), fit]));
    if (different.size === 0) {
      if (options.facts.some((fact) => fact.derived !== undefined && fact.value === figure.value)) return { error: `${named} is already a result, and results are not calculated with. State the results you have.` };
      const near = known.filter(({ plain }) => plain.value === figure.value && (figure.unit === undefined || plain.unit === undefined || reader.unitId(figure.unit) === plain.unit));
      const hint = near.length > 0 ? ` It is stated for: ${[...new Set(near.map(({ plain }) => nameOf(plain)))].slice(0, 6).join('; ')}. Name it with "of" and "what".` : ' Use the figures exactly as you were given them.';
      return { error: `No source states ${named}.${hint}` };
    }
    if (different.size > 1) return { error: `${named} could be several figures. Say which with "of" and "what": ${[...different.values()].slice(0, 6).map(({ plain }) => nameOf(plain)).join('; ')}.` };
    from.push([...different.values()][0]!);
  }
  const facts = from.map(({ fact }) => fact);
  const plain = from.map((entry) => entry.plain);
  const [first] = plain as [Fact, ...Fact[]];
  const { op } = request;
  const pair = op === 'difference' || op === 'sum';
  if (op === 'difference' ? facts.length !== 2 : op === 'sum' ? facts.length < 2 : facts.length !== 1) return { error: `"${op}" takes ${op === 'difference' ? 'exactly 2 figures' : op === 'sum' ? '2 figures or more' : '1 figure and a count'}.` };
  if (new Set(facts).size < facts.length) return { error: 'The same figure is named twice.' };
  if (plain.some((fact) => fact.unit !== first.unit)) return { error: 'The figures have different units.' };
  if (plain.some((fact) => fact.per !== first.per)) return { error: 'The figures are for different periods, and no source converts them.' };
  if (first.unit === 'percent' && op !== 'difference') return { error: 'Percentages can not be added, multiplied or divided here.' };

  const count = request.count;
  let per = first.per;
  if (!pair) {
    if (count === undefined || !Number.isInteger(count) || count < 1) return { error: `"${op}" needs a whole count.` };
    const nouns = nounsOf(count, options, known.map((entry) => entry.plain));
    if (nouns === undefined) return { error: `Neither the user nor a source gives the count ${count}. Ask for it.` };
    if (per !== undefined && !TIMES.has(per)) {
      if (op === 'divide') return { error: `The figure is already per ${per}.` };
      if (nouns.length > 0 && !nouns.some((noun) => noun === per || periodId(noun) === per)) return { error: `The figure is per ${per}, and ${count} counts something else.` };
      per = undefined;
    }
  }
  const aspects = plain.map((fact) => aspectOf(fact)[0]);
  const sameKind = aspects.every((aspect) => aspect === aspects[0]) && (aspects[0] !== undefined || plain.every((fact) => low(fact.label) === low(first.label)));
  const verdict = options.allow ? options.allow({ op, from: facts, count: pair ? undefined : count, sameKind }) : sameKind || 'These are different kinds of figures and can not be compared or added.';
  if (verdict !== true) return { error: verdict };
  if (op === 'difference') {
    if (plain[0]!.value === plain[1]!.value) return { error: 'The two are equal: say so without a figure.' };
    if (plain[0]!.value < plain[1]!.value) facts.reverse();
  }
  const value = compute(op, facts.map((fact) => fact.value), count, first.unit);
  if (op === 'divide' && value === 0) return { error: 'The result is too small to state.' };
  const derived: Derivation = { op, from: facts, ...(pair ? {} : { count }) };
  const unit = op === 'difference' && first.unit === 'percent' ? 'percentage point' : first.unit;
  return {
    fact: {
      label: plain.every((fact) => fact.label === first.label) ? first.label : plain.map((fact) => fact.label).join(', '),
      value,
      ...(unit === undefined ? {} : { unit }),
      ...(per === undefined ? {} : { per }),
      derived,
    },
  };
}

/** What the count counts, as far as it was said; undefined when neither the user nor a fact gives it. */
function nounsOf(count: number, options: CalculateOptions, facts: readonly Fact[]): string[] | undefined {
  const all = quantities({ ...options.reader.options, bare: 'all' }).withNouns([...new Set(facts.flatMap((fact) => (fact.unit ? [fact.unit] : [])))]);
  const said = options.userMessages.flatMap((message) => all.read(message).filter((quantity) => !isDate(message, quantity.start, quantity.end))).filter((quantity) => quantity.values.includes(count));
  const counted = said.filter((quantity) => quantity.unit === undefined || !MEASURES.has(quantity.unit));
  const stated = facts.filter((fact) => fact.value === count && fact.unit !== undefined && !MEASURES.has(fact.unit));
  if (counted.length + stated.length === 0) return undefined;
  return [...counted, ...stated].flatMap((entry) => (entry.unit === undefined ? [] : [entry.unit]));
}

/** The calculation as a reader writes it: "2100 − 1676 = 424". */
export function formula(derived: Derivation, value: number, write: (value: number) => string = String): string {
  const values = derived.from.map((fact) => write(fact.value));
  const left = derived.op === 'difference' ? values.join(' − ') : derived.op === 'sum' ? values.join(' + ') : `${values[0]} ${derived.op === 'times' ? '×' : '÷'} ${derived.count}`;
  return `${left} = ${write(value)}`;
}
