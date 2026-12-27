// The app's side of a plan. Imports only files that Node can test.
import type { SupabaseClient } from '@supabase/supabase-js';
import { problemText } from './messages.ts';
import { formatPeso } from './money.ts';
import { MEALS, type PlanDraft } from './plan-draft.ts';

type PlanRequest = (PlanDraft & { household_id: string }) | { swap_meal_id: string };

/** Makes a plan or swaps a meal on the server. Throws the text to show when nothing came back within 30 seconds (NFR-1). */
export async function requestPlan(functions: SupabaseClient['functions'], body: PlanRequest, wait = 30_000) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), wait);
  const { error } = await functions.invoke('generate-plan', { body, signal: stop.signal });
  clearTimeout(timer);
  if (!error) return;
  if (stop.signal.aborted) throw new Error(problemText({ code: 'timeout' }));
  if (error.name === 'FunctionsFetchError') throw new Error(problemText({ name: 'AuthRetryableFetchError' }));
  // The server answers { code }. A page from something in between has none, and gets the general message.
  const answer = await error.context?.json?.().catch(() => null);
  throw new Error(problemText({ code: answer?.code }));
}

const place = (meal: string) => MEALS.findIndex((m) => m.value === meal);

export function mealsByDay<T extends { day: number; meal: string }>(meals: T[]): { day: number; meals: T[] }[] {
  const days = [...new Set(meals.map((m) => m.day))].sort((a, b) => a - b);
  return days.map((day) => ({ day, meals: meals.filter((m) => m.day === day).sort((a, b) => place(a.meal) - place(b.meal)) }));
}

export function budgetLine(total_centavos: number, budget_centavos: number) {
  const short = total_centavos > budget_centavos;
  return { short, text: `${formatPeso(Math.abs(budget_centavos - total_centavos))} ${short ? 'short' : 'left'}` };
}
