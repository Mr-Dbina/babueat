// Makes a plan or swaps one meal (API-1). Groq only chooses dishes: every ID, allergen and price is checked here.
// The database and the network are passed in, so Node can test every rule.
import {
  allergyName, hasPrice, mealProblems, OWN_PRICE, planCost, safeIngredients,
  type Amount, type HouseholdPrice, type Ingredient, type Meal, type OfficialPrice, type PricedIngredient, type Region, type SafeIngredient,
} from './budget.ts';
import { dishMeal, dishProblems, missingEquipment, textProblems, type Dish } from './dish.ts';
import type { Targets } from './macros.ts';
import { fitPortions, hasTargets, MEAL_SHARES, shareOf } from './match.ts';

const MEAL_NAMES = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
type MealName = (typeof MEAL_NAMES)[number];
type Slot = { day: number; meal: MealName };
/** `dishes` holds the steps of a gym meal. A meal from Groq has no `dish_id`. */
export type PlanMeal = Slot & Meal & { dish_id?: string | null; is_cut?: boolean; dishes?: { steps: string[] } | null };

// The app turns each code into a message in src/utils/messages.ts.
const STATUS = {
  invalid_input: 400, not_signed_in: 401, not_found: 404, already_running: 409, setup_changed: 409, meal_changed: 409, dish_blocked: 409, dish_equipment: 409,
  no_ingredients: 422, daily_limit: 429, recipe_limit: 429, server_error: 500, bad_reply: 502, groq_busy: 503,
};
export type PlanErrorCode = keyof typeof STATUS;
export const isPlanErrorCode = (text: string): text is PlanErrorCode => Object.hasOwn(STATUS, text);

export class PlanError extends Error {
  code: PlanErrorCode;
  status: number;
  constructor(code: PlanErrorCode, detail = '') {
    super(`${code} ${detail}`.trim());
    this.code = code;
    this.status = STATUS[code];
  }
}

type NewPlan = { household_id: string; budget_centavos: number; days: number; meals: MealName[] };
type DishSwap = { swap_meal_id: string; dish_id: string; is_cut: boolean };
export type PlanRequest = NewPlan | { swap_meal_id: string } | DishSwap;

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
// The most that the budget box accepts. It also fits a Postgres integer.
const MAX_BUDGET = 999_999_999;

export function readRequest(body: unknown): PlanRequest {
  if (isRecord(body)) {
    const { swap_meal_id, household_id, budget_centavos, days, meals } = body;
    if (isUuid(swap_meal_id) && body.dish_id === undefined) return { swap_meal_id };
    if (isUuid(swap_meal_id) && typeof body.dish_id === 'string' && /^[a-z0-9-]{1,60}$/.test(body.dish_id) && typeof body.is_cut === 'boolean') {
      return { swap_meal_id, dish_id: body.dish_id, is_cut: body.is_cut };
    }
    if (
      swap_meal_id === undefined && isUuid(household_id) &&
      Number.isInteger(budget_centavos) && Number(budget_centavos) > 0 && Number(budget_centavos) <= MAX_BUDGET &&
      Number.isInteger(days) && Number(days) >= 1 && Number(days) <= 7 &&
      Array.isArray(meals) && meals.length > 0 && new Set(meals).size === meals.length && meals.every((m) => MEAL_NAMES.includes(m))
    ) {
      return { household_id, budget_centavos: Number(budget_centavos), days: Number(days), meals };
    }
  }
  throw new PlanError('invalid_input');
}

/** Everything one request to Groq depends on. */
export type Job = {
  setup: {
    region: Region; people: number; appliances: string[]; diet: string | null; allergies: string[]; dislikes: string[]; body_kg?: number | null;
  } & Partial<Targets>;
  ingredients: (Ingredient & { unit: string })[];
  official: OfficialPrice[];
  household: HouseholdPrice[];
  pantry: Amount[];
  budget_centavos: number;
  days: number;
  /** The meals to choose. */
  slots: Slot[];
  /** For a swap: the meals that stay, and the dish that goes. */
  kept: PlanMeal[];
  replaced: string | null;
  /** The gym meal that the user picked. Null when it does not exist. */
  dish?: Dish | null;
};

