/** Text the gate holds back at most before it has to decide, in characters. */
export const MAX_SEGMENT = 600;
const CLOSERS = /["'”’»)\]*_`]/u;

/**
 * Where the first piece of `text` ends: after a sentence or a line, or at a safe space near
 * `MAX_SEGMENT`. Zero while that can't be told yet. The answer depends on the characters alone, never
 * on how they arrived, so any chunking of a reply gives the same pieces. A piece never ends inside an
 * open link or tag, or between two parts of a number.
 */
export function nextCut(text: string, ended: boolean): number {
  const limit = Math.min(text.length, MAX_SEGMENT);
  for (let i = 0; i < limit; i++) {
    const char = text[i]!;
    let after = i + 1;
    if (/[。！？]/u.test(char)) {
      // Chinese and Japanese put no space after a full stop.
    } else if (/[.!?…]/u.test(char)) {
      while (after < text.length && after < i + 64 && CLOSERS.test(text[after]!)) after++;
      if (after < text.length && !/\s/u.test(text[after]!)) continue;
    } else if (char !== '\n') continue;
    // Bounded, so that a flood of empty lines is not read again with every chunk.
    const space = after + 64;
    while (after < text.length && after < space && /\s/u.test(text[after]!)) after++;
    if (after === space) return after;
    if (after >= text.length) return ended ? text.length : 0;
    const next = text[after]!;
    const before = text[i - 1] ?? '';
    const numberGoesOn = (char === '\n' ? /\d\s*$/u.test(text.slice(0, i + 1)) : char === '.' && /\d/u.test(before)) && /\d/u.test(next);
    if (numberGoesOn || (char === '.' && /\p{Ll}/u.test(next))) continue;
    if (isOpen(text.slice(0, i + 1), next)) continue;
    return after;
  }
  if (text.length <= MAX_SEGMENT) return ended ? text.length : 0;
  const head = text.slice(0, MAX_SEGMENT);
  for (let i = head.length - 1; i > 0; i--) {
    if (/\s/u.test(head[i]!) && !/\d\s*$/u.test(head.slice(Math.max(0, i - 8), i)) && !/^\s*\d/u.test(text.slice(i, i + 8))) return i + 1;
  }
  // A long run of numbers: between two of them is still better than inside one.
  const space = head.search(/\s\S*$/u);
  return space > 0 ? space + 1 : MAX_SEGMENT;
}

/** True while a link, a reference definition or a tag has started and not finished. */
function isOpen(text: string, next: string): boolean {
  const bracket = text.lastIndexOf('[');
  if (bracket >= 0) {
    const rest = text.slice(bracket);
    const close = rest.indexOf(']');
    if (close < 0) return rest.length < 300;
    const tail = rest.slice(close + 1);
    if (/^:\s*$/u.test(tail)) return true;
    if (tail === '' && (next === '(' || next === ':')) return true;
    if (/^\([^()]*$/u.test(tail)) return true;
  }
  return /<[a-z/!][^<>]*$/iu.test(text.slice(-300));
}
