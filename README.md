<a href="#readme"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.svg"><img src=".github/readme/hero-light.svg" alt="grounded-chat, by Jan Haecker. A TypeScript SDK for grounded chat. The model writes. The numbers come from your tools. If the model writes a price or a measure that none of your tools returned, the guard replaces it while the reply streams. In the example chat, the user asks: Harbour Mist please. The reply: Harbour Mist: 2 tsp green tea, 1 tsp mint, 250 ml water; steep 3 minutes. The user asks: how much for a big pot, roughly? The reader sees: Roughly a measure I can't confirm and a measure I can't confirm, I would guess. The model had written 300 ml and 4 tsp, and no tool returned them." width="100%"></picture></a>

<p align="center"><a href="packages/grounded-chat/CHANGELOG.md"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/badges-dark.svg"><img src=".github/readme/badges-light.svg" alt="Before 1.0, pin an exact version. TypeScript, ESM. React 19 optional."></picture></a></p>

**`@haeckmec/grounded-chat` is the TypeScript SDK I use to build chats that answer from an app's own data.** The model writes the sentences and the app's tools return the facts. If the model writes a price or a measure that no tool returned, a guard replaces it before the reader sees it. A judge can then grade the replies, and the eval helpers check its verdicts against a labelled set.

**The API is not stable until 1.0**, so please pin an exact version. The [changelog](packages/grounded-chat/CHANGELOG.md) lists what changed in each release and says when a change is breaking.

## How one turn works

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/turn-path-dark.svg"><img src=".github/readme/turn-path-light.svg" alt="One turn: a user asks, and the message cap and token budget are checked first. The model, Gemini or any model behind your own adapter, calls your tools, which return facts and the figures a reply may state. The figure guard replaces a figure no tool returned, and the reply is stored exactly as the reader saw it." width="100%"></picture>

The model can call tools for several rounds (6 by default) before it answers. Once a tool has returned a figure, the chat can repeat it for the rest of the session. The loop lives in [`run-turn.ts`](packages/grounded-chat/src/turn/run-turn.ts), the guard in [`guard.ts`](packages/grounded-chat/src/figures/guard.ts).

<table>
<tr>
<td width="33%" valign="top">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/tool-dark.svg"><img src=".github/readme/icons/tool-light.svg" alt="" width="32"></picture>

**You bring a pack**<br>
A pack holds your tools, the system prompt, the kind of figure to guard and the text that replaces one. The engine stays the same from one pack to the next.

</td>
<td width="33%" valign="top">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/guard-dark.svg"><img src=".github/readme/icons/guard-light.svg" alt="" width="32"></picture>

**The guard checks the figures**<br>
While a reply streams, the guard holds back any word that could still turn into a figure and releases it once it's checked.

</td>
<td width="33%" valign="top">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/readme/icons/judge-dark.svg"><img src=".github/readme/icons/judge-light.svg" alt="" width="32"></picture>

**The judge grades the wording**<br>
It marks unsupported claims, off-topic answers and leaked instructions, and you can add your own verdicts. A reply it couldn't grade doesn't count as a pass.

</td>
</tr>
</table>

### What the guard misses

- **Other kinds of figures.** Each pack guards one kind. Money is the default, `measureFigures` covers volumes, dashes, parts and percent strength, and you can write your own. The money guard lets ages, years, percentages and counts below 100 through, because replies often need them.
- **A right number in a wrong sentence.** The guard knows that a tool returned the value, but it can't tell if the sentence around it is true. For that you need the judge.

## Try it without a key

The [tea example](examples/grounded-kb) is a complete pack that runs on a scripted model, so you don't need an API key or a package token.

```bash
git clone https://github.com/haeckmec/grounded-chat.git
cd grounded-chat
npm install
npx turbo run build --filter=@haeckmec/grounded-chat
npm run conversation -w grounded-kb-example
```

This prints the whole conversation, including the 2 turns pictured above, and exits with an error if a reply doesn't match.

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

The [quickstart](docs/quickstart.md) continues from here with a streaming endpoint and the chat widget. Before the endpoint goes public, put `guardPublicRequest` from `/http` in front of it.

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
