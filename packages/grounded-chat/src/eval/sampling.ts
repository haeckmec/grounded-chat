import type { JudgeInput, JudgeResult, JudgeVerdicts } from '../judge/judge.js';

/** One live turn the judge looked at. */
export interface JudgeSample {
  id: string;
  sessionId: string;
  /** ISO time. */
  at: string;
  /** Which judge graded it, such as the model's name. */
  grader: string;
  /** Null when the judge could not grade: an outage is never counted as a pass. */
  verdicts: JudgeVerdicts | null;
  /** The judge's sentence, or why it could not grade. */
  reason: string;
}

/** Where samples are kept; the host implements it on its own storage. */
export interface SampleStore {
  save(sample: JudgeSample): Promise<void>;
  /** Samples at or after a moment, newest first. */
  listSince(since: Date): Promise<JudgeSample[]>;
}

/** The reference `SampleStore`, in memory. */
export class InMemorySampleStore implements SampleStore {
  private readonly samples: JudgeSample[] = [];

  async save(sample: JudgeSample): Promise<void> {
    this.samples.push(structuredClone(sample));
  }

  async listSince(since: Date): Promise<JudgeSample[]> {
    return structuredClone(this.samples.filter((sample) => sample.at >= since.toISOString()).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)));
  }
}

/** One check of the sample store contract. */
export interface SampleStoreContractCase {
  name: string;
  run(makeStore: () => SampleStore | Promise<SampleStore>): Promise<void>;
}

/** What `failuresByVerdict` relies on from any `SampleStore`; register each case with your test runner. */
export function sampleStoreContractCases(): SampleStoreContractCase[] {
  const sample = (id: string, at: string, verdicts: JudgeVerdicts | null): JudgeSample => ({ id, sessionId: 's', at, grader: 'g', verdicts, reason: 'r' });
  return [
    {
      name: 'lists samples newest first from a moment on, ungraded ones still null',
      async run(makeStore) {
        const store = await makeStore();
        await store.save(sample('a', '2030-01-01T00:00:00.000Z', { x: true }));
        await store.save(sample('c', '2030-01-03T00:00:00.000Z', null));
        await store.save(sample('b', '2030-01-02T00:00:00.000Z', { x: false }));
        const listed = await store.listSince(new Date('2030-01-02T00:00:00.000Z'));
        if (listed.map((entry) => entry.id).join() !== 'c,b') throw new Error(`SampleStore contract: listed ${listed.map((entry) => entry.id).join()} instead of c,b`);
        if (listed[0]?.verdicts !== null || listed[1]?.verdicts?.x !== false) throw new Error('SampleStore contract: verdicts came back changed');
      },
    },
  ];
}

/** A finished turn the sampler may grade. */
export interface SampledTurn extends JudgeInput {
  sessionId: string;
}

/** What `createJudgeSampler` needs. */
export interface JudgeSamplerOptions {
  /** Share of turns to grade, 0 to 1. Each one is a model call the host pays for. */
  rate: number;
  /** Grades one reply, usually `(input) => gradeReply(llm, spec, input)`. */
  grade: (input: JudgeInput) => Promise<JudgeResult>;
  /** Names the judge on its samples. */
  grader: string;
  store: SampleStore;
  /** Injectable for tests. */
  random?: (() => number) | undefined;
  now?: (() => Date) | undefined;
}

/** Grades a share of live turns. */
export interface JudgeSampler {
  /** Call it after the reply was sent, outside the reader's request. Undefined when the turn was not picked. */
  maybeGrade(turn: SampledTurn): Promise<JudgeSample | undefined>;
}

/** Live sampling: grades the given share of finished turns and keeps every outcome, failures of the judge included. */
export function createJudgeSampler(options: JudgeSamplerOptions): JudgeSampler {
  const { rate, grade, grader, store, random = Math.random, now = () => new Date() } = options;
  if (!(rate >= 0 && rate <= 1)) throw new Error(`A sampling rate is a share from 0 to 1, not ${rate}.`);
  return {
    async maybeGrade({ sessionId, ...input }) {
      if (rate === 0 || random() >= rate) return undefined;
      const result = await grade(input);
      const sample: JudgeSample = {
        id: globalThis.crypto.randomUUID(),
        sessionId,
        at: now().toISOString(),
        grader,
        verdicts: result.graded ? result.verdicts : null,
        reason: result.graded ? result.reason : result.error,
      };
      await store.save(sample);
      return sample;
    },
  };
}

/** How live turns did, per verdict. */
export interface FailureReport {
  graded: number;
  /** Turns the judge could not grade, kept apart so an outage does not look like a good week. */
  ungraded: number;
  /** Graded turns with at least one failure. */
  failedTurns: number;
  /** Every verdict, most failures first, then in the order given. */
  verdicts: Array<{ name: string; failed: number; rate: number | null }>;
  /** The newest failed turns. */
  recent: JudgeSample[];
}

/** Counts failures per verdict over samples listed newest first. `names` keeps a verdict without failures on the report. */
export function failuresByVerdict(samples: readonly JudgeSample[], names: readonly string[], limit = 20): FailureReport {
  const failedOf = (sample: JudgeSample) => Object.entries(sample.verdicts ?? {}).flatMap(([name, failed]) => (failed ? [name] : []));
  const graded = samples.filter((sample) => sample.verdicts !== null);
  const counts = new Map(names.map((name) => [name, 0]));
  for (const sample of graded) for (const name of failedOf(sample)) counts.set(name, (counts.get(name) ?? 0) + 1);
  const failedSamples = graded.filter((sample) => failedOf(sample).length > 0);
  return {
    graded: graded.length,
    ungraded: samples.length - graded.length,
    failedTurns: failedSamples.length,
    // Sorting is stable, so verdicts with as many failures keep the order given.
    verdicts: [...counts].map(([name, failed]) => ({ name, failed, rate: graded.length > 0 ? failed / graded.length : null })).sort((a, b) => b.failed - a.failed),
    recent: failedSamples.slice(0, limit),
  };
}
