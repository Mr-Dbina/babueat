// Run: node --test "supabase/functions/_shared/*.test.ts"
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  ALLERGENS, allergensInText, allowedIngredients, choosePrice, hasAllergen, isKnownAllergy, mealProblems, planCost, safeIngredients,
  type HouseholdPrice, type Ingredient, type Meal, type OfficialPrice, type Region,
} from './budget.ts';

// Made-up numbers chosen for easy arithmetic. They are test inputs, not app prices.
const ingredient = (id: string, price_qty: number | null, buy_step: number | null, allergens: string[] = []): Ingredient =>
  ({ id, name: id, price_qty, buy_step, allergens });
const rice = ingredient('rice', 1000, 100);
const egg = ingredient('egg', 1, 1, ['egg']);
const soy = ingredient('soy-sauce', 350, 350, ['soy', 'wheat']);
const tofu = ingredient('tofu', null, null, ['soy']);
const all = [rice, egg, soy, tofu];

const official = (ingredient_id: string, price_centavos: number, area: OfficialPrice['area'] = 'NCR', report_date = '2026-12-24'): OfficialPrice =>
  ({ ingredient_id, area, price_centavos, report_date });
const own = (ingredient_id: string, price_centavos: number, price_qty: number, region: Region = 'NCR', paid_on = '2026-12-25'): HouseholdPrice =>
  ({ ingredient_id, region, price_centavos, price_qty, paid_on });
const prices = [official('rice', 5000), official('egg', 900), official('soy-sauce', 2000, 'PH')];

const allow = (allergies: string[] = [], dislikes: string[] = [], household: HouseholdPrice[] = []) =>
  allowedIngredients(all, { region: 'NCR', allergies, dislikes }, prices, household);
const ids = (list: { id: string }[]) => list.map((i) => i.id);
const meal = (...pairs: [string, number][]): Meal =>
  ({ dish: 'Test dish', ingredients: pairs.map(([ingredient_id, qty]) => ({ ingredient_id, qty })) });

// COST-1: price order
test('without an official price, an own price from another region is used and labelled', () => {
  const sauce = { ...rice, id: 'my-sauce', price_qty: null, buy_step: null };
  const p = choosePrice(sauce, 'NCR', prices, [own('my-sauce', 4500, 250, 'BICOL')]);
  assert.deepEqual([p?.price_centavos, p?.buy_step, p?.label], [4500, 250, 'Your price, Bicol']);
  assert.equal(choosePrice(sauce, 'NCR', prices, [own('my-sauce', 4500, 250, 'BICOL', '2026-12-26'), own('my-sauce', 5000, 250)])?.label, 'Your price');
});

test('without a location, nationwide prices come before Metro Manila', () => {
  assert.equal(choosePrice(rice, 'PH', prices, [])?.label, 'Metro Manila price');
  assert.equal(choosePrice(soy, 'PH', prices, [])?.label, 'Suggested price');
});

test('own price for the region comes first', () => {
  assert.deepEqual(choosePrice(rice, 'NCR', prices, [own('rice', 4500, 1000)]),
    { price_centavos: 4500, price_qty: 1000, buy_step: 100, label: 'Your price', date: '2026-12-25' });
});
test('own price from another region never beats an official price', () => {
  assert.equal(choosePrice(rice, 'NCR', prices, [own('rice', 4500, 1000, 'BICOL')])?.price_centavos, 5000);
});
test('Bicol uses the Bicol report when there is one', () => {
  const p = choosePrice(rice, 'BICOL', [...prices, official('rice', 4800, 'BICOL')], []);
  assert.deepEqual([p?.price_centavos, p?.label], [4800, 'Bicol price']);
});
test('Bicol falls back to a labelled Metro Manila price', () => {
  const p = choosePrice(rice, 'BICOL', prices, []);
  assert.deepEqual([p?.price_centavos, p?.label], [5000, 'Metro Manila price']);
});
test('nationwide prices are labelled as suggested', () => {
  assert.equal(choosePrice(soy, 'BICOL', prices, [])?.label, 'Suggested price');
});
test('the newest report and the newest own price are used', () => {
  assert.equal(choosePrice(rice, 'NCR', [official('rice', 1, 'NCR', '2026-11-01'), ...prices], [])?.price_centavos, 5000);
  assert.equal(choosePrice(rice, 'NCR', prices, [own('rice', 1, 1000, 'NCR', '2026-01-01'), own('rice', 4500, 1000)])?.price_centavos, 4500);
});
test('an own pack size replaces the official pack size', () => {
  const p = choosePrice(soy, 'NCR', prices, [own('soy-sauce', 5000, 1000)]);
  assert.deepEqual([p?.price_qty, p?.buy_step], [1000, 1000]);
});
test('a tray price still lets eggs be bought one at a time', () => {
  assert.equal(choosePrice(egg, 'NCR', prices, [own('egg', 24000, 30)])?.buy_step, 1);
});

