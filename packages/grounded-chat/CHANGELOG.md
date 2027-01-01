# @haeckmec/grounded-chat

## 0.4.1

### Patch Changes

- What the first test with a live model found.

  - **Checked with its unit:** an amount written as the text of a markdown link ("[500 ml](/recipes/x)") is read with its unit. A reader limited to figures with a unit used to pass it unchecked.
  - **No dead ends:** when the model has used up its tool rounds, it gets one last call without tools to answer from what it has. Such a turn used to end without an answer.
  - **The calculator takes what models send:** several figures in one `times` or `divide` call, a count sent as a figure, and names with words around them, without accents or with one of several alternatives. A refusal says where the figure does stand.
  - **Names without accents:** "Creme" is found for the subject "Crème", unless another subject is called that.
  - **Read right:** "1,888 euros and thirteen cents" is one amount, "the 1870s" is a decade, and a unit that starts like a month is no date.

  See `docs/measurements.md` for the results.

## 0.4.0

### Minor Changes

- What every app around a chat was writing for itself, and a part that can't pass for the whole.

  - **Parts:** `Fact.part` marks a figure that is only a share of a larger one, such as the base price in a total with options. A reply may state it only where the sentence names it.
  - **One turn, any UI:** `streamTurn` in `/client` sends a turn and reads its stream without React. A stream that stops before `done` ends as `failed`, so half an answer is never taken for a whole one.
  - **The hook:** `retry()` asks a failed question again in its place, `resume()` goes on with a conversation the server kept, `started` says when to swap starters for suggestions. The widget has a "Try again" button.
  - **Servers:** `chatEvent` writes one event for a server without `Response`. A `chatEventStream` turn may send `done` itself and go on working, such as grading the reply; the reader's input is free from `done` on.
  - **Fixed in grounded turns:** a provider that fails with a 503 mid-stream is asked again while nothing was shown. An optional tool argument sent as `null` counts as left out. A reader limited to some `families` leaves figures in other known units alone ("365 days" for a reader of money). A sentence that opens with a name the facts know nothing of ("For your child, the total is ...") no longer lends that name the total beside it. "Two thousand euros" is read beside a name that has "two" in it.

  See `docs/upgrade-0.4.md`.

## 0.3.0

### Minor Changes

- From stopping a wrong number to standing behind the right one. Everything is off until a pack turns it on.

  - **Self-correction:** `GroundedPack.correct` asks the model once to write a part with a wrong figure again, before the reader sees it. The second version is checked as a whole; if it is no better, the reader gets what 0.2 shows.
  - **Calculation:** `GroundedPack.calculate` offers the model differences, totals and multiples worked out from facts. The reply may state the result only as what it is: "424 EUR cheaper" passes, "Plan A costs 424 EUR" and the comparison the wrong way round do not. The receipt shows the sum and both sources.
  - **Aspects:** `Fact.aspect` tells apart several figures of one subject, such as price and deductible, or the ingredients of a recipe.
  - **Recall:** `result.record` and `findAffected` list the past answers a changed price reaches, calculated ones included.
  - **Interface:** the widget says when a figure is being checked again and that a reply was rechecked, and opens a calculation into its parts.
  - **Evals:** `runHostileSuite` attacks aspects and calculated figures too.
  - **Fixed for everyone:** a name with a Japanese particle against it is found, and "ユーロ" and "ドル" are read as currencies.

  **Types:** `Verdict` and `VerdictReason` have new members. See `docs/upgrade-0.3.md`.

## 0.2.0

### Minor Changes

- Grounded turns. In 0.1, a figure passed when a tool had returned the same number, so Plan A's price could be given to Plan B. `runGroundedTurn` compares value, unit, period and subject with the facts the tools returned.

  - **Gate:** `createGate` and `checkText` check prices, measures, percentages and durations in English, French and German, sentence by sentence, while the reply streams. They also take out links the facts don't carry, every image, and replies that copy their instructions.
  - **Receipts:** every grounded turn ends with what each figure rests on. `signReceipt` and `verifyReceipt` let anyone with the public key check a copy of the reply later.
  - **Turns that hold up:** tool arguments are checked against the schema, a failing or hanging tool no longer ends the turn, a reader who leaves stops the model call, and a failed turn still counts its tokens.
  - **Interface:** `GroundedText` and the widget mark checked figures and list their sources. `chatEventStream` serves the stream they read.
  - **Evals:** `runHostileSuite` attacks a pack's own facts without a model call. `gradeReply` gives the judge's reason, `createJudgeSampler` grades a share of live turns, `ruleGrader` replaces the judge in CI, `assertThresholds` fails a build. `agreement` also reports the true positive rate, kappa and verdicts with too few labels.
  - **Ports:** `fallbackLlm` moves to the next model when one is busy; `ModelOpts.signal` cancels a call.
  - **Fixed for everyone:** the streaming guard took 9 seconds of CPU for a reply of 1,000 number words. It now reads each part once, with the same output.

  `runTurn` and every export of 0.1 keep working. See `docs/upgrade-0.2.md`.

## 0.1.1

### Patch Changes

- 61e8d48: `measureFigures` reads ⅜, ⅝ and ⅞ as well as ¼, ½, ¾, ⅓, ⅔ and ⅛, so an amount in eighths of an ounce ("1⅝ oz") is a measure the guard checks. Not breaking: a reply that only states authorized figures passes as before; an unauthorized eighth that slipped through before is now replaced.

