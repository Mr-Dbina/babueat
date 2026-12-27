// API-1: makes a plan or swaps one meal, and returns the plan's ID. The rules are in ../_shared/plan.ts.
import { generatePlan, PlanError, type Job, type Store } from '../_shared/plan.ts';
import { db, finishRequest, groq, isMember, loadCurrentPlan, loadHousehold, must, serve, startRequest } from '../_shared/server.ts';

const store: Store = {
  async householdOfMeal(id) {
    const [meal] = must(await db.from('plan_meals').select('household_id, plans!inner(status)').eq('id', id).eq('plans.status', 'current'));
    return meal?.household_id ?? null;
  },
  isMember,
  start: startRequest('plan'),
  async load(household_id, request): Promise<Job> {
    const loaded = await loadHousehold(household_id);
    if (!('swap_meal_id' in request)) {
      const { budget_centavos, days, meals } = request;
      const slots = Array.from({ length: days }, (_, i) => meals.map((meal) => ({ day: i + 1, meal }))).flat();
      return { ...loaded, budget_centavos, days, slots, kept: [], replaced: null };
    }
    const plan = await loadCurrentPlan(household_id);
    const old = plan?.plan_meals.find((m) => m.id === request.swap_meal_id);
    if (!plan || !old) throw new PlanError('not_found');
    return {
      ...loaded, budget_centavos: plan.budget_centavos, days: plan.days,
      slots: [{ day: old.day, meal: old.meal }], kept: plan.plan_meals.filter((m) => m !== old), replaced: old.dish,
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

serve(async (body, userId) => {
  const ask = groq();
  return { plan_id: await generatePlan(body, userId, store, ask) };
});
