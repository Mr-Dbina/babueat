// API-3: saves a price the household paid, and returns the plan's new total. The rules are in ../_shared/price.ts.
import { savePrice, type PriceStore } from '../_shared/price.ts';
import { db, finishRequest, isMember, loadCurrentPlan, loadHousehold, must, serve, startRequest } from '../_shared/server.ts';

const store: PriceStore = {
  isMember,
  start: startRequest('price'),
  async load(household_id) {
    const [loaded, plan] = await Promise.all([loadHousehold(household_id), loadCurrentPlan(household_id)]);
    return { ...loaded, meals: plan && plan.plan_meals };
  },
  async save(request, new_price, new_costs) {
    // save_price returns nothing, so only its error counts.
    const { error } = await db.rpc('save_price', { request, new_price, new_costs });
    must({ data: true, error });
  },
  finish: finishRequest,
};

serve(async (body, userId) => ({ total_centavos: await savePrice(body, userId, store) }));
