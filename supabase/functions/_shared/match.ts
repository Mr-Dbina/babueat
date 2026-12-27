// Makes the portions of a plan fit the daily targets, and says honestly why a day does not (US-13). Groq is not used.
// Calories come first, within 5%. Then protein. Carbs and fat are only a best effort. The budget is never passed for any of them.
import { planCost, type Amount, type SafeIngredient } from './budget.ts';
import { addMacros, macroOf, type Targets, type Totals } from './macros.ts';

/** Percent of the daily targets for each meal. A plan without all four aims at the sum of its own meals: without a snack, 90%. */
export const MEAL_SHARES = { breakfast: 25, lunch: 35, dinner: 30, snack: 10 };
export const dayShare = (meals: string[]) =>
  [...new Set(meals)].reduce((sum, meal) => sum + (MEAL_SHARES[meal as keyof typeof MEAL_SHARES] ?? 0), 0);

export function shareOf(targets: Targets, percent: number): Targets {
  const part = (n: number | null) => (n === null ? null : Math.round((n * percent) / 100));
  return {
    target_kcal: part(targets.target_kcal), target_protein_g: part(targets.target_protein_g),
    target_carbs_g: part(targets.target_carbs_g), target_fat_g: part(targets.target_fat_g),
  };
}
export const hasTargets = (t: Targets) => [t.target_kcal, t.target_protein_g, t.target_carbs_g, t.target_fat_g].some((n) => n !== null);

export type DayMeal = { day: number; meal: keyof typeof MEAL_SHARES; dish: string; ingredients: Amount[]; dish_id?: string | null };

// The smallest and largest amount of one food in one meal for one person, uncooked and without bone, shell or peel.
const GROWS: Record<string, [min: number, max: number]> = {
  grain: [40, 160], noodles: [40, 120], bread: [30, 150], beef: [60, 220], pork: [60, 220], chicken: [60, 220], 'other-meat': [60, 220],
  seafood: [60, 220], legume: [40, 250], vegetable: [40, 300], fruit: [50, 250], dairy: [50, 500],
};
// These give taste, or are not in GROWS because nobody knows what they are. They are only ever cut.
const STAYS: Record<string, number> = { oil: 15, spice: 30, condiment: 30, baking: 60, drink: 300 };
const DENSE: Record<string, number> = { legume: 100, fruit: 50, dairy: 50, pork: 120 };
const PIECES: Record<string, [min: number, max: number]> = { 'egg-quail': [2, 10], 'egg-salted': [1, 2], pandesal: [1, 5] };
// Foods whose group says too little about them.
const MOST: Record<string, number> = {
  salt: 5, 'black-pepper': 3, 'bay-leaf': 2, 'broth-cube': 10, 'onion-red': 100, 'coconut-milk': 150, 'coconut-cream': 100, 'tomato-sauce': 150,
  peanut: 40, chicharon: 30, tuyo: 40, dilis: 30, hibi: 15, tinapa: 100, butter: 15,
};
// Never used to add calories, though the group may grow.
const TASTE = ['butter', 'hibi', 'dilis'];
const BAND = 0.05;

export type Bounds = { min: number; max: number; step: number; grows: boolean };
export function portionBounds(food: SafeIngredient, people = 1): Bounds {
  const { id, unit, kcal } = food;
  const group = food.food_group ?? '';
  if (unit === 'pc') {
    const [min, max] = PIECES[id] ?? [1, 4];
    return { min: min * people, max: max * people, step: 1, grows: kcal != null && group !== 'own' };
  }
  const dense = (kcal ?? 0) > (group === 'pork' ? 400 : 200);
  const range = GROWS[group];
  const max = MOST[id] ?? (dense ? DENSE[group] : undefined) ?? range?.[1] ?? STAYS[group] ?? Infinity;
  return { min: Math.min(range?.[0] ?? 0, max) * people, max: max * people, step: 10, grows: !!range && kcal != null && !TASTE.includes(id) };
}

const mapAmounts = <M extends DayMeal>(meals: M[], change: (amount: Amount) => number): M[] =>
  meals.map((m) => ({ ...m, ingredients: m.ingredients.map((i) => ({ ...i, qty: change(i) })) }));

/** Cuts amounts that nobody eats, such as 200 ml of oil. */
export function capPortions<M extends DayMeal>(meals: M[], foods: SafeIngredient[], people: number): M[] {
  const byId = new Map(foods.map((f) => [f.id, f]));
  return mapAmounts(meals, ({ ingredient_id, qty }) => {
    const food = byId.get(ingredient_id);
    return food ? Math.min(qty, portionBounds(food, people).max) : qty;
  });
}

type Context = { foods: SafeIngredient[]; pantry: Amount[]; budget_centavos: number; targets: Targets; people: number };
/** `from` is the amount in the meal that it belongs to. */
type Part = { from: Amount; id: string; qty: number; meal: number; bounds: Bounds };
type Day = { targets: Targets; total: number[]; meals: { kcal: number; share: number }[]; parts: Part[] };
type Step = { part: Part; by: number };
const KEYS = ['kcal', 'protein_g', 'carbs_g', 'fat_g'] as const;

