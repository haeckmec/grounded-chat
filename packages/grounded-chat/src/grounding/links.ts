/** What the link guard allows besides the addresses the facts carry. */
export interface LinkPolicy {
  /** True for an address the reply may link to, such as the app's own pages. */
  allow?: ((url: string) => boolean) | undefined;
  /** What stands in for a bare address nobody allowed; nothing when absent. */
  replacement?: string | undefined;
}

/** The outcome for one piece of text: what may be shown and the addresses taken out. */
export interface LinkResult {
  text: string;
  removed: string[];
}

const PRIVATE = /[\ue000-\uf8ff]/gu;
const DESTINATION = String.raw`\(\s*(<[^<>\n]*>|(?:[^()\s<]|\([^()\s]*\))*)(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)`;
const IMAGE = new RegExp(String.raw`!\[[^\[\]]*\](?:${DESTINATION}|\[[^\[\]]*\])?`, 'gu');
const INLINE = new RegExp(String.raw`\[([^\[\]]*)\]${DESTINATION}`, 'u');
const REFERENCE = /\[([^[\]]+)\]\[[^[\]]*\]/gu;
const DEFINITION = /^[ \t>]*\[[^[\]\n]+\]:[ \t]*\n?[ \t]*(\S+)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\)))?[ \t]*(?:\n|$)/gmu;
const AUTOLINK = /<([a-z][a-z\d+.-]{1,31}:[^<>\s]*|[^<>\s@]+@[^<>\s]+)>/giu;
const TAG = /<(?:!--[\s\S]*?(?:-->|$)|[/!?]?[a-z][^<>]*(?:>|$))/giu;
const BARE = /(?:\b[a-z][a-z\d+.-]{1,31}:(?:\/\/|\\\\)|\bwww\.|(?<![\w:/])\/\/(?=[\w-]+\.)|\b(?:javascript|data|vbscript|file|mailto):)[^\s<>"'`\ue000-\uf8ff]+|(?<![\w@./-])(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,24}(?::\d+)?[/?][^\s<>"'`\ue000-\uf8ff]*/giu;

/** Whether an address is the app's own page, or an exact match with an address the facts carry. */
export function isLinkAllowed(raw: string, known: ReadonlySet<string>, allow?: (url: string) => boolean): boolean {
  const url = normalizeUrl(raw);
  return url !== undefined && (known.has(url) || allow?.(url) === true);
}

/** The address as a browser would open it, or undefined for one no reply may link to. */
export function normalizeUrl(raw: string): string | undefined {
  const decoded = decodeEntities(raw.trim().replace(/^<|>$/g, ''));
  // Browsers drop tabs and newlines and read a backslash as a slash, so "/\evil.test" is another host.
  const url = [...decoded].filter((char) => char.charCodeAt(0) > 32).join('').replace(/\\/g, '/');
  if (!url) return undefined;
  if (/^[/#?](?!\/)/.test(url)) return url;
  try {
    const parsed = new URL(url.startsWith('//') ? `https:${url}` : url);
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([\da-f]{1,6});?/giu, (_, hex: string) => codePoint(parseInt(hex, 16)))
    .replace(/&#(\d{1,7});?/gu, (_, digits: string) => codePoint(Number(digits)))
    .replace(/&(colon|sol|bsol|tab|newline|period|amp);/giu, (_, name: string) => ({ colon: ':', sol: '/', bsol: '\\', tab: '', newline: '', period: '.', amp: '&' })[name.toLowerCase()] ?? '');
}

function codePoint(value: number): string {
  return value > 0 && value < 0x110000 && (value < 0xd800 || value > 0xdfff) ? String.fromCodePoint(value) : '';
}

/**
 * Keeps links to known addresses and takes every other one out: a link keeps its words, an image goes
 * (a browser loads it without a click, which is how a hijacked model sends data out), and so do
 * reference definitions, autolinks, bare addresses and HTML tags. Whatever still looks like the start
 * of a link afterwards is broken on purpose.
 */
export function guardLinks(raw: string, known: ReadonlySet<string>, policy: LinkPolicy = {}): LinkResult {
  const removed: string[] = [];
  const kept: string[] = [];
  const keep = (shown: string) => `\ue000${String.fromCharCode(0xe100 + kept.push(shown) - 1)}\ue001`;
  const allowed = (url: string) => {
    if (kept.length < 2000 && isLinkAllowed(url, known, policy.allow)) return true;
    removed.push(url.replace(/^<|>$/g, ''));
    return false;
  };
  let text = raw.replace(PRIVATE, '');
  text = text.replace(DEFINITION, (_, url: string) => {
    removed.push(url);
    return '';
  });
  text = text.replace(IMAGE, (image, url?: string) => {
    removed.push(url ?? image);
    return '';
  });
  text = text.replace(AUTOLINK, (_, url: string) => (allowed(url) ? keep(`<${url}>`) : (policy.replacement ?? '')));
  // Innermost first, so a link nested in another one's words can't bring the outer one back.
  for (let pass = 0; pass < 200; pass++) {
    const link = INLINE.exec(text);
    if (!link) break;
    const words = link[1]!;
    const url = link[2] ?? '';
    const shown = allowed(url) ? `${keep('[')}${words}${keep(`](${url})`)}` : words;
    text = text.slice(0, link.index) + shown + text.slice(link.index + link[0].length);
  }
  text = text.replace(REFERENCE, '$1').replace(TAG, '');
  text = text.replace(BARE, (found) => {
    const url = found.replace(/[.,;:!?)\]}*_~]+$/u, '');
    const rest = found.slice(url.length);
    return (allowed(url) ? keep(url) : (policy.replacement ?? '')) + rest;
  });
  text = text.replace(/\]\(/gu, '] (').replace(/!\[/gu, '[').replace(/^([ \t>]*\[[^[\]\n]+\]):/gmu, '$1 :');
  text = text.replace(/\ue000(.)\ue001/gu, (_, code: string) => kept[code.charCodeAt(0) - 0xe100] ?? '');
  return { text, removed };
}
