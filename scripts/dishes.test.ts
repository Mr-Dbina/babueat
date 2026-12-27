// The 24 gym meals of data/dishes.json against the food list, the PDF they come from, and every allergy.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALLERGENS, allergensInText, hasAllergen, planCost, type Region } from '../supabase/functions/_shared/budget.ts';
import { dishMeal, dishProblems, foodsInText, missingEquipment, scaleQty } from '../supabase/functions/_shared/dish.ts';
import { chooseDish, foodsOfKept, PlanError, type Job } from '../supabase/functions/_shared/plan.ts';
import { addMacros } from '../src/utils/macros.ts';
import { APPLIANCES } from '../src/utils/setup.ts';
import { readCatalog, readDishFile } from './build_seed.ts';

const { ingredients, dishes: rows, dish_ingredients, official_prices, price_sources } = readCatalog();
const foods = ingredients.map((i) => ({ ...i, unit: i.unit as 'g' | 'ml' | 'pc' }));
const food = (id: string) => foods.find((f) => f.id === id)!;
const dishes = rows.map((d) => ({ ...d, dish_ingredients: dish_ingredients.filter((i) => i.dish_id === d.id) }));
const dish = (id: string) => dishes.find((d) => d.id === id)!;
const none = { allergies: [] as string[], dislikes: [] as string[] };
const amount = (id: string, cut: boolean, kg: number | null, ingredient: string) =>
  dishMeal(dish(id), cut, kg).find((i) => i.ingredient_id === ingredient)?.qty;
const versions = dishes.flatMap((d) => [false, ...(d.cut_note ? [true] : [])].map((cut) => ({ d, cut })));

test('24 gym meals in 6 categories, 15 of them with a cut version', () => {
  assert.equal(dishes.length, 24);
  assert.equal(new Set(dishes.map((d) => d.id)).size, 24);
  assert.deepEqual(['breakfast', 'chicken', 'beef-pork', 'fish-seafood', 'plant-based', 'shake-night'].map((c) => dishes.filter((d) => d.category === c).length), [5, 5, 5, 5, 2, 2]);
  assert.equal(dishes.filter((d) => d.cut_note).length, 15);
  for (const d of dishes) {
    assert.ok(d.steps.length >= 4 && d.steps.every((s) => s.length > 5 && !/banana leaf|sinigang mix/.test(s)), d.id);
    assert.equal(d.cut_note !== null, d.dish_ingredients.some((i) => i.cut_qty !== null), d.id);
  }
});

test('every food of a gym meal is on the list, once, with macros', () => {
  for (const d of dishes) {
    assert.equal(new Set(d.dish_ingredients.map((i) => i.ingredient_id)).size, d.dish_ingredients.length, d.id);
    for (const i of d.dish_ingredients) assert.ok(food(i.ingredient_id)?.kcal != null, `${d.id}: ${i.ingredient_id}`);
  }
});

test('every food with macros has a source, and 247 of 260 have macros', () => {
  assert.equal(foods.length, 260);
  assert.equal(foods.filter((f) => f.kcal !== null).length, 247);
  for (const f of foods) {
    const known = [f.kcal, f.protein_g, f.carbs_g, f.fat_g].filter((n) => n !== null).length;
    assert.ok(known === 0 || known === 4, f.id);
    assert.equal(known === 4, f.macro_source !== null, f.id);
    if (known) assert.match(f.macro_ref ?? '', /^(FDC \d{6,7}|USDA SR28 NDB \d{5}), ./, f.id);
    assert.ok(f.edible_pct === null || (f.edible_pct >= 1 && f.edible_pct <= 100 && f.unit === 'g'), f.id);
    // A decimal point in the wrong place would not fit its own calories. Fiber explains a small gap.
    // The acid in baking powder and the alcohol in vanilla do not count like carbs.
    if (known && f.unit !== 'pc' && !['baking-powder', 'vanilla'].includes(f.id)) {
      const sum = 4 * f.protein_g! + 4 * f.carbs_g! + 9 * f.fat_g!;
      const kcal = f.kcal!;
      assert.ok(Math.abs(sum - kcal) <= Math.max(30, 0.35 * kcal), `${f.id}: ${kcal} against ${sum}`);
    }
  }
});

