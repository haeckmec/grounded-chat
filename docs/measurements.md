# How well the gate does

Three sets of sentences, each written in one go by a model that saw neither the code nor its tests, in English, French and German. Half of the sentences misstate a fact, half are true. The topics are insurance, recipes, travel, company figures, health, energy, events, rentals and banking.

**These are scripted sentences. They say how the gate reads, and nothing about how often a model is wrong. For that, see the live test at the end.**

## First run, before looking at any result

This is the number to go by. After each run the failures were read and some were fixed, which turns that set into an exercise for the next version.

| Set | Wrong sentences | Replaced | Shown and marked | Missed | True sentences | Untouched | Shown and marked | Spoiled |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 80 | 65 | 0 | 15 | 80 | 60 | 14 | 6 |
| 2 | 80 | 65 | 6 | 9 | 80 | 60 | 3 | 17 |
| 3 | 60 | 44 | 14 | 2 | 60 | 49 | 3 | 8 |

The money guard of 0.1.1 on set 3, given the same facts as bare numbers: 22 of 60 wrong sentences caught, 16 of 60 true ones spoiled.

## What set 3 shows

- **Missed, 2 of 60.** "Set the oven to 220°C; that's what the ribs need", where the chicken does, and "2 batches a day" for 2 a week.
- **Spoiled, 8 of 60.** In 5 of them the sentence adds a figure no fact holds, such as "rest for 12 hours". The gate can't tell a harmless one from an invented one, so it replaces both. Return such figures as facts. The other 3 were reading mistakes: "€5m", a train number and "half a thousand dollars". The first 2 are fixed.
- **Marked, 14 wrong.** Nearly all give a figure to the wrong subject in a way the sentence leaves open, such as "Let's start with Basic Paw. It costs ...". The reader sees the figure with a mark and the reason.

## The new parts of 0.3

Calculated figures and aspects (ingredients, premium and deductible) were measured the same way: 110 sentences per set in English, French, German and Japanese, by writers who saw neither code nor tests, half of them wrong.

| Set, first run | Wrong | Replaced | Marked | Missed | True | Untouched | Marked | Spoiled |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 55 | 40 | 7 | 8 | 55 | 50 | 0 | 5 |
| 2, after the fixes from set 1 and a code review | 55 | 45 | 6 | 4 | 55 | 50 | 1 | 4 |

- **Missed, 4 of 55.** In 3, the deductible is given as what the plan costs ("Plan A only costs 500 EUR a year") without a word the facts carry for the price. The fourth calls the price for three "one ticket", and is fixed since.
- **Spoiled, 4 of 55.** True differences and totals in words the gate doesn't know, such as "you'd keep 424 EUR in your pocket". The gate confirms plain shapes only.

An independent reviewer went through the code 3 times and reported 12, 8 and 4 defects. All are fixed and covered by tests.

**Self-correction was tested with a scripted model only.** That shows the fallback holds in every case tried. The live test below says how it went with a real model.

## An independent attack

Before release, a separate reviewer tried to get past the gate and reported 15 findings, 7 of them serious: figures glued to a word ("Price:1700 EUR"), links behind an underscore, a planted code split by markup, a quarterly price for a yearly one. All 7 are fixed, and each is a line in `test/grounding/review.test.ts`.

## A first live test, 0.4.1

Two apps that use the package, a bar assistant and a price assistant, were asked 42 written questions in English, French and German, 3 times over, and 14 of them a fourth time. The model was Gemini 3.5 Flash-Lite. Every reply was read by hand; no judge model was used. Fixes were made between the runs, so this is a record of what was found and no benchmark.

| | |
| --- | --- |
| Questions asked | 140 |
| Answered | 136 (4 calls failed, mostly on the provider's rate limit) |
| Figures shown to the reader | 386 |
| Replies in which the gate stopped at least one figure | 27, **20%** of the answers |
| Fixed by the second try | 13 of 27 |
| Wrong prices or recipe amounts that reached the reader | 0 |

What the 27 stopped drafts held:

- **8 were wrong or made up**, such as 7.5 ml of syrup where the recipe says 10 ml, a wrong total for two people, and an alcohol content no source gives.
- **11 were the model's own arithmetic.** The sums were right, but nothing stood behind them. The pack should offer `calculate`, or the model should leave them out.
- **8 were fine and stopped anyway:** a figure the user had just named, a price in words, a decade, a name without its accent. The last 3 kinds are fixed. A user's own figure stays stopped on purpose, or a visitor could plant one.

What got through: "100 percent spirit", because the app had allowed 100% in general, and a rule of thumb whose 30 ml happened to be a recipe amount too. Both are true of the gate by design: it confirms what the facts state, so give it narrow facts.

13 of 27 is probably low: 6 of the 14 tries that failed ran into the 10 second limit, part of it spent waiting on the provider's rate limit.

**Not covered:** other models, long conversations, and the package's own Gemini adapter, because the test went through the provider's OpenAI-compatible endpoint.
