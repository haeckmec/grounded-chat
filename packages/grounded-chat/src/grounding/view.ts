/**
 * The reading view: the text as a reader sees it once rendered, with a map back to the raw text. A
 * figure can't hide behind full-width or Arabic digits, zero-width characters, HTML entities, tags or
 * markdown marks inside a number ("1**7**00"), because the reader works on the view and the gate edits
 * the raw range behind it.
 */
export interface ReadingView {
  text: string;
  /** Raw index where each view character starts. */
  readonly starts: number[];
  /** Raw index just past each view character. */
  readonly ends: number[];
}

// Zero-width, bidi control, soft hyphen, variation selectors, and the tag block used to smuggle text.
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/u;
const VULGAR = /[¼½¾⅐-⅞]/u;
const RAISED = /[⁰¹²³⁴-⁹₀-₉]/u;
const ENTITY = /^&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}));/iu;
const NAMED: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", euro: '€', pound: '£', yen: '¥', cent: '¢', percnt: '%', dollar: '$', shy: '', thinsp: ' ', ensp: ' ', emsp: ' ', zwnj: '', zwj: '', comma: ',', period: '.', half: '½', frac12: '½', frac14: '¼', frac34: '¾', minus: '-', ndash: '–', mdash: '—' };
const TAG = /^<(?:!--[\s\S]{0,400}?-->|\/?[a-z][^<>]{0,400}>)/iu;
// Cyrillic and Greek letters that look Latin, so "45 оz" with a Cyrillic "о" reads as it looks.
const LOOKALIKES: Record<string, string> = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', ο: 'o', Ε: 'E', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Α: 'A', Β: 'B' };

// "[50 ml](/items/blend)": a reader sees "50 ml", so the address goes, or it would hide the unit and name things nobody reads.
export const ADDRESS = /^\]\((?:[^()\s]|\([^()\s]*\))*(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\)/u;

const LETTER_DIGITS: Record<string, string> = { O: '0', o: '0', l: '1', I: '1' };

function digitOf(codePoint: number): string {
  let below = 0;
  while (below < 60 && /\p{Nd}/u.test(String.fromCodePoint(codePoint - below - 1))) below++;
  return String(below % 10);
}

/** A name without its accents: people and models write "Creme" for "Crème". */
export const withoutAccents = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');

/** Builds the view of one piece of text. */
export function readingView(raw: string): ReadingView {
  let text = '';
  const starts: number[] = [];
  const ends: number[] = [];
  const put = (shown: string, from: number, to: number) => {
    for (let i = 0; i < shown.length; i++) {
      starts.push(from);
      ends.push(to);
    }
    text += shown;
  };
  let brackets = 0;
  for (let at = 0; at < raw.length; ) {
    const codePoint = raw.codePointAt(at)!;
    const char = String.fromCodePoint(codePoint);
    const next = at + char.length;
    if (codePoint < 128) {
      const before = raw[at - 1] ?? '';
      const after = raw[next] ?? '';
      if (char === '&') {
        const entity = ENTITY.exec(raw.slice(at, at + 12));
        if (entity) {
          const code = entity[1] ? Number(entity[1]) : entity[2] ? parseInt(entity[2], 16) : undefined;
          const decoded = code !== undefined ? (code > 0 && code < 0x110000 && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '') : NAMED[entity[3]!.toLowerCase()];
          if (decoded !== undefined) {
            if (decoded) put(readOne(decoded), at, at + entity[0].length);
            at += entity[0].length;
            continue;
          }
        }
      }
      if (char === '[') brackets++;
      if (char === ']' && brackets > 0) {
        brackets--;
        const address = after === '(' ? ADDRESS.exec(raw.slice(at, at + 2100)) : null;
        if (address) {
          at += address[0].length;
          continue;
        }
      }
      if (char === '<') {
        const tag = TAG.exec(raw.slice(at, at + 410));
        if (tag) {
          if (/^<\/?(?:br|p|div|li|td|th|tr)\b/iu.test(tag[0])) put(' ', at, at + tag[0].length);
          at += tag[0].length;
          continue;
        }
      }
      const mark =
        char === '*' ||
        char === '`' ||
        (char === '~' && (before === '~' || after === '~')) ||
        (char === '\\' && /[!-/:-@[-`{-~]/.test(after)) ||
        (char === '_' && (!/[\p{L}\d]/u.test(before) || !/[\p{L}\d]/u.test(after) || (/\d/.test(before) && /\d/.test(after))));
      // "5O0" and "1l0" read as 500 and 110.
      const letter = /\d$/.test(text) && /\d/.test(after) ? LETTER_DIGITS[char] : undefined;
      if (!mark) put(letter ?? char, at, next);
      at = next;
      continue;
    }
    if (!INVISIBLE.test(char)) {
      if (RAISED.test(char)) {
        // A raised digit after a digit is a power or a footnote: marked, so the number before it is not read as plain.
        if (/\d$/.test(text)) put(`^${char.normalize('NFKC')}`, at, next);
        // "m²" keeps its square: without it, an area reads as a length.
        else if ((char === '²' || char === '³') && /(?:m|ft|yd)$/iu.test(text)) put(char, at, next);
        // One raised digit on a word is a footnote; several are a number.
        else if (!/\p{L}$/u.test(text) || RAISED.test(raw[next] ?? '')) put(char.normalize('NFKC'), at, next);
      } else put(readOne(char), at, next);
    }
    at = next;
  }
  return { text, starts, ends };
}

function readOne(char: string): string {
  const codePoint = char.codePointAt(0)!;
  if (codePoint < 128 || VULGAR.test(char)) return char;
  const like = LOOKALIKES[char];
  if (like) return like;
  if (/\p{Nd}/u.test(char)) return digitOf(codePoint);
  if (/\s/u.test(char) && char !== '\n') return ' ';
  if (char === '−' || char === '‑' || char === '‐' || char === '﹣' || char === '－') return '-';
  if (char === '’' || char === 'ʼ') return "'";
  return char.normalize('NFKC');
}
