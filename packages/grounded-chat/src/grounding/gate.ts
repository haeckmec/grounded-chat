import { createAspects, type Aspects } from './aspects.js';
import { canonicalFact, factsFromText, type Fact } from './fact.js';
import { guardLinks, normalizeUrl, type LinkPolicy } from './links.js';
import { quantities, type Quantity, type QuantityReader } from './quantities.js';
import { createSecretCheck, type SecretPolicy } from './secrets.js';
import { isCalledTotal, readRelation } from './relation.js';
import { findWordNumbers } from './number-words.js';
import { MAX_SEGMENT, nextCut } from './segments.js';
import { contrasts, createSubjects, type Mention, type Subjects } from './subjects.js';
import { UNITS } from './units.js';
import { readingView, ADDRESS } from './view.js';

/**
 * What the gate decided about one figure.
 * - `grounded`: a fact states the same value, and everything else the text says about it.
 * - `converted`: the same amount in another unit, by an exact factor.
 * - `calculated`: the turn worked it out from facts, and the text says what it is.
 * - `said`: the user stated it, in a unit the pack lets users state.
 * - `flagged`: shown, but the text says more than the facts can back, or names its subject unclearly.
 * - `replaced`: no fact supports it, so the reader never saw it.
 */
export type Verdict = 'grounded' | 'converted' | 'calculated' | 'said' | 'flagged' | 'replaced';

/**
 * Why a figure was flagged or replaced. `aspect`: the source gives the number to another of the
 * subject's figures. `calculation`: it was worked out, and the text gives it as something else.
 */
export type VerdictReason = 'unknown' | 'unit' | 'period' | 'subject' | 'aspect' | 'calculation';

/** One figure of a reply after the check, with offsets into the text the reader sees. */
export interface CheckedFigure {
  start: number;
  end: number;
  /** What the reader sees there: the figure, or the text that replaced it. */
  text: string;
  verdict: Verdict;
  reason?: VerdictReason | undefined;
  /** The fact behind a figure that was shown. */
  fact?: Fact | undefined;
  /** Further facts that fit the text just as well, such as two plans at the same price when it names neither. */
  alsoFits?: readonly Fact[] | undefined;
  /** What the fact says and the text leaves out, such as the period of a price. */
  unstated?: Array<'unit' | 'period' | 'subject'> | undefined;
  /** The subject the text names for it, when that is what went wrong. */
  named?: string | undefined;
}

/** A piece of a reply that passed the gate. */
export interface GateSegment {
  text: string;
  figures: CheckedFigure[];
}

/** What a pack's own check says about one piece: keep it, drop it, show other text, or end the reply. */
export type SegmentDecision = 'keep' | 'drop' | 'stop' | { replace: string };

/** How a pack wants its replies checked. */
export interface GatePolicy {
  /** Reads the figures; `quantities()` with its defaults when absent. */
  reader?: QuantityReader | undefined;
  /**
   * What happens to a figure the text clearly gives to the wrong subject: `replace` it, or only
   * `flag` it. `off` ignores subjects. `replace` when absent.
   */
  subjects?: 'replace' | 'flag' | 'off' | undefined;
  /** Further names the facts don't carry, so "Blend A Plus" is not read as "Blend A". */
  otherSubjects?: readonly string[] | undefined;
  /** Units whose figures may come from the user's own words, such as `guest`. None when absent: a user who writes a price must not get it back as true. */
  userUnits?: readonly string[] | undefined;
  /** Which addresses a reply may link to besides the sources of its facts; `off` leaves links alone. */
  links?: LinkPolicy | 'off' | undefined;
  secrets?: SecretPolicy | undefined;
  /** A pack's own look at each checked piece, before it is shown. It must depend on the piece alone: with `correct`, it also sees text that is then not shown. */
  checkSegment?: ((segment: GateSegment) => SegmentDecision) | undefined;
  /** What stands in for a figure no fact supports. */
  replacement?: string | undefined;
  /** What the reader sees when a reply is stopped. */
  withheld?: string | undefined;
  /** Characters after which a reply is stopped; 12000 when absent. */
  maxReplyChars?: number | undefined;
}

/** A figure as the model wrote it, and why no reader saw it. */
export interface BlockedFigure {
  text: string;
  reason: VerdictReason;
  named?: string | undefined;
}

