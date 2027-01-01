import type { Fact } from './fact.js';
import { UNITS } from './units.js';
import { readingView } from './view.js';

/** Finds which aspect ("deductible", an ingredient) a figure is written next to. */
export interface Aspects {
  /** The identity of a fact's aspect. */
  idOf(fact: Fact): string | undefined;
  /** Aspects the text puts right beside the figure, and that the facts know in a comparable unit. */
  beside(text: string, start: number, end: number, unit: string | undefined): string[];
}

const MAX_NAMES = 2000;
const MAX_NAME = 80;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}ー]/u;
const FAMILY = new Map(UNITS.map((unit) => [unit.id, unit.family]));
const kindOf = (unit: string | undefined) => (unit === undefined ? undefined : (FAMILY.get(unit) ?? unit));

const normal = (name: string) => readingView(name).text.toLowerCase().replace(/\s+/g, ' ').trim();
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]+');
// "22 ml of X", "22 ml X", and the particle Japanese puts between.
const LEAD = String.raw`^[\s*_]{0,3}(?:(?:of|de|d'|du|von|vom|an)\s?(?:the\s|la\s|le\s|l'|der\s|dem\s)?|の)?`;
// "X: 22 ml", "X (22 ml", "X | 22 ml", "the X is 22 ml".
const LINK = String.raw`[\s:(|=*_–—-]{0,5}(?:(?:is|are|was|costs?|of|at|comes\sto|amounts\sto|est(?:\sde)?|coûte|s'élève\sà|de|ist|sind|beträgt|kostet|liegt\sbei|von)\s{1,2}|[をはが]\s?)?(?:only\s|just\s|about\s|nur\s|seulement\s)?[*_]{0,3}$`;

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
  const border = (name: string, end: boolean) => (CJK.test(end ? name.at(-1)! : name[0]!) ? '' : end ? String.raw`(?![\p{L}\d]|-\p{L})` : String.raw`(?<![\p{L}\d]|\p{L}-)`);
  const any = [...owners.keys()].sort((a, b) => b.length - a.length).map((name) => `${border(name, false)}${escape(name)}${border(name, true)}`).join('|');
  const after = any ? new RegExp(`${LEAD}(${any})`, 'iu') : undefined;
  const before = any ? new RegExp(`(${any})${LINK}`, 'iu') : undefined;

  return {
    idOf: (fact) => ids.get(fact),
    beside(text, start, end, unit) {
      if (!after || !before) return [];
      const found = [after.exec(text.slice(end, end + 120)), before.exec(text.slice(Math.max(0, start - 120), start))];
      const kind = kindOf(unit);
      return [...new Set(found.flatMap((match) => (match ? [...(owners.get(normal(match[1]!).replace(/-/g, ' ')) ?? owners.get(normal(match[1]!)) ?? [])] : [])))].filter((id) => kind === undefined || kinds.get(id)!.has(kind));
    },
  };
}