## 0.1.0

### Minor Changes

- 84973b2: 0.1.0, the first published release. `measureFigures` and `findMeasureSpans`: a figure class for volumes, dashes and drops, parts and percent strength, for packs whose facts are specs and ratios. Every export now carries a doc comment, enforced by an API review test. `examples/grounded-kb` is a complete second pack (tools, measures, a one-slot intake plan, its own judge verdict, server, widget and admin on the dummy adapter), and `npm run check:packed` runs it on the packed tarball outside the workspace, in CI and before every publish.

## 0.0.7

### Patch Changes

- cc04ec3: Admin. `/admin`: `createConfigHandlers` (GET and PUT with ETag and If-Match, 409 on a concurrent change), `createTranscriptHandler`, `createPruneHandler` and `createStatsHandler` on Web `Request` and `Response`, each refusing with 401 unless the host's `authorize` returns true; the `ConfigStore` port with `InMemoryConfigStore` and `configStoreContractCases`; `findSecretShapedKeys` and `SECRET_KEY_PATTERN`; `coerceLocalizedText` and `coerceLocalizedList`. `/admin-react`: `AdminShell`, `ConversationPanel`, `ModelPanel`, `ComplianceThemePanel` (retention and theme generic, compliance copy and toggles from the pack), `TranscriptView` with `loadTranscript`, `useConfigPanel`, `InfoTooltip`, `LanguageToggle`, `LoadingPlaceholder`, `SaveRow`, all styled through `AdminClassNamesProvider`.

## 0.0.6

### Patch Changes

- 86c024d: Chat UI. `/client`: `readServerSentEvents`, `parseEmbedParams` with `isValidOrigin` and `sanitizeHexColor`, `contrastTextColor`, `FONT_OPTIONS` with `findFontOption` and `googleFontsHref`. `/react`: `useGroundedChat` (streaming state, custom messages from named events, reset and abort), `ChatWidget` (header, language switch, transcript with a renderer map, starter and suggested replies, composer, toast) styled only through `classNames` slots and CSS variables, `GroundedChatStyles` and `GROUNDED_CHAT_CSS`, `DEFAULT_WIDGET_STRINGS` and `FRENCH_WIDGET_STRINGS`, `Playground` and `PlaygroundStats`. The UI takes the host's `fetch`, so the package makes no network call of its own.

## 0.0.5

### Patch Changes

- 9e55c83: Judge and eval. `runJudge` grades a reply with pack-defined verdicts (`JudgeSpec`: preamble, `VerdictDefinition`s, closing, headings); `judgeInstructions`, `judgeResponseSchema`, `judgeUserMessage` and `parseJudgeReply` expose each step, and `defaultVerdicts(scope)` is a reusable set (unsupported claim, off-topic, leaked instructions). `scoreReply` scores a reply from the leak check, the canaries and the verdicts. `/eval` ships `gradeEvalSet`, `agreement`, `percentile`, `summariseLatency`, `timedPort` and `refuseInCi`. Every subpath now also has a `default` export condition, so CommonJS callers (tsx scripts) can require the ESM build; the Node floor is 20.19.

## 0.0.4

### Patch Changes

- 69c5b63: `IntakePlan`: ordered slots (`id`, `label`, `askHint`, `required`, `when`, `quickReplies`) and a completion tool. `intakePromptLines` compiles the prompt's question order and own-words rule, `userWordsSchema` the completion tool's user's-words argument, `unstatedSlots` the grounding check (every value the model passes must be in the user's own words), and `nextMissingSlot` and `applicableSlots` the order a scripted adapter asks in.

## 0.0.3

### Patch Changes

- 3f1ab75: The turn engine and the store port. `runTurn` runs one chat turn for a `TurnPack` (tools, system prompt, tool executor, figure rule, no-answer reply): the tool loop, the figure guard on every streamed piece, one 503 retry before any text, message cap, token budget, retention sweep and metrics. Tools return `ToolOutcome` (`payload`, `authorizedFigures`, `snapshot`). `ChatStore` is the storage port with `InMemoryChatStore` and the framework-free `chatStoreContractCases`. `createSweepThrottle`, `isMessageCapExceeded` and `isTokenBudgetExceeded` are exported. `/http` ships `createFixedWindowRateLimiter`, `isOriginAllowed`, `parseOriginAllowlist`, `clientKey` and `guardPublicRequest` on Web `Request` and `Response`.

## 0.0.2

### Patch Changes

- cb6b57b: The figure guard, canaries and the model port arrive in the core: `stripUnauthorizedNumbers`, `StreamingNumberGuard`, `findLeaks` and `hasLeak` read figures through a `FigureClass` (`moneyFigures` is the default and behaves exactly as before), and take the replacement text from the pack (`DEFAULT_REPLACEMENTS` for English and French). `createCanaries` plants and finds reference codes. `LlmPort`, `streamTurn`, `LlmProviderError` and `llmPortContractCases`, the framework-free contract any adapter runs. `/adapters/gemini` ships `GeminiLlmAdapter`; `/adapters/dummy` ships a scripted `DummyLlmAdapter` a pack drives with its own script.

## 0.0.1

### Patch Changes

- 753135b: First release with the public subpaths in place and nothing exported yet: `.`, `/adapters/gemini`, `/adapters/dummy`, `/http`, `/client`, `/react`, `/admin`, `/admin-react`, `/eval`. Proves the exports map, the build and registry installs before any code lands.
