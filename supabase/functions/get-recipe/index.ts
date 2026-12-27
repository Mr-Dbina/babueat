// API-2: returns one meal with its cooking steps. The rules are in ../_shared/recipe.ts.
import type { Amount } from '../_shared/budget.ts';
import { getRecipe, type RecipeStore } from '../_shared/recipe.ts';
import { db, finishRequest, groq, isMember, must, serve, startRequest } from '../_shared/server.ts';

const store: RecipeStore = {
  async load(id) {
    const [meal] = must(await db.from('plan_meals').select('household_id, dish, servings, ingredients, steps, plans!inner(status)')
      .eq('id', id).eq('plans.status', 'current'));
    if (!meal) return null;
    const { household_id, dish, servings, steps } = meal;
    const ingredients = meal.ingredients as Amount[];
    const [foods, setup] = await Promise.all([
      db.from('ingredients').select('id, name, unit, allergens').in('id', ingredients.map((i) => i.ingredient_id)),
      db.from('households').select('appliances, allergies').eq('id', household_id).single(),
    ]);
    return { household_id, dish, servings, ingredients, steps, foods: must(foods), ...must(setup) };
  },
  isMember,
  start: startRequest('recipe'),
  async save(id, { dish, ingredients }, steps) {
    // One statement, so a swap at the same moment comes either before it, and nothing matches, or after it, and clears the steps.
    return must(await db.from('plan_meals').update({ steps }).eq('id', id).eq('dish', dish).eq('ingredients', JSON.stringify(ingredients))
      .select('id')).length === 1;
  },
  finish: finishRequest,
};

serve((body, userId) => getRecipe(body, userId, store, groq()));
