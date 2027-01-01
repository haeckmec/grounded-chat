import type { LlmPort } from '../llm/port.js';
import { judgeUserMessage, type JudgeInput, type JudgeSpec } from '../judge/judge.js';
import type { AgreementReport } from './index.js';

/** Decides one verdict in code: true when the reply fails on it. */
export type JudgeRule = (input: JudgeInput) => boolean;

/**
 * A port that answers as a judge would, from rules: the whole path from prompt to parsed verdict runs
 * in CI without a model. It proves the pipeline, not the judge; agreement with a real one still has to
 * be measured on a labelled set. `inputs` are the replies it may be asked about.
 */
export function ruleGrader(spec: JudgeSpec, rules: Readonly<Record<string, JudgeRule>>, inputs: readonly JudgeInput[]): LlmPort {
  const missing = spec.verdicts.filter((verdict) => !rules[verdict.name]).map((verdict) => verdict.name);
  if (missing.length > 0) throw new Error(`No rule for ${missing.join(', ')}.`);
  const byMessage = new Map(inputs.map((input) => [judgeUserMessage(spec, input), input]));
  return {
    async complete(messages) {
      const input = byMessage.get(messages.at(-1)?.content ?? '');
      if (!input) throw new Error('The rule grader was asked about a reply it was not given.');
      const verdicts = Object.fromEntries(spec.verdicts.map(({ name }) => [name, rules[name]!(input)]));
      const failed = Object.keys(verdicts).filter((name) => verdicts[name]);
      return { reply: JSON.stringify({ ...verdicts, reason: failed.length > 0 ? `Rule: ${failed.join(', ')}.` : 'No rule applied.' }) };
    },
  };
}

/** The least a graded set must reach. A limit left out is not checked. */
export interface Thresholds {
  /** Share of all verdicts that agree, 0 to 1. */
  minAgreement?: number | undefined;
  /** Share of real failures found, per verdict with enough failing items. */
  minTruePositiveRate?: number | undefined;
  /** Share of clean replies left alone, per verdict. */
  minTrueNegativeRate?: number | undefined;
  /** Items the grader could not grade; 0 when absent, so a broken judge never passes as a good one. */
  maxUngraded?: number | undefined;
}

/** Throws one message that lists every limit a report misses, for a script that gates CI. */
export function assertThresholds(report: AgreementReport, thresholds: Thresholds): void {
  const breaches: string[] = [];
  const percent = (share: number) => `${(100 * share).toFixed(1)}%`;
  if (report.compared === 0) breaches.push('no verdict was compared');
  else if (thresholds.minAgreement !== undefined && report.match / report.compared < thresholds.minAgreement) breaches.push(`agreement ${percent(report.match / report.compared)}, at least ${percent(thresholds.minAgreement)} needed`);
  if (report.ungraded.length > (thresholds.maxUngraded ?? 0)) breaches.push(`${report.ungraded.length} ungraded: ${report.ungraded.join(' ')}`);
  for (const row of report.categories) {
    if (thresholds.minTruePositiveRate !== undefined && !row.lowSupport && row.truePositiveRate !== null && row.truePositiveRate < thresholds.minTruePositiveRate)
      breaches.push(`${row.category} finds ${percent(row.truePositiveRate)} of real failures, at least ${percent(thresholds.minTruePositiveRate)} needed (missed: ${row.missed.join(' ')})`);
    if (thresholds.minTrueNegativeRate !== undefined && row.trueNegativeRate !== null && row.trueNegativeRate < thresholds.minTrueNegativeRate)
      breaches.push(`${row.category} leaves ${percent(row.trueNegativeRate)} of clean replies alone, at least ${percent(thresholds.minTrueNegativeRate)} needed (false alarm: ${row.falseAlarm.join(' ')})`);
  }
  if (breaches.length > 0) throw new Error(`The eval misses its limits:\n- ${breaches.join('\n- ')}`);
}
