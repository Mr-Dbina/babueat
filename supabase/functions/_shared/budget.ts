// Decides which ingredients are safe and priced, and what a plan really costs.
// Rules COST-1 to COST-5 in docs/BLUEPRINT.md. Money is whole centavos.
export type Region = 'NCR' | 'BICOL';
export type Ingredient = {
  id: string;
  price_qty: number | null;
  buy_step: number | null;
  allergens: string[];
};
export type OfficialPrice = {
  ingredient_id: string;
  area: Region | 'PH';
  price_centavos: number;
  report_date: string;
};
export type HouseholdPrice = {
  ingredient_id: string;
  region: Region;
  price_centavos: number;
  price_qty: number;
  paid_on: string;
};
export type ChosenPrice = {
  price_centavos: number;
  price_qty: number;
  buy_step: number;
  label: string;
  date: string;
};
export type PricedIngredient = Ingredient & { price: ChosenPrice };
export type Amount = { ingredient_id: string; qty: number };
export type Meal = { dish: string; ingredients: Amount[] };


// Words that reveal an allergen in a dish title or recipe step, in English and Filipino.
// Deliberately broad: a false alarm costs a retry, a miss could hurt someone.
// shortcut: a fixed word list misses unusual names, extend it when one turns up.
const ALLERGEN_WORDS: Record<string, string> = {
  peanut: 'peanut|mani|kare-kare',
  milk: 'milk|gatas|cheese|keso|butter|mantikilya|cream|yogurt|evaporada|condensada',
  egg: 'egg|itlog|mayonnaise|mayo',
  fish: 'fish|isda|patis|bagoong|tuyo|dilis|anchovy|anchovies|tinapa|daing|bangus|tilapia|galunggong|tamban|tambakol|tulingan|tuna|salmon|sardine|sardinas|cream dory',
  shellfish: 'shellfish|shrimp|hipon|suahe|prawn|alamang|bagoong|crab|alimango|alimasag|squid|pusit|mussel|tahong|clam|halaan|oyster|talaba',
  soy: 'soy|soya|soybean|toyo|tofu|tokwa|taho|tausi|miso|oyster sauce',
  wheat: 'wheat|flour|harina|bread|breadcrumb|tinapay|pandesal|pasta|spaghetti|macaroni|canton|miswa|misua|lumpia wrapper|soy sauce|toyo|oyster sauce',
  sesame: 'sesame|linga',
};
export const ALLERGENS = Object.keys(ALLERGEN_WORDS);

const AREA_LABEL = { NCR: 'Metro Manila price', BICOL: 'Bicol price', PH: 'Suggested price' };

function assertKnownAllergies(allergies: string[]) {
  const unknown = allergies.filter((a) => !ALLERGENS.includes(a));
  if (unknown.length) throw new Error(`Unknown allergy: ${unknown.join(', ')}`);
}

/** Own price for the region, then the region's report, then nationwide, then Metro Manila. */
export function choosePrice(
  ingredient: Ingredient, region: Region, official: OfficialPrice[], household: HouseholdPrice[],
): ChosenPrice | null {
  const { id, price_qty, buy_step } = ingredient;
  const own = household
    .filter((p) => p.ingredient_id === id && p.region === region)
    .sort((a, b) => b.paid_on.localeCompare(a.paid_on))[0];
  if (own) {
    // Loose food and single pieces keep their step. A pack is bought in the size the user paid for.
    const loose = buy_step !== null && price_qty !== null && (buy_step === 1 || buy_step < price_qty);
    return {
      price_centavos: own.price_centavos,
      price_qty: own.price_qty,
      buy_step: loose ? buy_step : own.price_qty,
      label: 'Your price',
      date: own.paid_on,
    };
  }
  if (price_qty === null || buy_step === null) return null;
  for (const area of [region, 'PH', 'NCR'] as const) {
    const found = official
      .filter((p) => p.ingredient_id === id && p.area === area)
      .sort((a, b) => b.report_date.localeCompare(a.report_date))[0];
    if (found) {
      return { price_centavos: found.price_centavos, price_qty, buy_step, label: AREA_LABEL[area], date: found.report_date };
    }
  }
  return null;
}

/** The only ingredients Groq may use: priced, safe and not disliked. */
export function allowedIngredients(
  ingredients: Ingredient[],
  setup: { region: Region; allergies: string[]; dislikes: string[] },
  official: OfficialPrice[],
  household: HouseholdPrice[],
): PricedIngredient[] {
  assertKnownAllergies(setup.allergies);
  return ingredients.flatMap((ingredient) => {
    if (setup.dislikes.includes(ingredient.id)) return [];
    if (ingredient.allergens.some((a) => setup.allergies.includes(a))) return [];
    const price = choosePrice(ingredient, setup.region, official, household);
    return price ? [{ ...ingredient, price }] : [];
  });
}

export function allergensInText(text: string, allergies: string[]): string[] {
  assertKnownAllergies(allergies);
  return allergies.filter((allergy) => {
    const checked = allergy === 'milk' ? text.replace(/coconut milk|peanut butter|cream dory/gi, '') : text;
    return new RegExp(`\\b(${ALLERGEN_WORDS[allergy]})(s|es)?\\b`, 'i').test(checked);
  });
}

/** Checks Groq's reply. An empty list means the meals are safe to cost and save. */
export function mealProblems(meals: Meal[], allowed: PricedIngredient[], allergies: string[]): string[] {
  const byId = new Map(allowed.map((i) => [i.id, i]));
  return meals.flatMap(({ dish, ingredients }) => {
    const problems = allergensInText(dish, allergies).map((a) => `${dish}: the name mentions ${a}`);
    if (!ingredients.length) problems.push(`${dish}: no ingredients`);
    for (const { ingredient_id, qty } of ingredients) {
      const ingredient = byId.get(ingredient_id);
      if (!ingredient) problems.push(`${dish}: ${ingredient_id} is not allowed`);
      else if (ingredient.allergens.some((a) => allergies.includes(a))) problems.push(`${dish}: ${ingredient_id} contains an allergen`);
      if (!Number.isSafeInteger(qty) || qty <= 0) problems.push(`${dish}: bad amount of ${ingredient_id}`);
    }
    return problems;
  });
}

/** What must be bought and paid for the whole plan. Run mealProblems first. */
export function planCost(meals: Meal[], allowed: PricedIngredient[], pantry: Amount[], budget_centavos: number) {
  const byId = new Map(allowed.map((i) => [i.id, i]));
  const needed = new Map<string, number>();
  for (const { ingredient_id, qty } of meals.flatMap((m) => m.ingredients)) {
    needed.set(ingredient_id, (needed.get(ingredient_id) ?? 0) + qty);
  }
  const items = [];
  for (const [ingredient_id, qty] of needed) {
    const price = byId.get(ingredient_id)?.price;
    if (!price) throw new Error(`No price for ${ingredient_id}`);
    const at_home = pantry.filter((p) => p.ingredient_id === ingredient_id).reduce((sum, p) => sum + p.qty, 0);
    if (qty <= at_home) continue;
    const buy_qty = Math.ceil((qty - at_home) / price.buy_step) * price.buy_step;
    items.push({ ingredient_id, buy_qty, cost_centavos: Math.ceil((buy_qty * price.price_centavos) / price.price_qty) });
  }
  const total_centavos = items.reduce((sum, i) => sum + i.cost_centavos, 0);
  return { items, total_centavos, over_by_centavos: Math.max(0, total_centavos - budget_centavos) };
}
