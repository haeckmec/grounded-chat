import type { Fact } from './fact.js';
import { UNITS } from './units.js';
import { readingView } from './view.js';

/** Finds which aspect ("deductible", an ingredient) a figure is written next to. */
export interface Aspects {
  /** The identity of a fact's aspect. */
  idOf(fact: Fact): string | undefined;
  /** The same for a fact that is not among the ones it was made with, such as a part of a calculation. */
  nameOf(fact: Fact): string | undefined;
  /** Aspects the text puts right beside the figure, and that the facts know in a comparable unit. */
  beside(text: string, start: number, end: number, unit: string | undefined): string[];
  /** Whether the text says the name of this fact's aspect anywhere. */
  named(text: string, fact: Fact): boolean;
}

const MAX_NAMES = 2000;
const MAX_NAME = 80;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}ー]/u;
const FAMILY = new Map(UNITS.map((unit) => [unit.id, unit.family]));
const kindOf = (unit: string | undefined) => (unit === undefined ? undefined : (FAMILY.get(unit) ?? unit));

const normal = (name: string) => readingView(name).text.toLowerCase().replace(/[\s-]+/g, ' ').trim();
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]+');
// "22 ml of X", "22 ml X", and the particle Japanese puts between.
const LEAD = String.raw`^[\s*_]{0,3}(?:(?:of|de|d'|du|von|vom|an)\s?(?:the\s|la\s|le\s|l'|der\s|dem\s)?|の)?`;
// "X: 22 ml", "X (22 ml", "X | 22 ml", "the X is 22 ml".
// "The X for Plan B is 22 ml": a subject's name arrives here as a run of null characters.
const LINK = String.raw`(?:\s(?:for|of|on|with|in|für|von|bei|im|de|du|pour|avec|dans)\s(?:the\s|la\s|le\s|l'|den\s|dem\s|der\s)?\u0000+|の)?[\s:(|=*_–—-]{0,5}(?:(?:is|are|was|costs?|of|at|comes\sto|amounts\sto|est(?:\sde)?|coûte|s'élève\sà|de|ist|sind|beträgt|kostet|liegt\sbei|von)\s{1,2}|[をはが]\s?)?(?:only\s|just\s|about\s|nur\s|seulement\s)?[*_]{0,3}$`;

/** Reads the aspects of the facts once, so that every figure of a reply can be looked up. */
export function createAspects(facts: readonly Fact[]): Aspects {
  const namesOf = (fact: Fact) => (fact.aspect === undefined ? [] : [fact.aspect].flat()).map(normal).filter((name) => name && name.length <= MAX_NAME);
  const owners = new Map<string, Set<string>>();
  const kinds = new Map<string, Set<string | undefined>>();
  const ids = new Map<Fact, string>();
  for (const fact of facts) {
    const names = namesOf(fact);
    const id = names[0];
    if (id === undefined) continue;
    ids.set(fact, id);
    kinds.set(id, (kinds.get(id) ?? new Set()).add(kindOf(fact.unit)));
    for (const name of names) if (owners.has(name) || owners.size < MAX_NAMES) owners.set(name, (owners.get(name) ?? new Set()).add(id));
  }
  const names = [...owners.keys()].sort((a, b) => b.length - a.length);
  const border = (name: string, end: boolean) => (CJK.test(end ? name.at(-1)! : name[0]!) ? '' : end ? String.raw`(?![\p{L}\d]|-\p{L})` : String.raw`(?<![\p{L}\d]|\p{L}-)`);
  const patterns = new Map<string, { after: RegExp; before: RegExp }>();
  /** Patterns for the few names that stand near the figure: one over all names would take long to build and to run. */
  function near(text: string) {
    const plain = text.toLowerCase().replace(/[\s-]+/g, ' ');
    const here = names.filter((name) => plain.includes(name));
    const key = here.join('\n');
    let found = patterns.get(key);
    if (!found && here.length > 0) {
      const any = here.map((name) => `${border(name, false)}${escape(name)}${border(name, true)}`).join('|');
      found = { after: new RegExp(`${LEAD}(${any})`, 'iu'), before: new RegExp(`(${any})${LINK}`, 'iu') };
      if (patterns.size < 200) patterns.set(key, found);
    }
    return found;
  }

  return {
    idOf: (fact) => ids.get(fact),
    nameOf: (fact) => namesOf(fact)[0],
    named(text, fact) {
      const plain = text.toLowerCase().replace(/[\s-]+/g, ' ');
      return namesOf(fact).some((name) => plain.includes(name) && new RegExp(`${border(name, false)}${escape(name)}${border(name, true)}`, 'iu').test(text));
    },
    beside(text, start, end, unit) {
      const behind = text.slice(end, end + 120);
      const ahead = text.slice(Math.max(0, start - 160), start);
      const pattern = names.length > 0 ? near(`${ahead}\n${behind}`) : undefined;
      if (!pattern) return [];
      const found = [pattern.after.exec(behind), pattern.before.exec(ahead)];
      const kind = kindOf(unit);
      return [...new Set(found.flatMap((match) => (match ? [...(owners.get(normal(match[1]!)) ?? [])] : [])))].filter((id) => kind === undefined || kinds.get(id)!.has(kind));
    },
  };
}
