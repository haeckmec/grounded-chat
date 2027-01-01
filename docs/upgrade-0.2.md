# Moving to 0.2

**Updating the package changes no reply.** `runTurn`, the figure guards, the stores and the widget keep their behaviour, with the speed fix below. Everything new is opt-in.

## What you get by updating alone

- The streaming guard no longer slows down with long replies. In 0.1.1, a reply of 1,000 number words took 9 seconds of CPU, so one message could keep a server busy. Output is the same, character for character.
- `fallbackLlm`, `gradeReply` with the judge's reason, live sampling, failure reports, rates and kappa, `ruleGrader` and `assertThresholds`.
- `agreement` rows carry more fields. A test that compares a whole row needs them, or `toMatchObject`.
- Small widget fixes for screen readers and for typing with an input method editor.

## Moving a chat to grounded turns

1. **Return facts.** Where a tool returns `authorizedFigures: [1676]`, return
   `facts: [{ key: 'plan-a', label: 'Annual price', value: 1676, unit: 'EUR', per: 'year', subject: 'Plan A' }]`.
   For a tool that returns prose, `factsFromText(text, quantities(), { label, subject })` reads them.
2. **Store facts.** Implement `FactStore` (`saveFacts`, `listFacts`, `pruneExpiredFacts`) next to your `ChatStore` and run `factStoreContractCases` against it. An in-memory store loses facts between two server instances, and the next turn then replaces correct figures.
3. **Call `runGroundedTurn`** with `facts` and a `GroundedPack`. `onDelta(text)` becomes `onSegment({ text, figures })`. Figures, replacement text, links and canaries move to `pack.policy`.
4. **Run `runHostileSuite`** from `/eval` in your tests, with a few of your real facts.
5. **Show the receipt** if you like: `<GroundedText text figures />`, or the widget, which does it when the `done` event carries `figures`.

What behaves differently in a grounded turn:

- Text arrives a sentence at a time, not a word at a time.
- Links to addresses your facts don't carry are removed. Allow your own pages with `policy.links.allow`.
- Tool arguments are checked against the schema. A schema keyword the check doesn't know throws at the start of the turn.
- A tool that throws no longer ends the turn. Look at `toolFailures`.
- Every unit is checked at once, so there is no `figureClass` to choose.
