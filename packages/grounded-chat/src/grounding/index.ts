export { factsFromText, type Fact } from './fact.js';
export { quantities, type Quantity, type QuantityOptions, type QuantityReader } from './quantities.js';
export type { UnitDefinition } from './units.js';
export type { LinkPolicy } from './links.js';
export type { SecretPolicy } from './secrets.js';
export {
  checkText,
  createGate,
  DEFAULT_GATE_REPLACEMENT,
  DEFAULT_WITHHELD,
  type CheckedFigure,
  type CheckedText,
  type Gate,
  type GateOptions,
  type GatePolicy,
  type GateReport,
  type GateSegment,
  type SegmentDecision,
  type Verdict,
  type VerdictReason,
} from './gate.js';
export { factStoreContractCases, InMemoryFactStore, mergeFacts, type FactStore, type FactStoreContractCase } from './store.js';
export { createReceipt, receiptFigure, sha256, signReceipt, verifyReceipt, type Receipt, type ReceiptCheck, type ReceiptFigure, type ReceiptSigner, type SignedReceipt } from './receipt.js';
