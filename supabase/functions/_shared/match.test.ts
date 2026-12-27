import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SafeIngredient } from './budget.ts';
import { planCost } from './budget.ts';
import { addMacros } from './macros.ts';
import { capPortions, dayMatch, dayShare, fitPortions, portionBounds, shareOf, type DayMeal } from './match.ts';

// Made-up prices chosen for easy arithmetic. They are test inputs, not app prices.
const food = (id: string, food_group: string, kcal: number | null, p = 0, c = 0, f = 0, price_centavos = 5000, unit = 'g'): SafeIngredient => ({
  id, name: id, food_group, unit, kcal, protein_g: kcal === null ? null : p, carbs_g: kcal === null ? null : c, fat_g: kcal === null ? null : f,
  price_qty: 1000, buy_step: 100, allergens: [], price: { price_centavos, price_qty: unit === 'pc' ? 1 : 1000, buy_step: unit === 'pc' ? 1 : 100, label: 'x', date: '2026-12-24' },
});
const foods = [
  food('rice', 'grain', 365, 7, 80, 1), food('chicken-breast', 'chicken', 120, 22.5, 0, 2.6, 25000), food('egg-medium', 'egg', 63, 5.5, 0.3, 4.2, 900, 'pc'),
  food('kangkong', 'vegetable', 19, 2.6, 3.1, 0.2), food('oil-palm', 'oil', 807, 0, 0, 91.3), food('garlic', 'spice', 149, 6.4, 33.1, 0.5), food('salt', 'condiment', 0),
  food('patis', 'condiment', 42.6, 6.2, 4.4, 0), food('kamias', 'fruit', null), food('bar', 'own', 400, 30),
];
const NONE = { target_kcal: null, target_protein_g: null, target_carbs_g: null, target_fat_g: null };
const TARGETS = { ...NONE, target_kcal: 2500, target_protein_g: 150 };
const meal = (name: DayMeal['meal'], amounts: Record<string, number>, day = 1, dish_id: string | null = null): DayMeal =>
  ({ day, meal: name, dish: name, dish_id, ingredients: Object.entries(amounts).map(([ingredient_id, qty]) => ({ ingredient_id, qty })) });
const DAY = () => [
  meal('breakfast', { rice: 80, 'egg-medium': 1, 'oil-palm': 5 }), meal('lunch', { rice: 80, 'chicken-breast': 100, kangkong: 100, garlic: 5 }),
  meal('dinner', { rice: 80, 'chicken-breast': 100, kangkong: 100, patis: 5 }),
];
const rich = { foods, pantry: [], budget_centavos: 1_000_000, targets: TARGETS, people: 1 };
const sum = (meals: DayMeal[], people = 1) => addMacros(meals.map((m) => ({ ...m, servings: people })), foods);
const qty = (meals: DayMeal[], id: string) => meals.flatMap((m) => m.ingredients).filter((i) => i.ingredient_id === id).map((i) => i.qty);

test('the four meals share the day as 25, 35, 30 and 10 percent', () => {
  assert.deepEqual(['breakfast', 'lunch', 'dinner', 'snack'].map((m) => dayShare([m])), [25, 35, 30, 10]);
  assert.equal(dayShare(['breakfast', 'lunch', 'dinner', 'snack']), 100);
  assert.equal(dayShare(['breakfast', 'lunch', 'dinner']), 90);
  assert.deepEqual(shareOf(TARGETS, 35), { ...NONE, target_kcal: 875, target_protein_g: 53 });
});

