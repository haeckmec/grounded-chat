import type { Fact } from './fact.js';
import { readingView, withoutAccents } from './view.js';

/** A subject's name in a text. */
export interface Mention {
  start: number;
  end: number;
  subject: string;
  /** Only a telling part of the name, such as "the dog" for "Dog plan": enough to doubt a figure, not to replace it. */
  weak?: boolean;
}

/** The subject a figure belongs to, as the sentence puts it. */
export interface Governing {
  subject: string;
  /** True when the sentence says so plainly enough to act on; false when it only may. */
  strong: boolean;
  /** True when the name stands in an earlier clause and the figure may have moved on from it. */
  distant?: boolean;
  /** Other subjects named in the same clause, or earlier in the sentence for a distant one. */
  others: string[];
  /** A second subject the sentence says the same of: "..., as does Plan B". */
  alike?: string | undefined;
  /** A third name the sentence opens with, "For Plan B, ...", when the figure stands beside another one. */
  topic?: string | undefined;
}

/** Finds subjects in text and tells which one a figure is given to. */
export interface Subjects {
  /** Subjects the facts are about. */
  readonly ofFacts: ReadonlySet<string>;
  idOf(name: string): string;
  find(text: string): Mention[];
  governing(text: string, start: number, end: number, mentions: readonly Mention[]): Governing | undefined;
}

