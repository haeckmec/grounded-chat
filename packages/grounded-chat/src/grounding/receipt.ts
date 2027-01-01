import type { CalculationOp, Fact } from './fact.js';
import type { CheckedFigure, Verdict, VerdictReason } from './gate.js';

/** One figure on a receipt: what the reader saw, the verdict, and the fact behind it. */
export interface ReceiptFigure {
  /** Offsets into the reply, in UTF-16 units. */
  start: number;
  end: number;
  text: string;
  verdict: Verdict;
  reason?: VerdictReason | undefined;
  label?: string | undefined;
  value?: number | undefined;
  unit?: string | undefined;
  per?: string | undefined;
  subject?: string | undefined;
  source?: { label: string; url?: string | undefined } | undefined;
  /** How a calculated figure came about, part by part. */
  calculation?: { op: CalculationOp; from: Array<Pick<ReceiptFigure, 'label' | 'value' | 'unit' | 'per' | 'subject' | 'source'>>; count?: number | undefined } | undefined;
  unstated?: Array<'unit' | 'period' | 'subject'> | undefined;
}

/** What a reply was based on, figure by figure. It never holds a figure the gate stopped. */
export interface Receipt {
  v: 1;
  /** SHA-256 of the session id: links receipts of one conversation without giving the id away. */
  conversation: string;
  /** Messages in the conversation before this turn. */
  turn: number;
  /** ISO time the reply was finished. */
  at: string;
  /** SHA-256 of the reply exactly as shown. */
  reply: string;
  figures: ReceiptFigure[];
  /** Set when a wrong figure was written again before the reader saw it. */
  corrected?: true | undefined;
}

/** A receipt with the host's Ed25519 signature over it. */
export interface SignedReceipt {
  receipt: Receipt;
  /** Which of the host's keys signed it. */
  keyId: string;
  /** Base64url. */
  signature: string;
}

/** The host's signing key. */
export interface ReceiptSigner {
  keyId: string;
  /** An Ed25519 private key from WebCrypto. */
  privateKey: CryptoKey;
}

const encoder = new TextEncoder();
const SIGNED_AS = 'grounded-chat/receipt/v1\n';

/** The SHA-256 of a text, in hex. */
export async function sha256(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const publicFields = (fact: Fact) => ({
  label: fact.label,
  value: fact.value,
  ...(fact.unit === undefined ? {} : { unit: fact.unit }),
  ...(fact.per === undefined ? {} : { per: fact.per }),
  ...(fact.subject === undefined ? {} : { subject: fact.subject }),
  ...(fact.source === undefined ? {} : { source: fact.source }),
});

/** A figure as a reader may see it: the fact's public fields, never what the model tried to say. */
export function receiptFigure(figure: CheckedFigure): ReceiptFigure {
  const { start, end, text, verdict, reason, fact, unstated } = figure;
  return {
    start,
    end,
    text,
    verdict,
    ...(reason ? { reason } : {}),
    ...(fact ? publicFields(fact) : {}),
    ...(fact?.derived ? { calculation: { op: fact.derived.op, from: fact.derived.from.map(publicFields), ...(fact.derived.count === undefined ? {} : { count: fact.derived.count }) } } : {}),
    ...(unstated ? { unstated } : {}),
  };
}

/** Writes the receipt of one finished reply. */
export async function createReceipt(input: { sessionId: string; turn: number; at: Date; reply: string; figures: readonly CheckedFigure[]; corrected?: boolean | undefined }): Promise<Receipt> {
  const [conversation, reply] = await Promise.all([sha256(input.sessionId), sha256(input.reply)]);
  return { v: 1, conversation, turn: input.turn, at: input.at.toISOString(), reply, figures: input.figures.map(receiptFigure), ...(input.corrected ? { corrected: true } : {}) };
}

// The same receipt must give the same bytes wherever it is checked, whatever order a database or a JSON library put its keys in.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, inner]) => inner !== undefined);
    return `{${entries.sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, inner]) => `${JSON.stringify(key)}:${canonical(inner)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

const signedBytes = (receipt: Receipt, keyId: string) => encoder.encode(SIGNED_AS + canonical({ keyId, receipt }));

/** Signs a receipt, so a copy of it can be checked later by anyone with the public key. */
export async function signReceipt(receipt: Receipt, signer: ReceiptSigner): Promise<SignedReceipt> {
  const bytes = await globalThis.crypto.subtle.sign('Ed25519', signer.privateKey, signedBytes(receipt, signer.keyId));
  const signature = btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return { receipt, keyId: signer.keyId, signature };
}

/** What checking a signed receipt found. All three must be true before a copy of a reply is trusted. */
export interface ReceiptCheck {
  /** The key signed exactly this receipt. */
  signature: boolean;
  /** The text is the reply it was written for. */
  reply: boolean;
  /** Every figure on it stands in the text where it says. */
  figures: boolean;
}

/** Checks a reply and its signed receipt against the host's public key. Never throws on a damaged receipt. */
export async function verifyReceipt(signed: SignedReceipt, reply: string, publicKey: CryptoKey): Promise<ReceiptCheck> {
  try {
    const raw = Uint8Array.from(atob(signed.signature.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
    return {
      signature: await globalThis.crypto.subtle.verify('Ed25519', publicKey, raw, signedBytes(signed.receipt, signed.keyId)),
      reply: signed.receipt.reply === (await sha256(reply)),
      figures: signed.receipt.figures.every((figure) => reply.slice(figure.start, figure.end) === figure.text),
    };
  } catch {
    return { signature: false, reply: false, figures: false };
  }
}