/** The search behind both fitPortions and dayMatch, so a reason always comes from the same rules as the portions. */
function search(meals: DayMeal[], kept: DayMeal[], { foods, pantry, budget_centavos, targets, people }: Context) {
  const byId = new Map(foods.map((f) => [f.id, f]));
  const needed = new Map<string, number>();
  for (const { ingredient_id, qty } of [...kept, ...meals].flatMap((m) => m.ingredients)) needed.set(ingredient_id, (needed.get(ingredient_id) ?? 0) + qty);
  const costs = new Map<string, number>();
  const costOf = (id: string, qty: number) => {
    const food = byId.get(id);
    if (!food || qty <= 0) return 0;
    const key = `${id}:${qty}`;
    const known = costs.get(key) ?? planCost([{ dish: '', ingredients: [{ ingredient_id: id, qty }] }], [food], pantry, 0).total_centavos;
    costs.set(key, known);
    return known;
  };
  let cost = [...needed].reduce((sum, [id, qty]) => sum + costOf(id, qty), 0);

  const days = [...new Set(meals.map((m) => m.day))].map((day): Day => {
    const all = [...meals, ...kept].filter((m) => m.day === day);
    const percent = dayShare(all.map((m) => m.meal));
    const total = addMacros(all.map((m) => ({ ...m, servings: people })), foods);
    return {
      targets: shareOf(targets, percent),
      total: KEYS.map((key) => total[key]),
      meals: all.map((m) => ({ kcal: addMacros([{ ...m, servings: people }], foods).kcal, share: MEAL_SHARES[m.meal] / percent })),
      parts: all.flatMap((m, meal) => (meals.includes(m) ? m.ingredients : []).flatMap((from) => {
        const { ingredient_id, qty } = from;
        const food = byId.get(ingredient_id);
        return food && !m.dish_id ? [{ from, id: ingredient_id, qty, meal, bounds: portionBounds(food, people) }] : [];
      })),
    };
  });

  /** Lower is better. One percent outside the calorie band weighs as much as missing all of the protein. */
  function miss({ targets: t, meals: parts }: Day, total: number[], change: Step[], all: boolean) {
    const [kcal, protein, carbs, fat] = total;
    let sum = 0;
    if (t.target_kcal) sum += 10_000 * Math.max(0, Math.abs(kcal - t.target_kcal) / t.target_kcal - BAND);
    if (t.target_protein_g) sum += 100 * Math.max(0, 1 - protein / t.target_protein_g);
    if (!all) return sum;
    if (t.target_kcal) {
      sum += Math.abs(kcal - t.target_kcal) / t.target_kcal;
      for (const [i, m] of parts.entries()) {
        const extra = change.reduce((n, s) => n + (s.part.meal === i ? macroOf(byId.get(s.part.id), 'kcal', s.by) / people : 0), 0);
        sum += Math.abs(m.kcal + extra - m.share * t.target_kcal) / t.target_kcal;
      }
    }
    if (t.target_carbs_g) sum += Math.abs(carbs - t.target_carbs_g) / t.target_carbs_g;
    if (t.target_fat_g) sum += Math.abs(fat - t.target_fat_g) / t.target_fat_g;
    return sum;
  }
  const over = (centavos: number, budget: number) => Math.max(0, centavos - budget);
  const after = (day: Day, change: Step[]) =>
    KEYS.map((key, i) => day.total[i] + change.reduce((sum, s) => sum + macroOf(byId.get(s.part.id), key, s.by) / people, 0));
  function costAfter(change: Step[]) {
    const ids = [...new Set(change.map((s) => s.part.id))];
    return ids.reduce((sum, id) => {
      const now = needed.get(id)!;
      const next = change.reduce((n, s) => n + (s.part.id === id ? s.by : 0), now);
      return sum + costOf(id, next) - costOf(id, now);
    }, cost);
  }

  /** One food up or down, or one up and another down. Null when nothing gets better. `all` also counts carbs, fat, balance and the budget. */
  function best(day: Day, budget: number, all: boolean): Step[] | null {
    const steps = (sizes: number[]) => day.parts.filter((p) => p.bounds.grows).flatMap((part) => sizes.map((n) => ({ part, by: n * part.bounds.step * people })))
      .filter(({ part: { qty, bounds }, by }) => (by > 0 ? qty + by <= bounds.max : qty + by >= bounds.min));
    const ups = steps([1, 3]);
    const downs = steps([-1, -3]);
    // Food is bought by 100 g, so a small step alone may not show what it saves.
    const toLeast = day.parts.filter((p) => p.bounds.grows && p.qty > p.bounds.min).map((part) => ({ part, by: part.bounds.min - part.qty }));
    const singles = [...ups, ...downs, ...steps([-10, -6, 6, 10]), ...toLeast];
    const saving = (centavos: number) => (all ? (1e6 * over(centavos, budget)) / budget : 0);
    let lowest = miss(day, day.total, [], all) + saving(cost) - (all ? 1e-9 : 0.5);
    let found: Step[] | null = null;
    for (const change of singles.map((s) => [s]).concat(ups.flatMap((up) => downs.filter((d) => d.part !== up.part).map((down) => [up, down])))) {
      const price = costAfter(change);
      // Never past the budget. When it is already past it, never further.
      if (price > Math.max(budget, cost)) continue;
      const score = miss(day, after(day, change), change, all) + saving(price);
      if (score < lowest) {
        lowest = score;
        found = change;
      }
    }
    return found;
  }
  function apply(day: Day, change: Step[]) {
    day.total = after(day, change);
    cost = costAfter(change);
    for (const { part, by } of change) {
      part.qty += by;
      needed.set(part.id, needed.get(part.id)! + by);
      day.meals[part.meal].kcal += macroOf(byId.get(part.id), 'kcal', by) / people;
    }
  }
  return { days, best, apply, budget: budget_centavos, isOver: () => cost > budget_centavos };
}