export type Plan = {
  /** The chosen meals only, without `kept`. */
  meals: PlanMeal[];
  groceries: { ingredient_id: string; buy_qty: number; cost_centavos: number; price_label: string; price_date: string }[];
  total_centavos: number;
};

// For the prompt only. Money is added up in centavos.
const pesos = (centavos: number) => `₱${(centavos / 100).toFixed(2)}`;
const MAX_QTY = 100_000;

/** The grocery rows to save, with where each price came from. */
export const groceryList = (items: ReturnType<typeof planCost>['items'], foods: SafeIngredient[]): Plan['groceries'] => items.map((item) => {
  const { label, date } = foods.find((i) => i.id === item.ingredient_id)!.price!;
  return { ...item, price_label: label, price_date: date };
});

// 'oven' was saved for an oven toaster before the app offered an oven.
const APPLIANCE_NAMES: Record<string, string> = { oven: 'oven toaster', 'baking-oven': 'oven' };
/** Saved equipment, for the question to Groq. */
export const applianceNames = (ids: string[]) => ids.map((id) => APPLIANCE_NAMES[id] ?? id.replaceAll('-', ' ')).join(', ');

const slotKey = ({ day, meal }: Slot) => `day${day}_${meal}`;

// Used in most dishes, so Groq always gets them.
const STAPLES = ['rice-regular', 'egg-medium', 'garlic', 'onion-red', 'tomato', 'oil-palm', 'salt', 'soy-sauce', 'vinegar', 'patis'];
// About 20 tokens each. With more, a plan for 7 days is over Groq's limit for one minute.
const MAX_FOODS = 80;
// The targets add 6 tokens to each food, so a long plan shows fewer of them.
const MAX_FOODS_LONG = 50;
const LONG = 14;
// Cheap foods with much protein or energy, for someone with targets.
const FILLING = ['chicken-breast', 'tuna-tambakol', 'tilapia', 'mungbean', 'kamote', 'banana-saba'];

const targetsOf = ({ target_kcal = null, target_protein_g = null, target_carbs_g = null, target_fat_g = null }: Partial<Targets>): Targets =>
  ({ target_kcal, target_protein_g, target_carbs_g, target_fat_g });

/** The foods to show Groq: what is at home or has an own price, then staples, then others that change every time. */
export function foodsToOffer(allowed: PricedIngredient[], pantry: Amount[], random = Math.random, most = MAX_FOODS, staples = STAPLES): PricedIngredient[] {
  if (allowed.length <= most) return allowed;
  const rank = ({ id, price }: PricedIngredient) => {
    if (pantry.some((p) => p.ingredient_id === id)) return 0;
    if (staples.includes(id)) return 1;
    return price.label.startsWith(OWN_PRICE) ? 2 : 3 + random();
  };
  return allowed.map((food) => ({ food, place: rank(food) })).sort((a, b) => a.place - b.place).slice(0, most).map(({ food }) => food);
}

