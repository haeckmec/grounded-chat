import { withoutAccents } from './view.js';
import type { Derivation, Fact } from './fact.js';
import { findWordNumbers } from './number-words.js';
import type { Mention, Subjects } from './subjects.js';
import { UNITS } from './units.js';

/**
 * How a sentence presents a calculated figure. `stated`: it says what the figure is, and rightly.
 * `unclear`: it says so, but not plainly between which two. `missing`: it gives the figure as
 * something's own. `wrong`: it says the opposite of what was calculated, or names something else.
 */
export type RelationRead = 'stated' | 'unclear' | 'missing' | 'wrong';

const words = (list: string) => list.trim().split(/\s*\|\s*/u).map((word) => word.replace(/ /g, String.raw`\s`)).join('|');
const ENDS = String.raw`(?![\p{L}\d])`;
const STARTS = String.raw`(?<![\p{L}\d])`;

const LOWER = words("cheaper|less expensive|less|lower|saved|in savings|günstiger|billiger|weniger|niedriger|gespart|moins chère?s?|moins élevée?s?|moins|de moins|d'économies?|安い|安く|節約|お得");
const HIGHER = words('more expensive|more|dearer|pricier|higher|extra|teurer|höher|mehr|plus chère?s?|plus élevée?s?|de plus|高い|高く');
const EVEN = words("difference|apart|gap|unterschied|differenz|de différence|d'écart|の差");
// "424 EUR cheaper", "424 EUR less"; not "424 EUR plus tax" or "424 EUR over the year".
const AFTER = new RegExp(String.raw`^[\s*_]{0,4}(?:an?\s|per\s|pro\s|par\s|im\s)?(?:(?<=\s)(?:year|month|week|jahr|monat|an|mois)\s)?(?:(${LOWER})|(${HIGHER})|(${EVEN}))(?:${ENDS}|(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]))`, 'iu');
// "cheaper by 424", "cuts your price by 424", "an extra 424", "adds 424".
const BEFORE = new RegExp(
  String.raw`${STARTS}(?:(?:(${LOWER}|(?:cuts?|lowers?|reduces?|drops?|senkt|réduit|baisse)\s(?:your|dein\p{L}*|ihr\p{L}*|votre|ta|ton))|(${HIGHER}|(?:raises?|increases?|erhöht|augmente)\s(?:your|dein\p{L}*|ihr\p{L}*|votre|ta|ton)))${ENDS}[^\d;.,]{0,40}?\s(?:by|um|de)|()(?:adds?|extra|another|additional|zusätzliche?|supplémentaires?))\s(?:about\s|only\s|just\s|another\s|an\sextra\s|etwa\s|nur\s|environ\s)?[*_€$£]{0,4}$`,
  'iu',
);
// What may follow for the comparison to be over: "424 EUR more affordable", "more or less" and "adds 424 EUR of cover" say other things.
const DONE = new RegExp(
  String.raw`^[\s*_]{0,4}(?:$|[.,;:!?)|(–—]|(?:${words("than|compared|over|versus|vs|if|when|a|an|per|each|every|yearly|annually|monthly|with|for|to|on|by|and|as|als|gegenüber|wenn|im|pro|jährlich|mit|bei|für|pro|und|sind|ist|spart|que|si|par|avec|pour|et|chaque|l'an|sur")})(?![\p{L}\d])|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])`,
  'iu',
);
// Only small words may stand between "save" and the figure: "saves you money and costs 424" says something else.
const SMALL = words("you|your|us|them|me|a|an|the|about|around|roughly|exactly|nearly|almost|some|of|is|are|be|would|will|up to|total|per|year|month|yearly|annual|dir|ihnen|sie|euch|du|man|wir|ihr|etwa|rund|genau|von|ist|sind|im|pro|jahr|monat|jährlich|vous|te|nous|de|d'|environ|est|sont|donc|par|an|mois|so|also|even|sogar|damit|dabei|hier|with|over|versus|vs|compared|to|against|gegenüber|mit|im|vergleich|zu|zum|zur|avec|par|rapport|à|au|en");
const SAVE_BEFORE = new RegExp(String.raw`${STARTS}(?:saves?|savings?|saved|spart|sparst|sparen|spare|ersparnis|économis\p{L}*|économies?)${ENDS}(?:[\s:*_|=€$£]|(?:${SMALL})(?![\p{L}\d])){0,24}$`, 'iu');
const DIFFERENCE = String.raw`(?:${STARTS}(?:difference|gap|differ|\p{L}{0,20}unterschied|\p{L}{0,20}differenz|différence|écart)${ENDS}|差額?)`;
const DIFFERENCE_BEFORE = new RegExp(String.raw`${DIFFERENCE}([^\d;.]{0,80})$`, 'iu');
const SPENDS = new RegExp(String.raw`${STARTS}(?:cost\p{L}*|pay\p{L}*|that|both|kost\p{L}*|zahl\p{L}*|dass|beide|coût\p{L}*|pay\p{L}*|paie\p{L}*)${ENDS}`, 'iu');
const SAYS_DIFFERENCE = new RegExp(DIFFERENCE, 'iu');
const NOT = new RegExp(String.raw`${STARTS}(?:not|never|cannot|hardly|\p{L}+n't|nicht|kaum|kein\p{L}*|nie|pas|jamais)${ENDS}|ない|ません`, 'iu');
const TOTAL = new RegExp(String.raw`${STARTS}(?:${words('totals?|totalling|totaling|altogether|adds? up to|comes to a total|ergeben zusammen|together|in all|all in|combined|sum(?! insured)(?! assured)|overall|insgesamt|zusammen|gesamt\\p{L}*|summe|ensemble|en tout|somme|totale|au total')})${ENDS}|合計|全部で|合わせて`, 'iu');
const EACH = new RegExp(String.raw`${STARTS}(?:${words('each|apiece|a head|per head|per person|per guest|a person|everyone|every one|chacune?|par personne|par tête|jeder?|jedes|pro kopf|pro person|je person')})${ENDS}|一人|1人|ずつ`, 'iu');
const BOTH = new RegExp(String.raw`${STARTS}(?:both|either|beide|jeweils|je|(?:tous\s)?les\sdeux)${ENDS}`, 'iu');
const OR = new RegExp(String.raw`${STARTS}(?:or|oder|ou)${ENDS}`, 'iu');
const LIMIT = /(?<!\p{L})(?:limited\sto|at\s(?:least|most)|up\sto|max\p{L}*|min\p{L}*|needs?|requires?|höchstens|bis\szu|ab|au\smoins|au\splus|jusqu'à)\s(?:of\s)?$/iu;
const ONE_THING = new RegExp(String.raw`${STARTS}(?:it|er|sie|es|il|elle)\s(?:costs?|kostet|coûte)${ENDS}`, 'iu');
// "One ticket costs", "ein einzelnes Ticket": the figure is called the price of one.
const JUST_ONE = new RegExp(String.raw`${STARTS}(?:single|einzeln\p{L}*|one|un\sseul|une\sseule|(?:a|eine?|une?)\s(?:\p{L}+\s){0,3}?(?:ticket|person|seat|karte|billet|place|platz))${ENDS}`, 'iu');
const PEOPLE = String.raw`(?:people|persons?|guests?|adults?|children|kids|of\s(?:you|us|them)|tickets?|seats?|personen|leute|gäste|erwachsene|kinder|plätze|karten|personnes|adultes|enfants|invités|billets|places|${words('friends|freunde|amis')})`;
const COUNTED = new RegExp(String.raw`^\s(?:\p{L}+\s)?${PEOPLE}${ENDS}|^\s?[人名枚]`, 'iu');
// "Each plan costs" shares nothing out between people.
const EACH_THING = new RegExp(String.raw`${STARTS}(?:each|jeder?|jedes|chaque)\s(?!(?:of|von|d'entre|one|${PEOPLE})(?![\p{L}\d]))\p{L}`, 'iu');
const IN_GROUP: Record<string, number> = { zweit: 2, dritt: 3, viert: 4, fünft: 5, sechst: 6, siebt: 7, acht: 8, neunt: 9, zehnt: 10 };
const ARTICLE = String.raw`(?:the\s|la\s|le\s|der\s|dem\s|die\s|den\s)?`;
const REFERENCE = new RegExp(String.raw`${STARTS}(?:${words("than|over|to|with|against|versus|vs\\.?|from|unlike|without|instead of|als|gegenüber|zu|mit|ohne|statt|anstelle von|von|que|à|au|qu'|de|contre|sans|par rapport à|au lieu de")})\s(?:for\s|with\s|für\s|bei\s|pour\s|avec\s)?${ARTICLE}[*_]{0,2}$`, 'iu');
const REFERENCE_AFTER = /^[*_]{0,2}(?:より|から|に比べ|と比べ|と比較)/u;
// "compared with B" points to the other one, "with B" to the one the sentence is about.
const ABOUT = new RegExp(String.raw`(?<!(?:compared|comparison|vergleich|verglichen|comparée?|than|als|que)\s)${STARTS}(?:${words('with|for|on|to|mit|bei|für|zu|avec|pour|à')})\s${ARTICLE}[*_]{0,2}$`, 'iu');
const measures = UNITS.filter((unit) => unit.family === 'time' || unit.family === 'money' || unit.family === 'percent').flatMap((unit) => unit.words);
const MEASURE = new RegExp(String.raw`^\s?-?(?:${[...new Set(measures)].sort((a, b) => b.length - a.length).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})${ENDS}`, 'iu');
const MONTH = String.raw`(?:jan(?:uary|uar|vier)?|feb(?:ruary|ruar)?|fév(?:rier)?|mar(?:ch|s)?|mär(?:z)?|apr(?:il)?|avr(?:il)?|may|mai|june?|juni?|juin|july?|juli|juil(?:let)?|aug(?:ust)?|août?|sept?(?:ember|embre)?|o[ck]t(?:ober|obre)?|nov(?:ember|embre)?|de[cz](?:ember)?|déc(?:embre)?)`;
const MONTH_BEHIND = new RegExp(String.raw`^(?:st|nd|rd|th|er|\.)?\s?(?:of\s|de\s)?(?:${MONTH})${ENDS}|^[月日]`, 'iu');
const MONTH_AHEAD = new RegExp(String.raw`${STARTS}(?:jan(?:uary|uar|vier)?|feb(?:ruary|ruar)?|février|march|märz|mars|april|avril|may|mai|june?|juni?|juin|july?|juli|juillet|aug(?:ust)?|août|sept(?:ember|embre)?|o[ck]t(?:ober|obre)?|nov(?:ember|embre)?|de[cz](?:ember)?|décembre)\.?\s$`, 'iu');
const JOINED = /^[\s*_]?(?:,|(?:,\s)?(?:and|plus|und|et|&|\+)|と)\s?(?:the\s|la\s|le\s|die\s|der\s|das\s)?[*_]{0,2}$/iu;
const CLAUSE = /[;—()\n]|[,、](?!\d)|[.!?](?=\s)|\s(?:but|whereas|while|mais|tandis que|aber|während)\s/giu;

/** Whether a number is the day in a date: "3 March", "am 3. Mai", "March 3". */
export function isDate(text: string, start: number, end: number): boolean {
  return MONTH_BEHIND.test(text.slice(end, end + 24)) || MONTH_AHEAD.test(text.slice(Math.max(0, start - 12), start));
}

/** Whether the text calls the figure at `start` a total. */
export function isCalledTotal(text: string, start: number, end: number): boolean {
  return TOTAL.test(clauseAt(text, start, end).text) && !EACH.test(text.slice(start, end + 40));
}

function clauseAt(text: string, start: number, end: number): { from: number; to: number; text: string } {
  let from = 0;
  let to = text.length;
  for (const mark of text.matchAll(CLAUSE)) {
    if (mark.index + mark[0].length <= start) from = mark.index + mark[0].length;
    else if (mark.index >= end) {
      to = mark.index;
      break;
    }
  }
  return { from, to, text: text.slice(from, to) };
}

/** What follows once "60 ml more X" has named its X. */
function afterAspect(text: string, derived: Derivation): string {
  const names = [derived.from[0]?.aspect ?? []].flat().map((name) => withoutAccents(name.toLowerCase())).filter(Boolean);
  const lead = /^[\s*_]*(?:(?:of|de)\s|d')?/iu.exec(text)![0].length;
  const name = names.find((candidate) => text.slice(lead).toLowerCase().startsWith(candidate));
  return name === undefined ? text : text.slice(lead + name.length);
}

/** Reads whether the text says what a calculated figure is. */
export function readRelation(text: string, start: number, end: number, mentions: readonly Mention[], derived: Derivation, subjects: Subjects, carried: string | undefined, recent: readonly string[]): RelationRead {
  const named = mentions.filter((mention) => !mention.weak);
  const { from, to, text: clause } = clauseAt(text, start, end);
  const operands = [...new Set(derived.from.flatMap((fact) => (fact.subject === undefined ? [] : [subjects.idOf(fact.subject)])))];
  // "If you switch from B to A, you save 424": the clause names neither, the one before it does.
  const inClause = named.filter((mention) => mention.start >= from && mention.end <= to);
  const near = inClause.length > 0 ? inClause : named.filter((mention) => mention.end <= from);
  const names = [...new Set(near.map((mention) => mention.subject))];
  if (near.length === 0 && carried !== undefined) names.push(carried);
  const foreign = operands.length > 0 && names.some((name) => !operands.includes(name));
  let before = text.slice(from, start);
  // "You save, over Plan B, 424": a name between the two does not part them.
  for (const mention of [...inClause].reverse()) if (mention.end <= start) before = `${before.slice(0, mention.start - from)}you${before.slice(mention.end - from)}`;

  if (derived.op === 'difference') {
    const beside = AFTER.exec(text.slice(end, to));
    const ahead = BEFORE.exec(before);
    const way = beside?.[1] || ahead?.[1] ? 'lower' : beside?.[2] || ahead ? 'higher' : SAVE_BEFORE.test(before) ? 'lower' : undefined;
    const gap = DIFFERENCE_BEFORE.exec(before);
    const even = !way && (beside?.[3] !== undefined || (gap !== null && !SPENDS.test(gap[1]!)));
    if (!way && !even) return 'missing';
    // "has no deductible and is 424 cheaper": a "no" before the "and" is about something else.
    const own = `${/(?:.*\s(?:and|und|et)\s)?(.*)$/isu.exec(before)![1]} ${text.slice(end, to)}`;
    if (foreign || NOT.test(own)) return 'wrong';
    const behind = text.slice(end, to);
    if (way && !DONE.test(afterAspect(beside ? behind.slice(beside[0].length) : behind, derived))) return 'unclear';
    if (even) return near.length > 0 && names.length === 1 && operands.length === 2 ? 'unclear' : 'stated';
    if (operands.length !== 2) return 'unclear';
    const wanted = way === 'lower' ? operands[1]! : operands[0]!;
    const about = new Set<string>();
    const against = new Set<string>();
    for (const mention of near) {
      const lead = text.slice(0, mention.start);
      const other = REFERENCE_AFTER.test(text.slice(mention.end)) || (REFERENCE.test(lead) && !ABOUT.test(lead));
      (other ? against : about).add(mention.subject);
    }
    if (about.size === 0 && against.size === 0 && carried !== undefined) return carried === wanted ? 'stated' : 'unclear';
    const [one] = about;
    const [other] = against;
    if (about.size > 1 || against.size > 1 || one === other) return 'unclear';
    return (one ?? operands.find((operand) => operand !== other)) === wanted ? 'stated' : 'wrong';
  }

  if (foreign) return 'wrong';
  const each = EACH.test(text.slice(start, Math.min(to, end + 40))) || EACH.test(before);
  if (derived.op === 'divide') return !each ? 'missing' : TOTAL.test(clause) || NOT.test(clause) ? 'wrong' : EACH_THING.test(clause) ? 'unclear' : 'stated';
  if (each || SAYS_DIFFERENCE.test(clause)) return 'wrong';
  if (derived.op === 'sum') {
    const total = TOTAL.test(clause) || TOTAL.test(text.slice(0, start));
    const all = (parts: readonly string[]) => operands.every((operand) => parts.includes(operand));
    if (near.length === 0) {
      // A total under a list: each part stood in a sentence of its own, and nothing else did.
      if (recent.length > 0 && !all(recent)) return 'wrong';
      if (!total) return 'missing';
      return recent.length > operands.length || NOT.test(clause) || (operands.length > 1 && ONE_THING.test(clause)) ? 'unclear' : 'stated';
    }
    if (!all(names)) return 'wrong';
    if (!total && BOTH.test(clause)) return 'wrong';
    const list = inClause.filter((mention) => mention.end <= start);
    const joined = list.every((mention, index) => index === 0 || JOINED.test(text.slice(list[index - 1]!.end, mention.start)));
    if (OR.test(text.slice(near[0]!.start, near.at(-1)!.end))) return 'wrong';
    // "Overall, A is the best and B costs 3776": the figure is the last one's, whatever stands before.
    if (!joined) return total && TOTAL.test(text.slice(list.at(-1)!.end, to)) ? 'unclear' : 'wrong';
    if (NOT.test(clause)) return 'unclear';
    return total || (operands.length > 1 && list.length === operands.length) ? 'stated' : 'missing';
  }
  if (JUST_ONE.test(clause)) return 'wrong';
  const counted = countStands(text, derived.count!, start, end, derived.from[0]);
  if (counted === 'no') return TOTAL.test(clause) ? 'stated' : 'missing';
  return counted === 'yes' && !NOT.test(clause) ? 'stated' : 'unclear';
}

/** Whether the text says for how many the figure is: "for 3 people", "the three of you", "3 × 50". A count that is there for another reason ("limited to 3 people") is a `maybe`. */
function countStands(text: string, count: number, start: number, end: number, counted: Fact | undefined): 'yes' | 'maybe' | 'no' {
  // "For 6 of it": what is counted may be the subject itself.
  const things = [counted?.subject ?? [], counted?.aliases ?? []].flat().map((name) => name.toLowerCase()).filter(Boolean);
  const spans = [...text.matchAll(new RegExp(String.raw`(?<![\d.,])${count}(?![\d.,]\d|\d)`, 'gu'))].map((match) => ({ start: match.index, end: match.index + match[0].length }));
  for (const word of findWordNumbers(text)) if (word.value === count) spans.push(word);
  if ([...text.matchAll(/(?<!\p{L})zu\s(\p{L}+)/giu)].some((match) => IN_GROUP[match[1]!.toLowerCase()] === count)) return 'yes';
  const read = spans.map((span): 'yes' | 'maybe' | 'no' => {
    if (span.end > start && span.start < end) return 'no';
    const behind = text.slice(span.end);
    const lead = text.slice(0, span.start);
    if (MEASURE.test(behind) || /^-\p{L}|^\s?[ap]\.?m(?!\p{L})/iu.test(behind) || isDate(text, span.start, span.end)) return 'no';
    if (/^\s?[×x]\s?\d/u.test(behind) || /(?:(?<!\p{L})(?:you|us|euch|ihr|uns|sie|vous|nous|eux|times|mal|fois)\s|[×x]\s?)$/iu.test(lead)) return 'yes';
    const people = COUNTED.test(behind) || (/^\s/u.test(behind) && things.some((name) => withoutAccents(behind.trimStart().toLowerCase()).startsWith(name)));
    if (LIMIT.test(lead)) return people ? 'maybe' : 'no';
    const meant = /(?:^|[\n.!?,:]\s*|(?<!\p{L})(?:for|with|all|für|mit|alle|pour|avec|tous)\s(?:all\s|alle\s|the\s|les\s|die\s)?)$/iu.test(lead);
    if (people) return meant ? 'yes' : 'maybe';
    return meant && /(?<!\p{L})(?:for|für|pour)\s\p{L}{0,4}\s?$/iu.test(lead) && /^(?:$|\s*[.,;:!?)|\n]|\s(?:is|it|that|would|you|costs?|comes|kostet|ist|sind|macht|das|zahl\p{L}*|c'est|cela|ça|vous)(?!\p{L}))/iu.test(behind) ? 'yes' : 'no';
  });
  return read.includes('yes') ? 'yes' : read.includes('maybe') ? 'maybe' : 'no';
}
