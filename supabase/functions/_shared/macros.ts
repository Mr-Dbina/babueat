// Calories and macros of foods and meals. The server and the app add them up with the same code.
import type { Amount } from './budget.ts';

const KEYS = ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g'] as const;
type Key = (typeof KEYS)[number];
/** For 100 g, 100 ml or 1 piece. Null is unknown. */
export type MacroFood = { id: string; unit?: string } & Partial<Record<Key, number | null>>;
export type Totals = Record<Key, number> & {
  /** A food without macros was left out, so the real numbers are higher. */
  atLeast: boolean;
  /** The same for fiber, which a source may leave out on its own. */
  fiberAtLeast: boolean;
};
export type Targets = { target_kcal: number | null; target_protein_g: number | null; target_carbs_g: number | null; target_fat_g: number | null };

/** What `qty` of a food has. Unknown counts as zero. */
export const macroOf = (food: MacroFood | undefined, key: Key, qty: number) => ((food?.[key] ?? 0) * qty) / (food?.unit === 'pc' ? 1 : 100);

/** Adds up what one person eats. `servings` is how many people the amounts are for. */
export function addMacros(meals: { ingredients: Amount[]; servings: number }[], foods: MacroFood[]): Totals {
  const byId = new Map(foods.map((f) => [f.id, f]));
  const total: Totals = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, atLeast: false, fiberAtLeast: false };
  for (const { ingredients, servings } of meals) {
    for (const { ingredient_id, qty } of ingredients) {
      const food = byId.get(ingredient_id);
      if (food?.kcal == null) total.atLeast = true;
      if (food?.fiber_g == null) total.fiberAtLeast = true;
      for (const key of KEYS) total[key] += macroOf(food, key, qty) / servings;
    }
  }
  return total;
}
