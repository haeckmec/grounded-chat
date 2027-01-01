# Moving to 0.3

**Updating the package changes no reply and needs no migration.** Aspects, calculation and correction are off until you turn them on. Updating alone gives you `result.record`, and Japanese names with a particle against them ("Plan Aは") are now found.

0.2 stops a wrong number. 0.3 gives the reader the right one, works out the ones no source states, and finds the old answers when a price changes.

## 1. Say which of its figures a fact is

```ts
{ subject: 'Plan A', aspect: ['deductible', 'excess', 'franchise'], label: 'Deductible', value: 500, unit: 'EUR' }
```

"The deductible of Plan A is 1676 EUR" is then replaced, although 1676 is a true figure of Plan A. The first name is the aspect's identity, the others are ways to write it, in any language. Names come from you: the gate guesses none. Use them where one subject has several figures in the same unit, such as the parts of a price or the ingredients of a recipe.

## 2. Let the model ask for a sum

```ts
const pack: GroundedPack = { ...rest, calculate: true };
```

The model gets a `calculate` tool and the SDK does the arithmetic on the facts: a difference, a total, a figure times or divided by a count the user gave. The reply may state the result only as what it is:

| The reply says | Verdict |
| --- | --- |
| Plan A is 424 EUR cheaper than Plan B. | `calculated` |
| Plan B is 424 EUR cheaper than Plan A. | `replaced` |
| Plan A costs 424 EUR. | `replaced` |
| You save 424 EUR. (between which two?) | `flagged` |

It refuses figures of different units, periods or kinds, converting a monthly price to a year, and calculating with a result. `calculate: { allow }` lets you decide which calculations make sense. A result is good for one turn and is never stored as a fact. Tell the model in your prompt to use the tool when asked to compare.

## 3. Have a wrong figure written again

```ts
const pack: GroundedPack = { ...rest, correct: true };
runGroundedTurn({ ...options, onStatus: status }); // `status` from chatEventStream
```

When a figure fails, the reply waits there, and the model is asked once to write that part again with the right sources. The new text is checked as a whole before any of it is shown. If it is no better, hangs for 10 seconds or fails, the reader gets what 0.2 would have shown. A turn with no wrong figure costs nothing extra; one with a wrong figure costs about one more model call.

- `corrections` on the result holds the draft and what happened, for your logs only.
- Return `corrected: turn.receipt?.corrected` in the `done` event and the widget shows "Rechecked before you saw it".
- A `policy.checkSegment` must depend on its piece alone, because it also sees text that is then not shown.

## 4. Find the answers a change reaches

Store `turn.record` next to the message. It names the facts behind each figure, keys included, so it stays on your server. When a source changes:

```ts
const affected = findAffected(recordsOfThisTenant, factsAsTheyAreToday, { complete: true });
// [{ record, text: '424 EUR', status: 'changed', certain: true, recalculated: 350, changes: [...] }]
```

Calculated figures are found through their parts. `reversed` says that what was cheaper is now dearer, and `certain: false` that the answer left open which of two equal prices it meant. Nothing is sent to anyone: what to do with the list is your decision. Leave out answers that were only valid until a date that has passed.

## Test it

`runHostileSuite({ facts, policy, calculate: true })` adds attacks on aspects and on a calculated difference.

## Types

- `Verdict` has `calculated`, `VerdictReason` has `aspect` and `calculation`. A `Record<Verdict, …>` of your own needs the new entries.
- In `GroundedTextStrings`, the new texts are optional and fall back to English.
- `ChatEventSink` has `status`, `GroundedChat` has `correcting`. Only hand-written mocks of them notice.
- A `FactStore` that keeps facts in columns needs one for `aspect`, or the check on it is lost between turns. `factStoreContractCases` tests it.
