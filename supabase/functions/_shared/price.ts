// Saves a price the household paid and adds up the current plan again (API-3). Groq is not used.
// The database is passed in, so Node can test every rule.
import { allowedIngredients, mealProblems, planCost, type HouseholdPrice } from './budget.ts';
import { groceryList, isRecord, isUuid, PlanError, type Job, type Plan, type PlanMeal } from './plan.ts';

type NewPrice = { household_id: string; ingredient_id: string; price_centavos: number; price_qty: number };
type Costs = Pick<Plan, 'total_centavos' | 'groceries'>;

// The most that the price box and the amount box accept.
const MAX_PRICE = 999_999_999;
const MAX_QTY = 999_999;
// The most that a Postgres integer holds.
const MAX_TOTAL = 2_147_483_647;

const isAmount = (value: unknown, max: number): value is number => Number.isInteger(value) && Number(value) > 0 && Number(value) <= max;

export function readPrice(body: unknown): NewPrice {
  if (isRecord(body)) {
    const { household_id, ingredient_id, price_centavos, price_qty } = body;
    if (isUuid(household_id) && typeof ingredient_id === 'string' && isAmount(price_centavos, MAX_PRICE) && isAmount(price_qty, MAX_QTY)) {
      return { household_id, ingredient_id, price_centavos, price_qty };
    }
  }
  throw new PlanError('invalid_input');
}

/** The date in the Philippines, which is 8 hours ahead of UTC all year. */
export const manilaDay = (now: Date) => new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);

export type PriceStore = {
  isMember: (householdId: string, userId: string) => Promise<boolean>;
  /** Refuses while a plan, a swap or another price is being saved. */
  start: (householdId: string) => Promise<string>;
  /** `meals` is null when the household has no plan. */
  load: (householdId: string) => Promise<Pick<Job, 'setup' | 'ingredients' | 'official' | 'household' | 'pantry'> & { meals: PlanMeal[] | null }>;
  /** Saves everything or nothing. */
  save: (requestId: string, price: HouseholdPrice, costs: Costs | null) => Promise<void>;
  finish: (requestId: string) => Promise<void>;
};

/** Returns the plan's new total, or null without a plan. */
export async function savePrice(body: unknown, userId: string, store: PriceStore, now = new Date()): Promise<number | null> {
  const { household_id, ...paid } = readPrice(body);
  if (!(await store.isMember(household_id, userId))) throw new PlanError('not_found');
  const requestId = await store.start(household_id);
  try {
    const { setup, ingredients, official, household, pantry, meals } = await store.load(household_id);
    if (!ingredients.some((i) => i.id === paid.ingredient_id)) throw new PlanError('invalid_input');
    const price = { ...paid, region: setup.region, paid_on: manilaDay(now) };
    let costs: Costs | null = null;
    if (meals) {
      const older = household.filter((p) => p.ingredient_id !== price.ingredient_id || p.region !== price.region);
      // The meals stay as they are, so a new allergy or dislike must not stop a price from being saved.
      const priced = allowedIngredients(ingredients, { ...setup, allergies: [], dislikes: [] }, official, [price, ...older]);
      // After a move to another region, a food in the plan may have no price there.
      if (mealProblems(meals, priced, []).length) throw new PlanError('setup_changed');
      const { items, total_centavos } = planCost(meals, priced, pantry, 0);
      if (total_centavos > MAX_TOTAL) throw new PlanError('invalid_input', 'the total is too large');
      costs = { total_centavos, groceries: groceryList(items, priced) };
    }
    await store.save(requestId, price, costs);
    return costs && costs.total_centavos;
  } catch (e) {
    await store.finish(requestId);
    throw e;
  }
}