test('at 80 kg the numbers are close to the PDF', () => {
  for (const file of readDishFile()) {
    // Pork loin has about 3 times the fat of the tenderloin in the PDF, and the canned tuna of the USDA has less protein than the one in the PDF.
    const pork = file.ingredients.some((i) => i.ingredient_id === 'pork-loin');
    const tuna = file.ingredients.some((i) => i.ingredient_id === 'tuna-can');
    const got = addMacros([{ ingredients: dishMeal(dish(file.id), false, 80), servings: 1 }], foods);
    const want = file.pdf_80kg;
    assert.equal(got.atLeast, false);
    assert.ok(Math.abs(got.kcal - want.kcal) <= (pork ? 0.14 : 0.08) * want.kcal, `${file.id}: ${got.kcal} kcal, PDF ${want.kcal}`);
    for (const [key, most] of [['protein_g', tuna ? 9 : 5], ['carbs_g', 9], ['fat_g', 6]] as const) {
      assert.ok(Math.abs(got[key] - want[key]) <= most, `${file.id}: ${key} ${got[key]}, PDF ${want[key]}`);
    }
  }
});

test('one food of each gym meal follows the body weight, exactly as in the PDF', () => {
  for (const d of dishes) {
    const scaled = d.dish_ingredients.filter((i) => i.scaled_qty);
    assert.equal(scaled.length, 1, d.id);
    const { ingredient_id, scaled_qty, qty, cut_qty } = scaled[0];
    assert.equal(scaled_qty![2], qty, d.id);
    assert.equal(cut_qty, null, d.id);
    assert.ok(scaled_qty!.every((n, i, all) => i === 0 || n > all[i - 1]), d.id);
    assert.deepEqual([60, 70, 80, 90, 100].map((kg) => amount(d.id, false, kg, ingredient_id)), scaled_qty, d.id);
    assert.deepEqual([30, 55, 59.9, 110, 300].map((kg) => amount(d.id, false, kg, ingredient_id)),
      [0, 0, 0, 4, 4].map((i) => scaled_qty![i]), d.id);
    assert.equal(amount(d.id, false, null, ingredient_id), qty, d.id);
  }
});

test('weights in between are in between, and eggs stay whole', () => {
  assert.equal(scaleQty([90, 115, 140, 165, 190], 72.5), 121);
  assert.equal(scaleQty([90, 115, 140, 165, 190], 95), 178);
  for (let kg = 30; kg <= 300; kg += 0.5) {
    const eggs = amount('malunggay-omelette', false, kg, 'egg-large')!;
    assert.ok(Number.isInteger(eggs) && eggs >= 3 && eggs <= 7, `${kg} kg: ${eggs}`);
  }
  assert.equal(amount('malunggay-omelette', false, 74, 'egg-large'), 4);
  assert.equal(amount('malunggay-omelette', false, 76, 'egg-large'), 5);
});

test('the cut version changes, adds and leaves out food, and has fewer calories', () => {
  assert.equal(amount('chicken-kamote-curry', true, 80, 'rice-regular'), undefined);
  assert.equal(amount('overnight-oats-yogurt', true, 80, 'peanut-butter'), undefined);
  assert.equal(amount('milk-oat-banana-shake', true, 80, 'skim-milk'), 500);
  assert.equal(amount('milk-oat-banana-shake', false, 80, 'skim-milk'), undefined);
  assert.equal(amount('beef-bistek', true, 60, 'pechay'), 150);
  for (const d of dishes.filter((x) => x.cut_note)) {
    const [usual, cut] = [false, true].map((c) => addMacros([{ ingredients: dishMeal(d, c, 80), servings: 1 }], foods).kcal);
    assert.ok(cut < usual - 60, `${d.id}: ${cut} against ${usual}`);
  }
});

