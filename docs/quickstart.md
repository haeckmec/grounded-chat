# Quickstart

Grounded chat in four steps: a pack, a store, a turn endpoint, a widget. Everything here runs on the dummy adapter; swap in Gemini at the end. `examples/grounded-kb` is the same thing, complete and tested.

## 1. Install

See the repository README for the `.npmrc`. Then `npm install --save-exact @haeckmec/grounded-chat` (and `react react-dom` for the UI).

## 2. Write the pack

A pack is everything domain-specific: tools, the system prompt, and how replies are checked.

```ts
import type { GroundedPack } from '@haeckmec/grounded-chat';

export const pack: GroundedPack = {
  tools: [{ name: 'lookup', description: 'Look up a record by name.', parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } }],
  systemPrompt: () => 'Answer from the lookup tool only.',
  policy: { replacement: "a measure I can't confirm" },
  executeTool: async (call) => {
    const record = await findRecord(String(call.arguments.name)); // your data
    if (!record) return { payload: { reason: 'Not found.' } };
    return {
      payload: record,
      facts: record.measures.map(({ label, value, unit }) => ({ key: record.name, subject: record.name, label, value, unit })),
    };
  },
};
```

The rule that makes it grounded: a figure reaches the user only if a fact supports its value, unit, period and subject.

## 3. Serve a turn

```ts
import { InMemoryChatStore, InMemoryFactStore, runGroundedTurn } from '@haeckmec/grounded-chat';
import { DummyLlmAdapter } from '@haeckmec/grounded-chat/adapters/dummy';
import { chatEventStream } from '@haeckmec/grounded-chat/http';

const store = new InMemoryChatStore(); // implement ChatStore and FactStore on your own storage for production
const facts = new InMemoryFactStore();
const llm = new DummyLlmAdapter(() => ({ reply: 'Which record?' })); // your scripted model for tests

export async function POST(request: Request) {
  const { sessionId: given, message } = await request.json();
  const sessionId = given ?? (await store.createSession(request.headers.get('origin'))).id;
  return chatEventStream(async ({ segment, signal }) => {
    const turn = await runGroundedTurn({ llm, store, facts, pack, sessionId, userMessage: message, onSegment: segment, signal });
    return { sessionId, reply: turn.reply, figures: turn.receipt?.figures };
  });
}
```

Put `guardPublicRequest` from `/http` in front of it before anything public.

## 4. Show it

```tsx
import { ChatWidget, GroundedChatStyles } from '@haeckmec/grounded-chat/react';

export function Chat() {
  return (
    <>
      <GroundedChatStyles />
      <ChatWidget languages={['en']} strings={{ en: { title: 'Ask me' } }} fetch={fetch} />
    </>
  );
}
```

Or build your own UI on `useGroundedChat()`.

## Going live

- `new GeminiLlmAdapter({ apiKey: process.env.GEMINI_API_KEY! })` from `/adapters/gemini`. The key comes from env, never config.
- Run the LLM contract on any adapter you write: `llmPortContractCases(...)`. Run the store contracts on your stores: `chatStoreContractCases()` and `factStoreContractCases()`.
- Run `runHostileSuite` from `/eval` on a few of your real facts in your own tests.
- Grade replies: see [evals.md](evals.md).
- Admin: mount `/admin` handlers behind your own login (`authorize`), and the `/admin-react` panels in your admin.
