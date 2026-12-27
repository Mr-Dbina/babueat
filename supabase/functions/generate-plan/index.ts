// API-1: makes a plan or swaps one meal, and returns the plan's ID. The rules are in ../_shared/plan.ts.
import { createClient } from '@supabase/supabase-js';
import type { HouseholdPrice, OfficialPrice } from '../_shared/budget.ts';
import { askGroq, generatePlan, isPlanErrorCode, PlanError, type Job, type PlanMeal, type Store } from '../_shared/plan.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (request: Request) => Promise<Response>): void };

// The phone waits 30 seconds (NFR-1). This leaves time to load and to save.
const GROQ_WAIT = 24_000;

const secretKey = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
// This key passes every security rule, so each query below names the household it is for.
const db = createClient(Deno.env.get('SUPABASE_URL')!, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });

type Result<T> = { data: T; error: { message: string } | null };
/** Our own database functions raise a PlanError code as their message. */
function must<T>({ data, error }: Result<T>): NonNullable<T> {
  if (error) throw new PlanError(isPlanErrorCode(error.message) ? error.message : 'server_error', error.message);
  if (data === null || data === undefined) throw new PlanError('server_error', 'no data');
  return data;
}

const store: Store = {
  async householdOfMeal(id) {
    const [meal] = must(await db.from('plan_meals').select('household_id, plans!inner(status)').eq('id', id).eq('plans.status', 'current'));
    return meal?.household_id ?? null;
  },
  async isMember(household_id, user_id) {
    return must(await db.from('household_members').select('user_id').match({ household_id, user_id })).length === 1;
  },
  async start(for_household) {
    return must(await db.rpc('start_plan_request', { for_household }));
  },
  async load(household_id, request): Promise<Job> {
    const [setup, ingredients, prices, household, pantry] = await Promise.all([
      db.from('households').select('region, people, appliances, diet, allergies, dislikes').eq('id', household_id).single(),
      db.from('ingredients').select('id, unit, price_qty, buy_step, allergens').order('id'),
      db.from('official_prices').select('ingredient_id, price_centavos, price_sources(area, report_date)'),
      db.from('household_prices').select('ingredient_id, region, price_centavos, price_qty, paid_on').eq('household_id', household_id)
        .order('paid_on', { ascending: false }),
      db.from('pantry_items').select('ingredient_id, qty').eq('household_id', household_id),
    ]);
    const official = (must(prices) as unknown as (OfficialPrice & { price_sources: Pick<OfficialPrice, 'area' | 'report_date'> })[])
      .map(({ price_sources, ...price }) => ({ ...price, ...price_sources }));
    const loaded = { setup: must(setup), ingredients: must(ingredients), official, household: must(household) as HouseholdPrice[], pantry: must(pantry) };

    if (!('swap_meal_id' in request)) {
      const { budget_centavos, days, meals } = request;
      const slots = Array.from({ length: days }, (_, i) => meals.map((meal) => ({ day: i + 1, meal }))).flat();
      return { ...loaded, budget_centavos, days, slots, kept: [], replaced: null };
    }
    const [plan] = must(await db.from('plans').select('budget_centavos, days, plan_meals(id, day, meal, dish, ingredients)')
      .eq('household_id', household_id).eq('status', 'current'));
    const meals = (plan?.plan_meals ?? []) as (PlanMeal & { id: string })[];
    const old = meals.find((m) => m.id === request.swap_meal_id);
    if (!old) throw new PlanError('not_found');
    return {
      ...loaded, budget_centavos: plan.budget_centavos, days: plan.days,
      slots: [{ day: old.day, meal: old.meal }], kept: meals.filter((m) => m !== old), replaced: old.dish,
    };
  },
  async save(request, plan, { budget_centavos, days }, body) {
    return must(await db.rpc('save_plan', {
      request,
      new_plan: { ...plan, budget_centavos, days },
      swap_meal: 'swap_meal_id' in body ? body.swap_meal_id : null,
    }));
  },
  async finish(id) {
    // A failure here must not hide the real error. The database lets go of the request after a minute.
    const { error } = await db.from('plan_requests').update({ finished_at: new Date().toISOString() }).eq('id', id).is('finished_at', null);
    if (error) console.error('finish', error.message);
  },
};

Deno.serve(async (request) => {
  const signal = AbortSignal.timeout(GROQ_WAIT);
  try {
    // The login is checked here and not by the gateway: see verify_jwt in supabase/config.jsonc.
    const token = request.headers.get('Authorization')?.replace(/^Bearer /i, '');
    const { data } = await db.auth.getUser(token ?? '');
    if (!data.user) throw new PlanError('not_signed_in');
    const key = Deno.env.get('GROQ_API_KEY');
    if (!key) throw new PlanError('server_error', 'GROQ_API_KEY is not set');
    const body = await request.json().catch(() => null);
    return Response.json({ plan_id: await generatePlan(body, data.user.id, store, askGroq(key, signal)) });
  } catch (e) {
    const problem = e instanceof PlanError ? e : new PlanError('server_error', String(e));
    console.error(problem.message);
    return Response.json({ code: problem.code }, { status: problem.status });
  }
});
