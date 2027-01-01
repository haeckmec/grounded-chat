import { beforeAll, describe, expect, it } from 'vitest';
import { checkText, createReceipt, factStoreContractCases, InMemoryFactStore, mergeFacts, sha256, signReceipt, verifyReceipt, type Receipt } from '../../src/index.js';

describe('receipts', () => {
  let keys: CryptoKeyPair;
  let receipt: Receipt;
  const facts = [{ label: 'Price', value: 1676, unit: 'EUR', subject: 'Plan A' }];
  const reply = checkText('Plan A costs 1676 EUR, or 99 EUR.', { facts });

  beforeAll(async () => {
    keys = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
    receipt = await createReceipt({ sessionId: 'secret-session', turn: 4, at: new Date(0), reply: reply.text, figures: reply.figures });
  });

  it('holds what the reader saw and nothing else', async () => {
    expect(receipt).toMatchObject({ v: 1, turn: 4, at: '1970-01-01T00:00:00.000Z', reply: await sha256(reply.text) });
    expect(JSON.stringify(receipt)).not.toMatch(/secret-session|99 EUR/);
  });

  it('survives a trip through JSON with its keys in another order', async () => {
    const signed = await signReceipt(receipt, { keyId: 'k1', privateKey: keys.privateKey });
    const shuffled = JSON.parse(JSON.stringify({ ...signed, receipt: Object.fromEntries(Object.entries(signed.receipt).reverse()) })) as typeof signed;
    expect(await verifyReceipt(shuffled, reply.text, keys.publicKey)).toEqual({ signature: true, reply: true, figures: true });
  });

  it('tells a changed receipt, another text and another key apart', async () => {
    const signed = await signReceipt(receipt, { keyId: 'k1', privateKey: keys.privateKey });
    const check = (change: Partial<typeof signed>, text = reply.text, key = keys.publicKey) => verifyReceipt({ ...signed, ...change }, text, key);
    expect((await check({ receipt: { ...receipt, turn: 5 } })).signature).toBe(false);
    expect((await check({ keyId: 'k2' })).signature).toBe(false);
    expect(await check({}, reply.text.replace('1676', '1776'))).toEqual({ signature: true, reply: false, figures: false });
    const other = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
    expect((await check({}, reply.text, other.publicKey)).signature).toBe(false);
    expect(await check({ signature: '***' })).toEqual({ signature: false, reply: false, figures: false });
  });
});

describe('FactStore contract: InMemoryFactStore', () => {
  for (const contractCase of factStoreContractCases()) {
    it(contractCase.name, async () => {
      const store = new InMemoryFactStore();
      let sessions = 0;
      await contractCase.run(() => store, async () => `session-${++sessions}`);
    });
  }

  it('fails a store that forgets between two instances', async () => {
    const durable = factStoreContractCases().find((contractCase) => contractCase.name.startsWith('a second instance'))!;
    await expect(durable.run(() => new InMemoryFactStore(), async () => 's')).rejects.toThrow('lost the facts');
  });
});

describe('mergeFacts', () => {
  it('replaces by key and keeps the rest', () => {
    const fact = (value: number, key?: string) => ({ label: 'x', value, key });
    expect(mergeFacts([fact(1, 'a'), fact(2), fact(3, 'b')], [fact(4, 'a'), fact(5, 'a')]).map((entry) => entry.value)).toEqual([2, 3, 4, 5]);
  });
});
