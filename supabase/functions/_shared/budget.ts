// Decides which ingredients are safe and priced, and what a plan really costs.
// Rules COST-1 to COST-5 in docs/BLUEPRINT.md. Money is whole centavos.
import type { MacroFood } from './macros.ts';

/** The regions of the Philippines. The same list as private.known_region in the database. */
export const REGION_NAMES = {
  NCR: 'Metro Manila', CAR: 'Cordillera', ILOCOS: 'Ilocos', CAGAYAN_VALLEY: 'Cagayan Valley', CENTRAL_LUZON: 'Central Luzon',
  CALABARZON: 'Calabarzon', MIMAROPA: 'Mimaropa', BICOL: 'Bicol', WESTERN_VISAYAS: 'Western Visayas', NEGROS_ISLAND: 'Negros Island',
  CENTRAL_VISAYAS: 'Central Visayas', EASTERN_VISAYAS: 'Eastern Visayas', ZAMBOANGA: 'Zamboanga Peninsula',
  NORTHERN_MINDANAO: 'Northern Mindanao', DAVAO: 'Davao', SOCCSKSARGEN: 'Soccsksargen', CARAGA: 'Caraga', BANGSAMORO: 'Bangsamoro',
};
/** 'PH' is a nationwide price, or a phone whose location is not known. */
export type Region = keyof typeof REGION_NAMES | 'PH';
export type Ingredient = {
  id: string;
  name: string;
  price_qty: number | null;
  buy_step: number | null;
  allergens: string[];
  /** How much of 100 g as bought is left without bone, shell or peel. Null when it is not known. */
  edible_pct?: number | null;
  food_group?: string;
} & Omit<MacroFood, 'id'>;
export type OfficialPrice = {
  ingredient_id: string;
  area: Region;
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
/** Only a gym meal may use a food without a price. */
export type SafeIngredient = Ingredient & { price: ChosenPrice | null };
export type Amount = { ingredient_id: string; qty: number };
export type Meal = { dish: string; ingredients: Amount[] };


// Words that reveal an allergen in a dish title or recipe step, in English and Filipino.
// Deliberately broad: a false alarm costs a retry, a miss could hurt someone.
// shortcut: a fixed word list misses unusual names, extend it when one turns up.
export const ALLERGEN_WORDS: Record<string, string> = {
  peanut: 'peanut|mani|kare-kare',
  milk: 'milk|gatas|cheese|keso|butter|mantikilya|cream|yogurt|evaporada|condensada',
  egg: 'egg|itlog|mayonnaise|mayo',
  fish: 'fish|isda|patis|bagoong|tuyo|dilis|anchovy|anchovies|tinapa|daing|bangus|tilapia|galunggong|tamban|tambakol|tulingan|tuna|salmon|sardine|sardinas|cream dory',
  shellfish: 'shellfish|shrimp|hipon|suahe|prawn|alamang|bagoong|crab|alimango|alimasag|squid|pusit|mussel|tahong|clam|halaan|oyster|talaba',
  soy: 'soy|soya|soybean|toyo|tofu|tokwa|taho|tausi|miso|oyster sauce',
  wheat: 'wheat|flour|harina|bread|breadcrumb|tinapay|pandesal|pasta|spaghetti|macaroni|canton|miswa|misua|lumpia wrapper|soy sauce|toyo|oyster sauce',
  sesame: 'sesame|linga',
  'tree-nuts': 'tree nut|nut|almond|cashew|kasuy|kasoy|walnut|pistachio|hazelnut|pecan|macadamia|brazil nut|pili|pine nut|chestnut|kastanyas|praline|marzipan|nougat|nutella|pesto',
  mustard: 'mustard|mustasa|dijon',
  celery: 'celery|celeriac|kintsay|kinchay',
  lupin: 'lupin|lupine|lupini',
  mollusks: 'mollusk|mollusc|shellfish|mussel|tahong|oyster|talaba|squid|pusit|calamari|clam|halaan|tulya|scallop|octopus|pugita|cuttlefish|abalone|snail|kuhol|oyster sauce',
  corn: 'corn|mais|maize|cornstarch|cornflour|cornmeal|cornflake|popcorn|polenta|tortilla|nacho|binatog|maja blanca|bihon',
  coconut: 'coconut|coco|niyog|gata|buko|macapuno|latik|ginataan|ginataang|guinataan|guinataang|bicol express|laing|biko|binignit',
  garlic: 'garlic|garlicky|bawang|aioli|sinangag',
  onion: 'onion|sibuyas|shallot|scallion|leek|chive|bistek',
  tomato: 'tomato|kamatis|ketchup|catsup|marinara|pomodoro|salsa|afritada|menudo|mechado|kaldereta|caldereta',
  potato: 'potato|patatas|french fries|hash brown',
  banana: 'banana|saging|saba|lakatan|latundan|plantain|turon|maruya',
  avocado: 'avocado|abokado|abukado|guacamole',
  kiwi: 'kiwi|kiwifruit',
  strawberry: 'strawberry|strawberries|presas',
  cocoa: 'cocoa|cacao|chocolate|choco|tsokolate|tablea|champorado|mocha|brownie|nutella',
  yeast: 'yeast|lebadura|bread|breadcrumb|tinapay|pandesal|monay|ensaymada|pizza|vinegar|suka|soy sauce|toyo|oyster sauce',
};
export const ALLERGENS = Object.keys(ALLERGEN_WORDS);

// Food whose name has an allergen's word but not the allergen.
const HARMLESS: Record<string, RegExp> = {
  milk: /coconut (milk|cream)|peanut butter|cream dory/g, wheat: /rice flour/g, potato: /sweet potato/g,
};

/** In front of an allergy that someone typed. */
export const CUSTOM = 'other:';
// The rule of private.known_allergies in the database, for Latin letters only. No `\p{L}`: the app uses this too.
const CUSTOM_ALLERGY = /^other:[a-z0-9\u00df-\u024f][a-z0-9\u00df-\u024f '-]{1,39}$/;
export const isKnownAllergy = (a: string) =>
  ALLERGENS.includes(a) || (CUSTOM_ALLERGY.test(a) && a === a.toLowerCase() && !a.endsWith(' '));
/** For the question to Groq. */
export const allergyName = (a: string) => a.replace(CUSTOM, '');

const areaLabel = (area: Region) => (area === 'PH' ? 'Suggested price' : `${REGION_NAMES[area]} price`);
export const OWN_PRICE = 'Your price';

function assertKnownAllergies(allergies: string[]) {
  const unknown = allergies.filter((a) => !isKnownAllergy(a));
  if (unknown.length) throw new Error(`Unknown allergy: ${unknown.join(', ')}`);
}

/** Own price for the region, then the region's report, then nationwide, then Metro Manila, then an own price from another region. */
export function choosePrice(
  ingredient: Ingredient, region: Region, official: OfficialPrice[], household: HouseholdPrice[],
): ChosenPrice | null {
  const { id, price_qty, buy_step } = ingredient;
  const paid = household.filter((p) => p.ingredient_id === id).sort((a, b) => b.paid_on.localeCompare(a.paid_on));
  const fromOwn = (own: HouseholdPrice, label: string): ChosenPrice => {
    // Loose food and single pieces keep their step. A pack is bought in the size the user paid for.
    const loose = buy_step !== null && price_qty !== null && (buy_step === 1 || buy_step < price_qty);
    return {
      price_centavos: own.price_centavos,
      price_qty: own.price_qty,
      buy_step: loose ? buy_step : own.price_qty,
      label,
      date: own.paid_on,
    };
  };
  const here = paid.find((p) => p.region === region);
  if (here) return fromOwn(here, OWN_PRICE);
  for (const area of price_qty === null || buy_step === null ? [] : [region, 'PH', 'NCR'] as const) {
    const found = official
      .filter((p) => p.ingredient_id === id && p.area === area)
      .sort((a, b) => b.report_date.localeCompare(a.report_date))[0];
    if (found) {
      return { price_centavos: found.price_centavos, price_qty: price_qty!, buy_step: buy_step!, label: areaLabel(area), date: found.report_date };
    }
  }
  // Without this, a food with only an own price would vanish after a trip.
  const [away] = paid;
  return away ? fromOwn(away, `${OWN_PRICE}, ${away.region === 'PH' ? 'no location' : REGION_NAMES[away.region]}`) : null;
}

type Choice = [
  ingredients: Ingredient[],
  setup: { region: Region; allergies: string[]; dislikes: string[] },
  official: OfficialPrice[],
  household: HouseholdPrice[],
];

/** Safe and not disliked, with a price when there is one. */
export function safeIngredients(...[ingredients, setup, official, household]: Choice): SafeIngredient[] {
  assertKnownAllergies(setup.allergies);
  return ingredients.flatMap((ingredient) => {
    if (setup.dislikes.includes(ingredient.id)) return [];
    if (hasAllergen(ingredient, setup.allergies)) return [];
    return [{ ...ingredient, price: choosePrice(ingredient, setup.region, official, household) }];
  });
}

export const hasPrice = (i: SafeIngredient): i is PricedIngredient => i.price !== null;
/** The only ingredients Groq may use: priced, safe and not disliked. */
export const allowedIngredients = (...choice: Choice): PricedIngredient[] => safeIngredients(...choice).filter(hasPrice);

// "Piña" and "pina" are the same word.
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’]/g, "'").toLowerCase();

