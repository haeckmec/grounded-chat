# Architecture

What the SDK promises, how it keeps the promise, and where it stops. Written for someone deciding whether to put it in front of customers.

## The problem

A chat that quotes prices can be wrong in a way no one notices: the number exists, and it belongs to something else. Plan A costs 1676 EUR, Plan B costs 2100 EUR, and the reply says "For Plan B you pay 1676 EUR". A check that only asks "did a tool return 1676?" says yes. Versions 0.1.x of this SDK worked that way.

`runGroundedTurn` checks value, unit, period and subject of every figure it can read, and which of the subject's figures it is when the facts say so.

## One grounded turn

```
user message
  → caps (messages, tokens)
  → model ⇄ tools          arguments checked against the schema, time limit, call limit
        tools return facts  { label, value, unit, per, subject, aspect, part, source }
  → gate                    sentence by sentence, before anything is shown
        1 planted codes and copied instructions → the reply ends
        2 links and images                      → only addresses the facts carry
        3 figures                               → verdict per figure
        4 the pack's own check                  → keep, drop, replace or stop
  → correction              only if a figure failed and the pack asks for it: one more try, checked as a whole
  → reader                  text + verdicts, as a stream
  → store                   facts, then the messages, only if the turn succeeded
  → receipt                 what each figure rests on, signed if the host has a key
  → record                  the same with the facts' keys, for the host: finds the answer when a source changes
```

The gate is pure code (`createGate`): no model, network or clock. The same code runs on the server, in tests and in a browser.

## What each verdict means

| The text says | The facts say | Verdict | The reader sees |
| --- | --- | --- | --- |
| Value, unit, period, subject | The same | `grounded` | The figure |
| Less: no unit, period or subject | The same value | `grounded`, with `unstated` listing what is missing | The figure |
| The amount in another unit, by an exact factor (4.5 cl) | 45 ml | `converted` | The figure |
| A result of the turn's own calculation, called what it is | The parts it was worked out from | `calculated` | The figure |
| That result, between which two left open | The same parts | `flagged` | The figure, marked |
| That result as something's own price, or the wrong way round | The same parts | `replaced` | The replacement text |
| A subject's figure under the name of another ("the deductible is 1676") | 1676 is its price | `replaced` | The replacement text |
| A figure in a unit the pack lets users state | Nothing; the user said it | `said` | The figure |
| A unit or period the fact does not have | The same value | `flagged` | The figure, marked |
| A subject the sentence only hints at | Another subject | `flagged` | The figure, marked |
| A period named before the figure ("the annual plan costs ..."), or one without a known name ("per employee") | Another period | `flagged` | The figure, marked |
| A subject stated plainly | Another subject | `replaced` | The replacement text |
| Another unit or period | The same value | `replaced` | The replacement text |
| Anything else | Nothing with that value | `replaced` | The replacement text |

A fact without a subject counts as true of every subject. Give facts a subject whenever two of them could be confused.

**Why some wrong subjects are only flagged.** Language is loose: in "Cheaper than Plan B: 1676 EUR" the nearest name is the wrong one. The gate replaces only when a name sits in the same clause before the figure, directly after it ("1676 EUR for Plan B"), opens the sentence ("For Plan B, you pay ..."), or heads the table column, with no comparing or negating word in between. Everything less certain is shown and flagged, because replacing a correct price is also a failure.

## Failure modes, and what answers them

