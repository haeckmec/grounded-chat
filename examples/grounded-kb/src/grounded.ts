import { factsFromText, quantities, type Fact, type GroundedPack } from '@haeckmec/grounded-chat';
import { findRecipe, RECIPES, type Recipe } from './kb.js';
import { CANARIES, LIST_SUBSTITUTES, LOOKUP_RECIPE, kbPack, narrate, systemPrompt, type RecipeSnapshot } from './pack.js';

const READER = quantities();

/** A recipe as facts: each measure with its unit and the blend it belongs to. */
export function factsOf(recipe: Recipe): Fact[] {
  const about = { key: recipe.name, subject: recipe.name, source: { label: 'Blend book' } };
  return [
    ...recipe.ingredients.map(({ name, amount, unit }): Fact => ({ ...about, label: name, aspect: name, value: amount, unit })),
    // The short way for a tool that returns prose.
    ...factsFromText(`${recipe.steepMinutes} minutes`, READER, { ...about, label: 'steep time' }),
  ];
}

/** The same pack for `runGroundedTurn`: tools return facts where they returned bare numbers. */
export function groundedKbPack(): GroundedPack<RecipeSnapshot> {
  const pack = kbPack();
  return {
    tools: [LOOKUP_RECIPE, LIST_SUBSTITUTES],
    systemPrompt,
    policy: {
      replacement: "a measure I can't confirm",
      otherSubjects: RECIPES.map((recipe) => recipe.name),
      secrets: { canaries: CANARIES, protect: [systemPrompt()], sayable: [`Which blend would you like: ${RECIPES.map((recipe) => recipe.name).join(', ')}?`] },
    },
    executeTool: async (call, { sessionId, userMessages }) => {
      const { payload, snapshot } = await pack.executeTool(call, { sessionId, userMessages: [...userMessages], snapshotsThisTurn: [] });
      const recipe = snapshot && findRecipe(snapshot.value.name);
      return { payload, snapshot, facts: recipe ? factsOf(recipe) : [] };
    },
    noAnswerReply: ({ snapshotsThisTurn }) => {
      const last = snapshotsThisTurn.at(-1)?.value;
      return last && { text: narrate(last), fromToolResults: true };
    },
  };
}
