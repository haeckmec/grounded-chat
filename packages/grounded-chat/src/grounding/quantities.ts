import { findWordNumbers, ONE_WORDS } from './number-words.js';
import { PERIODS, SHARED_NAMES, UNITS, type UnitDefinition, type UnitFamily } from './units.js';
import { readingView, type ReadingView } from './view.js';

/** One figure a text states, with what it is measured in and what it is counted over. */
export interface Quantity {
  /** Range in the raw text, unit and period included. */
  start: number;
  end: number;
  /** As a reader sees it, such as "1,676.00 EUR a year". */
  text: string;
  /**
   * The value, or every value the writing allows ("1.676" is 1676 or 1.676). Empty for a number the
   * reader sees but can't evaluate, such as a power; nothing ever supports that one.
   */
  values: number[];
  /** The canonical unit, when the text names one. */
  unit?: string | undefined;
  /** What it is counted over: `month`, `year`, `person`. */
  per?: string | undefined;
  /** True when the period stands before the figure ("the annual plan costs ..."), which is a weaker sign. */
  loosePer?: boolean | undefined;
}

/** Settings of `quantities`; plain data, so a receipt can carry them. */
export interface QuantityOptions {
  /** Which units to read; all when absent. A figure in any other known unit, such as "365 days" for a reader of money, is then left alone. */
  families?: readonly UnitFamily[];
  /** Things this pack counts, by canonical name, with every way they are written: `{ guest: ['guests', 'people'] }`. */
  nouns?: Readonly<Record<string, readonly string[]>>;
  /**
   * Numbers without a unit: `large` reads those of 100 or more that are not a calendar year, `all`
   * reads every one, `none` skips them. `large` when absent.
   */
  bare?: 'all' | 'large' | 'none';
}

/** Reads the figures of a text. The gate, a receipt's recheck and `factsFromText` share one, so they never disagree. */
export interface QuantityReader {
  readonly options: QuantityOptions;
  read(raw: string, view?: ReadingView): Quantity[];
  /** The unit a word names, such as `EUR` for "€"; the word itself when the reader doesn't know it. */
  unitId(word: string): string;
  /** The same reader, also counting these nouns. */
  withNouns(nouns: readonly string[]): QuantityReader;
  /** Whether a figure and a fact state the same amount: `same`, `converted` by an exact factor, or not at all. */
  compare(value: number, unit: string, factValue: number, factUnit: string): 'same' | 'converted' | undefined;
}

// The micro sign and the Greek letter look the same and are two characters; one form for both.
// Japanese and Chinese set no space around a figure: "ジン45mlを". Their letters end a unit, and a number after one is no code.
const CJK = String.raw`\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー`;
const CJK_AHEAD = new RegExp(`[${CJK}]$`, 'u');
const WORD_ENDS = `(?!(?![${CJK}])[\\p{L}\\d²³])`;
const keyOf = (word: string) => word.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/ /g, '\\s');
/** Units that are also everyday words, or the end of one. */
const SMALL_WORDS: ReadonlySet<string> = new Set(['to', 'an', 'go', 'mo', 'h', 's', 'pm', 'el', 'fr.']);

const oneOf = (words: readonly string[]) => [...new Set(words)].sort((a, b) => b.length - a.length).map(escape).join('|');

const SCALE_WORDS: Record<string, number> = {
  k: 1e3, thousand: 1e3, tausend: 1e3, mille: 1e3, mio: 1e6, mn: 1e6, million: 1e6, millions: 1e6, millionen: 1e6, bn: 1e9, billion: 1e9, billions: 1e9, mrd: 1e9, md: 1e9,
  milliard: 1e9, milliards: 1e9, milliarde: 1e9, milliarden: 1e9, dozen: 12,
};
const FRACTIONS: Record<string, number> = { '½': 1 / 2, '¼': 1 / 4, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5, '⅙': 1 / 6, '⅚': 5 / 6, '⅐': 1 / 7, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8, '⅑': 1 / 9, '⅒': 1 / 10 };
const FRACTION = `[${Object.keys(FRACTIONS).join('')}]`;