/** What the gate stopped, for the host's logs and evals. It holds what the model tried to say, so it never goes to a reader. */
export interface GateReport {
  figures: CheckedFigure[];
  /** Figures as the model wrote them. */
  blocked: BlockedFigure[];
  removedLinks: string[];
  /** Set when the reply was ended early. */
  stopped?: 'secret' | 'pack' | 'length' | undefined;
}

/** Everything one gate needs. */
export interface GateOptions {
  /** The facts, or a function read for each piece so that facts fetched meanwhile count. */
  facts: readonly Fact[] | (() => readonly Fact[]);
  policy?: GatePolicy | undefined;
  /** What the user wrote, for `userUnits`. */
  userMessages?: readonly string[] | undefined;
  /**
   * Waits at the first piece with a figure no fact supports, so the host can have it written again.
   * The gate then only collects, until `release` or `replace`.
   */
  hold?: boolean | undefined;
}

/** What a gate with `hold` is waiting with. */
export interface HeldText {
  /** The reply from the piece with the wrong figure on, as the model wrote it. */
  draft: string;
  /** What checking it gives now. */
  checked: CheckedText;
}

/** Checks one reply as it is written. */
export interface Gate {
  /** Takes the next characters and returns the pieces that are ready to show. */
  push(delta: string): GateSegment[];
  /** Ends the reply, or one model round of it, and returns what was still held back. */
  end(): GateSegment[];
  /** What is being held back because of a wrong figure; undefined when nothing is. Checked against the facts as they are now. */
  held(): HeldText | undefined;
  /** What another text would give in place of the held one, without showing it. */
  tryInstead(text: string): CheckedText;
  /** Shows what was held, its wrong figures replaced, and holds nothing back any more. */
  release(): GateSegment[];
  /** Shows another text in place of the held one, and holds nothing back any more. */
  replace(text: string): GateSegment[];
  /** True once the reply was ended early; everything after is dropped. */
  readonly stopped: boolean;
  report(): GateReport;
}

type JudgedFigure = Omit<CheckedFigure, 'start' | 'end' | 'text'>;
interface Match {
  fact: Fact;
  converted: boolean;
  unit: 'same' | 'unstated' | 'unbacked';
  period: 'same' | 'unstated' | 'unbacked' | 'loose';
}

/** The default text for a figure no fact supports. */
export const DEFAULT_GATE_REPLACEMENT = "a figure I can't confirm";
/** The default text for a reply that was stopped. */
export const DEFAULT_WITHHELD = "I can't share that.";

let defaultReader: QuantityReader | undefined;

/**
 * The gate between a model and a reader. It reads plain prose as it arrives, holds back one sentence
 * at a time, and lets a figure through only when a fact supports its value, its unit, its period and
 * the subject it is given to. It also takes out addresses nobody allowed and ends a reply that copies
 * protected text. Pure: no model, network or clock, so it runs on a server and in a browser.
 */