// COST-5 and TEST-1: what Groq is offered
test('an ingredient without a price is not offered until one is entered', () => {
  assert.deepEqual(ids(allow()), ['rice', 'egg', 'soy-sauce']);
  assert.deepEqual(ids(allow([], [], [own('tofu', 3000, 400)])), ['rice', 'egg', 'soy-sauce', 'tofu']);
});
test('allergens and dislikes are not offered', () => {
  assert.deepEqual(ids(allow(['wheat'])), ['rice', 'egg']);
  assert.deepEqual(ids(allow([], ['rice'])), ['egg', 'soy-sauce']);
});
test('an allergy the tags do not know is an error, not silently ignored', () => {
  assert.throws(() => allow(['peanuts']), /peanuts/);
});

// TEST-1: what Groq answers
test('a clean menu has no problems', () => {
  assert.deepEqual(mealProblems([meal(['rice', 200])], allow(['egg']), ['egg']), []);
});
test('an allergen in the reply is rejected', () => {
  assert.equal(mealProblems([meal(['rice', 200], ['egg', 2])], allow(['egg']), ['egg']).length, 1);
});
test('an allergen is rejected even if the allowed list was built wrongly', () => {
  assert.equal(mealProblems([meal(['egg', 2])], allow(), ['egg']).length, 1);
});
test('an invented ingredient is rejected', () => {
  assert.equal(mealProblems([meal(['truffle', 5])], allow(), []).length, 1);
});
test('an allergen named only in the dish title is rejected', () => {
  assert.equal(mealProblems([{ ...meal(['rice', 200]), dish: 'Rice with egg' }], allow(['egg']), ['egg']).length, 1);
});
test('amounts must be whole and above zero, and a dish needs ingredients', () => {
  for (const qty of [0, -100, 1.5, NaN]) {
    assert.equal(mealProblems([meal(['rice', qty])], allow(), []).length, 1, String(qty));
  }
  assert.equal(mealProblems([meal()], allow(), []).length, 1);
});
test('recipe text is scanned for allergen words in English and Filipino', () => {
  assert.deepEqual(allergensInText('Add the Eggs, then patis.', ['egg', 'fish', 'milk']), ['egg', 'fish']);
  assert.deepEqual(allergensInText('Budburan ng mani at hipon', ['peanut', 'shellfish']), ['peanut', 'shellfish']);
});
test('eggplant is not egg and coconut milk is not milk', () => {
  assert.deepEqual(allergensInText('Simmer eggplant in coconut milk (gata)', ['egg', 'milk']), []);
  assert.deepEqual(allergensInText('Coconut milk, then fresh milk', ['milk']), ['milk']);
});