function groqRequest(job: Job, allowed: PricedIngredient[], left_centavos: number, feedback: string) {
  const { people, appliances, diet, allergies } = job.setup;
  const units = new Map(job.ingredients.map((i) => [i.id, i.unit]));
  // Groq plans what is eaten, so it reads what a price and a step give without bone, shell and peel.
  const eaten = (qty: number, { edible_pct }: Ingredient) => Math.max(1, Math.round((qty * (edible_pct ?? 100)) / 100));
  const targets = targetsOf(job.setup);
  const matching = hasTargets(targets);
  const aims = [...new Set(job.slots.map((s) => s.meal))].map((meal) => {
    const { target_kcal, target_protein_g } = shareOf(targets, MEAL_SHARES[meal]);
    return [meal, target_kcal !== null && `${target_kcal} kcal`, target_protein_g !== null && `${target_protein_g} g protein`].filter(Boolean).join(' ');
  });
  const home = job.pantry.filter((p) => allowed.some((i) => i.id === p.ingredient_id));
  const text = [
    `Choose affordable home-style Filipino meals for ${people} ${people === 1 ? 'person' : 'people'}.`,
    `Meals to choose: ${job.slots.map(slotKey).join(', ')}.`,
    job.replaced !== null && `This replaces ${JSON.stringify(job.replaced)}. Choose a different dish.`,
    job.kept.length > 0 && `Already in the plan, do not repeat: ${JSON.stringify([...new Set(job.kept.map((m) => m.dish))])}.`,
    `The food for all of these meals together must cost at most ${pesos(left_centavos)}.`,
    'Amounts are totals for everyone, uncooked, without bone, shell or peel, as whole numbers in the unit shown. A usual amount for one person in one meal is 80 g rice and 100 g meat, fish or vegetables.',
    (targets.target_kcal !== null || targets.target_protein_g !== null) &&
      `Aim for one person: ${aims.join(', ')}. Give each meal a food with energy and a food with protein.`,
    'Food is bought in the steps shown, so a whole pack is paid for even if a little is used. Use packs in several meals.',
    'Use at most 5 ingredients in a meal. Only the IDs in the list exist: leave out anything else, also water and a seasoning such as pepper.',
    'Give each meal a short, real dish name that fits its ingredients.',
    `Cooking equipment: ${applianceNames(appliances)}.`,
    allergies.length > 0 && `Allergies: ${allergies.map(allergyName).join(', ')}. Never use these, and never write them in a dish name, not even as "no ${allergyName(allergies[0])}".`,
    diet && `Diet wish, for choosing food only: ${JSON.stringify(diet)}.`,
    home.length > 0 && `Already at home and free: ${home.map((p) => `${p.ingredient_id} ${eaten(p.qty, allowed.find((i) => i.id === p.ingredient_id)!)} ${units.get(p.ingredient_id)}`).join(', ')}.`,
    `Ingredients, as ID | price | sold in steps of${matching ? ' | kcal/g protein in 100 g, 100 ml or 1 pc' : ''}:`,
    ...allowed.map((i) => `${i.id} | ${pesos(i.price.price_centavos)} for ${eaten(i.price.price_qty, i)} ${units.get(i.id)} | ${eaten(i.price.buy_step, i)}${matching && i.kcal != null ? ` | ${Math.round(i.kcal)}/${Math.round(i.protein_g ?? 0)}` : ''}`),
    feedback,
  ].filter(Boolean).join('\n');

  const object = (properties: Record<string, unknown>) =>
    ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
  const list = (items: unknown) => ({ type: 'array', items });
  return {
    model: 'openai/gpt-oss-120b',
    messages: [{ role: 'user', content: text }],
    reasoning_effort: 'low',
    include_reasoning: false,
    // About 150 for a meal, and room for reasoning. A real answer for 21 meals has used 4,140.
    max_completion_tokens: 2000 + 150 * job.slots.length,
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'meals',
        strict: true,
        // One required field for each meal. In a list, Groq sometimes stopped before the last one.
        // The food IDs are only in the question: here Groq counts them once for each meal, which is over its limit for 7 days.
        schema: {
          ...object(Object.fromEntries(job.slots.map((s) => [slotKey(s), { $ref: '#/$defs/meal' }]))),
          $defs: {
            meal: object({
              dish: { type: 'string' },
              ingredients: list(object({ ingredient_id: { type: 'string' }, qty: { type: 'integer' } })),
            }),
          },
        },
      },
    },
  };
}
export type Ask = (request: ReturnType<typeof groqRequest>) => Promise<string>;

/**
 * Takes "Garlic-Free" and "(No Egg)" out of a dish name. Groq adds them even when told not to, and asking again can go over its limit.
 * What is left still goes through the allergy check, and so do the ingredients.
 */
const cleanName = (name: string) => name
  .replace(/\((?:no|without) \p{L}+\)|\(?\p{L}+[-\u2010\u2011 ]free\b(?![-\u2010\u2011 ](?:range|from))\)?/giu, ' ').replace(/\s+/g, ' ').trim();

/**
 * Groq lists water although it is not on the list. It is free and has no macros, so it is no reason to ask again.
 * The whole name must match: coconut water and water spinach are food, and are checked like any other.
 */
const PLAIN_WATER = /^\s*(((tap|drinking)[\s_-]+)?water|ice([\s_-]+cubes?)?)\s*$/i;