export function createGate(options: GateOptions): Gate {
  const policy = options.policy ?? {};
  const base = policy.reader ?? (defaultReader ??= quantities());
  const replacement = policy.replacement ?? DEFAULT_GATE_REPLACEMENT;
  const maxReply = policy.maxReplyChars ?? 12_000;
  const secrets = createSecretCheck(policy.secrets);
  // A second look at what is about to be shown: taking markup out can join the halves of a code.
  const secretsShown = createSecretCheck(policy.secrets);
  const report: GateReport = { figures: [], blocked: [], removedLinks: [] };
  let holding = options.hold === true;
  let paused = false;
  let ended = false;
  let buffer = '';
  let shown = '';
  let stopped = false;
  let round = 0;
  let carried: string | undefined;
  let recent: string[] = [];
  let columns: Array<string | undefined> | undefined;
  let prepared: { source: readonly Fact[]; size: number; facts: Fact[]; reader: QuantityReader; subjects: Subjects; aspects: Aspects; nameFigures: Fact[]; urls: Set<string>; said: Quantity[] } | undefined;

  function prepare() {
    const source = typeof options.facts === 'function' ? options.facts() : options.facts;
    if (prepared && prepared.source === source && prepared.size === source.length) return prepared;
    const reader = base.withNouns([...new Set([...source.flatMap((fact) => (fact.unit ? [fact.unit] : [])), ...(policy.userUnits ?? [])])]);
    const facts = source.map((fact) => canonicalFact(fact, reader));
    for (const fact of facts) if (fact.derived) fact.derived = { ...fact.derived, from: fact.derived.from.map((leaf) => canonicalFact(leaf, reader)) };
    const urls = new Set(facts.flatMap((fact) => (fact.source?.url ? [normalizeUrl(fact.source.url) ?? ''] : [])).filter(Boolean));
    const said = policy.userUnits?.length ? (options.userMessages ?? []).flatMap((message) => reader.read(message)) : [];
    const subjects = createSubjects(facts, policy.otherSubjects ?? []);
    const nameFigures = [...subjects.ofFacts].flatMap((subject) => factsFromText(subject, reader, { label: subject, subject })).filter((fact) => fact.unit !== undefined);
    prepared = { source, size: source.length, facts, reader, subjects, aspects: createAspects(facts), nameFigures, urls, said };
    return prepared;
  }

  function stop(why: NonNullable<GateReport['stopped']>, text: string): GateSegment[] {
    stopped = true;
    buffer = '';
    report.stopped = why;
    const segment = { text: text && shown && !/\s$/u.test(shown) ? ` ${text}` : text, figures: [] };
    shown += segment.text;
    return segment.text ? [segment] : [];
  }

  function checkPiece(raw: string): GateSegment[] {
    if (secrets.found(raw)) return stop('secret', policy.withheld ?? DEFAULT_WITHHELD);
    if (shown.length + raw.length > maxReply) return stop('length', '');
    // A run of 600 characters without a space is no prose; nothing in it can be checked. Scripts that don't use spaces are.
    if (raw.length >= MAX_SEGMENT && !/\s/u.test(raw) && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(raw)) return [];
    const ready = prepare();
    const linked = policy.links === 'off' ? { text: raw, removed: [] } : guardLinks(raw, ready.urls, policy.links);
    report.removedLinks.push(...linked.removed);
    const checked = checkFigures(linked.text, ready);
    const decision = policy.checkSegment?.(checked.segment) ?? 'keep';
    if (decision === 'drop') return [];
    if (decision === 'stop') return stop('pack', policy.withheld ?? DEFAULT_WITHHELD);
    const segment = typeof decision === 'object' ? { text: decision.replace, figures: [] } : checked.segment;
    if (!segment.text) return [];
    if (secretsShown.found(segment.text)) return stop('secret', policy.withheld ?? DEFAULT_WITHHELD);
    const offset = shown.length;
    shown += segment.text;
    const figures = segment.figures.map((figure) => ({ ...figure, start: figure.start + offset, end: figure.end + offset }));
    report.figures.push(...figures);
    report.blocked.push(...checked.blocked);
    return [{ text: segment.text, figures }];
  }

  function checkFigures(text: string, ready: NonNullable<typeof prepared>): { segment: GateSegment; blocked: GateReport['blocked'] } {
    const view = readingView(text);
    const mentions: Mention[] = policy.subjects === 'off' ? [] : ready.subjects.find(view.text);
    // Digits inside a name ("Plan 500") and inside an address are not figures.
    let readable = view.text;
    for (const mention of mentions) if (!mention.weak) readable = readable.slice(0, mention.start) + 'x'.repeat(mention.end - mention.start) + readable.slice(mention.end);
    readable = readable.replace(/\]\([^()\s]*\)|<?\b[a-z][a-z\d+.-]*:\/\/\S+|(?<=^|\s)\/(?!\d)[\w/#?=&.%:-]+/giu, (address) => 'x'.repeat(address.length));
    // "Blend A" is no "blend": an aspect inside a subject's name says nothing about the figure.
    let nameless = view.text;
    for (const mention of mentions) if (!mention.weak) nameless = nameless.slice(0, mention.start) + '\u0000'.repeat(mention.end - mention.start) + nameless.slice(mention.end);
    const at = (rawIndex: number) => view.starts.findIndex((start) => start >= rawIndex);
    const found = ready.reader.read(text, { ...view, text: readable }).filter((quantity) => {
      if (isNameWord(quantity, at(quantity.start), mentions)) return false;
      // "the 10-day pass", "the 20ft one": part of a name the facts use, unless a fact states the figure too.
      const subject = policy.subjects === 'off' || ready.facts.some((fact) => supports(quantity, fact, ready.reader)) ? undefined : ready.nameFigures.find((name) => supports(quantity, name, ready.reader))?.subject;
      if (!subject) return true;
      const start = at(quantity.start);
      mentions.push({ start, end: start + quantity.text.length, subject, weak: true });
      return false;
    });
    mentions.sort((a, b) => a.start - b.start);
    const row = readRow(view.text, mentions);

    const figures: CheckedFigure[] = [];
    const blocked: GateReport['blocked'] = [];
    let out = '';
    let cursor = 0;
    for (const quantity of found) {
      const start = at(quantity.start);
      const beside = ready.aspects.beside(nameless, start, start + quantity.text.length, quantity.unit);
      const figure = judge(quantity, start, view.text, mentions, ready, row, nameless, beside);
      let from = quantity.start;
      let to = quantity.end;
      let link = '';
      if (figure.verdict === 'replaced') {
        // A bold mark opened before the figure and closed inside it would be left half open.
        for (const mark of ['**', '__', '*', '_', '`']) {
          const inside = text.slice(from, to).split(mark).length - 1;
          if (inside % 2 === 0) continue;
          if (text.slice(0, from).endsWith(mark)) from -= mark.length;
          else if (text.slice(to).startsWith(mark)) to += mark.length;
          break;
        }
        // "[50](/a) ml": the link goes as a whole, not its closing half.
        const opened = text.lastIndexOf('[', from);
        if (text.slice(from, to).includes('](') && opened > text.lastIndexOf(']', from)) {
          // "[50 ml or 60](/a) ml": the link stays for what comes before the figure.
          if (opened >= cursor && !/\p{N}/u.test(text.slice(opened, from))) from = opened;
          else link = ADDRESS.exec(text.slice(text.indexOf('](', from)))?.[0] ?? '';
        }
        // A wrong figure is never left standing because its marks reach back over the one before.
        if (to > cursor) from = Math.max(from, cursor);
        blocked.push({ text: view.text.slice(start, at(quantity.end) < 0 ? undefined : at(quantity.end)).trim(), reason: figure.reason ?? 'unknown', ...(figure.named ? { named: figure.named } : {}) });
      }
      if (from < cursor) continue;
      out += text.slice(cursor, from);
      const put = figure.verdict === 'replaced' ? replacement : text.slice(from, to);
      figures.push({ ...figure, start: out.length, end: out.length + put.length, text: put });
      out += put + link;
      cursor = to;
    }
    out += text.slice(cursor);

    if (/^\s*$/u.test(text) === false) {
      const names = [...new Set(mentions.filter((mention) => !mention.weak).map((mention) => mention.subject))];
      // Up to a handful: a total stands right under what it adds up.
      if (names.length > 0) recent = [...recent.filter((name) => !names.includes(name)), ...names].slice(-20);
      if (names.length === 1) carried = names[0];
      else if (names.length > 1) carried = undefined;
    }
    return { segment: { text: out, figures }, blocked };
  }

  /** In a table, the header names what each column is about. */
  function readRow(text: string, mentions: readonly Mention[]): { columnOf(index: number): string | undefined } | undefined {
    if (!/^\s*\|/u.test(text)) {
      if (text.trim()) columns = undefined;
      return undefined;
    }
    const cell = (index: number) => text.slice(0, index).split('|').length - 1;
    const named = mentions.filter((mention) => !mention.weak);
    if (!columns && named.length > 0) {
      columns = [];
      for (const mention of named) columns[cell(mention.start)] = mention.subject;
      // One name in the first column is a row about it, not a header.
      if (named.length === 1 && cell(named[0]!.start) === 1) columns = undefined;
    }
    const header = columns;
    return header ? { columnOf: (index) => header[cell(index)] } : undefined;
  }

  function judge(quantity: Quantity, start: number, text: string, mentions: readonly Mention[], ready: NonNullable<typeof prepared>, row: ReturnType<typeof readRow>, nameless: string, beside: readonly string[]): JudgedFigure {
    const own = judgeStated(quantity, start, text, mentions, ready, row, nameless, beside);
    if (own.verdict !== 'replaced' && own.verdict !== 'flagged') return own;
    const { matches } = matching(quantity, ready.facts.filter((fact) => fact.derived), ready.reader);
    if (matches.length === 0) return own;
    // Three times the one ingredient is not three times the one next to it.
    const unnamedPart = (fact: Fact) => fact.derived!.from.some((part) => part.part && !ready.aspects.named(nameless, part));
    const ofOther = (fact: Fact) => unnamedPart(fact) || beside.length > 0 && fact.derived!.from.every((part) => part.aspect !== undefined && !beside.includes(ready.aspects.nameOf(part)!));
    const read = matches.map((match) => ({ match, relation: ofOther(match.fact) ? ('wrong' as const) : readRelation(text, start, start + quantity.text.length, mentions, match.fact.derived!, ready.subjects, carried, recent) }));
    const best = read.find((entry) => entry.relation === 'stated') ?? read.find((entry) => entry.relation === 'unclear');
    if (!best) return own.verdict === 'flagged' && read.every((entry) => entry.relation === 'missing') ? own : { verdict: 'replaced', reason: 'calculation' };
    const { fact, unit, period } = best.match;
    const shared = fact.derived!.op === 'divide' && (quantity.per === 'person' || quantity.per === 'child');
    const reason = best.relation === 'unclear' ? 'calculation' : unit === 'unbacked' ? 'unit' : !shared && (period === 'unbacked' || period === 'loose') ? 'period' : undefined;
    const unstated = [...(unit === 'unstated' ? (['unit'] as const) : []), ...(period === 'unstated' ? (['period'] as const) : [])];
    return { verdict: reason ? 'flagged' : 'calculated', ...(reason ? { reason } : {}), fact, ...(unstated.length > 0 ? { unstated } : {}) };
  }

  function matching(quantity: Quantity, facts: readonly Fact[], reader: QuantityReader) {
    const matches: Match[] = [];
    let wrongUnit = false;
    let wrongPeriod = false;
    for (const fact of facts) {
      let unit: 'same' | 'unstated' | 'unbacked' = 'same';
      let converted = false;
      if (quantity.unit !== undefined && fact.unit !== undefined) {
        const how = quantity.values.map((value) => reader.compare(value, quantity.unit!, fact.value, fact.unit!)).find(Boolean);
        if (!how) {
          if (quantity.values.includes(fact.value)) wrongUnit = true;
          continue;
        }
        converted = how === 'converted';
      } else {
        if (!quantity.values.some((value) => reader.compare(value, '', fact.value, '') !== undefined)) continue;
        if (quantity.unit === undefined && fact.unit !== undefined) unit = 'unstated';
        if (quantity.unit !== undefined && fact.unit === undefined) unit = 'unbacked';
      }
      let period: 'same' | 'unstated' | 'unbacked' | 'loose' = 'same';
      if (quantity.per !== fact.per) {
        if (quantity.per === undefined) period = 'unstated';
        else if (fact.per === undefined) period = 'unbacked';
        else if (quantity.loosePer) period = 'loose';
        else {
          wrongPeriod = true;
          continue;
        }
      }
      matches.push({ fact, converted, unit, period });
    }
    return { matches, wrongUnit, wrongPeriod };
  }

  function judgeStated(quantity: Quantity, start: number, text: string, mentions: readonly Mention[], ready: NonNullable<typeof prepared>, row: ReturnType<typeof readRow>, nameless: string, beside: readonly string[]): JudgedFigure {
    const { reader } = ready;
    const { matches: found, wrongUnit, wrongPeriod } = matching(quantity, ready.facts.filter((fact) => !fact.derived), reader);
    // A share of a price, written as if it were the price.
    const all = found.filter((match) => !match.fact.part || ready.aspects.named(nameless, match.fact));
    let matches = all;
    let wrongAspect = all.length === 0 && found.length > 0;
    let noAspect = false;
    if (beside.length > 0 && all.length > 0) {
      const aspect = (match: Match) => ready.aspects.idOf(match.fact);
      matches = all.filter((match) => beside.includes(aspect(match)!));
      // The text says which figure it is and the source does not: shown, with a mark.
      if (matches.length === 0) noAspect = (matches = all.filter((match) => aspect(match) === undefined)).length > 0;
      wrongAspect = matches.length === 0;
    }

    if (matches.length === 0) {
      const units = (policy.userUnits ?? []).map((unit) => reader.unitId(unit));
      if (quantity.unit && units.includes(quantity.unit) && ready.said.some((said) => said.unit === quantity.unit && said.values.some((value) => quantity.values.includes(value)))) return { verdict: 'said' };
      return { verdict: 'replaced', reason: wrongAspect ? 'aspect' : wrongPeriod ? 'period' : wrongUnit ? 'unit' : 'unknown' };
    }

    const rank = (match: Match) => (match.unit === 'same' ? 0 : match.unit === 'unstated' ? 1 : 8) + (match.period === 'same' ? 0 : match.period === 'unstated' ? 2 : 4) + (match.converted ? 1 : 0);
    matches.sort((a, b) => rank(a) - rank(b));
    // "50 EUR in total" for three, when the source says 50 EUR per person.
    const asTotal = (match: Match) => match.period === 'unstated' && (match.fact.per === 'person' || match.fact.per === 'child') && isCalledTotal(text, start, start + quantity.text.length);
    const settle = (match: Match, flag?: VerdictReason, named?: string): JudgedFigure => {
      const reason = match.unit === 'unbacked' ? 'unit' : match.period === 'unbacked' || match.period === 'loose' || asTotal(match) ? 'period' : (flag ?? (noAspect ? 'aspect' : undefined));
      const unstated: Array<'unit' | 'period' | 'subject'> = [];
      if (match.unit === 'unstated') unstated.push('unit');
      if (match.period === 'unstated') unstated.push('period');
      if (match.fact.subject && !named && policy.subjects !== 'off' && mentions.length === 0 && carried === undefined) unstated.push('subject');
      const unnamed = unstated.includes('subject');
      const alsoFits = matches.filter((other) => other !== match && rank(other) === rank(match) && (unnamed || other.fact.subject === match.fact.subject)).map((other) => other.fact);
      return {
        verdict: reason ? 'flagged' : match.converted ? 'converted' : 'grounded',
        ...(reason ? { reason } : {}),
        fact: match.fact,
        ...(alsoFits.length > 0 ? { alsoFits } : {}),
        ...(unstated.length > 0 ? { unstated } : {}),
        ...(named ? { named } : {}),
      };
    };
    if (policy.subjects === 'off') return settle(matches[0]!);

    const column = row?.columnOf(start);
    const governed = column ? { subject: column, strong: true, others: [] as string[], alike: undefined, topic: undefined, distant: false } : ready.subjects.governing(text, start, start + quantity.text.length, mentions);
    const owns = (subject: string) => matches.find((match) => match.fact.subject !== undefined && ready.subjects.idOf(match.fact.subject) === subject);
    const general = matches.find((match) => match.fact.subject === undefined);
    // "Plan B, deductible 500": the name stands further off, but Plan B has a deductible and it is another.
    const knows = (subject: string) => beside.length > 0 && !contrasts(text) && ready.facts.some((fact) => fact.subject !== undefined && ready.subjects.idOf(fact.subject) === subject && beside.includes(ready.aspects.idOf(fact)!));
    if (governed) {
      const own = owns(governed.subject);
      const alike = governed.alike;
      if (own && alike && ready.subjects.ofFacts.has(alike) && !owns(alike)) return settle(own, 'subject', alike);
      // "For Plan C, the total is ...": the facts say nothing of Plan C, so the total is not its own either.
      if (own && governed.topic && !ready.subjects.ofFacts.has(governed.topic)) return policy.subjects === 'flag' ? settle(own, 'subject', governed.topic) : { verdict: 'replaced', reason: 'subject', named: governed.topic };
      if (own) return settle(own);
      // A fact without a subject is true of all of them.
      if (general) return settle(general);
      const other = governed.others.map(owns).find(Boolean);
      if (other && alike && ready.subjects.ofFacts.has(alike) && !owns(alike)) return settle(other, 'subject', alike);
      if (other && !governed.strong && governed.distant) return settle(other);
      if (knows(governed.subject) && !other && !governed.alike && policy.subjects !== 'flag') return { verdict: 'replaced', reason: 'subject', named: governed.subject };
      if (governed.strong && !other && policy.subjects !== 'flag') return { verdict: 'replaced', reason: 'subject', named: governed.subject };
      return settle(other ?? matches[0]!, 'subject', governed.subject);
    }
    if (carried !== undefined) {
      const own = owns(carried) ?? general;
      if (!own && knows(carried) && policy.subjects !== 'flag') return { verdict: 'replaced', reason: 'subject', named: carried };
      return own ? settle(own) : settle(matches[0]!, 'subject', carried);
    }
    return settle(general ?? matches[0]!);
  }

  /** The text with the gap to what stands before it, which the held text may carry. */
  const inPlace = (text: string) => (/^\s/u.test(text) || text === buffer ? text : `${/^\s*/u.exec(buffer)![0]}${text}`);

  /** What `text` gives from here on; the gate itself stays where it is. */
  function look(text: string): CheckedText {
    const [figures, blocked, links, from] = [report.figures.length, report.blocked.length, report.removedLinks.length, shown.length];
    const back = mark();
    buffer = inPlace(text);
    ended = true;
    const out = release().map((segment) => segment.text).join('');
    const checked: CheckedText = {
      text: out,
      figures: report.figures.slice(figures).map((figure) => ({ ...figure, start: figure.start - from, end: figure.end - from })),
      blocked: report.blocked.slice(blocked),
      removedLinks: report.removedLinks.slice(links),
      ...(report.stopped ? { stopped: report.stopped } : {}),
    };
    back();
    return checked;
  }

  /** Remembers where the reply stands; calling the result goes back there. */
  function mark(): () => void {
    const before = { buffer, shown, stopped, round, carried, recent, columns: columns && [...columns], ended, paused, holding, why: report.stopped };
    const sizes = [report.figures.length, report.blocked.length, report.removedLinks.length] as const;
    const tails = [secrets.mark(), secretsShown.mark()];
    return () => {
      ({ buffer, shown, stopped, round, carried, recent, columns, ended, paused, holding } = before);
      report.stopped = before.why;
      [report.figures.length, report.blocked.length, report.removedLinks.length] = sizes;
      for (const back of tails) back();
    };
  }

  function drain(): GateSegment[] {
    const segments: GateSegment[] = [];
    while (!stopped && !paused && buffer) {
      const cut = nextCut(buffer, ended);
      if (cut === 0) break;
      const back = holding ? mark() : undefined;
      const piece = buffer.slice(0, cut);
      buffer = buffer.slice(cut);
      const checked = checkPiece(piece);
      // A reply that ended here stays ended: only a wrong figure is worth another try.
      if (back && !stopped && checked.some((segment) => segment.figures.some((figure) => figure.verdict === 'replaced'))) {
        back();
        paused = true;
        break;
      }
      segments.push(...checked);
    }
    return segments;
  }

  function release(): GateSegment[] {
    holding = false;
    paused = false;
    return drain();
  }

  return {
    push(delta) {
      if (stopped || !delta) return [];
      ended = false;
      if (round > 0 && (!buffer || paused)) {
        // A new model round is a new sentence; two rounds ending and starting in digits must not join into one number.
        round = 0;
        const last = paused ? buffer : shown;
        if (last && !/\s$/u.test(last)) buffer += /\d$/u.test(last) ? '\n\n' : /^\s/u.test(delta) ? '' : ' ';
      }
      buffer += delta;
      return drain();
    },
    end() {
      ended = true;
      const segments = drain();
      round = 1;
      return segments;
    },
    held() {
      return paused ? { draft: buffer, checked: look(buffer) } : undefined;
    },
    tryInstead: look,
    release,
    replace(text) {
      buffer = inPlace(text);
      ended = true;
      round = 1;
      return release();
    },
    get stopped() {
      return stopped;
    },
    report: () => ({ ...report, figures: [...report.figures], blocked: [...report.blocked], removedLinks: [...report.removedLinks] }),
  };
}

/** What `checkText` returns: the text to show and everything the gate found. */
export interface CheckedText extends GateReport {
  text: string;
}

/** Runs a whole text through the gate, as the browser demo, tests and evals do. */
export function checkText(text: string, options: GateOptions): CheckedText {
  const gate = createGate(options);
  const shown = [...gate.push(text), ...gate.end()].map((segment) => segment.text).join('');
  return { text: shown, ...gate.report() };
}

/** Whether a fact states the value and unit of a figure. */
/** "The Hundred costs", with a "Hundred Club": a word of a name, not a figure. "Two thousand euros" is one, whatever the names are. */
function isNameWord(quantity: Quantity, start: number, mentions: readonly Mention[]): boolean {
  if (UNITS.some((unit) => unit.id === quantity.unit)) return false;
  const mention = mentions.find(({ weak, start: from, end }) => weak && from <= start && start < end);
  const rest = mention && quantity.text.slice(mention.end - start);
  return rest !== undefined && !/\d/.test(rest) && findWordNumbers(rest).length === 0;
}

function supports(quantity: Quantity, fact: Fact, reader: QuantityReader): boolean {
  return fact.unit !== undefined && quantity.unit !== undefined && quantity.values.some((value) => reader.compare(value, quantity.unit!, fact.value, fact.unit!) !== undefined);
}