// Grouped thousands, a plain or decimal number, "1 1/2", "1/2" or a vulgar fraction. Digits glued to a
// word or another number are read too; `isCode` then sorts out "PLAN-01" and "v2.1" and keeps "EUR1700" and "30-60 ml".
const NUMBER = new RegExp(
  String.raw`(?<!\d|\d[.,'])([-+](?=\d))?(?:(\d+)\s(\d)\/(\d{1,2})(?![\d/])|(\d)\/(\d{1,2})(?![\d/])|(\d{1,3}(?:[.,' ]\d{3})+(?!\d)(?:[.,]\d{1,2}(?!\d))?|\d+(?:[.,]\d+)*)\s?(${FRACTION})?|(${FRACTION}))(e[+-]?\d{1,2}(?![\p{L}\d]))?(\^\S*)?`,
  'giu',
);
const SCALE = new RegExp(String.raw`^(?:\s?(k|bn|mn|mio\.?|mrd\.?|md)(?![\p{L}\d])|\s(thousand|tausend|mille|millions?|millionen|milliards?|milliarden?|billions?|dozen)(?![\p{L}\d]))`, 'iu');

// Dates, clock times and phone numbers are not figures a tool has to back.
const NOT_FIGURES = [
  // "The 1870s" is a decade, and "it takes 1800s" is seconds.
  /(?<=(?<!\p{L})(?:the|early|late|mid|since)[\s-])(?:1[1-9]|20)\d0['’]?s(?![\p{L}\d])/giu,
  /(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/g,
  /(?<![\d/.])\d{1,2}([/.])\d{1,2}\1(?:\d{4}|\d{2})(?!\d)/g,
  /(?<![\d:])\d{1,2}:\d{2}(?::\d{2})?(?![\d:])(?:\s?[ap]\.?m\b)?/gi,
  /(?<![\p{L}\d])\d{1,2}\s?[ap]\.?m\b\.?/giu,
  /(?<!\d)\d{1,2}\s?h\s?\d{2}(?!\d)/g,
  /(?<=(?<!\p{L})(?:à|dès|vers|jusqu'à|avant|après|à partir de|um|gegen|ab|bis)\s)\d{1,2}\s?(?:h|uhr)(?![\p{L}\d])/giu,
  /(?<![\d€$£])(?:\+\d|0\d|\(0)[\d\s()./-]{6,}\d/g,
  /(?<!\d)\d{1,4}-\d{2,4}-\d{2,4}(?:-\d{2,4})?(?!\d)/g,
  /(?<!\d)100\s?%\s(?:sure|certain|safe|sicher|sûre?s?|certaine?s?)(?!\p{L})/giu,
];
// "12:50 EUR" and "+1 700 000 EUR" are prices that look like a time and a phone number.
const MONEY_WORDS = oneOf(UNITS.filter((each) => each.family === 'money').flatMap((each) => each.words));
const MONEY_BEHIND = new RegExp(String.raw`^\s?(?:${MONEY_WORDS})(?![\p{L}\d]|\s?\d)`, 'iu');
const MONEY_AHEAD = new RegExp(String.raw`(?<![\p{L}\d]|\d\s)(?:${MONEY_WORDS})\s?$`, 'iu');
// "Error 404", "ISO 27001", "Room 214": the number is a name.
const NUMBERED = /(?<!\p{L})(?:error|http|iso|din|port|room|ticket|train|flight|bus|line|platform|gate|vol|zug|flug|linie|gleis|ligne|page|article|section|erreur|chambre|fehler|zimmer|seite|§)\s(?:no\.?\s|nr\.?\s|n°\s?)?$/iu;
// "€290, monthly €29": the word belongs to the figure after it.
const FIGURE_NEXT = new RegExp(String.raw`^\s?:?\s?(?:(?:only|just|about|at|for|nur|für|seulement|à|sont?|sind)\s)?(?:${MONEY_WORDS})?\s?\d`, 'iu');
const ODD_PERIOD = /^\s?(?:(?:per|par|pro|je)\s|\/\s?)(?!(?:our|the|your|this|se|la|le|carte|virement|chèque|avance|rapport|défaut|exemple|example|forma|email|e-mail|post|card|transfer)(?!\p{L}))(\p{L}[\p{L}-]{2,})|^\s((?:twice|\d+\stimes|zweimal|deux\sfois|every\s(?:\d+|\p{L}+))\s(?:an?\s|per\s|par\s|pro\s|im\s)?\p{L}+)/iu;

// A discount without a digit in it. "Free" is left out: "cancel free of charge" is mostly said of things no tool prices.
const HALF_PRICE = /(?<!\p{L})(?:half[- ]price|half (?:the|their|its) (?:usual |normal |regular |full )?price|(?:zum )?halbe[nr]? preis|(?:à )?moitié prix|demi-tarif)(?!\p{L})/giu;

interface Token {
  start: number;
  end: number;
  values: number[];
  unit?: string | undefined;
  per?: string | undefined;
  loosePer?: boolean | undefined;
  /** True when a phrase such as "a year" follows, which no calendar year is followed by. */
  rate?: boolean;
  /** Where the word behind `loosePer` stands. */
  looseAt?: number;
  words?: string[];
}

/** A reader for figures with units. Every unit in `UNITS` is known without configuration. */
export function quantities(options: QuantityOptions = {}): QuantityReader {
  const families = options.families;
  const nouns = Object.entries(options.nouns ?? {});
  const units: UnitDefinition[] = [
    ...nouns.map(([id, words]): UnitDefinition => ({ id, family: 'count', kind: `count:${id}`, words: [id, ...words] })),
    ...UNITS.filter((definition) => !families || families.includes(definition.family)),
  ];
  const byWord = new Map<string, UnitDefinition>();
  for (const definition of units) for (const word of definition.words) if (!byWord.has(keyOf(word))) byWord.set(keyOf(word), definition);
  const byId = new Map(units.map((definition) => [definition.id, definition]));
  const find = (written: string) => byWord.get(keyOf(written));

  const unitWords = units.flatMap((definition) => definition.words);
  const nounWords = nouns.flatMap(([id, words]) => [id, ...words]);
  // One-letter and two-letter units need care: "5 m" yes, "5 to 10" no (TB in French is "To").
  const AFTER = new RegExp(String.raw`^(\s?-?\s?)(${oneOf(unitWords) || '(?!)'})${WORD_ENDS}`, 'iu');
  const skipped = families ? UNITS.filter((definition) => !families.includes(definition.family)).flatMap((definition) => definition.words) : [];
  const SKIPPED = skipped.length > 0 ? new RegExp(String.raw`^\s?-?\s?(${oneOf(skipped)})${WORD_ENDS}`, 'iu') : undefined;
  const NOUN_LATER = nounWords.length > 0 ? new RegExp(String.raw`^(?:\s(?!(?:and|or|of|to|in|on|at|for|per|the|a|from|with|et|ou|de|des|du|à|und|oder|von|zu|der|die|das)\s)\p{L}[\p{L}-]*){1,2}\s(${oneOf(nounWords)})(?![\p{L}\d])`, 'iu') : undefined;
  const prefixes = units.flatMap((definition) => definition.prefix ?? []);
  const BEFORE = prefixes.length > 0 ? new RegExp(String.raw`(?<![\p{L}])(${oneOf(prefixes)})\s?-?$`, 'iu') : undefined;
  const periodWords = Object.entries(PERIODS);
  const PER_AFTER = new RegExp(String.raw`^[\s,(]{0,2}(?:(?:(?:once|einmal|une\sfois)\s)?(?:${oneOf(periodWords.flatMap(([, p]) => p.after.filter((w) => w.length > 2)))}|${oneOf(periodWords.flatMap(([, p]) => p.adjective))})(?![\p{L}\d]|\s(?:later|before|after|ago|from|earlier|prochain|dernier|suivant|plus|avant|après|später|vorher|zuvor|danach))|\/\s?(?:${oneOf([...periodWords.map(([id]) => id), ...periodWords.flatMap(([, p]) => p.after.map((w) => w.split(' ').at(-1)!))])})(?![\p{L}\d]))`, 'iu');
  const PER_LATER = new RegExp(String.raw`^[^\d,;.!?\n]{0,40}?\s(${oneOf(periodWords.flatMap(([, p]) => p.after.filter((w) => /^(?:every|each|per|par|pro|je)\s/.test(w))))})(?![\p{L}\d])`, 'iu');
  const PER_BEFORE = new RegExp(String.raw`(?<![\p{L}\d])(${oneOf(periodWords.flatMap(([, p]) => [...p.adjective, ...p.after.filter((w) => w.includes(' '))]))})(?![\p{L}\d])`, 'giu');
  // "per m²", "pro kWh": counted over a unit. "per 100 g" is the amount a label's figures refer to, and no figure of its own.
  const PER_UNIT = new RegExp(String.raw`^\s?(?:(?:per|pro|par|je|le|the|a)\s|\/\s?)(${oneOf(units.filter((each) => ['area', 'energy', 'mass', 'volume', 'length', 'data'].includes(each.family)).flatMap((each) => each.words)) || '(?!)'})(?![\p{L}\d²³])`, 'iu');
  const periodOf = (phrase: string): string | undefined => {
    const wanted = phrase.toLowerCase().replace(/\s+/g, ' ').replace(/^[\s,(]+/, '').replace(/^(?:once|einmal|une fois) /, '');
    const bare = wanted.startsWith('/') ? wanted.slice(1).trim() : undefined;
    return periodWords.find(([id, p]) => (bare !== undefined ? id === bare || p.after.some((w) => w === bare || w.endsWith(` ${bare}`)) : p.after.includes(wanted) || p.adjective.includes(wanted)))?.[0];
  };
  const bareRule = options.bare ?? 'large';

  function read(raw: string, view: ReadingView = readingView(raw)): Quantity[] {
    let text = view.text;
    for (const pattern of NOT_FIGURES) text = text.replace(pattern, (match: string, ...rest: unknown[]) => {
      const offset = rest.find((value) => typeof value === 'number') as number;
      const end = offset + match.length;
      const priced = MONEY_BEHIND.test(text.slice(end, end + 24)) || MONEY_AHEAD.test(text.slice(Math.max(0, offset - 24), offset));
      return priced ? match : 'x'.repeat(match.length);
    });
    const tokens: Token[] = [];

    for (const match of text.matchAll(NUMBER)) {
      const [whole, sign, mixedWhole, mixedTop, mixedBottom, top, bottom, core, fraction, loneFraction, exponent, power] = match;
      let values: number[];
      if (mixedWhole) values = [Number(mixedWhole) + Number(mixedTop) / Number(mixedBottom)];
      else if (top) values = [Number(top) / Number(bottom)];
      else if (loneFraction) values = [FRACTIONS[loneFraction]!];
      else values = numberValues(core!).map((value) => value + (fraction ? FRACTIONS[fraction]! : 0));
      if (exponent) values = values.map((value) => value * 10 ** Number(exponent.slice(1)));
      if (power) values = [];
      if (sign === '-') values = values.map((value) => -value);
      let end = match.index + whole.trimEnd().length;
      const scale = SCALE.exec(text.slice(end, end + 14));
      // "€5m" is millions; "5 m" is metres.
      const million = /^\s?M(?![\p{L}\d])/u.exec(text.slice(end, end + 4)) ?? (MONEY_AHEAD.test(text.slice(Math.max(0, match.index - 8), match.index)) ? /^m(?![\p{L}\d])/u.exec(text.slice(end, end + 3)) : null);
      if (million) {
        values = values.map((value) => value * 1e6);
        end += million[0].length;
      } else if (scale) {
        // "3,900 thousand": English groups thousands with a comma, so 3.9 is no reading of it.
        if (/^\d{1,3},\d{3}$/u.test(core ?? '') && /thousand|million$|millions$|billion|k$/iu.test(scale[0]) && !/^\sde\s|^\sd'/u.test(text.slice(end + scale[0].length))) values = values.slice(0, 1);
        values = values.map((value) => value * SCALE_WORDS[(scale[1] ?? scale[2])!.toLowerCase().replace('.', '')]!);
        end += scale[0].length;
        // "1,5 million d'euros", "2 millions of them": the unit stands one small word further on.
        const link = /^\s(?:de\s|d['’]|of\s)(?=\p{L})/u.exec(text.slice(end, end + 6));
        if (link && AFTER.test(text.slice(end + link[0].length, end + link[0].length + 40))) end += link[0].length;
      }
      tokens.push(withUnit({ start: match.index, end, values: values.filter(Number.isFinite) }, text));
    }
    for (const match of text.matchAll(HALF_PRICE)) tokens.push({ start: match.index, end: match.index + match[0].length, values: [50], unit: 'percent' });
    for (const word of findWordNumbers(text)) {
      if (tokens.some((token) => token.start < word.end && word.start < token.end)) continue;
      const token = withUnit({ start: word.start, end: word.end, values: [word.value], words: word.words }, text);
      if (word.words.length === 1) {
        // "a month", "one of them", "eine Person": an article. Money and poured measures are counted.
        const family = token.unit ? byId.get(token.unit)?.family : undefined;
        if (ONE_WORDS.has(word.words[0]!) && family !== 'money' && family !== 'volume') continue;
      }
      tokens.push(token);
    }
    tokens.sort((a, b) => a.start - b.start);

    // "1888 euros and thirteen cents" is one amount.
    for (let i = 0; i + 1 < tokens.length; i++) {
      const whole = tokens[i]!;
      const rest = tokens[i + 1]!;
      const [part] = rest.values;
      if (rest.unit !== 'cent' || part === undefined || part >= 100 || part < 0 || !Number.isInteger(part)) continue;
      if (whole.unit === 'cent' || byId.get(whole.unit ?? '')?.family !== 'money' || whole.values.length === 0 || !whole.values.every(Number.isInteger)) continue;
      if (!/^\s?(?:(?:and|et|und)\s)?$/iu.test(text.slice(whole.end, rest.start))) continue;
      Object.assign(whole, { end: rest.end, values: whole.values.map((value) => Number((value + part / 100).toFixed(2))), per: rest.per ?? whole.per, loosePer: rest.per ? rest.loosePer : whole.loosePer, looseAt: rest.per ? rest.looseAt : whole.looseAt });
      tokens.splice(i + 1, 1);
    }

    // In "189 EUR a year with an excess of 300 EUR" the year belongs to the first figure alone.
    for (const token of tokens) {
      const at = token.looseAt;
      if (at === undefined || !tokens.some((other) => other !== token && other.start <= at && at < other.end)) continue;
      token.per = undefined;
      token.loosePer = undefined;
    }

    // "20 to 40 seconds", "€20–40": the end without a unit takes the other one's.
    for (let i = 0; i + 1 < tokens.length; i++) {
      const low = tokens[i]!;
      const high = tokens[i + 1]!;
      if (!/^\s?(?:to|and|or|bis|und|oder|à|et|ou|–|—|-|\/)\s?$/iu.test(text.slice(low.end, high.start))) continue;
      if (!low.unit && high.unit) Object.assign(low, { unit: high.unit, per: low.per ?? high.per });
      else if (low.unit && !high.unit) Object.assign(high, { unit: low.unit, per: high.per ?? low.per });
      if (low.unit === high.unit) low.per ??= high.per;
    }

    let last: Token | undefined;
    const kept = tokens.filter((token) => {
      const inside = last !== undefined && token.start < last.end;
      const good = !inside && counts(token, text) && !isBasis(token, text) && !isCode(token, text, last);
      if (good) last = token;
      return good;
    });
    return kept.map((token) => ({
      start: view.starts[token.start] ?? 0,
      end: view.ends[token.end - 1] ?? raw.length,
      text: view.text.slice(token.start, token.end),
      values: token.values,
      unit: token.unit,
      per: token.per,
      loosePer: token.loosePer,
    }));
  }

  /** Digits glued to something: a code unless a unit follows, or it is the far end of a range. */
  function isCode(token: Token, text: string, previous: Token | undefined): boolean {
    const ahead = text.slice(Math.max(0, token.start - 2), token.start);
    if (/(?<!\d|[\p{L}])\dx$/iu.test(text.slice(Math.max(0, token.start - 3), token.start))) return !token.unit;
    const family = token.unit ? byId.get(token.unit)?.family : undefined;
    if (CJK_AHEAD.test(ahead)) return false;
    if (/\p{L}$/u.test(ahead)) return family !== 'money' && family !== 'percent';
    if (/\d[-/]$/u.test(ahead) && previous?.end === token.start - 1) return false;
    return /[\p{L}\d][-./]$|\d:$|[_#]$/u.test(ahead) && !token.unit;
  }

  function isBasis(token: Token, text: string): boolean {
    const family = token.unit ? byId.get(token.unit)?.family : undefined;
    return (family === 'mass' || family === 'volume') && [1, 100].includes(token.values[0] ?? 0) && /(?<!\p{L})(?:per|pour|je|pro|par)\s$/iu.test(text.slice(Math.max(0, token.start - 6), token.start));
  }

  /** "2500 to insure" is no amount of data: a word that is also a small word counts as no unit here. */
  function otherUnit(rest: string): boolean {
    const written = SKIPPED?.exec(rest)?.[1];
    return written !== undefined && !SMALL_WORDS.has(written.toLowerCase());
  }

  function counts(token: Token, text: string): boolean {
    if (token.unit) return true;
    if (bareRule === 'none' || otherUnit(text.slice(token.end, token.end + 40))) return false;
    if (bareRule === 'all') return !(token.words?.length === 1 && ONE_WORDS.has(token.words[0]!));
    if (token.values.length === 0) return true;
    if (NUMBERED.test(text.slice(Math.max(0, token.start - 16), token.start)) || /^-bit(?!\p{L})/iu.test(text.slice(token.end, token.end + 5))) return false;
    return token.values.some((value) => Math.abs(value) >= 100) && (token.rate === true || !token.values.every((value) => Number.isInteger(value) && value >= 1900 && value < 2100));
  }

  function withUnit(token: Token, text: string): Token {
    const rest = text.slice(token.end, token.end + 60);
    const after = AFTER.exec(rest);
    const before = BEFORE?.exec(text.slice(Math.max(0, token.start - 8), token.start));
    const written = after?.[2] ?? '';
    // "5 to 10" is a range and "10 an hour" a rate; neither "to" nor "an" is a unit there.
    const isUnit = after && !(SMALL_WORDS.has(written.toLowerCase()) && !unitFits(written, rest.slice(after[0].length))) && !(/^[€$£]$/u.test(written) && /^\s/u.test(after[1]!) && /^\d/u.test(rest.slice(after[0].length)));
    if (before) {
      token.unit = find(before[1]!)?.id;
      token.start -= before[0].length;
      // "$45 USD" and "€45 EUR" name the currency twice.
      if (isUnit && find(written)?.family === 'money') {
        token.unit = find(written)!.id === token.unit || before[1] === '$' ? find(written)!.id : 'mixed currencies';
        token.end += after[0].length;
      }
    } else if (isUnit) {
      token.unit = find(written)!.id;
      token.end += after[0].length;
    } else {
      const later = NOUN_LATER?.exec(rest);
      if (later) token.unit = find(later[1]!)?.id;
    }
    // "-20 %" is how a discount of 20 percent is written.
    if (token.unit === 'percent') token.values.push(...token.values.filter((value) => value < 0).map((value) => -value));
    if (token.unit || token.values.some((value) => value >= 100)) {
      const family = token.unit ? byId.get(token.unit)?.family : undefined;
      let per = PER_AFTER.exec(text.slice(token.end, token.end + 40));
      if (per && /^\s?[,(]/u.test(per[0]) && FIGURE_NEXT.test(text.slice(token.end + per[0].length, token.end + per[0].length + 40))) per = null;
      const perUnit = PER_UNIT.exec(text.slice(token.end, token.end + 40));
      if (per) {
        token.per = periodOf(per[0]);
        token.rate = /\s/u.test(per[0].replace(/^[\s,(]+/u, ''));
        token.end += per[0].length;
      } else if (perUnit) {
        token.per = find(perUnit[1]!)?.id;
        token.end += perUnit[0].length;
      } else {
        const clause = /[^,;.!?\n]*$/u.exec(text.slice(Math.max(0, token.start - 120), token.start))?.[0] ?? '';
        const named = [...clause.matchAll(PER_BEFORE)].at(-1);
        const later = PER_LATER.exec(text.slice(token.end, token.end + 60));
        const odd = family === 'money' ? ODD_PERIOD.exec(text.slice(token.end, token.end + 40)) : null;
        if (odd) {
          // "1676 EUR per employee": counted over something the reader has no name for, so nothing confirms it.
          token.per = (odd[1] ?? odd[2])!.toLowerCase();
          token.loosePer = true;
          token.end += odd[0].length;
        } else if (named && (family === 'money' || family === 'data')) {
          token.per = periodOf(named[1]!);
          token.loosePer = true;
          token.looseAt = token.start - clause.length + named.index;
        } else if (later) {
          token.per = periodOf(later[1]!);
          token.loosePer = true;
        }
      }
    }
    return token;
  }

  function unitFits(written: string, rest: string): boolean {
    const word = written.toLowerCase();
    if (word === 'to' || word === 'an' || word === 'go') return written !== word && !/^\s*\d/.test(rest);
    if (word === 'mo') return written === 'Mo';
    if (word === 'pm') return false;
    if (word === 'el') return written !== 'el';
    return true;
  }

  const extended = new Map<string, QuantityReader>();
  const reader: QuantityReader = {
    options,
    read,
    unitId: (word) => find(word)?.id ?? word,
    withNouns(more) {
      const extra = more.filter((noun) => !byWord.has(keyOf(noun)));
      if (extra.length === 0) return reader;
      // Building a reader compiles its patterns, about a millisecond; a server asks for the same few on every turn.
      const key = extra.map(keyOf).join('\n');
      const known = extended.get(key);
      if (known) return known;
      const added = Object.fromEntries(extra.map((noun) => [noun, pluralsOf(noun)]));
      const made = quantities({ ...options, nouns: { ...options.nouns, ...added } });
      if (extended.size < 50) extended.set(key, made);
      return made;
    },
    compare(value, unit, factValue, factUnit) {
      const from = byId.get(unit);
      const to = byId.get(factUnit);
      if ((from?.id ?? unit) === (to?.id ?? factUnit)) return equal(value, factValue) ? 'same' : undefined;
      if (from?.id === 'cent' && to?.family === 'money') return equal(value / 100, factValue) ? 'converted' : undefined;
      if (SHARED_NAMES[unit]?.includes(factUnit)) return equal(value, factValue) ? 'same' : undefined;
      if (!from?.factor || !to?.factor || from.kind !== to.kind) return undefined;
      return equal(value * from.factor, factValue * to.factor) ? 'converted' : undefined;
    },
  };
  return reader;
}

/** The values a written number can mean: a lone dot or comma before three digits groups thousands or marks decimals. */
function numberValues(written: string): number[] {
  const compact = written.replace(/[\s']/g, '');
  const separators = [...compact.matchAll(/[.,]/g)].map((match) => match[0]);
  if (separators.length === 0) return [Number(compact)];
  const last = Math.max(compact.lastIndexOf('.'), compact.lastIndexOf(','));
  const tail = compact.length - last - 1;
  const asDecimal = Number(`${compact.slice(0, last).replace(/[.,]/g, '')}.${compact.slice(last + 1)}`);
  const asWhole = Number(compact.replace(/[.,]/g, ''));
  if (separators.length === 1) return tail === 3 && !compact.startsWith('0') ? [asWhole, asDecimal] : [asDecimal];
  const grouped = /^\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*$/.test(compact);
  return [grouped ? asWhole : asDecimal];
}

function equal(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

function pluralsOf(noun: string): string[] {
  const word = noun.toLowerCase();
  const forms = new Set([word, `${word}s`, `${word}es`, `${word}e`, `${word}n`, `${word}en`]);
  if (word.endsWith('s')) forms.add(word.slice(0, -1));
  if (word.endsWith('es')) forms.add(word.slice(0, -2));
  if (word.endsWith('ies')) forms.add(`${word.slice(0, -3)}y`);
  if (word.endsWith('y')) forms.add(`${word.slice(0, -1)}ies`);
  if (word === 'people') forms.add('person').add('persons');
  if (word === 'person') forms.add('people');
  return [...forms];
}
