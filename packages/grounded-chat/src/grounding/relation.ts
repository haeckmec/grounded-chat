import type { Derivation } from './fact.js';
import type { Mention, Subjects } from './subjects.js';
import { findWordNumbers } from './number-words.js';
import { UNITS } from './units.js';

/**
 * How a sentence presents a calculated figure. `stated`: it says what the figure is, and rightly.
 * `unclear`: it says so, but not plainly between which two. `missing`: it gives the figure as
 * something's own. `wrong`: it says the opposite of what was calculated, or names something else.
 */
export type RelationRead = 'stated' | 'unclear' | 'missing' | 'wrong';

const words = (list: string) => list.trim().split(/\s*\|\s*/u).map((word) => word.replace(/ /g, String.raw`\s`)).join('|');
const LOWER = words(`cheaper|less expensive|less|lower|under|below|saved|in savings|off|günstiger|billiger|weniger|niedriger|gespart|moins chère?s?|moins élevée?s?|moins|de moins|d'économies?|安い|安く`);
const HIGHER = words(`more expensive|more|dearer|pricier|higher|above|over|extra|on top|teurer|höher|mehr|plus chère?s?|plus élevée?s?|de plus|plus|高い|高く`);
const EVEN = words(`difference|apart|gap|unterschied|differenz|de différence|d'écart|の差`);
const SAVES = words(`saves?|saving|savings|saved|spart|sparst|sparen|spare|ersparnis|économis\\p{L}*|économies?`);
const DIFFERENCE = words(`difference|gap|differ by|unterschied|differenz|différence|écart|差額|差`);

const ENDS = String.raw`(?![\p{L}\d])`;
const STARTS = String.raw`(?<![\p{L}\d])`;
// "424 EUR cheaper", "424 EUR a year less"; an "or less" after it is a range and no comparison.
const AFTER = new RegExp(String.raw`^[\s*_]{0,4}(?:(${LOWER})|(${HIGHER})|(${EVEN}))(?:${ENDS}|(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]))`, 'iu');
// "cheaper by 424 EUR", "teurer um 424", "moins chère de 424".
const BY = new RegExp(String.raw`${STARTS}(?:(${LOWER})|(${HIGHER}))\s(?:by|um|de)\s(?:about\s|only\s|just\s)?[*_]{0,3}$`, 'iu');
const SAVE_BEFORE = new RegExp(String.raw`${STARTS}(?:${SAVES})${ENDS}[^\d;.]{0,40}$`, 'iu');
const DIFFERENCE_BEFORE = new RegExp(String.raw`(?:${STARTS}(?:${DIFFERENCE})${ENDS}|差額?)[^\d;.]{0,60}$`, 'iu');
const TOTAL = new RegExp(String.raw`${STARTS}(?:${words('totals?|totalling|totaling|altogether|together|in all|all in|combined|sum|overall|insgesamt|zusammen|gesamt\\p{L}*|summe|ensemble|en tout|somme|totale|au total')})${ENDS}|合計|全部で`, 'iu');
const EACH = new RegExp(String.raw`${STARTS}(?:${words('each|apiece|a head|per head|per person|per guest|a person|everyone|every one|chacune?|par personne|par tête|jeder?|jedes|pro kopf|pro person|je person')})${ENDS}|一人|1人|ずつ`, 'iu');
const REFERENCE = new RegExp(String.raw`${STARTS}(?:${words("than|over|to|with|against|versus|vs\\.?|from|unlike|instead of|als|gegenüber|zu|mit|statt|anstelle von|von|que|à|au|qu'|de|contre|par rapport à|au lieu de|より")})\s(?:the\s|la\s|le\s|der\s|dem\s|die\s)?$`, 'iu');
// "compared with B" points to the other one, "with B" to the one the sentence is about.
const WITH_IT = new RegExp(String.raw`(?<!compared\s|comparison\s|vergleich\s|verglichen\s|comparée?\s)${STARTS}(?:${words('with|for|on|choosing|taking|mit|bei|für|avec|pour|to|zu|à')})\s(?:the\s|la\s|le\s|der\s|dem\s|die\s)?$`, 'iu');
const MEASURE = new RegExp(String.raw`^\s?-?(?:${[...new Set(UNITS.filter((unit) => unit.family === 'time' || unit.family === 'money' || unit.family === 'percent').flatMap((unit) => unit.words))].sort((a, b) => b.length - a.length).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})${ENDS}`, 'iu');
const JOINED = /^[\s*_]?(?:,|(?:,\s)?(?:and|plus|und|et|&|\+|と))\s?(?:the\s|la\s|le\s|die\s|der\s|das\s)?[*_]{0,2}$/iu;
const CLAUSE = /[;—()\n]|,(?!\d)|[.!?](?=\s)|\s(?:but|whereas|while|mais|tandis que|aber|während)\s/giu;