// A word that sets the named thing against the figure's own: "unlike Plan A, it costs ...".
const CONTRAST = /(?<![\p{L}])(?:unlike|than|against|gegen|contre|versus|vs|compared|comparison|instead|rather|not|isn't|doesn't|never|except|excluding|without|contrary|whereas|while|upgrade|upgrading|everything in|cheaper|dearer|pricier|replaces?|replacing|contrairement|plutôt|sans|pas|comparé|comparée|comparaison|tandis|anders|statt|anstelle|nicht|kein|keine|ohne|gegenüber|verglichen|vergleich|gegensatz|während|günstiger|teurer|als)(?![\p{L}])/iu;
/** Whether a text sets one thing against another, so that a name in it may not be what a figure belongs to. */
export const contrasts = (text: string): boolean => CONTRAST.test(text);
const CLAUSE_END = /[;—–()\n]|,(?!\d)|[.!?](?=\s)|\s(?:but|whereas|while|mais|tandis que|aber|während)\s/giu;
const BOUND_TO = /^\s*(?:each\s|a\s(?:month|year|day)\s)?(?:for|on|with|of|in|pour|avec|de|für|bei|mit)\s(?:the\s|an?\s|une?\s|le\s|la\s|l'|d[eia][nsemr]\s|die\s|ein\p{L}{0,2}\s)?$/iu;

const ALIKE_AFTER = /^\s?,?\s(?:and\s)?(?:as (?:does|do|is)|so does|like|same (?:as|for)|just like|(?:genau\s)?wie(?: auch)?|ebenso wie|(?:tout\s)?comme|ainsi que)\s(?:the\s|le\s|la\s|die\s|der\s|das\s)?$/iu;
const ALIKE_BEFORE = /^\s?,?\s(?:just like|like|as with|(?:genau\s)?wie|(?:tout\s)?comme)\s(?:the\s|le\s|la\s|die\s|der\s|das\s)?$/iu;
const LISTED = /^\s?(?:,|(?:,\s)?(?:and|or|und|oder|et|ou|&))\s(?:the\s|le\s|la\s|die\s|der\s|das\s)?$/iu;

const TOPIC = /^[^\p{L}\d]*(?:(?:and|but|et|mais|und|aber)\s)?(?:for|with|on|pour|avec|sur|für|mit|bei)\s(?:the\s|(?:your|my|our|votre|notre|mon|ma)\s|(?:dein|ihr|unser|mein)\p{L}{0,2}\s|le\s|la\s|l'|d[eia][nsemr]\s|die\s)?$/iu;

// Japanese sets its particles right against a name: "Plan Aは1676".
const INSIDE = String.raw`(?!\p{Script=Hiragana})[\p{L}\d]`;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]+');

/** Reads subjects from the facts' names and aliases, longest name first. */
export function createSubjects(facts: readonly Fact[], otherNames: readonly string[]): Subjects {
  const ids = new Map<string, string>();
  const shown = (name: string) => readingView(name).text.toLowerCase().replace(/\s+/g, ' ').trim();
  const ofFacts = new Set<string>();
  const ambiguous = new Set<string>();
  for (const fact of facts) {
    if (!fact.subject) continue;
    ofFacts.add(fact.subject);
    for (const name of [fact.subject, ...(fact.aliases ?? [])].map(shown)) {
      if (!name) continue;
      const owner = ids.get(name);
      // A name two subjects share says nothing about which one is meant.
      if (owner !== undefined && owner !== fact.subject) ambiguous.add(name);
      else ids.set(name, fact.subject);
    }
  }
  for (const name of ambiguous) ids.delete(name);
  // The plain spelling is the same name, unless another subject is called that or shares it.
  // A short one is often a word of its own: "Thé" is not "the", and "Rosé" is not "rose".
  const spelled = new Map<string, string | undefined>();
  for (const [name, subject] of ids) {
    const plain = withoutAccents(name);
    if (plain !== name && plain.length > 4) spelled.set(plain, spelled.has(plain) && spelled.get(plain) !== subject ? undefined : subject);
  }
  for (const [plain, subject] of spelled) if (subject !== undefined && !ids.has(plain) && !ambiguous.has(plain)) ids.set(plain, subject);
  for (const name of otherNames) if (!ids.has(shown(name)) && !ambiguous.has(shown(name))) ids.set(shown(name), name);
  const names = [...ids.keys()].sort((a, b) => b.length - a.length);
  const pattern = names.length > 0 ? new RegExp(String.raw`(?<!${INSIDE})(?:${names.map(escape).join('|')})(?!${INSIDE})`, 'giu') : undefined;
  // "Pro" is a plan and "pro Monat" is not: a name of one word written with a capital is only that word with a capital.
  const capital = new Set([...ofFacts, ...otherNames, ...facts.flatMap((fact) => fact.aliases ?? [])].filter((name) => /^\p{Lu}[^\s-]*$/u.test(name)).map(shown).flatMap((name) => [name, withoutAccents(name)]));
  const parts = tellingWords(ids);
  const partPattern = parts.size > 0 ? new RegExp(String.raw`(?<![\p{L}\d])(?:${[...parts.keys()].sort((a, b) => b.length - a.length).map((word) => (word.length >= 6 ? `${escape(word)}\\p{L}*` : `${escape(word)}(?:s|es|e|en)?`)).join('|')})(?![\p{L}\d])`, 'giu') : undefined;

  return {
    ofFacts,
    idOf: (name) => ids.get(shown(name)) ?? name,
    find(text) {
      const mentions: Mention[] = [];
      for (const match of pattern ? text.matchAll(pattern) : []) {
        const name = match[0].toLowerCase().replace(/[\s-]+/g, ' ');
        const subject = ids.get(name) ?? ids.get(shown(match[0])) ?? names.map((known) => [known.replace(/[\s-]+/g, ' '), ids.get(known)!]).find(([known]) => known === name)?.[1];
        if (!subject || (capital.has(name) && !/^\p{Lu}/u.test(match[0]))) continue;
        mentions.push({ start: match.index, end: match.index + match[0].length, subject });
      }
      for (const match of partPattern ? text.matchAll(partPattern) : []) {
        const end = match.index + match[0].length;
        const word = match[0].toLowerCase();
        const subject = parts.get(word) ?? [...parts].find(([part]) => word.startsWith(part))?.[1];
        if (subject && !mentions.some((mention) => mention.start < end && match.index < mention.end)) mentions.push({ start: match.index, end, subject, weak: true });
      }
      return mentions.sort((a, b) => a.start - b.start);
    },
    governing(text, start, end, mentions) {
      const full = mentions.filter((mention) => !mention.weak);
      // "€9 (Starter), €29 (Pro)": each name follows its own figure.
      const bracketed = full.find((mention) => mention.start >= end && /^\s?\($/u.test(text.slice(end, mention.start)) && text[mention.end] === ')');
      if (bracketed) return { subject: bracketed.subject, strong: true, others: [] };
      const governing = plain(text, start, end, mentions);
      if (!governing) return undefined;
      const earlier = full.filter((mention) => mention.end <= start);
      const [first, second] = earlier.slice(-2);
      const next = full.find((mention) => mention.start >= end);
      const between = first && second ? text.slice(first.end, second.start) : '';
      // "Starter, Pro and Team cost €9, €29 and €49": which figure is whose can't be told.
      if (second && second.subject === governing.subject && first!.subject !== second.subject && LISTED.test(between)) governing.strong = false;
      const alike = next && ALIKE_AFTER.test(text.slice(end, next.start)) ? next.subject : first && second && ALIKE_BEFORE.test(between) ? first.subject : undefined;
      return alike && alike !== governing.subject ? { ...governing, alike } : governing;
    },
  };

  function plain(text: string, start: number, end: number, mentions: readonly Mention[]): Governing | undefined {
    if (mentions.length === 0) return undefined;
    let clauseStart = 0;
    let clauseEnd = text.length;
    for (const mark of text.matchAll(CLAUSE_END)) {
      if (mark.index + mark[0].length <= start) clauseStart = mark.index + mark[0].length;
      else if (mark.index >= end) {
        clauseEnd = mark.index;
        break;
      }
    }
    const contrast = (from: number, to: number) => CONTRAST.test(text.slice(from, to));
    const others = (list: readonly Mention[], subject: string) => [...new Set(list.map((mention) => mention.subject))].filter((other) => other !== subject);
    const inClause = mentions.filter((mention) => mention.start >= clauseStart && mention.end <= clauseEnd);
    // "For Plan B, you pay ...": the comma does not end what the sentence is about.
    const topic = mentions.find((mention) => !mention.weak && TOPIC.test(text.slice(0, mention.start)) && /^[*_]*,\s*$/u.test(text.slice(mention.end, clauseStart)));
    // A full name in the clause decides before any part of one.
    for (const weak of [false, true]) {
      if (weak && topic) return { subject: topic.subject, strong: !contrast(clauseStart, start), others: others(inClause, topic.subject) };
      const candidates = inClause.filter((mention) => Boolean(mention.weak) === weak);
      const before = candidates.filter((mention) => mention.end <= start).at(-1);
      const after = candidates.find((mention) => mention.start >= end);
      // "1676 EUR for Plan A" ties the two tighter than a name earlier in the clause.
      if (after && BOUND_TO.test(text.slice(end, after.start))) return { subject: after.subject, strong: !weak && !contrast(clauseStart, start) && !contrast(end, after.start), others: before ? [] : others(inClause, after.subject) };
      if (before) return { subject: before.subject, strong: !weak && !contrast(clauseStart, start), others: others(inClause, before.subject), ...(topic && topic.subject !== before.subject && !contrast(clauseStart, start) ? { topic: topic.subject } : {}) };
    }
    const earlier = mentions.filter((mention) => mention.end <= start);
    const last = earlier.at(-1);
    if (last) return { subject: last.subject, strong: false, distant: true, others: others(earlier, last.subject) };
    const after = inClause.find((mention) => mention.start >= end);
    return after && { subject: after.subject, strong: false, others: others(inClause, after.subject) };
  }
}

// Words too common to stand for the name they are part of.
const COMMON = new Set(['the', 'and', 'for', 'with', 'plan', 'plus', 'per', 'der', 'die', 'das', 'den', 'und', 'mit', 'les', 'des', 'une', 'pour', 'avec', 'your', 'our', 'new', 'all', 'one', 'version']);

/** Words found in the names of one subject only, with that subject. */
function tellingWords(ids: ReadonlyMap<string, string>): Map<string, string> {
  const owners = new Map<string, Set<string>>();
  for (const [name, subject] of ids) for (const word of name.match(/\p{L}{3,}/gu) ?? []) owners.set(word, (owners.get(word) ?? new Set()).add(subject));
  const telling = new Map<string, string>();
  // With one subject there is nothing to tell apart.
  if (new Set(ids.values()).size < 2) return telling;
  for (const [word, subjects] of owners) {
    const whole = ids.has(word);
    if (subjects.size === 1 && !COMMON.has(word) && (!whole || word.length >= 5)) telling.set(word, [...subjects][0]!);
  }
  return telling;
}
