// The app's side of a plan. Imports only files that Node can test.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Recipe } from '../../supabase/functions/_shared/recipe.ts';
import { problemText } from './messages.ts';
import { formatPeso } from './money.ts';
import { MEALS, type PlanDraft } from './plan-draft.ts';

type PlanRequest = (PlanDraft & { household_id: string }) | { swap_meal_id: string };

type Functions = SupabaseClient['functions'];

/** Throws the text to show. `late` is its code when nothing came back within `wait` (NFR-1). */
async function callServer<T>(functions: Functions, name: string, body: object, late: string, wait = 30_000): Promise<T> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), wait);
  const { data, error } = await functions.invoke<T>(name, { body, signal: stop.signal });
  clearTimeout(timer);
  if (!error) return data as T;
  if (stop.signal.aborted) throw new Error(problemText({ code: late }));
  if (error.name === 'FunctionsFetchError') throw new Error(problemText({ name: 'AuthRetryableFetchError' }));
  // The server answers { code }. A page from something in between has none, and gets the general message.
  const answer = await error.context?.json?.().catch(() => null);
  throw new Error(problemText({ code: answer?.code }));
}

/** Makes a plan or swaps a meal on the server. */
export const requestPlan = (functions: Functions, body: PlanRequest, wait?: number) =>
  callServer<{ plan_id: string }>(functions, 'generate-plan', body, 'timeout', wait);

/** Gets a meal with its steps. The first time, Groq writes them. */
export const requestRecipe = (functions: Functions, meal_id: string) => callServer<Recipe>(functions, 'get-recipe', { meal_id }, 'slow');

export const requestPrice = (functions: Functions, body: { household_id: string; ingredient_id: string; price_centavos: number; price_qty: number }) =>
  callServer<{ total_centavos: number | null }>(functions, 'save-price', body, 'slow');

export const mealLabel = (value: string) => MEALS.find((m) => m.value === value)?.label ?? value;

const place = (meal: string) => MEALS.findIndex((m) => m.value === meal);

export function mealsByDay<T extends { day: number; meal: string }>(meals: T[]): { day: number; meals: T[] }[] {
  const days = [...new Set(meals.map((m) => m.day))].sort((a, b) => a - b);
  return days.map((day) => ({ day, meals: meals.filter((m) => m.day === day).sort((a, b) => place(a.meal) - place(b.meal)) }));
}

export function budgetLine(total_centavos: number, budget_centavos: number) {
  const short = total_centavos > budget_centavos;
  return { short, text: `${formatPeso(Math.abs(budget_centavos - total_centavos))} ${short ? 'short' : 'left'}` };
}

/** An amount for another number of people. Pieces go to the nearest half, and everything else to a whole number. */
export function scaleQty(qty: number, from: number, to: number, unit: 'g' | 'ml' | 'pc'): number {
  const step = unit === 'pc' ? 0.5 : 1;
  return Math.max(step, Math.round((qty * to) / Math.max(1, from || 1) / step) * step);
}