/** A typed allergy as it may appear in a text: "mangoes" also finds "mango", and "cherry" also finds "cherries". */
function typedWords(allergy: string) {
  const name = fold(allergyName(allergy)).replace(/[ '-]+$/, '');
  const others = [name.replace(/ies$/, 'y'), name.replace(/es$/, ''), name.replace(/s$/, ''), name.replace(/y$/, 'ies')];
  return [name, ...others.filter((form) => form.length > 2)].join('|');
}

export function allergensInText(text: string, allergies: string[]): string[] {
  assertKnownAllergies(allergies);
  const folded = fold(text);
  return allergies.filter((allergy) => {
    const words = (ALLERGEN_WORDS[allergy] ?? typedWords(allergy)).replace(/[ -]+/g, '[\\s-]+');
    const checked = HARMLESS[allergy] ? folded.replace(HARMLESS[allergy], '') : folded;
    return new RegExp(`(?<![a-z0-9])(${words})(s|es)?(?![a-z0-9])`).test(checked);
  });
}

/** By its tags, and by its name, because no food is tagged with a typed allergy. */
export const hasAllergen = ({ id, name, allergens }: Pick<Ingredient, 'id' | 'name' | 'allergens'>, allergies: string[]) =>
  allergens.some((a) => allergies.includes(a)) || allergensInText(`${id.replaceAll('-', ' ')}, ${name}`, allergies).length > 0;

/** Checks Groq's reply. An empty list means the meals are safe to cost and save. */
export function mealProblems(meals: Meal[], allowed: Ingredient[], allergies: string[]): string[] {
  const byId = new Map(allowed.map((i) => [i.id, i]));
  return meals.flatMap(({ dish, ingredients }) => {
    const problems = allergensInText(dish, allergies).map((a) => `${dish}: the name mentions ${allergyName(a)}`);
    if (!ingredients.length) problems.push(`${dish}: no ingredients`);
    for (const { ingredient_id, qty } of ingredients) {
      const ingredient = byId.get(ingredient_id);
      if (!ingredient) problems.push(`${dish}: ${ingredient_id} is not allowed`);
      else if (hasAllergen(ingredient, allergies)) problems.push(`${dish}: ${ingredient_id} contains an allergen`);
      if (!Number.isSafeInteger(qty) || qty <= 0) problems.push(`${dish}: bad amount of ${ingredient_id}`);
    }
    return problems;
  });
}

/** The amount to buy for `qty` without bone, shell or peel. */
export const boughtQty = (qty: number, { edible_pct }: Pick<Ingredient, 'edible_pct'>) => Math.ceil((qty * 100) / (edible_pct ?? 100));

/** What must be bought and paid for the whole plan. Food without a price is in `unpriced`, not in the total. Run mealProblems first. */
export function planCost(meals: Meal[], allowed: SafeIngredient[], pantry: Amount[], budget_centavos: number) {
  const byId = new Map(allowed.map((i) => [i.id, i]));
  const needed = new Map<string, number>();
  for (const { ingredient_id, qty } of meals.flatMap((m) => m.ingredients)) {
    needed.set(ingredient_id, (needed.get(ingredient_id) ?? 0) + qty);
  }
  const items = [];
  const unpriced: Amount[] = [];
  for (const [ingredient_id, edible] of needed) {
    const food = byId.get(ingredient_id);
    if (!food) throw new Error(`No price for ${ingredient_id}`);
    const { price } = food;
    // Food at home is weighed as it was bought.
    const qty = boughtQty(edible, food);
    const at_home = pantry.filter((p) => p.ingredient_id === ingredient_id).reduce((sum, p) => sum + p.qty, 0);
    if (qty <= at_home) continue;
    if (!price) {
      unpriced.push({ ingredient_id, qty: qty - at_home });
      continue;
    }
    const buy_qty = Math.ceil((qty - at_home) / price.buy_step) * price.buy_step;
    items.push({ ingredient_id, buy_qty, cost_centavos: Math.ceil((buy_qty * price.price_centavos) / price.price_qty) });
  }
  const total_centavos = items.reduce((sum, i) => sum + i.cost_centavos, 0);
  return { items, unpriced, total_centavos, over_by_centavos: Math.max(0, total_centavos - budget_centavos) };
}
