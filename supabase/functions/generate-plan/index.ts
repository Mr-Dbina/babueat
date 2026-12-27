// API-1: makes a plan, swaps one meal or picks a gym meal, and returns the plan's ID. The rules are in ../_shared/plan.ts.
import { generatePlan, isRecord, PlanError, type Ask, type Job, type Store } from '../_shared/plan.ts';
import { db, finishRequest, groq, isMember, loadCurrentPlan, loadHousehold, must, serve, startRequest } from '../_shared/server.ts';

const store: Store = {
  async householdOfMeal(id) {
    const [meal] = must(await db.from('plan_meals').select('household_id, plans!inner(status)').eq('id', id).eq('plans.status', 'current'));
    return meal?.household_id ?? null;
  },
  isMember,
  start: (household_id, kind) => startRequest(kind)(household_id),
  async load(household_id, request): Promise<Job> {
    const loaded = await loadHousehold(household_id);
    if (!('swap_meal_id' in request)) {
      const { budget_centavos, days, meals } = request;
      const slots = Array.from({ length: days }, (_, i) => meals.map((meal) => ({ day: i + 1, meal }))).flat();
      return { ...loaded, budget_centavos, days, slots, kept: [], replaced: null };
    }
    const [plan, dish] = await Promise.all([
      loadCurrentPlan(household_id),
      'dish_id' in request
        ? db.from('dishes').select('id, name, steps, cut_note, equipment, dish_ingredients(ingredient_id, qty, cut_qty, scaled_qty)').eq('id', request.dish_id).maybeSingle()
        : null,
    ]);
    if (dish?.error) must(dish);
    const old = plan?.plan_meals.find((m) => m.id === request.swap_meal_id);
    if (!plan || !old) throw new PlanError('not_found');
    return {
      ...loaded, budget_centavos: plan.budget_centavos, days: plan.days,
      slots: [{ day: old.day, meal: old.meal }], kept: plan.plan_meals.filter((m) => m !== old), replaced: old.dish, dish: dish?.data,
    };
  },
  async save(request, plan, { budget_centavos, days, setup }, body) {
    return must(await db.rpc('save_plan', {
      request,
      // The allergies that this plan was checked for. The database refuses it when there is a new one.
      new_plan: { ...plan, budget_centavos, days, servings: setup.people, allergies: setup.allergies },
      swap_meal: 'swap_meal_id' in body ? body.swap_meal_id : null,
    }));
  },
  finish: finishRequest,
};

const noGroq: Ask = () => { throw new PlanError('server_error', 'a gym meal does not use Groq'); };

serve(async (body, userId) => {
  const ask = isRecord(body) && 'dish_id' in body ? noGroq : groq();
  return { plan_id: await generatePlan(body, userId, store, ask) };
});