/** Reads whether the text says what a calculated figure is. */
export function readRelation(text: string, start: number, end: number, mentions: readonly Mention[], derived: Derivation, subjects: Subjects, carried: string | undefined): RelationRead {
  const named = mentions.filter((mention) => !mention.weak);
  let from = 0;
  let to = text.length;
  for (const mark of text.matchAll(CLAUSE)) {
    if (mark.index + mark[0].length <= start) from = mark.index + mark[0].length;
    else if (mark.index >= end) {
      to = mark.index;
      break;
    }
  }
  const clause = text.slice(from, to);
  const inClause = named.filter((mention) => mention.start >= from && mention.end <= to);
  const operands = [...new Set(derived.from.flatMap((fact) => (fact.subject === undefined ? [] : [subjects.idOf(fact.subject)])))];
  const names = [...new Set(inClause.map((mention) => mention.subject))];
  const foreign = names.some((name) => !operands.includes(name)) && operands.length > 0;

  if (derived.op === 'difference') {
    const before = text.slice(from, start);
    const beside = AFTER.exec(text.slice(end, to));
    const by = BY.exec(before);
    const way = beside?.[1] || by?.[1] ? 'lower' : beside?.[2] || by?.[2] ? 'higher' : SAVE_BEFORE.test(before) ? 'lower' : undefined;
    const even = !way && (beside?.[3] !== undefined || DIFFERENCE_BEFORE.test(before));
    if (!way && !even) return 'missing';
    if (foreign) return 'wrong';
    if (even) return names.length === 1 && operands.length === 2 ? 'unclear' : 'stated';
    if (operands.length !== 2) return 'unclear';
    const wanted = way === 'lower' ? operands[1]! : operands[0]!;
    const about = new Set<string>();
    const against = new Set<string>();
    for (const mention of inClause) {
      const ahead = text.slice(from, mention.start);
      const reference = mention.start >= end ? REFERENCE.test(ahead) && !WITH_IT.test(ahead) : REFERENCE.test(ahead) && !WITH_IT.test(ahead);
      (reference ? against : about).add(mention.subject);
    }
    if (about.size > 1 || against.size > 1) return 'unclear';
    const [one] = about;
    const [other] = against;
    if (one !== undefined && one === other) return 'unclear';
    if (one !== undefined) return one === wanted ? 'stated' : 'wrong';
    if (other !== undefined) return other === wanted ? 'wrong' : 'stated';
    const earlier = named.filter((mention) => mention.end <= from).at(-1)?.subject ?? carried;
    return earlier === wanted ? 'stated' : 'unclear';
  }

  if (foreign) return 'wrong';
  const each = EACH.test(text.slice(start, Math.min(to, end + 40))) || EACH.test(text.slice(from, start));
  const total = TOTAL.test(clause);
  if (derived.op === 'divide') return each ? 'stated' : 'missing';
  if (each) return 'wrong';
  if (derived.op === 'sum') {
    if (names.length > 0 && names.length < operands.length) return 'wrong';
    if (total) return 'stated';
    const list = inClause.filter((mention) => mention.end <= start);
    const joined = operands.length > 1 && names.length === operands.length && list.length === operands.length && list.every((mention, index) => index === 0 || JOINED.test(text.slice(list[index - 1]!.end, mention.start)));
    return joined ? 'stated' : 'missing';
  }
  return total || countStands(clause, derived.count!, start - from, end - from) ? 'stated' : 'missing';
}

/** Whether the count is written in the clause, and not as an amount of time or money. */
function countStands(clause: string, count: number, start: number, end: number): boolean {
  const spans = [...clause.matchAll(new RegExp(String.raw`(?<![\d.,])${count}(?![\d.,]\d|\d)`, 'gu'))].map((match) => ({ start: match.index, end: match.index + match[0].length }));
  for (const word of findWordNumbers(clause)) if (word.value === count) spans.push(word);
  return spans.some((span) => (span.end <= start || span.start >= end) && !MEASURE.test(clause.slice(span.end)));
}
