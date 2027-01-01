/**
 * The mistake a check on bare numbers can't see: the right measure under the wrong blend's name. Runs
 * the same model output through `runTurn` and `runGroundedTurn`, without a key, and exits non-zero if
 * either reply changes.
 */
import { InMemoryChatStore, InMemoryFactStore, runGroundedTurn, runTurn, type LlmPort, type LlmTurn } from '@haeckmec/grounded-chat';
import { groundedKbPack } from '../src/grounded.js';
import { kbPack, type RecipeSnapshot } from '../src/pack.js';

const DRAFT = 'Harbour Mist takes 250 ml water. For Ember Chai, pour 250 ml water.';
const lookup = (recipe: string) => ({ id: recipe, name: 'lookup_recipe', arguments: { recipe, userWords: { recipe } } });

/** A model that looks up both blends and then mixes them up. */
function confusedModel(): LlmPort {
  const turns: LlmTurn[] = [{ toolCalls: [lookup('Harbour Mist'), lookup('Ember Chai')] }, { reply: DRAFT }];
  return { complete: async () => turns.shift() ?? {} };
}

export async function compareTurns() {
  const userMessage = 'How much water for Harbour Mist and Ember Chai?';
  const store = new InMemoryChatStore<RecipeSnapshot>();
  const before = await runTurn({ llm: confusedModel(), store, pack: kbPack(), sessionId: (await store.createSession(null)).id, userMessage });
  const grounded = await runGroundedTurn({ llm: confusedModel(), store, facts: new InMemoryFactStore(), pack: groundedKbPack(), sessionId: (await store.createSession(null)).id, userMessage });
  return { before, grounded };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { before, grounded } = await compareTurns();
  process.stdout.write(`The model writes:  ${DRAFT}\n\nrunTurn shows:     ${before.reply}\nrunGroundedTurn:   ${grounded.reply}\n\nReceipt:\n`);
  for (const figure of grounded.receipt?.figures ?? []) process.stdout.write(`  ${figure.verdict.padEnd(9)} ${figure.text}${figure.label ? ` (${figure.subject}, ${figure.label}, ${figure.source?.label})` : ` (${figure.reason})`}\n`);
  process.exitCode = before.reply === DRAFT && grounded.reply === "Harbour Mist takes 250 ml water. For Ember Chai, pour a measure I can't confirm water." ? 0 : 1;
}
