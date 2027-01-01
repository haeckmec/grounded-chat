/**
 * The life of an answer: a wrong measure is written again before the reader sees it, a difference is
 * worked out by the SDK, and when a recipe changes, both answers are found again. Runs on a scripted
 * model, without a key, and exits non-zero if an answer changes.
 */
import { findAffected, InMemoryChatStore, InMemoryFactStore, runGroundedTurn, type LlmPort, type LlmTurn } from '@haeckmec/grounded-chat';
import { factsOf, groundedKbPack } from '../src/grounded.js';
import { RECIPES } from '../src/kb.js';
import type { RecipeSnapshot } from '../src/pack.js';

const lookup = (recipe: string) => ({ id: recipe, name: 'lookup_recipe', arguments: { recipe, userWords: { recipe } } });
const difference = { id: 'sum', name: 'calculate', arguments: { op: 'difference', figures: [{ value: 250, of: 'Harbour Mist' }, { value: 190, of: 'Ember Chai' }] } };

function scripted(turns: LlmTurn[]): LlmPort {
  return { complete: async () => turns.shift() ?? {} };
}

export async function answerAndChange() {
  const store = new InMemoryChatStore<RecipeSnapshot>();
  const facts = new InMemoryFactStore();
  const { id } = await store.createSession(null);
  const pack = { ...groundedKbPack(), correct: true, calculate: true };
  const ask = (userMessage: string, turns: LlmTurn[]) => runGroundedTurn({ llm: scripted(turns), store, facts, pack, sessionId: id, userMessage });

  const corrected = await ask('How much water for Ember Chai? I know Harbour Mist.', [{ toolCalls: [lookup('Harbour Mist'), lookup('Ember Chai')] }, { reply: 'Ember Chai takes 250 ml water.' }, { reply: 'Ember Chai takes 190 ml water.' }]);
  const compared = await ask('And Harbour Mist against Ember Chai?', [{ toolCalls: [difference] }, { reply: 'Harbour Mist takes 60 ml more water than Ember Chai.' }]);

  const revised = RECIPES.map((recipe) => (recipe.name === 'Ember Chai' ? { ...recipe, ingredients: recipe.ingredients.map((each) => (each.name === 'water' ? { ...each, amount: 210 } : each)) } : recipe));
  const affected = findAffected([corrected.record!, compared.record!], revised.flatMap(factsOf), { complete: true });
  return { corrected, compared, affected };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { corrected, compared, affected } = await answerAndChange();
  process.stdout.write(`The model writes first:  ${corrected.corrections?.[0]?.draft}\nThe reader sees:         ${corrected.reply}\n\nWorked out by the SDK:   ${compared.reply}\n\nEmber Chai now takes 210 ml water. Answers to look at again:\n`);
  for (const { text, recalculated, changes } of affected) process.stdout.write(`  "${text}" is now ${recalculated ?? changes[0]!.now[0]} ${changes[0]!.was.unit}\n`);
  process.exitCode = corrected.reply === 'Ember Chai takes 190 ml water.' && affected.length === 2 && affected[1]!.recalculated === 40 ? 0 : 1;
}
