// Returns the cooking steps of one meal (API-2). Groq writes them once, and allergies are checked on every call (NFR-4).
// The database and the network are passed in, so Node can test every rule.
import { allergensInText, allergyName, hasAllergen, type Amount } from './budget.ts';
import { textProblems } from './dish.ts';
import { applianceNames, isRecord, isUuid, PlanError } from './plan.ts';

export type RecipeMeal = {
  household_id: string;
  dish: string;
  servings: number;
  ingredients: Amount[];
  steps: string[] | null;
  /** The steps of a gym meal, which Groq never writes. */
  dish_steps?: string[] | null;
  /** The ingredients of this meal, as the catalog has them. For a gym meal, every food, because its steps name others. */
  foods: { id: string; name: string; unit: string; allergens: string[] }[];
  appliances: string[];
  /** The household's allergies now, not when the plan was made. */
  allergies: string[];
};
export type Recipe = Pick<RecipeMeal, 'dish' | 'servings' | 'ingredients'> & { steps: string[] };

export type RecipeStore = {
  /** Only a meal of a current plan. */
  load: (mealId: string) => Promise<RecipeMeal | null>;
  isMember: (householdId: string, userId: string) => Promise<boolean>;
  /** Takes one of today's new recipes. */
  start: (householdId: string) => Promise<string>;
  /** Saves only while the meal still has this dish and these ingredients. Returns whether it did. */
  save: (mealId: string, meal: RecipeMeal, steps: string[]) => Promise<boolean>;
  finish: (requestId: string) => Promise<void>;
};

const MAX_STEPS = 12;
const MAX_STEP_LENGTH = 500;

function recipeRequest({ dish, servings, foods, ingredients, appliances, allergies }: RecipeMeal, feedback: string) {
  const text = [
    `Write the cooking steps for this home-style Filipino dish: ${JSON.stringify(dish)}, for ${servings} ${servings === 1 ? 'person' : 'people'}.`,
    `Ingredients: ${ingredients.map(({ ingredient_id, qty }) => {
      const food = foods.find((f) => f.id === ingredient_id);
      return `${food?.name ?? ingredient_id} ${qty} ${food?.unit ?? ''}`;
    }).join(', ')}.`,
    'Use every ingredient. Use nothing else except water: no other seasoning, oil or garnish.',
    `Cooking equipment: ${applianceNames(appliances)}. Use nothing that needs other equipment.`,
    allergies.length > 0 && `Allergies: ${allergies.map(allergyName).join(', ')}. Never write these words, not even as "no ${allergyName(allergies[0])}".`,
    // The screen scales the amounts, and the steps stay the same.
    'Do not write ingredient amounts or the number of people. Do write times, heat levels and how to see that meat, fish or egg is fully cooked.',
    'Write 3 to 8 short steps in simple English, without numbers in front.',
    feedback,
  ].filter(Boolean).join('\n');
  return {
    model: 'openai/gpt-oss-120b',
    messages: [{ role: 'user', content: text }],
    reasoning_effort: 'low',
    include_reasoning: false,
    max_completion_tokens: 2000,
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'recipe',
        strict: true,
        schema: {
          type: 'object',
          properties: { steps: { type: 'array', items: { type: 'string' } } },
          required: ['steps'],
          additionalProperties: false,
        },
      },
    },
  };
}
export type AskRecipe = (request: ReturnType<typeof recipeRequest>) => Promise<string>;

/** Reads Groq's answer without trusting its shape. */
function readSteps(text: string): string[] | null {
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(answer) || !Array.isArray(answer.steps) || !answer.steps.every((s) => typeof s === 'string')) return null;
  const steps = answer.steps.map((s: string) => s.trim());
  return steps.length > 0 && steps.length <= MAX_STEPS && steps.every((s) => s && s.length <= MAX_STEP_LENGTH) ? steps : null;
}

/** The meal itself has a food that someone is now allergic to, so no steps can make it safe. */
function assertSafeMeal({ dish, ingredients, foods, allergies }: RecipeMeal) {
  const unsafe = allergensInText(dish, allergies).length > 0 || ingredients.some(({ ingredient_id }) => {
    const food = foods.find((f) => f.id === ingredient_id);
    return !food || hasAllergen(food, allergies);
  });
  if (unsafe) throw new PlanError('setup_changed');
}

const sameDish = (a: RecipeMeal, b: RecipeMeal) => a.dish === b.dish && JSON.stringify(a.ingredients) === JSON.stringify(b.ingredients);

export async function getRecipe(body: unknown, userId: string, store: RecipeStore, ask: AskRecipe): Promise<Recipe> {
  const mealId = isRecord(body) ? body.meal_id : undefined;
  if (!isUuid(mealId)) throw new PlanError('invalid_input');
  let meal = await store.load(mealId);
  if (!meal || !(await store.isMember(meal.household_id, userId))) throw new PlanError('not_found');
  const recipe = ({ dish, servings, ingredients }: RecipeMeal, steps: string[]) => ({ dish, servings, ingredients, steps });

  assertSafeMeal(meal);
  if (meal.dish_steps) {
    if (textProblems(meal.dish_steps, meal.foods, { allergies: meal.allergies, dislikes: [] }).length) throw new PlanError('setup_changed');
    return recipe(meal, meal.dish_steps);
  }
  // Saved steps that name a new allergy are written again.
  if (meal.steps && !allergensInText(meal.steps.join('\n'), meal.allergies).length) return recipe(meal, meal.steps);

  const requestId = await store.start(meal.household_id);
  try {
    let feedback = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      const steps = readSteps(await ask(recipeRequest(meal, feedback)));
      // While Groq was writing, someone may have swapped the meal or added an allergy.
      const now = await store.load(mealId);
      if (!now || !sameDish(now, meal)) throw new PlanError('meal_changed');
      assertSafeMeal(now);
      meal = now;
      const found = steps && allergensInText(steps.join('\n'), meal.allergies);
      if (steps && !found?.length) {
        if (!(await store.save(mealId, meal, steps))) throw new PlanError('meal_changed');
        return recipe(meal, steps);
      }
      feedback = `Your last answer was refused: ${found ? `it mentions ${found.map(allergyName).join(', ')}` : 'it was not readable, or had too many or too long steps'}.`;
      console.error(feedback);
    }
    throw new PlanError('bad_reply', feedback);
  } finally {
    await store.finish(requestId);
  }
}