test('each new preset is found in English and Filipino', () => {
  const cases: [string, string][] = [
    ['tree-nuts', 'Top with cashews'], ['tree-nuts', 'Pili nuts'], ['mustard', 'Burong mustasa'], ['celery', 'Add kintsay'], ['lupin', 'Lupin flour'],
    ['mollusks', 'Adobong pusit'], ['mollusks', 'Steamed Mussels'], ['corn', 'Thicken with cornstarch'], ['coconut', 'Ginataang kalabasa'],
    ['garlic', 'Fry the bawang'], ['onion', 'Slice the onions'], ['tomato', 'Two tomatoes'], ['potato', 'Mashed potatoes'], ['banana', 'Nilagang saging'],
    ['avocado', 'Avocado shake'], ['kiwi', 'Kiwis'], ['strawberry', 'Fresh strawberries'], ['cocoa', 'Champorado'], ['cocoa', 'Dark chocolate'], ['yeast', 'Toasted pandesal'],
  ];
  for (const [allergy, text] of cases) assert.deepEqual(allergensInText(text, [allergy]), [allergy], text);
  assert.deepEqual(new Set(cases.map(([a]) => a)), new Set(ALLERGENS.slice(8)));
});
test('words that only look like a new preset are left alone', () => {
  const cases: [string, string][] = [
    ['corn', 'Corned beef with peppercorn'], ['potato', 'Boiled sweet potatoes'], ['tree-nuts', 'Peanut, coconut and nutmeg'], ['coconut', 'Cocoa'],
  ];
  for (const [allergy, text] of cases) assert.deepEqual(allergensInText(text, [allergy]), [], text);
});
test('a typed allergy matches whole words, in any case, number or accent', () => {
  const cases: [string, string, boolean][] = [
    ['other:ginger', 'Add the GINGER.', true], ['other:ginger', 'Gingerbread', false], ['other:mangoes', 'Green mango', true], ['other:mango', 'Two mangoes', true],
    ['other:cherry', 'Cherries', true], ['other:cherries', 'One cherry', true], ['other:piña', 'Pina colada', true], ['other:pina', 'PIÑA', true],
    ['other:black pepper', 'black-pepper', true], ['other:black-pepper', 'Black  pepper', true], ['other:black pepper', 'Bell pepper', false], ['other:ñame', 'may ñame', true],
    ["other:st john's bread", 'St John’s bread', true], ['other:prawn', 'Shrimp', false], ['other:a-', 'Boil water', false],
  ];
  for (const [allergy, text, found] of cases) assert.equal(allergensInText(text, [allergy]).length > 0, found, `${allergy} in ${text}`);
});
test('only typed allergies in the saved form are accepted', () => {
  for (const good of ['other:ab', 'other:red dye 40', 'other:piña', "other:o'brien", `other:${'a'.repeat(40)}`]) assert.ok(isKnownAllergy(good), good);
  const bad = ['other', 'other:', 'other:a', 'other: ab', 'other:ab ', 'other:Ginger', 'other:-ab', 'other:a|b', 'other:.*', 'other:a\nb', `other:${'a'.repeat(41)}`, 'constructor'];
  for (const text of bad) assert.throws(() => allergensInText('x', [text]), /Unknown allergy/, text);
});
test('a typed allergy blocks food by its name, and a preset by its tags', () => {
  const ginger = { ...ingredient('ginger', 1000, 100), name: 'Ginger (luya)' };
  assert.ok(hasAllergen(ginger, ['other:luya']));
  assert.ok(hasAllergen(ginger, ['other:ginger']));
  assert.ok(!hasAllergen(ginger, ['garlic', 'other:galangal']));
  assert.ok(hasAllergen(ingredient('corned-beef', 150, 150, ['garlic']), ['garlic']));
  assert.deepEqual(ids(allow(['other:rice'])), ['egg', 'soy-sauce']);
  assert.equal(mealProblems([meal(['rice', 200])], allow(), ['other:rice']).length, 1);
  assert.equal(mealProblems([{ ...meal(['rice', 200]), dish: 'Ginger rice' }], allow(), ['other:ginger']).length, 1);
});

// COST-2 to COST-4 and TEST-3: the total
test('an ingredient is added up across the plan before rounding', () => {
  // 150 g + 150 g = 300 g = 15.00. Rounding each meal first would give 20.00.
  assert.equal(planCost([meal(['rice', 150]), meal(['rice', 150])], allow(), [], 100000).total_centavos, 1500);
});
test('loose food rounds up to 100 g and packs to a whole pack', () => {
  assert.deepEqual(planCost([meal(['rice', 101], ['soy-sauce', 15])], allow(), [], 100000).items, [
    { ingredient_id: 'rice', buy_qty: 200, cost_centavos: 1000 },
    { ingredient_id: 'soy-sauce', buy_qty: 350, cost_centavos: 2000 },
  ]);
});
test('part of a centavo rounds up', () => {
  const allowed = allow([], [], [own('rice', 4999, 1000)]);
  assert.equal(planCost([meal(['rice', 100])], allowed, [], 100000).total_centavos, 500);
});
test('food at home is taken off before buying', () => {
  const meals = [meal(['rice', 500], ['egg', 2])];
  const cost = planCost(meals, allow(), [{ ingredient_id: 'rice', qty: 300 }, { ingredient_id: 'egg', qty: 6 }], 100000);
  assert.deepEqual(cost.items, [{ ingredient_id: 'rice', buy_qty: 200, cost_centavos: 1000 }]);
});
test('a missing price stops the total instead of counting as zero', () => {
  assert.throws(() => planCost([meal(['tofu', 100])], allow(), [], 100000), /tofu/);
});
test('the shortfall is exact, and an exact fit is not over', () => {
  assert.equal(planCost([meal(['rice', 1000])], allow(), [], 4999).over_by_centavos, 1);
  assert.equal(planCost([meal(['rice', 1000])], allow(), [], 5000).over_by_centavos, 0);
});
test('1 day and 7 days of the same meals', () => {
  const day = [meal(['rice', 250], ['egg', 2]), meal(['rice', 250], ['soy-sauce', 30])];
  assert.equal(planCost(day, allow(), [], 100000).total_centavos, 2500 + 1800 + 2000);
  // 3500 g rice, 14 eggs, one 350 ml bottle
  assert.equal(planCost(Array(7).fill(day).flat(), allow(), [], 100000).total_centavos, 17500 + 12600 + 2000);
});