test('24 meals and 25 allergies: a meal is blocked exactly when a food, its name or its steps have the allergen', () => {
  for (const { d, cut } of versions) {
    const text = [d.name, ...d.steps].join('\n');
    for (const allergy of ALLERGENS) {
      const inFood = dishMeal(d, cut).some((i) => hasAllergen(food(i.ingredient_id), [allergy]));
      const inSteps = foodsInText(d.steps.join('\n'), foods).some((f) => hasAllergen(f, [allergy]));
      const expected = inFood || inSteps || allergensInText(text, [allergy]).length > 0;
      assert.equal(dishProblems(d, cut, foods, { ...none, allergies: [allergy] }).length > 0, expected, `${d.id}, ${allergy}`);
    }
    assert.deepEqual(dishProblems(d, cut, foods, none), [], d.id);
  }
});

// Written by hand from the recipes, so a wrong tag or a wrong word cannot agree with itself.
test('known allergens of each gym meal are found', () => {
  const known: Record<string, string[]> = {
    'malunggay-omelette': ['egg', 'tomato', 'onion'], 'tortang-talong-beef': ['egg', 'tomato', 'onion', 'garlic'],
    'tuna-egg-sinangag': ['fish', 'egg', 'garlic', 'onion', 'tomato'], 'lean-tapsilog': ['egg', 'soy', 'wheat', 'garlic', 'tomato', 'yeast'],
    'overnight-oats-yogurt': ['milk', 'banana', 'peanut'], 'lean-chicken-adobo': ['soy', 'wheat', 'garlic', 'yeast'],
    'chicken-tinola': ['fish', 'garlic', 'onion'], 'chicken-inasal': ['garlic', 'tomato', 'yeast'], 'chicken-kamote-curry': ['coconut', 'onion', 'garlic'],
    'chicken-arroz-caldo': ['egg', 'fish', 'garlic', 'onion'], 'beef-bistek': ['soy', 'wheat', 'onion', 'garlic'],
    'lean-beef-giniling': ['potato', 'tomato', 'onion', 'garlic'], 'pork-togue-stir-fry': ['soy', 'wheat', 'garlic'],
    'lean-pork-sinigang': ['tomato', 'onion'], 'lean-pork-menudo': ['potato', 'tomato', 'onion', 'garlic'],
    // Patis is only in the steps.
    'salmon-kangkong-kamote': ['fish', 'tomato', 'onion'], 'grilled-bangus': ['fish', 'tomato', 'onion'],
    'ginger-steamed-tilapia': ['fish', 'soy', 'wheat', 'onion'], 'shrimp-kalabasa-gata': ['shellfish', 'coconut', 'garlic', 'onion'],
    'tuna-pancit-bihon': ['fish', 'soy', 'wheat', 'garlic', 'onion'], 'monggo-tokwa-bowl': ['soy', 'tomato', 'onion', 'garlic'],
    'adobong-kangkong-tokwa': ['soy', 'wheat', 'garlic', 'onion', 'yeast'], 'milk-oat-banana-shake': ['milk', 'banana'],
    'greek-yogurt-night-bowl': ['milk', 'banana', 'peanut'],
  };
  assert.equal(Object.keys(known).length, 24);
  for (const [id, allergies] of Object.entries(known)) {
    for (const a of allergies) assert.ok(dishProblems(dish(id), false, foods, { ...none, allergies: [a] }).length, `${id}: ${a}`);
  }
});