/** Reads Groq's answer without trusting its shape. `meals` are safe to save. `refused` must be chosen again. */
function readReply(text: string, job: Job, allowed: PricedIngredient[]) {
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    // Handled below, like any other answer without the meals.
  }
  const meals: PlanMeal[] = [];
  const refused: Slot[] = [];
  const problems: string[] = [];
  for (const slot of job.slots) {
    const found = isRecord(answer) ? answer[slotKey(slot)] : undefined;
    const readable = isRecord(found) && typeof found.dish === 'string' && Array.isArray(found.ingredients) &&
      found.ingredients.every((i) => isRecord(i) && typeof i.ingredient_id === 'string' && typeof i.qty === 'number');
    if (!readable) {
      refused.push(slot);
      problems.push(`${slotKey(slot)} is missing or not readable`);
      continue;
    }
    const { dish: name, ingredients: listed } = found as Meal;
    const ingredients = listed.filter((i) => !PLAIN_WATER.test(i.ingredient_id));
    const dish = cleanName(name);
    const meal = { ...slot, dish, ingredients: ingredients.map(({ ingredient_id, qty }) => ({ ingredient_id, qty })) };
    const wrong = mealProblems([meal], allowed, job.setup.allergies);
    if (!dish || dish.length > 200) wrong.push('a dish name was empty or too long');
    if (dish.toLowerCase() === job.replaced?.trim().toLowerCase()) wrong.push(`${dish} is the dish to replace`);
    if (ingredients.some((i) => i.qty > MAX_QTY)) wrong.push(`${dish}: an amount is too large`);
    if (wrong.length) refused.push(slot);
    else meals.push(meal);
    problems.push(...wrong);
  }
  return { meals, refused, problems };
}

/** Every food that the meals which stay may use. Throws when one of them no longer fits the setup. */
export function foodsOfKept(meals: PlanMeal[], { ingredients, setup, official, household }: Pick<Job, 'ingredients' | 'setup' | 'official' | 'household'>) {
  // A meal that stays may use food that was disliked later. It may not use food that became an allergy.
  const foods = safeIngredients(ingredients, { ...setup, dislikes: [] }, official, household);
  const priced = foods.filter(hasPrice);
  const wrong = meals.some((m) => mealProblems([m], m.dish_id ? foods : priced, setup.allergies).length > 0 ||
    textProblems(m.dishes?.steps ?? [], ingredients, { allergies: setup.allergies, dislikes: [] }).length > 0);
  if (wrong) throw new PlanError('setup_changed');
  return foods;
}

/** Puts a gym meal in the plan and adds the plan up again. Groq is not used. */
export function chooseDish(job: Job, is_cut: boolean): Plan {
  const { dish, setup, slots, kept, pantry, budget_centavos } = job;
  if (!dish || (is_cut && !dish.cut_note)) throw new PlanError('invalid_input');
  if (dishProblems(dish, is_cut, job.ingredients, setup).length) throw new PlanError('dish_blocked');
  if (missingEquipment(dish, setup.appliances).length) throw new PlanError('dish_equipment');
  const foods = foodsOfKept(kept, job);
  const meal = { ...slots[0], dish: dish.name, ingredients: dishMeal(dish, is_cut, setup.body_kg, setup.people), dish_id: dish.id, is_cut };
  const { items, total_centavos } = planCost([...kept, meal], foods, pantry, budget_centavos);
  return { meals: [meal], total_centavos, groceries: groceryList(items, foods) };
}