// The real data files
test('the real price files give 139 usable ingredients in every region, with known allergens', () => {
  const rows = (path: string) => {
    const [head, ...lines] = readFileSync(new URL(`../../../data/${path}`, import.meta.url), 'utf8').trim().split(/\r?\n/)
      .map((line) => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => m[1] ?? m[2]));
    return lines.map((cells) => Object.fromEntries(head.map((key, i) => [key, cells[i]])));
  };
  const sources = new Map(rows('prices/sources.csv').map((s) => [s.id, s]));
  const realPrices = rows('prices/official_prices.csv').map((p) => {
    const source = sources.get(p.source_id)!;
    return official(p.ingredient_id, Number(p.price_centavos), source.area as OfficialPrice['area'], source.report_date);
  });
  const real = rows('ingredients.csv').map((r) =>
    ingredient(r.id, Number(r.price_qty) || null, Number(r.buy_step) || null, r.allergens ? r.allergens.split('|') : []));
  assert.equal(real.length, 260);
  for (const i of real) for (const a of i.allergens) assert.ok(ALLERGENS.includes(a), `${i.id}: ${a}`);
  // Food in the real list for each new preset that has any.
  const blocked = (allergy: string) => real.filter((i) => hasAllergen(i, [allergy])).map((i) => i.id);
  for (const [allergy, id] of [['corn', 'corn-sweet'], ['coconut', 'coconut-milk'], ['garlic', 'garlic'], ['onion', 'onion-red'], ['tomato', 'tomato'],
    ['potato', 'potato'], ['banana', 'banana-saba'], ['mollusks', 'squid'], ['yeast', 'bread-loaf'], ['celery', 'noodles-mami'], ['mustard', 'luncheon-meat']]) {
    assert.ok(blocked(allergy).includes(id), `${allergy}: ${id}`);
  }
  assert.ok(!blocked('potato').includes('kamote'));
  for (const region of ['NCR', 'BICOL', 'PH'] as const) {
    assert.equal(allowedIngredients(real, { region, allergies: [], dislikes: [] }, realPrices, []).length, 139);
  }
});

test('rice flour and coconut cream do not count as wheat and milk', () => {
  assert.deepEqual(allergensInText('Bibingka with rice flour and coconut cream', ['wheat', 'milk', 'coconut']), ['coconut']);
  assert.deepEqual(allergensInText('Rice flour and wheat flour with cream', ['wheat', 'milk']), ['wheat', 'milk']);
});

// Phase 11: food is weighed without bone, shell and peel, and bought with it
test('bone, shell and peel are added before buying, and food at home is weighed as bought', () => {
  const bony = allow().map((i) => (i.id === 'rice' ? { ...i, edible_pct: 55 } : i));
  // 165 g eaten is 300 g bought.
  assert.deepEqual(planCost([meal(['rice', 165])], bony, [], 0).items, [{ ingredient_id: 'rice', buy_qty: 300, cost_centavos: 1500 }]);
  assert.deepEqual(planCost([meal(['rice', 165])], bony, [{ ingredient_id: 'rice', qty: 200 }], 0).items[0].buy_qty, 100);
  assert.deepEqual(planCost([meal(['rice', 165])], bony, [{ ingredient_id: 'rice', qty: 300 }], 0).items, []);
  // Without a known share, the amount stays as it is.
  assert.equal(planCost([meal(['rice', 165])], allow(), [], 0).items[0].buy_qty, 200);
});
test('a food without a price is listed and leaves the total alone', () => {
  const foods = safeIngredients(all, { region: 'NCR', allergies: [], dislikes: [] }, prices, []);
  const { items, unpriced, total_centavos } = planCost([meal(['rice', 200], ['tofu', 150])], foods, [{ ingredient_id: 'tofu', qty: 50 }], 0);
  assert.deepEqual([ids(items.map((i) => ({ id: i.ingredient_id }))), unpriced, total_centavos], [['rice'], [{ ingredient_id: 'tofu', qty: 100 }], 1000]);
});