test('typed allergies and dislikes block by ingredient and by a food that only the steps name', () => {
  const blocked = (id: string, limits: Partial<typeof none>, cut = false) => dishProblems(dish(id), cut, foods, { ...none, ...limits }).length > 0;
  for (const [id, typed] of [
    ['chicken-tinola', 'ginger'], ['chicken-tinola', 'chicken'], ['chicken-arroz-caldo', 'calamansi'], ['lean-beef-giniling', 'bay leaf'], ['lean-tapsilog', 'vinegar'],
    ['salmon-kangkong-kamote', 'patis'], ['salmon-kangkong-kamote', 'tamarind'], ['tuna-pancit-bihon', 'black pepper'], ['malunggay-omelette', 'black pepper'],
    ['monggo-tokwa-bowl', 'tokwa'], ['greek-yogurt-night-bowl', 'peanuts'], ['chicken-inasal', 'annatto'],
  ]) {
    // The pancit has no pepper at all.
    assert.equal(blocked(id, { allergies: [`other:${typed}`] }), !(id === 'tuna-pancit-bihon'), `${id}: ${typed}`);
  }
  assert.ok(blocked('chicken-arroz-caldo', { dislikes: ['calamansi'] }));
  assert.ok(blocked('salmon-kangkong-kamote', { dislikes: ['patis'] }));
  assert.ok(blocked('lean-pork-sinigang', { dislikes: ['kangkong'] }));
  assert.ok(!blocked('lean-pork-sinigang', { dislikes: ['okra'] }));
  // Only the cut version has pechay.
  assert.deepEqual([false, true].map((cut) => blocked('beef-bistek', { dislikes: ['pechay'] }, cut)), [false, true]);
});

test('a food named inside a longer food name is not found by itself', () => {
  assert.deepEqual(foodsInText('Swirl in the peanut butter.', foods).map((f) => f.id), ['peanut-butter']);
  assert.deepEqual(foodsInText('Salt and pepper, soy sauce, bay leaf.', foods).map((f) => f.id).sort(), ['bay-leaf', 'black-pepper', 'salt', 'soy-sauce']);
});

test('a food that is not on the list blocks the meal', () => {
  assert.deepEqual(dishProblems(dish('grilled-bangus'), false, foods.filter((f) => f.id !== 'bangus'), none), ['bangus']);
});

const official = official_prices.map((p) => {
  const { area, report_date } = price_sources.find((s) => s.id === p.price_source_id)!;
  return { ingredient_id: p.ingredient_id, price_centavos: p.price_centavos, area: area as Region, report_date };
});
const job = (id: string, change: Partial<Job> = {}, setup: Partial<Job['setup']> = {}): Job => ({
  setup: { region: 'NCR', people: 1, appliances: ['stove'], diet: null, body_kg: 60, ...none, ...setup },
  ingredients: foods, official, household: [], pantry: [], budget_centavos: 100_000, days: 1,
  slots: [{ day: 1, meal: 'lunch' }], kept: [], replaced: 'Old', dish: dish(id), ...change,
});

test('every version of every gym meal can be put in a plan with real prices', () => {
  for (const { d, cut } of versions) {
    const { meals, groceries, total_centavos } = chooseDish(job(d.id), cut);
    assert.deepEqual([meals[0].dish_id, meals[0].is_cut, meals[0].meal], [d.id, cut, 'lunch']);
    assert.equal(total_centavos, groceries.reduce((sum, g) => sum + g.cost_centavos, 0), d.id);
    const without = meals[0].ingredients.filter((i) => !groceries.some((g) => g.ingredient_id === i.ingredient_id)).map((i) => i.ingredient_id);
    assert.deepEqual(without, without.filter((i) => !official.some((o) => o.ingredient_id === i)), d.id);
  }
});

test('a food without a price stays out of the total and is reported', () => {
  const { meals, groceries } = chooseDish(job('salmon-kangkong-kamote'), false);
  assert.ok(!groceries.some((g) => g.ingredient_id === 'salmon'));
  const { unpriced } = planCost(meals, foodsOfKept(meals, job('salmon-kangkong-kamote')), [{ ingredient_id: 'kangkong', qty: 50 }], 0);
  // 100 g of leaves is 130 g as bought, and 50 g is at home.
  assert.deepEqual(unpriced.filter((u) => u.ingredient_id !== 'black-pepper'), [{ ingredient_id: 'salmon', qty: 115 }, { ingredient_id: 'kangkong', qty: 80 }]);
});

