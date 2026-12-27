// Calories and macros as text. Imports only files that Node can test.
import type { Targets, Totals } from '../../supabase/functions/_shared/macros.ts';

export { addMacros, type Targets, type Totals } from '../../supabase/functions/_shared/macros.ts';

/** For 100 g, 100 ml or 1 piece. Null is unknown. */
export type FoodMacros = {
  id: string;
  unit: 'g' | 'ml' | 'pc';
  kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
};

export const whole = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ',');

/** Nothing is known when every food is without macros. */
const isUnknown = (t: Totals) => t.atLeast && t.kcal === 0;

export const UNKNOWN = 'Macros unknown';
export function macroLine(t: Totals): string {
  if (isUnknown(t)) return UNKNOWN;
  return `${t.atLeast ? 'At least ' : ''}${whole(t.kcal)} kcal · ${whole(t.protein_g)} g protein · ${whole(t.carbs_g)} g carbs · ${whole(t.fat_g)} g fat`;
}
export const fiberLine = (t: Totals) => `${t.fiberAtLeast ? 'At least ' : ''}${whole(t.fiber_g)} g fiber`;

const PARTS = [
  ['kcal', 'target_kcal', 'Calories', 'kcal'], ['protein_g', 'target_protein_g', 'Protein', 'g'],
  ['carbs_g', 'target_carbs_g', 'Carbs', 'g'], ['fat_g', 'target_fat_g', 'Fat', 'g'],
] as const;

/** One line for each number of a day, against its target when there is one. */
export const dayLines = (t: Totals, targets: Targets) => PARTS.map(([key, target, label, unit]) => {
  const goal = targets[target];
  const eaten = isUnknown(t) ? 'unknown' : `${t.atLeast ? 'at least ' : ''}${whole(t[key])}`;
  return { label, text: goal === null ? `${eaten}${isUnknown(t) ? '' : ` ${unit}`}` : `${eaten} of ${whole(goal)} ${unit}` };
});

/** "2,800 kcal · 150 g protein", or null without a target. */
export function targetLine(targets: Targets): string | null {
  const set = PARTS.flatMap(([, target, label, unit]) => {
    const goal = targets[target];
    return goal === null ? [] : [unit === 'kcal' ? `${whole(goal)} kcal` : `${whole(goal)} g ${label.toLowerCase()}`];
  });
  return set.length ? set.join(' · ') : null;
}

/** What one food has, for its details. */
export function foodMacros(food: FoodMacros): string {
  if (food.kcal === null) return UNKNOWN;
  const { protein_g, carbs_g, fat_g, fiber_g } = food;
  const parts = [`${whole(food.kcal)} kcal`, `${protein_g} g protein`, `${carbs_g} g carbs`, `${fat_g} g fat`, ...(fiber_g === null ? [] : [`${fiber_g} g fiber`])];
  return `${food.unit === 'pc' ? '1 piece' : `100 ${food.unit}`}: ${parts.join(' · ')}`;
}
