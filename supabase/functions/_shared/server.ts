// What every Edge Function shares: the login, the database, and errors as { code }. Runs only on Supabase.
import { createClient } from '@supabase/supabase-js';
import type { HouseholdPrice, OfficialPrice } from './budget.ts';
import { askGroq, isPlanErrorCode, PlanError, type PlanMeal } from './plan.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (request: Request) => Promise<Response>): void };

// The phone waits 30 seconds (NFR-1). This leaves time to load and to save.
const GROQ_WAIT = 24_000;

const secretKey = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
/** This key passes every security rule, so each query names the household it is for. */
export const db = createClient(Deno.env.get('SUPABASE_URL')!, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });

type Result<T> = { data: T; error: { message: string } | null };
/** Our own database functions raise a PlanError code as their message. */
export function must<T>({ data, error }: Result<T>): NonNullable<T> {
  if (error) throw new PlanError(isPlanErrorCode(error.message) ? error.message : 'server_error', error.message);
  if (data === null || data === undefined) throw new PlanError('server_error', 'no data');
  return data;
}

export async function isMember(household_id: string, user_id: string) {
  return must(await db.from('household_members').select('user_id').match({ household_id, user_id })).length === 1;
}

export const startRequest = (request_kind: 'plan' | 'price' | 'recipe' | 'dish') => async (for_household: string): Promise<string> =>
  must(await db.rpc('start_plan_request', { for_household, request_kind }));

export async function finishRequest(id: string) {
  // A failure here must not hide the real error. The database lets go of the request after a minute.
  const { error } = await db.from('plan_requests').update({ finished_at: new Date().toISOString() }).eq('id', id).is('finished_at', null);
  if (error) console.error('finish', error.message);
}

/** The setup, the prices and the food at home: everything a cost depends on. */
export async function loadHousehold(household_id: string) {
  const [setup, ingredients, prices, household, pantry] = await Promise.all([
    db.from('households').select('region, people, appliances, diet, allergies, dislikes, body_kg, target_kcal, target_protein_g, target_carbs_g, target_fat_g').eq('id', household_id).single(),
    db.from('ingredients').select('id, name, unit, food_group, price_qty, buy_step, allergens, edible_pct, kcal, protein_g, carbs_g, fat_g')
      // This key passes the security rules, so another account's own foods must be left out here.
      .or(`household_id.is.null,household_id.eq.${household_id}`).order('id'),
    db.from('official_prices').select('ingredient_id, price_centavos, price_sources(area, report_date)'),
    db.from('household_prices').select('ingredient_id, region, price_centavos, price_qty, paid_on').eq('household_id', household_id)
      .order('paid_on', { ascending: false }),
    db.from('pantry_items').select('ingredient_id, qty').eq('household_id', household_id),
  ]);
  const official = (must(prices) as unknown as (OfficialPrice & { price_sources: Pick<OfficialPrice, 'area' | 'report_date'> })[])
    .map(({ price_sources, ...price }) => ({ ...price, ...price_sources }));
  return { setup: must(setup), ingredients: must(ingredients), official, household: must(household) as HouseholdPrice[], pantry: must(pantry) };
}

export async function loadCurrentPlan(household_id: string) {
  const [plan] = must(await db.from('plans').select('budget_centavos, days, plan_meals(id, day, meal, dish, ingredients, dish_id, is_cut, dishes(steps))')
    .eq('household_id', household_id).eq('status', 'current'));
  return plan ? { ...plan, plan_meals: plan.plan_meals as unknown as (PlanMeal & { id: string })[] } : null;
}

/** For the functions that use Groq. The wait starts now. */
export function groq() {
  const key = Deno.env.get('GROQ_API_KEY');
  if (!key) throw new PlanError('server_error', 'GROQ_API_KEY is not set');
  return askGroq(key, AbortSignal.timeout(GROQ_WAIT));
}

export function serve(answer: (body: unknown, userId: string) => Promise<object>) {
  Deno.serve(async (request) => {
    try {
      // The login is checked here and not by the gateway: see verify_jwt in supabase/config.jsonc.
      const token = request.headers.get('Authorization')?.replace(/^Bearer /i, '');
      const { data } = await db.auth.getUser(token ?? '');
      if (!data.user) throw new PlanError('not_signed_in');
      return Response.json(await answer(await request.json().catch(() => null), data.user.id));
    } catch (e) {
      const problem = e instanceof PlanError ? e : new PlanError('server_error', String(e));
      console.error(problem.message);
      return Response.json({ code: problem.code }, { status: problem.status });
    }
  });
}