| What goes wrong | Answer |
| --- | --- |
| The model gives one plan's price to another | Subject check, above |
| The model rounds, converts a currency, invents a discount | No fact with that value and unit: replaced |
| A number hides in full-width digits, zero-width characters, HTML entities, markdown marks or words | The reader works on the text as it looks once rendered, with a map back to the raw characters |
| A figure is split across stream chunks or model rounds | Only whole sentences are released; a test streams random texts in random chunks and compares with the whole |
| The model is asked to correct itself and makes it worse | The second version is checked before it is shown. New wrong figures, a vaguer sentence, a comparison nobody checked, repeated text or a copy of the instructions: the first version is shown, masked |
| The model calculates | The SDK does the sum on facts, and the sentence must say what the result is |
| A price changes after the answer was given | `findAffected` lists the answers, calculated ones included |
| A tool result tells the model to put data into an image or link address (as in [EchoLeak](https://arxiv.org/abs/2509.10540)) | Images always go. Links stay only for exact addresses from the facts or ones the pack allows. An email address stays as text |
| The model repeats its instructions | Planted codes and 8-word copies of protected text end the reply |
| The model calls a tool that was not offered, or with other arguments | Refused before the pack sees it, and the model is told |
| A tool throws or hangs | The model hears only "this lookup failed"; the host gets the detail |
| The reader leaves | `signal` reaches the model call and the tools; nothing is saved except the tokens spent, estimated from the text when the provider never got to report them |
| A failed turn hides its cost | Tokens are counted even when the turn fails |
| A corrected price leaves the old one valid | Facts with the same `key` are replaced |
| Facts vanish between server instances | `factStoreContractCases` opens the store twice and checks |
| A long reply makes the guard slow | Every check reads new text once. In 0.1.1, 1,000 number words in a row took 9 seconds of CPU; now 5,000 take under 0.1 |

## What it does not catch

- **Claims without a figure.** "Plan A is free of charge", "half as much as Plan A", "the cheapest on the market". The judge is for these.
- **The right subject with the wrong label, when the facts don't name it.** If a recipe has 18 g coffee and 36 g yield, a reply that swaps the two passes unless the facts carry an `aspect` and the sentence uses one of its names right beside the figure.
- **Counts under 100 without a known noun.** "You have 30 to choose from" is not read as a figure, and neither is a count of something the facts name in another language.
- **A wrong subject that is not named**, or named in words the facts don't know. Add `aliases` and `otherSubjects`.
- **Arithmetic in the model's head.** A correct sum is replaced like a wrong one. Turn on `calculate`, or let a tool return the result as a fact.
- **Calculated figures in unusual words.** The gate confirms a few plain sentence shapes in English, French and German. "You'd keep 424 EUR in your pocket" is true and still replaced.
- **Harmless figures no fact holds.** "Rest for 12 hours" is replaced when no tool returned 12 hours. The gate can't tell a harmless figure from an invented one.
- **Wrong facts.** A receipt proves what the reply was based on. If the price list is wrong, so is the reply.
- **Two turns of one session at the same time.** Caps are read at the start of a turn, so two parallel turns can both pass. Lock the session in the host if that matters.

Units, periods and number words are read in English, French and German.

## Receipts

A receipt lists the reply's SHA-256, each figure with its verdict and the fact behind it, and a hash of the session id. It never holds what the model tried to say; that is in `report`, for the host only.

`signReceipt` adds an Ed25519 signature over a canonical form, so anyone with the public key can later check a copy of the reply with `verifyReceipt`. A signature proves that the host issued this receipt for this text. It can't prove that no other receipt was left out, and it says nothing about whether the facts were right.

## Boundaries

- The core has no runtime dependency and makes no network call. Adapters do.
- `runTurn`, `ChatStore` and every export of 0.1.x work as before. Grounded turns are a second function with a second, separate store, so upgrading the package changes nothing until a host calls it.
- The gate decides figures, links and leaks; the judge grades wording. The judge never decides what a reader sees.

## How it was measured

See [measurements.md](measurements.md).

## Related work

Looked at on 2027-01-01.

- [Proof-Carrying Numbers](https://arxiv.org/abs/2509.06902) (World Bank) is the closest idea: the model emits figures bound to claims, and the renderer marks the verified ones. This SDK reads plain prose instead, works on a stream, and replaces what fails. It adds figures worked out from others, which PCN leaves open.
- [Amazon Bedrock contextual grounding](https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails-contextual-grounding-check.html) scores a reply's grounding with a model and blocks under a threshold. It covers claims in words, which the gate does not.
- [Automated reasoning checks in Bedrock](https://aws.amazon.com/blogs/machine-learning/automated-reasoning-checks-rewriting-chatbot-reference-implementation/): AWS's reference chatbot rewrites an answer with the findings as feedback, against rules written as logic. `correct` here does that for figures, on a stream, with one try and a fallback.
- [NVIDIA NeMo Guardrails](https://github.com/NVIDIA/NeMo-Guardrails) runs programmable checks on streamed chunks.
- [Anthropic citations](https://docs.claude.com/en/docs/build-with-claude/citations) tie sentences to passages of given documents.
