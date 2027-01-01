# Receipts

Every grounded turn returns a `receipt`: which figures the reply holds, what the gate decided about each, and the fact it rests on. It is safe to send to the reader.

```ts
const { reply, receipt, report } = await runGroundedTurn({ llm, store, facts, pack, sessionId, userMessage, onSegment });
```

```json
{
  "v": 1,
  "conversation": "9f2c…",
  "turn": 4,
  "at": "2027-01-01T18:00:00.000Z",
  "reply": "5b1e…",
  "figures": [
    { "start": 13, "end": 28, "text": "1676 EUR a year", "verdict": "grounded", "label": "Annual price", "value": 1676, "unit": "EUR", "per": "year", "subject": "Plan A", "source": { "label": "Price list" } },
    { "start": 50, "end": 73, "text": "a figure I can't confirm", "verdict": "replaced", "reason": "subject" }
  ]
}
```

`report` holds what the model had written in place of a replaced figure. Keep it in your logs and never send it to the reader.

## Show it

`<GroundedText text={reply} figures={receipt.figures} />` from `/react` underlines each checked figure and lists the sources under the reply. Marks differ by line style and by words, so they work without colour and with a screen reader. Stream with `chatEventStream` from `/http` and the widget does all of it:

```ts
export const POST = async (request: Request) => {
  const { sessionId, message } = await request.json();
  return chatEventStream(async ({ segment, status, signal }) => {
    const turn = await runGroundedTurn({ llm, store, facts, pack, sessionId, userMessage: message, onSegment: segment, onStatus: status, signal });
    return { sessionId, reply: turn.reply, figures: turn.receipt?.figures, corrected: turn.receipt?.corrected };
  });
};
```

A calculated figure carries its parts, `"calculation": { "op": "difference", "from": [...] }`, and the list shows "2,100 − 1,676 = 424" with both sources. `"corrected": true` on the receipt means a wrong figure was written again before the reader saw it.

## Find it again when a price changes

`turn.record` is the host's copy, with the facts' keys. Store it with the message and pass the records to `findAffected` when a source changes: see [upgrade-0.3.md](upgrade-0.3.md#4-find-the-answers-a-change-reaches).

## Sign it

```ts
const keys = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']); // once; keep the private key in your secrets

const { signed, reply } = await runGroundedTurn({ /* … */ signer: { keyId: '2027-01', privateKey } });
const check = await verifyReceipt(signed, reply, publicKey); // { signature, reply, figures }, all three must be true
```

Store `signed` with the message. When someone later asks what the chat told them, the copy can be checked against your public key. What a signature can't prove is in [architecture.md](architecture.md#receipts).

Ed25519 in Web Crypto needs Node 20 or later on the server; browsers support it since 2025.
