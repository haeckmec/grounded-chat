<a href="#readme"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.svg"><img src=".github/readme/hero-light.svg" alt="grounded-chat, by Jan Haecker. A TypeScript SDK for grounded chat. The model talks. Your tools own the numbers. A price or a measure reaches the reader only if one of your tools returned it. In the example chat, the user asks: Harbour Mist please. The reply: Harbour Mist: 2 tsp green tea, 1 tsp mint, 250 ml water; steep 3 minutes. The user asks: how much for a big pot, roughly? The reader sees: Roughly a measure I can't confirm and a measure I can't confirm, I would guess. The model had written 300 ml and 4 tsp, and no tool returned them." width="100%"></picture></a>

<p align="center"><a href="packages/grounded-chat/CHANGELOG.md"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/badges-dark.svg"><img src=".github/readme/badges-light.svg" alt="Before 1.0, pin an exact version. TypeScript, ESM. React 19 optional."></picture></a></p>

**`@haeckmec/grounded-chat` is a TypeScript SDK for chat on your own data.** The model writes the sentences. Your tools supply the facts, and a guard replaces any price or measure they didn't return. A judge and evals then test whether replies hold up.

**The API is not stable until 1.0.** Pin an exact version. Every release lists its changes in the [changelog](packages/grounded-chat/CHANGELOG.md), and breaking changes say so.

## How one turn works

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/turn-path-dark.svg"><img src=".github/readme/turn-path-light.svg" alt="One turn: a user asks, and the message cap and token budget are checked first. The model, Gemini or any model behind your own adapter, calls your tools, which return facts and the figures a reply may state. The figure guard replaces a figure no tool returned, and the reply is stored exactly as the reader saw it." width="100%"></picture>

The model can call tools for several rounds before it answers. A figure a tool returned stays allowed for the rest of the session, so the chat can repeat it later. The loop lives in [`run-turn.ts`](packages/grounded-chat/src/turn/run-turn.ts), the guard in [`guard.ts`](packages/grounded-chat/src/figures/guard.ts).

<table>
<tr>
<td width="33%" valign="top">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/tool-dark.svg"><img src=".github/readme/icons/tool-light.svg" alt="" width="32"></picture>

**You bring a pack**<br>
Your tools, the system prompt, the kind of figure to guard and the text that replaces one. The engine is the same for every pack.

</td>
<td width="33%" valign="top">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/guard-dark.svg"><img src=".github/readme/icons/guard-light.svg" alt="" width="32"></picture>

**The guard runs on every reply**<br>
It holds back a word that could still become a figure, checks it, then lets it through. The same code reads whole and streamed replies.

</td>
<td width="33%" valign="top">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/judge-dark.svg"><img src=".github/readme/icons/judge-light.svg" alt="" width="32"></picture>

**The judge grades the wording**<br>
It looks for unsupported claims, off-topic answers and leaked instructions, plus the verdicts you add. An ungraded reply never counts as a pass.

</td>
</tr>
</table>

### What the guard does not catch

- **One kind of figure per pack.** Money is the default, `measureFigures` covers volumes, dashes, parts and percent strength, and you can write your own. The money guard leaves ages, years, percentages and counts below 100 alone.
- **A right number in the wrong place.** The guard checks that a tool returned the value. It can't tell whether the sentence around it is true. That is the judge's job.

## Try it without a key

The [tea example](examples/grounded-kb) is a complete pack on a scripted model. It needs no API key and no package token.

```bash
git clone https://github.com/haeckmec/grounded-chat.git
cd grounded-chat
npm install
npx turbo run build --filter=@haeckmec/grounded-chat
npm run conversation -w grounded-kb-example
```

It prints the whole conversation, including the 2 turns pictured above, and fails if a single word differs.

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
import { InMemoryChatStore, measureFigures, runTurn, type TurnPack } from '@haeckmec/grounded-chat';
import { GeminiLlmAdapter } from '@haeckmec/grounded-chat/adapters/gemini';

const pack: TurnPack = {
  tools: [{
    name: 'lookup',
    description: 'Look up a recipe by name.',
    parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
  }],
  systemPrompt: () => 'Answer from the lookup tool only. State a measure only as the tool returned it.',
  figureClass: measureFigures,
  replacement: "a measure I can't confirm",
  executeTool: async (call) => {
    const recipe = await findRecipe(String(call.arguments.name)); // your data
    if (!recipe) return { payload: { reason: 'Not found.' } };
    return { payload: recipe, authorizedFigures: recipe.amounts }; // the only figures a reply may state
  },
};

const store = new InMemoryChatStore(); // your own ChatStore in production
const { id } = await store.createSession(null);

const result = await runTurn({
  llm: new GeminiLlmAdapter({ apiKey: process.env.GEMINI_API_KEY! }),
  store,
  pack,
  sessionId: id,
  userMessage: 'How much mint goes in?',
  onDelta: (text) => process.stdout.write(text), // already guarded
});
```

The [quickstart](docs/quickstart.md) goes on from here to a streaming endpoint and the chat widget. Put `guardPublicRequest` from `/http` in front of the endpoint before it goes public.

## What is in the package

Each path below follows the package name, as in `@haeckmec/grounded-chat/react`. The core makes no network call and reads no environment variables or files.

| Import | What it holds |
|---|---|
| `@haeckmec/grounded-chat` | `runTurn` and `TurnPack`, the figure guard (`moneyFigures`, `measureFigures`), `ChatStore`, `IntakePlan`, the judge and `scoreReply`, canaries, `LlmPort` and its contract |
| `/adapters/gemini` | `GeminiLlmAdapter` |
| `/adapters/dummy` | `DummyLlmAdapter`, a scripted adapter a pack drives with its own script |
| `/http` | Rate limit, origin check, client key, `guardPublicRequest`, message cap, token budget |
| `/client` | SSE reader, embed parameter parsing, contrast helper, web font list. No React |
| `/react` | `useGroundedChat()`, `<ChatWidget>`, `<Playground>`, the default stylesheet |
| `/admin` | Config, transcript, prune and stats handlers, each behind the host's `authorize`; `ConfigStore` |
| `/admin-react` | Admin shell and panels: Conversation, Model, compliance and theme, transcripts |
| `/eval` | Labelled-set grading, agreement, latency summaries, a timed port |

## Documentation

| Read | For |
|---|---|
| [`docs/quickstart.md`](docs/quickstart.md) | Pack, store, endpoint and widget in 4 steps |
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
