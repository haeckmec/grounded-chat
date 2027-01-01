import type { Fact } from './fact.js';

/**
 * Storage for the facts a session may state. Separate from `ChatStore`, so a store written for an
 * earlier version keeps working and a host adds this one when it moves to grounded turns.
 * `factStoreContractCases` is what every adapter passes.
 */
export interface FactStore {
  /**
   * Saves facts for a session. Every key named in `facts` first loses the facts saved under it
   * before, in the same write; several facts may share one key, such as all figures of one plan.
   */
  saveFacts(sessionId: string, facts: readonly Fact[]): Promise<void>;
  /** The session's facts in the order they were saved. */
  listFacts(sessionId: string): Promise<Fact[]>;
  /** Deletes facts saved longer ago than the retention window; returns how many went. */
  pruneExpiredFacts(retentionDays: number, now?: Date): Promise<number>;
}

/** New facts after old ones, each new key taking the place of everything saved under it before. */
export function mergeFacts(before: readonly Fact[], added: readonly Fact[]): Fact[] {
  const keys = new Set(added.flatMap((fact) => (fact.key === undefined ? [] : [fact.key])));
  return [...before.filter((fact) => fact.key === undefined || !keys.has(fact.key)), ...added];
}

/** The reference `FactStore`, in memory and per instance: for tests, examples and a single process. */
export class InMemoryFactStore implements FactStore {
  private readonly sessions = new Map<string, Array<{ fact: Fact; savedAt: number }>>();

  constructor(private readonly clock: () => Date = () => new Date()) {}

  async saveFacts(sessionId: string, facts: readonly Fact[]): Promise<void> {
    if (facts.length === 0) return;
    const before = this.sessions.get(sessionId) ?? [];
    const kept = new Set(mergeFacts(before.map((entry) => entry.fact), facts));
    const savedAt = this.clock().getTime();
    this.sessions.set(sessionId, [...before.filter((entry) => kept.has(entry.fact)), ...facts.map((fact) => ({ fact: structuredClone(fact), savedAt }))]);
  }

  async listFacts(sessionId: string): Promise<Fact[]> {
    return (this.sessions.get(sessionId) ?? []).map((entry) => structuredClone(entry.fact));
  }

  async pruneExpiredFacts(retentionDays: number, now: Date = this.clock()): Promise<number> {
    const cutoff = now.getTime() - retentionDays * 24 * 60 * 60 * 1000;
    let pruned = 0;
    for (const [sessionId, entries] of this.sessions) {
      const kept = entries.filter((entry) => entry.savedAt >= cutoff);
      pruned += entries.length - kept.length;
      this.sessions.set(sessionId, kept);
    }
    return pruned;
  }
}

/** One check of the fact store contract. */
export interface FactStoreContractCase {
  name: string;
  /** `makeStore` opens the store; called twice, it must open the same data, as two server instances do. */
  run(makeStore: () => FactStore | Promise<FactStore>, newSession: () => Promise<string>): Promise<void>;
}

function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(`FactStore contract: ${message}`);
}

/** The behaviour grounded turns rely on from any `FactStore`; register each case with your test runner. */
export function factStoreContractCases(): FactStoreContractCase[] {
  const fact = (value: number, more: Partial<Fact> = {}): Fact => ({ label: 'Price', value, ...more });
  const values = (facts: Fact[]) => facts.map((entry) => entry.value).join(',');
  return [
    {
      name: 'gives back every field of a fact, in order, and nothing of another session',
      async run(makeStore, newSession) {
        const store = await makeStore();
        const [one, two] = [await newSession(), await newSession()];
        const full = fact(1.5, { key: 'a', unit: 'EUR', per: 'month', subject: 'A', aliases: ['a one'], aspect: ['base', 'basic'], part: true, source: { label: 'List', url: 'https://example.test/list' } });
        await store.saveFacts(one, [full, fact(2)]);
        const facts = await store.listFacts(one);
        const sorted = (value: unknown): string => JSON.stringify(value, (_, inner: unknown) => (inner && typeof inner === 'object' && !Array.isArray(inner) ? Object.fromEntries(Object.entries(inner).sort()) : inner));
        check(facts.length === 2 && sorted(facts[0]) === sorted(full), `a fact came back as ${JSON.stringify(facts[0])}`);
        check((await store.listFacts(two)).length === 0, 'facts leaked into another session');
      },
    },
    {
      name: 'a key replaces everything saved under it before, and facts sharing a key are kept together',
      async run(makeStore, newSession) {
        const store = await makeStore();
        const session = await newSession();
        await store.saveFacts(session, [fact(1, { key: 'a' }), fact(2, { key: 'a' }), fact(3, { key: 'b' }), fact(4)]);
        await store.saveFacts(session, [fact(5, { key: 'a' }), fact(6, { key: 'a' }), fact(7)]);
        const listed = values(await store.listFacts(session));
        check(listed === '3,4,5,6,7', `the facts are ${listed}`);
      },
    },
    {
      name: 'a second instance sees what the first one saved',
      async run(makeStore, newSession) {
        const session = await newSession();
        await (await makeStore()).saveFacts(session, [fact(9)]);
        check(values(await (await makeStore()).listFacts(session)) === '9', 'the next turn on another instance would have lost the facts');
      },
    },
    {
      name: 'prunes facts older than the retention window and keeps newer ones',
      async run(makeStore, newSession) {
        const store = await makeStore();
        const session = await newSession();
        await store.saveFacts(session, [fact(1)]);
        const future = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
        await store.pruneExpiredFacts(30, future);
        check((await store.listFacts(session)).length === 1, 'a fact inside the window was pruned');
        await store.pruneExpiredFacts(5, future);
        check((await store.listFacts(session)).length === 0, 'an expired fact was not pruned');
      },
    },
  ];
}