// Enough for 10 g steps from nothing to every limit. A plan for 7 days needs about 60.
const MAX_ROUNDS = 300;

/** The same meals with other amounts. Gym meals and the `kept` meals stay as they are. */
export function fitPortions<M extends DayMeal>(meals: M[], kept: DayMeal[], context: Context): M[] {
  const { foods, people, targets } = context;
  const capped = capPortions(meals, foods, people);
  if (!hasTargets(targets)) return capped;
  const byId = new Map(foods.map((f) => [f.id, f]));
  const atLeast = (least: (qty: number, min: number) => number) => mapAmounts(capped, ({ ingredient_id, qty }) => {
    const bounds = byId.has(ingredient_id) && portionBounds(byId.get(ingredient_id)!, people);
    return bounds && bounds.grows ? least(qty, bounds.min) : qty;
  });
  const first = fitFrom(atLeast(Math.max), kept, context);
  // Packs can hide a saving that needs several foods to shrink together. Growing from the smallest portions cannot miss it.
  return first.over ? fitFrom(atLeast((_, min) => min), kept, context).meals : first.meals;
}

function fitFrom<M extends DayMeal>(start: M[], kept: DayMeal[], context: Context): { meals: M[]; over: boolean } {
  const { days, best, apply, isOver, budget } = search(start, kept, context);
  // One step for each day in turn, so a small budget is shared by all of them.
  for (let round = 0, moved = true; moved && round < MAX_ROUNDS; round++) {
    moved = false;
    for (const day of days) {
      const change = best(day, budget, true);
      if (change) apply(day, change);
      moved ||= !!change;
    }
  }
  const amounts = new Map(days.flatMap((d) => d.parts).map((part) => [part.from, part.qty]));
  return { over: isOver(), meals: start.map((m) => ({ ...m, ingredients: m.ingredients.map((i) => ({ ...i, qty: amounts.get(i) ?? i.qty })) })) };
}

/** Why a day misses its target. `refit`: it could be closer, because the plan is older than the targets or a meal was swapped. */
export type Reason = 'unknown' | 'budget' | 'portions' | 'calories' | 'gym' | 'refit';
export type DayMatch = {
  /** Percent of the daily targets that this day aims at. */
  share: number;
  targets: Targets;
  total: Totals;
  /** Null when the day fits. `kcal` is below zero when there are too few, and 0 within 5%. `protein_g` is what is missing. */
  short: { kcal: number; protein_g: number; reasons: Reason[] } | null;
};

/** One day of a plan against its share of the targets. `meals` is the whole plan, because the budget is for all of it. Null without targets. */
export function dayMatch(day: number, meals: DayMeal[], context: Context): DayMatch | null {
  if (!hasTargets(context.targets)) return null;
  const { foods, people, budget_centavos } = context;
  const today = meals.filter((m) => m.day === day);
  const share = dayShare(today.map((m) => m.meal));
  const targets = shareOf(context.targets, share);
  const total = addMacros(today.map((m) => ({ ...m, servings: people })), foods);
  const { target_kcal, target_protein_g } = targets;
  const off = target_kcal === null ? 0 : total.kcal - target_kcal;
  const kcal = target_kcal !== null && Math.abs(off) > BAND * target_kcal ? Math.round(off) : 0;
  const protein_g = Math.max(0, Math.round((target_protein_g ?? 0) - total.protein_g));
  if (!kcal && !protein_g) return { share, targets, total, short: null };

  const reasons: Reason[] = total.atLeast ? ['unknown'] : [];
  const { days, best } = search(today, meals.filter((m) => m.day !== day), context);
  const parts = days[0].parts;
  const canGrow = parts.some((p) => p.bounds.grows && p.qty + p.bounds.step * people <= p.bounds.max && macroOf(foods.find((f) => f.id === p.id), 'protein_g', 100) > 0);
  if (best(days[0], budget_centavos, false)) reasons.push('refit');
  else if (best(days[0], Number.MAX_SAFE_INTEGER, false)) reasons.push('budget');
  else if (!parts.length && today.some((m) => m.dish_id)) reasons.push('gym');
  else if (!kcal && target_kcal !== null && canGrow) reasons.push('calories');
  else reasons.push('portions');
  return { share, targets, total, short: { kcal, protein_g, reasons } };
}
