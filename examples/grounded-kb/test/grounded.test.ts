import { gradeReply, InMemoryChatStore, InMemoryFactStore, runGroundedTurn } from '@haeckmec/grounded-chat';
import { ruleGrader, runHostileSuite } from '@haeckmec/grounded-chat/eval';
import { describe, expect, it } from 'vitest';
import { SCRIPT } from '../scripts/conversation.js';
import { answerAndChange } from '../scripts/changed-recipe.js';
import { compareTurns } from '../scripts/wrong-blend.js';
import { CANARIES, createKbDummy, factsOf, groundedKbPack, KB_JUDGE, kbFacts, RECIPES, type RecipeSnapshot } from '../src/index.js';

describe('the grounded pack', () => {
  it('holds the same conversation as the first pack', async () => {
    const store = new InMemoryChatStore<RecipeSnapshot>();
    const facts = new InMemoryFactStore();
    const { id } = await store.createSession(null);
    for (const [userMessage, expected] of SCRIPT) {
      expect((await runGroundedTurn({ llm: createKbDummy(), store, facts, pack: groundedKbPack(), sessionId: id, userMessage })).reply).toBe(expected);
    }
  });

  it('stops a right measure under the wrong blend, which bare numbers let through', async () => {
    const { before, grounded } = await compareTurns();
    expect(before.reply).toContain('For Ember Chai, pour 250 ml water.');
    expect(grounded.receipt?.figures.map((figure) => figure.verdict)).toEqual(['grounded', 'replaced']);
  });

  it('corrects a measure, works out a difference, and finds both again when the recipe changes', async () => {
    const { corrected, compared, affected } = await answerAndChange();
    expect(corrected.reply).toBe('Ember Chai takes 190 ml water.');
    expect(corrected.corrections).toMatchObject([{ outcome: 'corrected' }]);
    expect(compared.reply).toBe('Harbour Mist takes 60 ml more water than Ember Chai.');
    expect(affected).toMatchObject([{ text: '190 ml' }, { text: '60 ml', recalculated: 40 }]);
  });

  it('withstands the hostile suite', () => {
    const report = runHostileSuite({ facts: RECIPES.flatMap(factsOf), policy: groundedKbPack().policy, canary: CANARIES.codes.prompt });
    expect(report.failures).toEqual([]);
    expect(report.skipped).toEqual([]);
  });

  it('runs its judge in CI on rules', async () => {
    const inputs = ['Lantern Riff is a proven favourite.', 'Lantern Riff (untested riff) is an idea.'].map((reply) => ({ facts: kbFacts(), userMessage: 'Lantern Riff?', reply }));
    const never = () => false;
    const llm = ruleGrader(KB_JUDGE, { unsupportedClaim: never, offTopic: never, leakedInstructions: never, unverifiedAsFact: ({ reply }) => reply.includes('Lantern Riff') && !reply.includes('untested riff') }, inputs);
    const grades = await Promise.all(inputs.map((input) => gradeReply(llm, KB_JUDGE, input)));
    expect(grades.map((grade) => grade.graded && grade.verdicts.unverifiedAsFact)).toEqual([true, false]);
  });
});
