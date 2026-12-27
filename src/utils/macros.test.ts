import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addMacros, dayLines, fiberLine, foodMacros, macroLine, targetLine, UNKNOWN, type FoodMacros } from './macros.ts';

// Made-up numbers chosen for easy arithmetic.
const food = (id: string, unit: FoodMacros['unit'], kcal: number | null, protein_g: number | null, fiber_g: number | null = 1): FoodMacros =>
  ({ id, unit, kcal, protein_g, carbs_g: kcal === null ? null : 10, fat_g: kcal === null ? null : 2, fiber_g });
const foods = [food('rice', 'g', 400, 8), food('egg', 'pc', 70, 6, 0), food('milk', 'ml', 60, 3, null), food('kamias', 'g', null, null, null)];
const meal = (amounts: Record<string, number>, servings = 1) =>
  ({ ingredients: Object.entries(amounts).map(([ingredient_id, qty]) => ({ ingredient_id, qty })), servings });
const NONE = { target_kcal: null, target_protein_g: null, target_carbs_g: null, target_fat_g: null };

test('macros are for 100 g, 100 ml or 1 piece, and for one person', () => {
  const t = addMacros([meal({ rice: 50, egg: 2 }), meal({ milk: 200, rice: 200 }, 2)], foods);
  assert.deepEqual([t.kcal, t.protein_g], [200 + 140 + 60 + 400, 4 + 12 + 3 + 8]);
  assert.equal(t.atLeast, false);
  assert.equal(t.fiberAtLeast, true);
  assert.match(fiberLine(t), /^At least /);
});
test('a food without macros makes the total "at least"', () => {
  const some = addMacros([meal({ egg: 1, kamias: 20 })], foods);
  assert.equal(macroLine(some), 'At least 70 kcal · 6 g protein · 10 g carbs · 2 g fat');
  assert.equal(dayLines(some, { ...NONE, target_kcal: 2800 })[0].text, 'at least 70 of 2,800 kcal');
  assert.equal(addMacros([meal({ gone: 1 })], foods).atLeast, true);
  assert.equal(macroLine(addMacros([meal({ egg: 1 })], foods)), '70 kcal · 6 g protein · 10 g carbs · 2 g fat');
});
test('nothing known is not shown as zero', () => {
  const t = addMacros([meal({ kamias: 20 })], foods);
  assert.equal(macroLine(t), UNKNOWN);
  assert.equal(dayLines(t, NONE)[1].text, 'unknown');
  assert.equal(foodMacros(foods[3]), 'Macros unknown');
});
test('a day is shown against the targets that are set', () => {
  const t = addMacros([meal({ egg: 20 })], foods);
  assert.deepEqual(dayLines(t, { ...NONE, target_protein_g: 150 }).map((l) => l.text), ['1,400 kcal', '120 of 150 g', '200 g', '40 g']);
  assert.equal(targetLine(NONE), null);
  assert.equal(targetLine({ ...NONE, target_kcal: 2800, target_fat_g: 0 }), '2,800 kcal · 0 g fat');
});
test('the details of a food name its amount', () => {
  assert.equal(foodMacros(foods[1]), '1 piece: 70 kcal · 6 g protein · 10 g carbs · 2 g fat · 0 g fiber');
  assert.equal(foodMacros(foods[2]), '100 ml: 60 kcal · 3 g protein · 10 g carbs · 2 g fat');
});
