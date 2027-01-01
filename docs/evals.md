# Evals

Code first, a judge for what code can't see, people to check the judge.

| Question | Use | Costs a model call |
| --- | --- | --- |
| Is every figure, link and planted code handled? | `runHostileSuite` in your unit tests | No |
| Does the path from prompt to parsed verdict work? | `ruleGrader` in CI | No |
| Does the judge agree with people? | `gradeEvalSet` and `agreement` on a labelled set, by hand when the judge or its wording changes | Yes, one per item |
| How do real turns do? | `createJudgeSampler` on a share of live turns, `failuresByVerdict` for the report | Yes, one per sampled turn |

**Leave figures to the gate.** It decides before the reader sees the reply, for free and the same way every time. Ask the judge about claims in words, scope and tone.

## Check the judge against people

```ts
const grades = await gradeEvalSet({ items, grade: async (item) => { const result = await gradeReply(llm, SPEC, toInput(item)); return result.graded ? result.verdicts : null; } });
const report = agreement(items, grades, (item) => item.labels, SPEC.verdicts.map((verdict) => verdict.name));
assertThresholds(report, { minAgreement: 0.95, minTruePositiveRate: 0.8 });
```

Read `truePositiveRate` before agreement: on a set where 9 in 10 replies are fine, a judge that never objects agrees 90% of the time and finds nothing. `kappa` takes that chance agreement out, and is `null` where it has no meaning. `lowSupport` marks a verdict with fewer than 5 labelled failures; its rates rest on too little to quote.

## Sample live turns

```ts
const sampler = createJudgeSampler({ rate: 0.1, grader: 'gemini-3.5-flash-lite', grade: (input) => gradeReply(llm, SPEC, input), store });
after(() => sampler.maybeGrade({ sessionId, facts, userMessage, reply })); // once the reply is out
```

A judge that could not grade is stored as ungraded with its error, never as a pass. `fallbackLlm([first, second])` moves on when a provider answers 429 or 503.
