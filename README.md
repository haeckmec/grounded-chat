<a href="#readme"><picture><source media="(max-width: 640px) and (prefers-color-scheme: dark)" srcset=".github/readme/hero-phone-dark.svg"><source media="(max-width: 640px)" srcset=".github/readme/hero-phone-light.svg"><source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.svg"><img src=".github/readme/hero-light.svg" alt="grounded-chat, by Jan Haecker. The model writes. The numbers come from your tools. If the model writes a price or a measure that none of your tools returned, the guard replaces it while the reply streams. In the tea example in this repo, the user asks: Harbour Mist please. The reply: Harbour Mist: 2 tsp green tea, 1 tsp mint, 250 ml water; steep 3 minutes. The user asks: how much for a big pot, roughly? The reader sees: Roughly a measure I can't confirm and a measure I can't confirm, I would guess. The model had written 300 ml and 4 tsp, and no tool returned them." width="100%"></picture></a>

<p align="center"><a href="packages/grounded-chat/CHANGELOG.md"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/badges-dark.svg"><img src=".github/readme/badges-light.svg" alt="Before 1.0, pin an exact version. TypeScript, ESM. React 19 optional."></picture></a></p>

**`@haeckmec/grounded-chat` is the TypeScript SDK I use to build chats that answer from an app's own data.** The model writes the sentences and the app's tools return the facts. Every figure is checked before the reader sees it, and every reply comes with a receipt.

The mistake it's built for is the right number in the wrong place:

| | |
|---|---|
| **The facts** | Plan A: 1676 EUR a year. Plan B: 2100 EUR a year. |
| **The model writes** | Plan A costs 1676 EUR a year. For Plan B you pay 1676 EUR. |
| **The reader sees** | Plan A costs 1676 EUR a year. For Plan B you pay a figure I can't confirm. |

A tool did return 1676, so a check on bare numbers passes it. Up to version 0.1.1, mine did too. Since 0.2, a grounded turn compares value, unit, period and subject. Since 0.3, the model can also write the sentence again first, so the reader gets "For Plan B you pay 2100 EUR" and a note that it was rechecked.

**The API is not stable until 1.0**, so please pin an exact version. The [changelog](packages/grounded-chat/CHANGELOG.md) lists what changed in each release and says when a change is breaking.

## How one turn works

<picture><source media="(max-width: 640px) and (prefers-color-scheme: dark)" srcset=".github/readme/turn-path-phone-dark.svg"><source media="(max-width: 640px)" srcset=".github/readme/turn-path-phone-light.svg"><source media="(prefers-color-scheme: dark)" srcset=".github/readme/turn-path-dark.svg"><img src=".github/readme/turn-path-light.svg" alt="One turn: a user asks, and the message cap and token budget are checked first. The model, Gemini or any model behind your own adapter, calls your tools, which return facts and the figures a reply may state. The figure guard replaces a figure no tool returned, and the reply is stored exactly as the reader saw it." width="100%"></picture>

- **Your tools return facts.** A fact is a value with its unit, its period, what it's about and where it comes from.
- **The gate checks the reply.** It holds back one sentence at a time. A figure no fact supports is replaced, and one the sentence puts unclearly is shown and marked. The gate also removes links your facts don't carry and ends a reply that copies its instructions.
- **A wrong figure gets one more try**, if the pack asks for it. The new version is checked before it's shown, and if it's no better, the figure is replaced.
- **The SDK does the sums.** Asked how much cheaper Plan A is, the model names the 2 prices and the SDK works out 424 EUR. The reply can call it a difference, and can't call it a price.
- **The receipt shows what each figure rests on.** The chat widget can display it, and you can sign it, so a customer's copy can be checked later.
- **When a price changes**, `findAffected` lists the past answers it reaches, including the ones that were calculated from it.
- **The judge grades the wording.** It marks unsupported claims, off-topic answers and leaked instructions, and you can add your own verdicts. A reply it couldn't grade doesn't count as a pass.

The gate lives in [`gate.ts`](packages/grounded-chat/src/grounding/gate.ts), the loop in [`grounded-turn.ts`](packages/grounded-chat/src/turn/grounded-turn.ts). No model takes part in the check, so it costs nothing and gives the same answer every time.

### How well it works

On 120 sentences the gate had never seen, half of them wrong:

| | 0.1.1 | 0.2 |
|---|---|---|
| Wrong sentences the reader sees unmarked, of 60 | 38 | **2** |
| True sentences that lose a figure, of 60 | 16 | **8** |

Of the 58 wrong ones it caught, 0.2 replaced 44 and marked 14. The sentences are scripted, no live model wrote them. The sums and named figures of 0.3 were tested on a set of their own: 51 of 55 wrong sentences replaced or marked, 4 of 55 true ones spoiled. [How it was measured](docs/measurements.md) has all 3 sets, the misses and the spoiled sentences.

### What it misses

- **Claims without a figure**, such as "the cheapest on the market". That's the judge's job.
- **Two figures of the same thing swapped**, such as the coffee dose and the yield of one recipe, unless the facts name them (`aspect`).
- **Small counts** under 100 when the facts don't name what is counted.

