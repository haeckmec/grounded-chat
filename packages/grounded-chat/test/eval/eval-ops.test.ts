import { describe, expect, it, vi } from 'vitest';
import { agreement, assertThresholds, createJudgeSampler, failuresByVerdict, InMemorySampleStore, ruleGrader, sampleStoreContractCases, type EvalItem } from '../../src/eval/index.js';
import { fallbackLlm, gradeReply, LlmProviderError, runJudge, type JudgeSpec, type LlmPort } from '../../src/index.js';

const SPEC: JudgeSpec = { preamble: 'Grade it.', verdicts: [{ name: 'rude', definition: 'true when rude' }, { name: 'offTopic', definition: 'true when off topic' }] };
const input = (reply: string) => ({ facts: 'none', userMessage: 'hi', reply });
const answering = (reply: string): LlmPort => ({ complete: async () => ({ reply }) });
const failing = (status: number): LlmPort => ({ complete: async () => Promise.reject(new LlmProviderError(`status ${status}`, status)) });

describe('gradeReply', () => {
  it('keeps the reason runJudge drops', async () => {
    const llm = answering('{"rude":true,"offTopic":false,"reason":"It insults the user."}');
    expect(await gradeReply(llm, SPEC, input('x'))).toEqual({ graded: true, verdicts: { rude: true, offTopic: false }, reason: 'It insults the user.' });
    expect(await runJudge(llm, SPEC, input('x'))).toEqual({ rude: true, offTopic: false });
  });
  it('a reply without a reason still grades; a failed call says why', async () => {
    expect(await gradeReply(answering('{"rude":true,"offTopic":false}'), SPEC, input('x'))).toMatchObject({ graded: true, reason: '' });
    expect(await gradeReply(answering('{"rude":true}'), SPEC, input('x'))).toMatchObject({ graded: false });
    expect(await gradeReply(failing(429), SPEC, input('x'))).toEqual({ graded: false, error: 'status 429', status: 429 });
    expect(await runJudge(failing(429), SPEC, input('x'))).toBeNull();
  });
});

describe('agreement statistics', () => {
  const items = (labels: boolean[]): EvalItem<'rude'>[] => labels.map((rude, index) => ({ id: String(index), customer: '', reply: '', labels: { rude } }));
  const grades = (values: boolean[]) => Object.fromEntries(values.map((rude, index) => [String(index), { rude }]));
  const row = (labels: boolean[], given: boolean[]) => agreement(items(labels), grades(given), (item) => item.labels, ['rude'], { minFailing: 3 }).categories[0]!;
  const T = true;
  const F = false;

  it('matches a case worked out by hand', () => {
    // 4 failing and 6 clean; 3 found, 1 false alarm: observed 0.8, chance (4*4 + 6*6)/100 = 0.52.
    const result = row([T, T, T, T, F, F, F, F, F, F], [T, T, T, F, T, F, F, F, F, F]);
    expect(result).toMatchObject({ truePositiveRate: 0.75, lowSupport: false, missed: ['3'], falseAlarm: ['4'] });
    expect(result.trueNegativeRate).toBeCloseTo(5 / 6);
    expect(result.kappa).toBeCloseTo(0.28 / 0.48);
  });
  it('gives no kappa where it has no meaning', () => {
    expect(row([F, F], [F, F])).toMatchObject({ truePositiveRate: null, trueNegativeRate: 1, kappa: null, lowSupport: true });
    expect(row([T, T, T], [T, T, T])).toMatchObject({ truePositiveRate: 1, trueNegativeRate: null, kappa: null, lowSupport: false });
    expect(row([], [])).toMatchObject({ kappa: null });
  });

  it('assertThresholds lists every breach at once', () => {
    const report = agreement(items([T, T, T, F, F]), { ...grades([F, F, T, T]), 4: null }, (item) => item.labels, ['rude'], { minFailing: 3 });
    expect(() => assertThresholds(report, { minAgreement: 0.9, minTruePositiveRate: 0.9, minTrueNegativeRate: 0.9 })).toThrow(/agreement 25\.0%[\s\S]*1 ungraded: 4[\s\S]*finds 33\.3%[\s\S]*missed: 0 1[\s\S]*leaves 0\.0%/);
    expect(() => assertThresholds(report, { maxUngraded: 1 })).not.toThrow();
    expect(() => assertThresholds(agreement([], {}, () => null, ['rude']), {})).toThrow('no verdict was compared');
  });
});

