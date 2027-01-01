/** Numbers written in words, in English, French and German, compounds such as "einundzwanzig" included. */
const VALUES: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16,
  vingt: 20, vingts: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, septante: 70, huitante: 80, nonante: 90,
  ein: 1, eins: 1, eine: 1, einen: 1, einem: 1, einer: 1, zwei: 2, zwo: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12,
  dreizehn: 13, vierzehn: 14, fünfzehn: 15, sechzehn: 16, siebzehn: 17, achtzehn: 18, neunzehn: 19, zwanzig: 20, dreißig: 30, dreissig: 30, vierzig: 40, fünfzig: 50,
  sechzig: 60, siebzig: 70, achtzig: 80, neunzig: 90, dozen: 12, dutzend: 12, douzaine: 12, half: 0.5, zero: 0, null: 0,
};
const SCALES: Record<string, number> = {
  hundred: 100, cent: 100, cents: 100, hundert: 100, thousand: 1000, grand: 1000, mille: 1000, tausend: 1000,
  million: 1e6, millions: 1e6, millionen: 1e6, billion: 1e9, billions: 1e9, milliard: 1e9, milliards: 1e9, milliarde: 1e9, milliarden: 1e9,
};
/** What stands before the French "cents" of "trois cents". After any other word, "thirteen cents" is money. */
const HUNDREDS_AHEAD = new Set(['deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf']);
const JOINERS = new Set(['and', 'et', 'und', 'a']);
/** Words whose value is one but which are articles far more often than counts. */
export const ONE_WORDS: ReadonlySet<string> = new Set(['one', 'un', 'une', 'ein', 'eins', 'eine', 'einen', 'einem', 'einer']);

const all = { ...VALUES, ...SCALES };
const GERMAN = Object.keys(all).filter((word) => /^(?:ein|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf|\p{L}+zehn|\p{L}+zig|\p{L}+ßig|dreissig|hundert|tausend)$/u.test(word)).sort((a, b) => b.length - a.length);

/** Splits a German compound into known parts, or undefined when something is left over. */
function germanParts(word: string): string[] | undefined {
  const parts: string[] = [];
  for (let rest = word; rest; ) {
    if (parts.length > 0 && rest.startsWith('und') && rest.length > 3) {
      rest = rest.slice(3);
      continue;
    }
    const part = GERMAN.find((candidate) => rest.startsWith(candidate));
    if (!part) return undefined;
    parts.push(part);
    rest = rest.slice(part.length);
  }
  return parts.length > 1 ? parts : undefined;
}

/** A run of number words in a text. */
export interface WordNumber {
  start: number;
  end: number;
  value: number;
  words: string[];
}

/** Every number written in words, longest run first read from the left. */
export function findWordNumbers(text: string): WordNumber[] {
  const found: WordNumber[] = [];
  let run: Array<{ part: string; start: number; end: number }> = [];
  const close = () => {
    while (run.length > 0 && JOINERS.has(run[run.length - 1]!.part)) run.pop();
    while (run.length > 1 && JOINERS.has(run[0]!.part) && run[0]!.part !== 'a') run.shift();
    const values = run.filter((token) => !JOINERS.has(token.part));
    if (values.length > 0) {
      // "a hundred" starts at the "a"; a lone scale word such as "grand" or "cents" is not a number.
      const scaleOnly = values.every((token) => token.part in SCALES);
      const led = run[0]!.part === 'a' && values[0]!.part in SCALES;
      const plain = ['hundred', 'hundert', 'cent', 'mille', 'tausend'].includes(values[0]!.part);
      const from = led ? run[0]!.start : values[0]!.start;
      const value = evaluate(values.map((token) => token.part));
      if (value !== undefined && (!scaleOnly || led || plain)) found.push({ start: from, end: values[values.length - 1]!.end, value, words: values.map((token) => token.part) });
    }
    run = [];
  };
  let lastEnd = -1;
  for (const match of text.matchAll(/\p{L}+/gu)) {
    const word = match[0].toLowerCase();
    const start = match.index;
    const end = start + word.length;
    const glued = lastEnd >= 0 && /^(?:\s|-|\s?-\s?)$/u.test(text.slice(lastEnd, start));
    const coins = word === 'cents' && glued && run.length > 0 && !HUNDREDS_AHEAD.has(run[run.length - 1]!.part);
    const parts = coins ? undefined : word in all || JOINERS.has(word) ? [word] : germanParts(word);
    if (!glued || !parts) close();
    if (parts) for (const part of parts) {
      const values = run.filter((token) => !JOINERS.has(token.part)).map((token) => token.part);
      if (!JOINERS.has(part) && values.length > 0 && evaluate([...values, part]) === undefined) close();
      run.push({ part, start, end });
    }
    lastEnd = end;
  }
  close();
  return found;
}

/** The value of a run such as "two hundred forty five", or undefined when the words don't form one number. */
function evaluate(words: readonly string[]): number | undefined {
  let total = 0;
  let current = 0;
  let last = Infinity;
  for (const word of words) {
    const scale = SCALES[word];
    if (scale !== undefined) {
      if (scale === 100) {
        if (current >= 100) return undefined;
        current = Math.max(current, 1) * 100;
      } else {
        total += Math.max(current, 1) * scale;
        current = 0;
      }
      last = Infinity;
      continue;
    }
    const value = VALUES[word]!;
    const below = current % 100;
    if (below === 4 && value === 20) current += 76; // quatre-vingt
    else if (below === 0) current += value;
    else if (below < 10 && value >= 20 && value % 10 === 0) current += value; // fünf-und-zwanzig
    else if (below >= 20 && below % 10 === 0 && value < 20 && last >= 20) current += value; // twenty-one, soixante-dix
    else if ((below === 10 || below === 70 || below === 90) && value < 10 && value > 6) current += value; // dix-sept, soixante-dix-sept
    else return undefined;
    last = value;
  }
  return total + current;
}