[The architecture page](docs/architecture.md#what-it-does-not-catch) has the full list.

## Try it without a key

The [tea example](examples/grounded-kb) is a complete pack that runs on a scripted model, so you don't need an API key or a package token.

```bash
git clone https://github.com/haeckmec/grounded-chat.git
cd grounded-chat
npm install
npx turbo run build --filter=@haeckmec/grounded-chat
npm run conversation -w grounded-kb-example
```

This prints the whole conversation, including the 2 turns pictured above, and exits with an error if a reply doesn't match. To see the wrong-place mistake pass the old check and fail the new one, run `npm run wrong-blend -w grounded-kb-example`. For a wrong measure that is corrected, a calculated difference, and the old answers a changed recipe reaches, run `npm run changed-recipe -w grounded-kb-example`.

## Install

The package is private, on GitHub Packages. Add an `.npmrc` next to your `package.json`:

```ini
@haeckmec:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Set `NODE_AUTH_TOKEN` in your environment (and in CI and your host) to a GitHub token with `read:packages`. Never write the token into the file.

```bash
npm install --save-exact @haeckmec/grounded-chat
```

ESM, with a `default` export condition so CommonJS callers can `require` it on Node 20.19+. React 19 is an optional peer dependency, needed only for `/react` and `/admin-react`.

## Write a pack

```ts
import { InMemoryChatStore, InMemoryFactStore, runGroundedTurn, type GroundedPack } from '@haeckmec/grounded-chat';
import { GeminiLlmAdapter } from '@haeckmec/grounded-chat/adapters/gemini';

const pack: GroundedPack = {
  tools: [{
    name: 'price',
    description: 'The yearly price of a plan.',
    parameters: { type: 'object', properties: { plan: { type: 'string' } }, required: ['plan'] },
  }],
  systemPrompt: () => 'Answer from the price tool only.',
  executeTool: async (call) => {
    const plan = await findPlan(String(call.arguments.plan)); // your data
    if (!plan) return { payload: { reason: 'Not found.' } };
    return {
      payload: plan,
      facts: [{ key: plan.id, label: 'Annual price', value: plan.price, unit: 'EUR', per: 'year', subject: plan.name, source: { label: 'Price list' } }],
    };
  },
};

const store = new InMemoryChatStore(); // your own ChatStore and FactStore in production
const facts = new InMemoryFactStore();
const { id } = await store.createSession(null);

const { receipt } = await runGroundedTurn({
  llm: new GeminiLlmAdapter({ apiKey: process.env.GEMINI_API_KEY! }),
  store,
  facts,
  pack,
  sessionId: id,
  userMessage: 'What does Plan B cost?',
  onSegment: ({ text }) => process.stdout.write(text), // already checked
});
```

The [quickstart](docs/quickstart.md) continues from here with a streaming endpoint and the chat widget. Before the endpoint goes public, put `guardPublicRequest` from `/http` in front of it.

## What is in the package

Each path below follows the package name, as in `@haeckmec/grounded-chat/react`. The core makes no network call and reads no environment variables or files.

| Import | What it holds |
|---|---|
| `@haeckmec/grounded-chat` | `runGroundedTurn` and `GroundedPack`, `createGate`, `checkText`, receipts, `calculate`, `findAffected`, `FactStore`; `runTurn`, `TurnPack` and the figure guard of 0.1; `ChatStore`, `IntakePlan`, the judge and `scoreReply`, canaries, `LlmPort` and its contract |
| `/adapters/gemini` | `GeminiLlmAdapter` |
| `/adapters/dummy` | `DummyLlmAdapter`, a scripted adapter a pack drives with its own script |
| `/http` | `chatEventStream`, rate limit, origin check, client key, `guardPublicRequest`, message cap, token budget |
| `/client` | SSE reader, embed parameter parsing, contrast helper, web font list. No React |
| `/react` | `useGroundedChat()`, `<ChatWidget>`, `<GroundedText>`, `<Playground>`, the default stylesheet |
| `/admin` | Config, transcript, prune and stats handlers, each behind the host's `authorize`; `ConfigStore` |
| `/admin-react` | Admin shell and panels: Conversation, Model, compliance and theme, transcripts |
| `/eval` | `runHostileSuite`, labelled-set grading, agreement with rates and kappa, live sampling, a rule grader for CI, thresholds, latency |

## Documentation

| Read | For |
|---|---|
| [`docs/quickstart.md`](docs/quickstart.md) | Pack, store, endpoint and widget in 4 steps |
| [`docs/architecture.md`](docs/architecture.md) | What is promised, how failures are handled, what is not caught, related work |
| [`docs/receipts.md`](docs/receipts.md) | Showing, signing and checking receipts |
| [`docs/evals.md`](docs/evals.md) | The attack suite, the judge and how to check it |
| [`docs/upgrade-0.4.md`](docs/upgrade-0.4.md) | Moving from 0.3, and what the package owns in a chat |
| [`docs/upgrade-0.3.md`](docs/upgrade-0.3.md) | Moving from 0.2, with an example of each new part |
| [`docs/upgrade-0.2.md`](docs/upgrade-0.2.md) | Moving from 0.1 |
| [`docs/api.md`](docs/api.md) | Every subpath and its exports |
| [`docs/ui-css-variables.md`](docs/ui-css-variables.md) | Styling the widget and the admin panels |
| [`docs/consumers.md`](docs/consumers.md) | How a quote assistant and Jan's Back Bar use it |
| [`examples/grounded-kb`](examples/grounded-kb) | A complete pack to copy |

<details>
<summary><b>Develop on the SDK</b></summary>
<br>

```bash
npm install
npx turbo run typecheck lint build test
npm run check:packed   # the example on the packed tarball, as an outside app installs it
```

CI runs the same commands on Node 20 and 24.

</details>

## License

UNLICENSED. All rights reserved. See [LICENSE](LICENSE).

<br>

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/footer-dark.svg"><img src=".github/readme/footer-light.svg" alt="jan haecker." width="100%"></picture>

<p align="center"><sub>README graphics are built by <a href="scripts/readme-kit/README.md"><code>scripts/readme-kit</code></a> in Jan's portfolio design.</sub></p>