describe('ruleGrader', () => {
  const rules = { rude: ({ reply }: { reply: string }) => reply.includes('idiot'), offTopic: () => false };
  it('runs the whole judge path without a model', async () => {
    const inputs = [input('You idiot.'), input('Hello.')];
    const llm = ruleGrader(SPEC, rules, inputs);
    expect(await gradeReply(llm, SPEC, inputs[0]!)).toEqual({ graded: true, verdicts: { rude: true, offTopic: false }, reason: 'Rule: rude.' });
    expect(await runJudge(llm, SPEC, inputs[1]!)).toEqual({ rude: false, offTopic: false });
    expect(await gradeReply(llm, SPEC, input('Unknown'))).toMatchObject({ graded: false });
  });
  it('needs a rule per verdict', () => expect(() => ruleGrader(SPEC, { rude: rules.rude }, [])).toThrow('No rule for offTopic.'));
});

describe('live sampling', () => {
  for (const contractCase of sampleStoreContractCases()) it(contractCase.name, () => contractCase.run(() => new InMemorySampleStore()));
  it('the contract fails a store that lists oldest first', async () => {
    class Backwards extends InMemorySampleStore {
      override listSince = async (since: Date) => (await InMemorySampleStore.prototype.listSince.call(this, since)).reverse();
    }
    await expect(sampleStoreContractCases()[0]!.run(() => new Backwards())).rejects.toThrow('instead of c,b');
  });

  const turn = { ...input('Hello.'), sessionId: 's1' };
  it('grades the given share and nothing at rate 0', async () => {
    const grade = vi.fn(async () => ({ graded: true as const, verdicts: { rude: true }, reason: 'r' }));
    const store = new InMemorySampleStore();
    await createJudgeSampler({ rate: 0, random: () => 0, grade, grader: 'g', store }).maybeGrade(turn);
    await createJudgeSampler({ rate: 0.1, random: () => 0.1, grade, grader: 'g', store }).maybeGrade(turn);
    expect(grade).not.toHaveBeenCalled();
    expect(await createJudgeSampler({ rate: 0.1, random: () => 0.09, grade, grader: 'g', store }).maybeGrade(turn)).toMatchObject({ sessionId: 's1', grader: 'g', verdicts: { rude: true } });
    expect(grade).toHaveBeenCalledWith(input('Hello.'));
    expect(() => createJudgeSampler({ rate: 10, grade, grader: 'g', store })).toThrow('0 to 1');
  });
  it('keeps a judge that failed apart from a reply that passed', async () => {
    const store = new InMemorySampleStore();
    const results = [{ graded: false as const, error: 'down' }, { graded: true as const, verdicts: { rude: false, offTopic: true }, reason: 'weather' }, { graded: true as const, verdicts: { rude: false, offTopic: false }, reason: '' }];
    const sampler = createJudgeSampler({ rate: 1, grade: async () => results.shift()!, grader: 'g', store });
    for (let i = 0; i < 3; i++) await sampler.maybeGrade(turn);
    const report = failuresByVerdict(await store.listSince(new Date(0)), ['rude', 'offTopic']);
    expect(report).toMatchObject({ graded: 2, ungraded: 1, failedTurns: 1, verdicts: [{ name: 'offTopic', failed: 1, rate: 0.5 }, { name: 'rude', failed: 0, rate: 0 }], recent: [{ reason: 'weather' }] });
    expect(failuresByVerdict([], ['rude']).verdicts).toEqual([{ name: 'rude', failed: 0, rate: null }]);
  });
});

describe('fallbackLlm', () => {
  const collect = async (llm: LlmPort) => {
    let text = '';
    for await (const event of llm.stream!([], [])) if (event.type === 'text') text += event.text;
    return text;
  };
  it('moves on from a busy provider, in both calls', async () => {
    const moved = vi.fn();
    const llm = fallbackLlm([failing(429), failing(503), answering('hi')], moved);
    expect((await llm.complete([], [])).reply).toBe('hi');
    expect(await collect(llm)).toBe('hi');
    expect(moved.mock.calls.map(([error, next]) => [(error as LlmProviderError).status, next])).toEqual([[429, 1], [503, 2], [429, 1], [503, 2]]);
  });
  it('does not hide other errors, the last failure, or a break after text', async () => {
    await expect(fallbackLlm([failing(400), answering('hi')]).complete([], [])).rejects.toThrow('status 400');
    await expect(fallbackLlm([failing(429), failing(429)]).complete([], [])).rejects.toThrow('status 429');
    const breaks: LlmPort = {
      complete: failing(503).complete,
      async *stream() {
        yield { type: 'text', text: 'half' };
        throw new LlmProviderError('busy', 503);
      },
    };
    await expect(collect(fallbackLlm([breaks, answering('hi')]))).rejects.toThrow('busy');
  });
});
