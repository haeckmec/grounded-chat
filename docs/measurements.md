# How well the gate does

Three sets of sentences, each written in one go by a model that saw neither the code nor its tests, in English, French and German. Half of the sentences misstate a fact, half are true. The topics are insurance, recipes, travel, company figures, health, energy, events, rentals and banking.

**These are scripted sentences. No live model wrote them while answering a customer, so they say how the gate reads, and nothing about how often a model is wrong.**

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

**Self-correction was tested with a scripted model only.** That shows the fallback holds in every case tried. How often a live model gets it right the second time is not measured yet.

## An independent attack

Before release, a separate reviewer tried to get past the gate and reported 15 findings, 7 of them serious: figures glued to a word ("Price:1700 EUR"), links behind an underscore, a planted code split by markup, a quarterly price for a yearly one. All 7 are fixed, and each is a line in `test/grounding/review.test.ts`.
