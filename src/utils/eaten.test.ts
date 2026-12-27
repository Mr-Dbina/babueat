import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eatenPart, eatenSummary, equipmentLines, reasonLines, shortLine, withEaten } from './eaten.ts';
import { problemText } from './messages.ts';
import { shareOf } from '../../supabase/functions/_shared/match.ts';

const foods = [{ id: 'rice', unit: 'g', kcal: 400, protein_g: 10, carbs_g: 80, fat_g: 1, fiber_g: 1 }, { id: 'kamias', unit: 'g', kcal: null }];
const meal = (id: string, food: string, eaten_at: string | null) => ({ id, ingredients: [{ ingredient_id: food, qty: 100 }], servings: 1, eaten_at });
const NONE = { target_kcal: null, target_protein_g: null, target_carbs_g: null, target_fat_g: null };
const TARGETS = shareOf({ ...NONE, target_kcal: 2000, target_protein_g: 100 }, 90);

test('a tap shows at once, and taking it out of `pending` rolls it back', () => {
  const meals = [meal('a', 'rice', null), meal('b', 'rice', '2026-12-27T00:00:00Z')];
  assert.deepEqual(withEaten(meals, { a: true, b: false }).map((m) => m.eaten), [true, false]);
  assert.deepEqual(withEaten(meals, {}).map((m) => m.eaten), [false, true]);
});
test('only eaten meals count, against the share of the day', () => {
  const meals = withEaten([meal('a', 'rice', 'x'), meal('b', 'rice', null)], {});
  assert.equal(eatenSummary(meals, foods, TARGETS), '1 of 2 meals eaten: 400 of 1,800 kcal · 10 of 90 g protein');
  assert.equal(eatenPart(meals, foods, TARGETS), 400 / 1800);
});
test('without targets there is no goal and no bar, and nothing eaten is zero', () => {
  const meals = withEaten([meal('a', 'rice', null)], {});
  assert.equal(eatenSummary(meals, foods, NONE), '0 of 1 meals eaten: 0 kcal · 0 g protein');
  assert.equal(eatenPart(meals, foods, NONE), null);
});
test('an eaten food without macros makes the total "at least", and an uneaten one does not', () => {
  const eaten = withEaten([meal('a', 'rice', 'x'), meal('b', 'kamias', 'x')], {});
  assert.equal(eatenSummary(eaten, foods, NONE), '2 of 2 meals eaten: at least 400 kcal · at least 10 g protein');
  assert.doesNotMatch(eatenSummary(withEaten([meal('a', 'rice', 'x'), meal('b', 'kamias', null)], {}), foods, NONE), /at least/);
});
test('the bar never passes its end', () => {
  const meals = withEaten(Array.from({ length: 9 }, (_, i) => meal(String(i), 'rice', 'x')), {});
  assert.equal(eatenPart(meals, foods, TARGETS), 1);
});

const short = (kcal: number, protein_g: number) => ({ kcal, protein_g, reasons: [] });
test('a shortfall is written with its numbers', () => {
  assert.equal(shortLine(short(-300, 15)), '300 kcal under · 15 g protein under');
  assert.equal(shortLine(short(1250, 0)), '1,250 kcal over');
  assert.equal(shortLine(short(0, 4)), '4 g protein under');
});
test('each reason has its own sentence, and the budget names the money', () => {
  const lines = reasonLines(['unknown', 'budget', 'portions', 'calories', 'gym', 'refit'], 39820, 40000);
  assert.equal(new Set(lines).size, 6);
  assert.match(lines[0], /at least/);
  assert.match(lines[1], /₱398\.20 of ₱400/);
});

test('missing equipment is named as the setup names it', () => {
  assert.deepEqual(equipmentLines([['stove', 'induction-cooker'], ['oven', 'baking-oven']]), ['Needs one of: Stove, Induction cooker', 'Needs one of: Oven toaster, Oven']);
  assert.deepEqual(equipmentLines([['stove']]), ['Needs: Stove']);
  assert.deepEqual(equipmentLines([]), []);
  assert.match(problemText({ code: 'dish_equipment' }), /equipment/);
});
