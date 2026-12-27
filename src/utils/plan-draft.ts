// Answers for a new plan that need no phone (US-4). Keep this file free of imports so Node can test it.
export const MEALS = [
  { value: 'breakfast', label: 'Breakfast', icon: 'weather-sunset-up' },
  { value: 'lunch', label: 'Lunch', icon: 'white-balance-sunny' },
  { value: 'dinner', label: 'Dinner', icon: 'weather-night' },
  { value: 'snack', label: 'Snack', icon: 'cookie-outline' },
] as const;

export type PlanDraft = { budget_centavos: number; days: number; meals: string[] };

export const DEFAULT_DRAFT: PlanDraft = { budget_centavos: 100000, days: 3, meals: ['breakfast', 'lunch', 'dinner'] };

export function draftProblems({ budget_centavos, meals }: PlanDraft) {
  const problems: { budget?: string; meals?: string } = {};
  if (budget_centavos <= 0) problems.budget = 'Enter a budget above zero.';
  if (!meals.length) problems.meals = 'Choose at least one meal.';
  return problems;
}

/** Reads what this phone saved. Anything damaged gives the starting answers. */
export function readDraft(text: string | null): PlanDraft {
  try {
    const { budget_centavos, days, meals } = JSON.parse(text ?? '');
    const valid =
      Number.isSafeInteger(budget_centavos) && budget_centavos > 0 &&
      Number.isInteger(days) && days >= 1 && days <= 7 &&
      Array.isArray(meals) && meals.length > 0 && meals.every((meal) => MEALS.some((m) => m.value === meal));
    return valid ? { budget_centavos, days, meals } : DEFAULT_DRAFT;
  } catch {
    return DEFAULT_DRAFT;
  }
}

/** Reads a typed amount of food, such as "1,000". Returns null unless it is a whole number from 1 to 999,999. */
export function parseQty(text: string): number | null {
  const digits = text.trim().replace(/,/g, '');
  return /^\d{1,6}$/.test(digits) ? Number(digits) || null : null;
}

export const formatQty = (qty: number, unit: 'g' | 'ml' | 'pc') =>
  `${String(qty).replace(/\B(?=(\d{3})+$)/g, ',')} ${unit === 'pc' && qty !== 1 ? 'pcs' : unit}`;
