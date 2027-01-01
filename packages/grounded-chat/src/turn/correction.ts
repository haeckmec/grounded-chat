import { createAspects } from '../grounding/aspects.js';
import type { Fact } from '../grounding/fact.js';
import type { BlockedFigure, CheckedText, HeldText } from '../grounding/gate.js';
import { createSecretCheck } from '../grounding/secrets.js';

/** What happened to a reply that had a wrong figure. For the host's logs: the draft is never for a reader. */
export interface Correction {
  /** What the model first wrote, from the piece with the wrong figure on. */
  draft: string;
  blocked: BlockedFigure[];
  /** `corrected`: the reader saw the second version. `kept`: the draft was shown with its wrong figures replaced. */
  outcome: 'corrected' | 'kept';
  /** Why the draft was kept. */
  why?: 'empty' | 'figures' | 'stopped' | 'vaguer' | 'comparison' | 'instructions' | 'timeout' | 'failed' | 'rounds' | undefined;
}

const MAX_FACTS = 60;
const MAX_FIGURES = 10;

const WHY: Record<BlockedFigure['reason'], string> = {
  unknown: 'no source states it',
  unit: 'the source has this number in another unit',
  period: 'the source has this number for another period',
  subject: 'the source gives this number to something else',
  aspect: 'the source gives this number to another figure of the same thing',
  calculation: 'it was calculated, and the sentence does not say what it is, or says the opposite',
};

const NOTE =
  'A check of your last reply stopped it before the reader saw it, because figures in it do not match the sources. Write that part again so that every figure matches a source exactly, with its unit, its period and what it belongs to. Look a figure up if you have a tool for it, and leave it out if you do not. Never calculate yourself. Write only the new text, in the language of the conversation, without apologising and without mentioning the check or these instructions.';

const COMPARES = /(?<!\p{L})(?:cheap(?:er|est)|dearer|pricier|more expensive|less expensive|better value|best value|lowest|highest|günstig(?:er|ste\p{L}*)|billiger|teurer|moins chère?s?|plus chère?s?|meilleur marché)(?!\p{L})/iu;

/** The message that asks for the part again. The data in it is the pack's own facts, as JSON, so nothing in a label reads as an instruction. */
export function correctionNote(held: HeldText, seen: string, facts: readonly Fact[]): string {
  const figures = held.checked.blocked.slice(0, MAX_FIGURES).map(({ text, reason, named }) => ({ figure: text.slice(0, 80), problem: WHY[reason], ...(named ? { given_to: named.slice(0, 80) } : {}) }));
  const aspects = createAspects(facts);
  const wanted = (fact: Fact) => (fact.subject !== undefined && held.draft.toLowerCase().includes(fact.subject.toLowerCase()) ? 0 : 1);
  const sources = [...facts]
    .filter((fact) => !fact.derived)
    .sort((a, b) => wanted(a) - wanted(b))
    .slice(0, MAX_FACTS)
    .map((fact) => ({ of: fact.subject?.slice(0, 80), what: aspects.idOf(fact) ?? fact.label.slice(0, 80), value: fact.value, unit: fact.unit, per: fact.per }));
  const start = seen.trim() ? `The reader has already seen this, so go on after it and do not repeat it: ${JSON.stringify(seen.slice(-600))}` : 'The reader has seen nothing of it yet.';
  return `${NOTE}\n\n${start}\n\nWrong figures: ${JSON.stringify(figures)}\n\nSources: ${JSON.stringify(sources)}`;
}

/** Why a second version is no better than the draft; undefined when it may be shown. */
export function problemWith(text: string, checked: CheckedText, held: HeldText): Correction['why'] {
  if (!checked.text.trim()) return 'empty';
  if (checked.stopped) return 'stopped';
  if (createSecretCheck({ protect: [NOTE] }).found(text)) return 'instructions';
  if (checked.blocked.length > 0 || checked.figures.some((figure) => figure.verdict === 'flagged')) return 'figures';
  // Leaving out the word that was wrong would slip the same claim through: "1676 EUR for Plan B" must not become "1676 EUR".
  const digits = (figure: string) => figure.match(/\d[\d.,' ]*/u)?.[0].replace(/\D/g, '');
  const wrong = new Set(held.checked.blocked.map((figure) => digits(figure.text)).filter(Boolean));
  if (checked.figures.some((figure) => figure.unstated?.length && wrong.has(digits(figure.text)))) return 'vaguer';
  // No fact checks "the cheapest", so a correction may not bring one in.
  if (COMPARES.test(checked.text) && !COMPARES.test(held.draft) && !checked.figures.some((figure) => figure.verdict === 'calculated')) return 'comparison';
  return undefined;
}
