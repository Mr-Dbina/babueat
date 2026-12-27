// Eaten meals, shortfalls and equipment as text (US-13). Imports only files that Node can test.
import type { Amount } from '../../supabase/functions/_shared/budget.ts';
import type { DayMatch, Reason } from '../../supabase/functions/_shared/match.ts';
import { addMacros, type MacroFood, type Targets } from '../../supabase/functions/_shared/macros.ts';
import { whole } from './macros.ts';
import { formatPeso } from './money.ts';
import { applianceLabel } from './setup.ts';

/** The meals with the taps that the server has not confirmed yet. Removing a tap from `pending` rolls it back. */
export const withEaten = <M extends { id: string; eaten_at: string | null }>(meals: M[], pending: Record<string, boolean>) =>
  meals.map((m) => ({ ...m, eaten: pending[m.id] ?? m.eaten_at !== null }));

type EatenMeal = { eaten: boolean; ingredients: Amount[]; servings: number };
const totalOf = (meals: EatenMeal[], foods: MacroFood[]) => addMacros(meals.filter((m) => m.eaten), foods);

/** What is eaten of one day. `targets` are for the meals of this day, not for the whole day. */
export function eatenSummary(meals: EatenMeal[], foods: MacroFood[], targets: Targets): string {
  const t = totalOf(meals, foods);
  const part = (n: number, goal: number | null, unit: string) => `${t.atLeast ? 'at least ' : ''}${whole(n)}${goal === null ? '' : ` of ${whole(goal)}`} ${unit}`;
  return `${meals.filter((m) => m.eaten).length} of ${meals.length} meals eaten: ${part(t.kcal, targets.target_kcal, 'kcal')} · ${part(t.protein_g, targets.target_protein_g, 'g protein')}`;
}

/** From 0 to 1, for the bar. Null without a calorie target. */
export const eatenPart = (meals: EatenMeal[], foods: MacroFood[], { target_kcal }: Targets) =>
  (target_kcal ? Math.min(1, totalOf(meals, foods).kcal / target_kcal) : null);

export const shortLine = ({ kcal, protein_g }: NonNullable<DayMatch['short']>) => [
  ...(kcal ? [`${whole(Math.abs(kcal))} kcal ${kcal < 0 ? 'under' : 'over'}`] : []), ...(protein_g ? [`${whole(protein_g)} g protein under`] : []),
].join(' · ');

export const reasonLines = (reasons: Reason[], total_centavos: number, budget_centavos: number) => reasons.map((reason) => ({
  unknown: 'Some food has no nutrition numbers yet, so this day has at least what is shown and can be closer.',
  budget: `Budget limit: this plan costs ${formatPeso(total_centavos)} of ${formatPeso(budget_centavos)}, and getting closer costs more than the budget.`,
  portions: 'Portion limit: the foods of this day are already at the limit for one meal.',
  calories: 'More protein would pass your calories, and calories come first.',
  gym: 'Gym meals keep their own amounts.',
  refit: 'These portions were not made for these targets. Make a new plan or swap a meal to get closer.',
})[reason]);

/** One line for each group of equipment, such as those that the kitchen has nothing from. */
export const equipmentLines = (groups: string[][]) =>
  groups.map((group) => `${group.length > 1 ? 'Needs one of' : 'Needs'}: ${group.map(applianceLabel).join(', ')}`);