/** Asks Groq at most twice. A safe plan that costs too much is returned rather than nothing (US-5). */
export async function choosePlan(job: Job, ask: Ask): Promise<Plan> {
  const { ingredients, setup, official, household, pantry, kept, budget_centavos } = job;
  const allowed = safeIngredients(ingredients, setup, official, household).filter(hasPrice);
  if (!allowed.length) throw new PlanError('no_ingredients');
  const foods = foodsOfKept(kept, job);
  const targets = targetsOf(setup);
  const matching = hasTargets(targets);
  const offered = foodsToOffer(
    allowed, pantry, Math.random, matching && job.slots.length > LONG ? MAX_FOODS_LONG : MAX_FOODS, matching ? [...STAPLES, ...FILLING] : STAPLES,
  );
  const cost = (meals: PlanMeal[]) => planCost(meals, foods, pantry, budget_centavos);

  let first: Plan | undefined;
  let feedback = '';
  // Good meals of a partly refused answer. Asking for a whole week twice is over Groq's limit for one minute.
  let good: PlanMeal[] = [];
  let slots = job.slots;
  for (let attempt = 0; attempt < 2; attempt++) {
    const now = { ...job, slots, kept: [...kept, ...good] };
    const left = Math.max(0, budget_centavos - cost(now.kept).total_centavos);
    let text: string;
    try {
      text = await ask(groqRequest(now, offered, left, feedback));
    } catch (e) {
      if (first) return first;
      throw e;
    }
    const answer = readReply(text, now, allowed);
    good = [...good, ...answer.meals];
    if (answer.refused.length) {
      slots = answer.refused;
      feedback = `Your last answer was refused: ${answer.problems.slice(0, 5).join('; ').slice(0, 500)}.`;
      console.error(feedback);
      continue;
    }
    // Groq's amounts are only a start. The code decides the portions, and then checks and adds up everything again.
    const meals = fitPortions(good, kept, { foods, pantry, budget_centavos, targets, people: setup.people });
    const wrong = mealProblems(meals, allowed, setup.allergies);
    if (wrong.length) throw new PlanError('server_error', wrong.join('; '));
    const { items, total_centavos, over_by_centavos } = cost([...kept, ...meals]);
    const plan = { meals, total_centavos, groceries: groceryList(items, foods) };
    if (!over_by_centavos) return plan;
    first ??= plan;
    good = [];
    slots = job.slots;
    feedback = `Your last answer was ${pesos(over_by_centavos)} over the budget. Choose cheaper food, fewer different packs or smaller amounts.`;
  }
  if (first) return first;
  throw new PlanError('bad_reply', feedback);
}

// Longer than this and the phone would stop waiting before an answer.
const MAX_LIMIT_WAIT = 14;

/** One signal for both tries, so the whole request ends before the phone stops waiting. */
export const askGroq = (key: string, signal: AbortSignal, send: typeof fetch = fetch) => async (request: object): Promise<string> => {
  const post = () => send('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  });
  let response: Response;
  let text: string;
  try {
    response = await post();
    // Over the limit for one minute, Groq says how many seconds to wait.
    const wait = Number(response.headers.get('retry-after') ?? NaN);
    if (response.status === 429 && wait <= MAX_LIMIT_WAIT) {
      await response.body?.cancel();
      await new Promise((resolve) => setTimeout(resolve, wait * 1000));
      response = await post();
    }
    text = await response.text();
  } catch (e) {
    throw new PlanError('groq_busy', String(e));
  }
  const { status } = response;
  // 413 is a question larger than the token limit of one minute.
  if (status === 429 || status === 413 || status >= 500) throw new PlanError('groq_busy', `${status} ${text.slice(0, 300)}`);
  // 400 is an answer that did not fit the schema, so it counts as a bad answer and is asked again.
  if (status === 400) {
    console.error('Groq 400', text.slice(0, 300));
    return '';
  }
  if (!response.ok) throw new PlanError('server_error', `Groq ${status} ${text.slice(0, 300)}`);
  try {
    const { choices, usage } = JSON.parse(text);
    console.log('Groq tokens', usage?.prompt_tokens, usage?.completion_tokens);
    return String(choices[0].message.content);
  } catch {
    return '';
  }
};

export type Store = {
  householdOfMeal: (mealId: string) => Promise<string | null>;
  isMember: (householdId: string, userId: string) => Promise<boolean>;
  /** Takes one of today's requests, except for a gym meal. Refuses while another one runs. */
  start: (householdId: string, kind: 'plan' | 'dish') => Promise<string>;
  load: (householdId: string, request: PlanRequest) => Promise<Job>;
  /** Saves everything or nothing, and returns the plan's ID. */
  save: (requestId: string, plan: Plan, job: Job, request: PlanRequest) => Promise<string>;
  finish: (requestId: string) => Promise<void>;
};

export async function generatePlan(body: unknown, userId: string, store: Store, ask: Ask): Promise<string> {
  const request = readRequest(body);
  const householdId = 'swap_meal_id' in request ? await store.householdOfMeal(request.swap_meal_id) : request.household_id;
  if (!householdId || !(await store.isMember(householdId, userId))) throw new PlanError('not_found');
  const requestId = await store.start(householdId, 'dish_id' in request ? 'dish' : 'plan');
  try {
    const job = await store.load(householdId, request);
    const plan = 'dish_id' in request ? chooseDish(job, request.is_cut) : await choosePlan(job, ask);
    return await store.save(requestId, plan, job, request);
  } catch (e) {
    await store.finish(requestId);
    throw e;
  }
}
