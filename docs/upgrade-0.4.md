# Moving to 0.4

**Updating needs no migration**, unless your `FactStore` keeps facts in columns (see 1). Parts are off until a fact carries one. 4 fixes reach you without a change of yours; they are at the end.

0.4 comes from comparing 4 chats built on this package. Each had written the same pieces around it, and each slightly differently. Those pieces are now here.

## Who owns what

| The package | Your app |
| --- | --- |
| Sending a turn, reading its stream, noticing that it broke off | Layout, colours, type, motion |
| The state of the conversation: loading, checking, failed, started | Every word the reader sees |
| Trying again, going on with a kept conversation | What a card looks like, and which ones exist |
| Which figures a reply may state | Where the facts come from |

`ChatWidget` stays what it was: a window that works on the first day, for a demo or an internal tool. None of the 4 chats uses it, because a chat has to look like the product around it. The behaviour under it is what they share, so that is what the package keeps.

## 1. Say when a figure is only a part

```ts
{ subject: 'Plan A', aspect: 'total', label: 'Price', value: 1888, unit: 'EUR', per: 'year' }
{ subject: 'Plan A', aspect: ['base price', 'base'], label: 'Base price', value: 1600, unit: 'EUR', per: 'year', part: true }
```

| The reply says | Verdict |
| --- | --- |
| Plan A is 1,888 EUR a year, 1,600 EUR of it the base price. | `grounded` |
| Plan A is 1,600 EUR a year. | `replaced`, reason `aspect` |

An `aspect` alone stops a figure beside the wrong name. `part` also stops it beside no name at all. Use it wherever one of your figures is a share of another.

- **Choose names that can't also mean the whole.** For a "Care plan", write "care part", not "care". The check is on the name: a sentence that says "1,600 EUR, base price included" names the part and passes.
- The name has to stand in the same sentence, or in the same row of a table. A column header or the line above a list is not enough, so ask the model to repeat it.
- A calculated sum of parts must name them too.

A `FactStore` that keeps facts in columns needs one for `part`; `factStoreContractCases` tests it.

## 2. Read a turn without React

```ts
import { streamTurn } from '@haeckmec/grounded-chat/client';

const end = await streamTurn({ endpoint: '/api/chat', fetch, body: { sessionId, message }, signal, onEvent: (event, data) => { /* draw it */ } });
if (end.status === 'failed') showError(end.code);
```

If you loop over `readServerSentEvents` yourself, check what happens when the connection drops in the middle: the loop ends without an error, and half an answer stays on screen as if it were whole. `streamTurn` calls that `failed`. It resolves with `done`, so the input is free again while the server finishes its own work.

## 3. Use what the hook now keeps

```tsx
const chat = useGroundedChat({ ...options });
chat.resume(kept.sessionId, kept.messages); // after loading the last conversation
{chat.error && <button onClick={chat.retry}>Try again</button>}
{chat.started ? suggestions : starters}
```

`resume` does nothing once the reader has sent something, so a slow load can't replace what they see. After a "Start over" button it is yours to not call it.

## 4. Serve the stream from any server

`chatEventStream` answers with a `Response`. Where your framework writes to a socket, write `chatEvent(name, data)` instead. To work on after the answer, such as grading it, send `done` yourself and return nothing:

```ts
return chatEventStream(async ({ segment, status, event, signal }) => {
  const turn = await runGroundedTurn({ ...options, onSegment: segment, onStatus: status, signal });
  event('done', { sessionId, reply: turn.reply });
  await gradeReply(turn);
});
```

On a serverless host the stream stays open until that work ends, so the function isn't frozen in the middle of it. If that work fails, only `onError` hears of it.

## What changes without you

- A model that fails with a 503 in the middle of its answer is asked again, if nothing was shown yet.
- An optional tool argument sent as `null` is taken as left out, before the schema check. A field whose schema allows null keeps it.
- With `quantities({ families: ['money'] })`, figures in other known units are no longer judged as bare amounts. That includes a wrong price with a stray unit ("2500 m"): name every family your replies may state.
- "For your child, the total is ..." is stopped when `otherSubjects` names the child and no fact is about it. Before, the nearer name decided alone. "For Plan C, Plan B costs 600 EUR" is stopped the same way when you list Plan C there.

## Types

`GroundedChat` has `started`, `retry` and `resume`. Only a hand-written mock of it notices.
