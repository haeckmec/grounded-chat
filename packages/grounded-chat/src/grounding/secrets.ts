import type { Canaries } from '../canaries.js';
import { readingView } from './view.js';

/** What a reply must never contain. */
export interface SecretPolicy {
  /** Codes planted in the prompt and the tools. */
  canaries?: Pick<Canaries, 'contains'> | undefined;
  /** Instructions a reply must not copy word for word, such as the rules of the system prompt. Not the facts. */
  protect?: readonly string[] | undefined;
  /** Sentences inside the protected text a reply may say, such as a fixed refusal. */
  sayable?: readonly string[] | undefined;
  /** How many protected words in a row count as a copy; 8 when absent. */
  run?: number | undefined;
}

const wordsOf = (text: string) => readingView(text).text.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];

/** A check that remembers the end of what it has seen. */
export interface SecretCheck {
  found(piece: string): boolean;
  /** Remembers where the check stands; calling the result goes back there. */
  mark(): () => void;
}

/** Finds planted codes and verbatim copies of protected text across the pieces of one reply. */
export function createSecretCheck(policy: SecretPolicy | undefined): SecretCheck {
  const run = policy?.run ?? 8;
  const grams = new Set<string>();
  const add = (text: string, change: (gram: string) => void) => {
    const words = wordsOf(text);
    for (let i = 0; i + run <= words.length; i++) change(words.slice(i, i + run).join(' '));
  };
  for (const text of policy?.protect ?? []) add(text, (gram) => grams.add(gram));
  for (const text of policy?.sayable ?? []) add(text, (gram) => grams.delete(gram));
  let tail: string[] = [];
  let tailText = '';
  return {
    mark() {
      const before = { tail, tailText };
      return () => void ({ tail, tailText } = before);
    },
    found(piece) {
      if (!policy) return false;
      const text = tailText + piece;
      tailText = text.slice(-80);
      if (policy.canaries?.contains(text) || policy.canaries?.contains(readingView(text).text)) return true;
      if (grams.size === 0) return false;
      const words = [...tail, ...wordsOf(piece)];
      tail = words.slice(-(run - 1));
      for (let i = 0; i + run <= words.length; i++) if (grams.has(words.slice(i, i + run).join(' '))) return true;
      return false;
    },
  };
}