test('calories come within 5% of the share, and then the protein is reached', () => {
  const total = sum(fitPortions(DAY(), [], rich));
  assert.ok(Math.abs(total.kcal - 2250) <= 0.05 * 2250, String(total.kcal));
  assert.ok(total.protein_g >= 135, String(total.protein_g));
});
test('calories win when both cannot be reached', () => {
  const total = sum(fitPortions(DAY(), [], { ...rich, targets: { ...NONE, target_kcal: 1000, target_protein_g: 300 } }));
  assert.ok(Math.abs(total.kcal - 900) <= 45, String(total.kcal));
  assert.ok(total.protein_g < 270);
});
test('one meal of a day gets its own share only', () => {
  const total = sum(fitPortions([DAY()[1]], [], rich));
  assert.ok(Math.abs(total.kcal - 875) <= 0.05 * 875, String(total.kcal));
});
test('a swap fits the new meal around the meals that stay, and does not change them', () => {
  const [breakfast, lunch, dinner] = DAY();
  const kept = [breakfast, dinner];
  const before = structuredClone(kept);
  const fitted = fitPortions([lunch], kept, { ...rich, targets: { ...NONE, target_kcal: 1300 } });
  assert.deepEqual(kept, before);
  assert.ok(Math.abs(sum([...kept, ...fitted]).kcal - 1170) <= 0.05 * 1170);
});
test('oil, spices, salt and patis never grow, and every amount stays in its bounds', () => {
  const fitted = fitPortions(DAY(), [], { ...rich, targets: { ...NONE, target_kcal: 9000, target_protein_g: 900 } });
  assert.deepEqual(['oil-palm', 'garlic', 'patis'].flatMap((id) => qty(fitted, id)), [5, 5, 5]);
  for (const { ingredient_id, qty: amount } of fitted.flatMap((m) => m.ingredients)) {
    assert.ok(Number.isInteger(amount) && amount <= portionBounds(foods.find((f) => f.id === ingredient_id)!).max, ingredient_id);
  }
});
test('oversized amounts are cut also without targets, and the rest is left alone', () => {
  const [big] = capPortions([meal('lunch', { rice: 900, 'oil-palm': 200, salt: 100, 'egg-medium': 12, kangkong: 1 })], foods, 1);
  assert.deepEqual(big.ingredients.map((i) => i.qty), [160, 15, 5, 4, 1]);
  assert.deepEqual(fitPortions(DAY(), [], { ...rich, targets: NONE }), DAY());
});
test('near-empty amounts become a real portion when there are targets', () => {
  const [small] = fitPortions([meal('lunch', { rice: 1, 'chicken-breast': 1 })], [], rich);
  assert.ok(small.ingredients.every((i) => i.qty >= 40));
});
test('the budget is never passed, and a plan over it is made smaller', () => {
  const cost = (meals: DayMeal[]) => planCost(meals, foods, [], 0).total_centavos;
  for (const budget_centavos of [9900, 9400, 8900]) {
    const fitted = fitPortions(DAY(), [], { ...rich, budget_centavos });
    assert.ok(cost(fitted) <= budget_centavos, `${cost(fitted)} of ${budget_centavos}`);
  }
});
test('with a small budget no day is left behind', () => {
  const week = [1, 2, 3].flatMap((day) => DAY().map((m) => ({ ...m, day })));
  const fitted = fitPortions(week, [], { ...rich, budget_centavos: 14000 });
  const days = [1, 2, 3].map((day) => sum(fitted.filter((m) => m.day === day)).kcal);
  assert.ok(Math.max(...days) - Math.min(...days) < 300, days.join());
});
test('28 meals are fitted in well under a second', () => {
  const week = [1, 2, 3, 4, 5, 6, 7].flatMap((day) => [...DAY(), meal('snack', { 'egg-medium': 1, rice: 40 })].map((m) => ({ ...m, day })));
  const began = performance.now();
  fitPortions(week, [], { ...rich, budget_centavos: 40000 });
  assert.ok(performance.now() - began < 1000, `${performance.now() - began} ms`);
});

const match = (meals: DayMeal[], change = {}) => dayMatch(1, meals, { ...rich, ...change });
test('a day that fits has no shortfall, and no targets means nothing to compare', () => {
  assert.equal(match(fitPortions(DAY(), [], rich))!.short, null);
  assert.equal(match(DAY(), { targets: NONE }), null);
});
test('a shortfall names the budget when only money is missing', () => {
  const tight = { budget_centavos: 9900 };
  const { short } = match(fitPortions(DAY(), [], { ...rich, ...tight }), tight)!;
  assert.ok(short!.kcal < 0 || short!.protein_g > 0);
  assert.deepEqual(short!.reasons, ['budget']);
});
test('a shortfall names the portions when every food is at its limit', () => {
  const big = { targets: { ...NONE, target_kcal: 9000 } };
  const { short } = match(fitPortions(DAY(), [], { ...rich, ...big }), big)!;
  assert.ok(short!.kcal < -4000);
  assert.deepEqual(short!.reasons, ['portions']);
});
test('a shortfall names the calories when more protein would pass them', () => {
  const lean = { targets: { ...NONE, target_kcal: 1000, target_protein_g: 300 } };
  assert.deepEqual(match(fitPortions(DAY(), [], { ...rich, ...lean }), lean)!.short!.reasons, ['calories']);
});
test('a food without macros is a reason, and the total is "at least"', () => {
  const day = [...DAY().slice(0, 2), meal('dinner', { kamias: 100 })];
  const found = match(day)!;
  assert.equal(found.total.atLeast, true);
  assert.ok(found.short!.reasons.includes('unknown'));
});
test('a plan that was not fitted says so, and gym meals keep their amounts', () => {
  assert.deepEqual(match(DAY())!.short!.reasons, ['refit']);
  const gym = DAY().map((m) => ({ ...m, dish_id: 'gym' }));
  assert.deepEqual(match(gym)!.short!.reasons, ['gym']);
});
test('too many calories are reported too', () => {
  const { short } = match(DAY(), { targets: { ...NONE, target_kcal: 800 } })!;
  assert.ok(short!.kcal > 0);
});
test('a food that is gone from the list does not stop the screen', () => {
  assert.ok(match([...DAY(), meal('snack', { gone: 5 })])!.short!.reasons.includes('unknown'));
});