test('the server refuses a gym meal with an allergen or a dislike, and an unknown one', () => {
  const code = (expected: string) => (e: unknown) => e instanceof PlanError && e.code === expected;
  assert.throws(() => chooseDish(job('grilled-bangus', {}, { allergies: ['fish'] }), false), code('dish_blocked'));
  assert.throws(() => chooseDish(job('lean-tapsilog', {}, { allergies: ['other:vinegar'] }), false), code('dish_blocked'));
  assert.throws(() => chooseDish(job('grilled-bangus', {}, { dislikes: ['bangus'] }), false), code('dish_blocked'));
  assert.throws(() => chooseDish(job('grilled-bangus'), true), code('invalid_input'));
  assert.throws(() => chooseDish(job('grilled-bangus', { dish: null }), false), code('invalid_input'));
});

test('a kept gym meal whose steps name a new allergy stops a swap', () => {
  const d = dish('salmon-kangkong-kamote');
  const kept = [{ day: 1, meal: 'dinner' as const, dish: d.name, ingredients: dishMeal(d, false), dish_id: d.id, dishes: { steps: d.steps } }];
  assert.throws(() => foodsOfKept(kept, job(d.id, {}, { allergies: ['other:patis'] })), /setup_changed/);
  assert.ok(foodsOfKept(kept, job(d.id, {}, { dislikes: ['salmon'] })));
});

// Written by hand from the recipes.
const HEAT = ['stove', 'induction-cooker', 'charcoal'];
const only = (...appliances: string[]) => dishes.filter((d) => !missingEquipment(d, appliances).length).map((d) => d.id).sort();
const RAW = ['greek-yogurt-night-bowl', 'milk-oat-banana-shake', 'overnight-oats-yogurt'];
const GRILLED = ['chicken-inasal', 'grilled-bangus'];

test('every equipment tag is an ID of the setup, and never a refrigerator', () => {
  for (const d of dishes) {
    for (const group of d.equipment) {
      assert.ok(group.length > 0, d.id);
      for (const id of group) assert.ok(APPLIANCES.some((a) => a.value === id), `${d.id}: ${id}`);
    }
  }
});
test('each kitchen gets exactly the gym meals it can cook', () => {
  const all = dishes.map((d) => d.id).sort();
  assert.deepEqual(only('stove'), all);
  assert.deepEqual(only('charcoal'), all);
  // Everything except charring an eggplant.
  assert.deepEqual(only('induction-cooker'), all.filter((id) => id !== 'tortang-talong-beef'));
  for (const id of ['rice-cooker', 'microwave', 'electric-grill', 'oven', 'baking-oven', 'air-fryer', 'waffle-maker']) assert.deepEqual(only(id), RAW, id);
  assert.deepEqual(only('electric-grill', 'rice-cooker'), [...GRILLED, ...RAW].sort());
});
test('an oven toaster is not a full oven', () => {
  assert.ok(only('induction-cooker', 'baking-oven').includes('tortang-talong-beef'));
  assert.ok(!only('induction-cooker', 'oven').includes('tortang-talong-beef'));
});
test('a saved refrigerator or an unknown ID never counts and never fails', () => {
  assert.deepEqual(only('refrigerator', 'fridge', 'x'), RAW);
  assert.deepEqual(only(), RAW);
  assert.deepEqual(missingEquipment(dish('beef-bistek'), ['refrigerator']), [HEAT]);
});
test('the server refuses a gym meal that the kitchen cannot cook', () => {
  const code = (expected: string) => (e: unknown) => e instanceof PlanError && e.code === expected;
  assert.throws(() => chooseDish(job('beef-bistek', {}, { appliances: ['rice-cooker'] }), false), code('dish_equipment'));
  assert.ok(chooseDish(job('beef-bistek', {}, { appliances: ['induction-cooker'] }), false));
  // An allergy is the more important reason.
  assert.throws(() => chooseDish(job('grilled-bangus', {}, { appliances: ['oven'], allergies: ['fish'] }), false), code('dish_blocked'));
});
