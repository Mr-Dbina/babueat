import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTY_FOOD, NO_ALLERGENS, readOwnFood } from './own-food.ts';

const FILLED = { ...EMPTY_FOOD, name: '  Tita’s  Longganisa ', sold: 'loose', allergens: [NO_ALLERGENS] };
const read = (change = {}) => readOwnFood({ ...FILLED, ...change }, ['Rice'], '1a2b3c4d');

test('an empty form names each missing answer', () => {
  assert.deepEqual(Object.keys(readOwnFood(EMPTY_FOOD, [], 'x').problems), ['name', 'sold', 'allergens']);
});

test('a loose food can be bought in steps of 100 g, and a pack only whole', () => {
  const loose = read().row!;
  assert.deepEqual([loose.name, loose.unit, loose.price_qty, loose.buy_step], ['Tita’s Longganisa', 'g', 1000, 100]);
  assert.match(loose.id, /^own-[a-z0-9-]{1,60}$/);
  assert.deepEqual([read({ sold: 'pack' }).row!.price_qty, read({ sold: 'bottle' }).row!.unit], [null, 'ml']);
  assert.match(read({ name: 'ñ'.repeat(60) }).row!.id, /^own-[a-z0-9-]{1,60}$/);
  assert.match(read({ name: '寿司' }).row!.id, /^own-[a-z0-9-]{1,60}$/);
});

test('an allergen in the name is tagged even when it was not chosen', () => {
  assert.deepEqual(read({ name: 'Peanut bar' }).row!.allergens, ['peanut']);
  assert.deepEqual(read({ allergens: ['milk', 'egg'] }).row!.allergens, ['milk', 'egg']);
});

test('the price is optional, but not half of it', () => {
  assert.equal(read().price, null);
  assert.deepEqual(read({ paid: '52.50', amount: '500' }).price, { price_centavos: 5250, price_qty: 500 });
  assert.ok(read({ paid: '52.50' }).problems.price);
});

test('nutrition is all or nothing, and has sensible limits', () => {
  assert.equal(read().row!.kcal, null);
  const full = read({ kcal: '250', protein: '12.5', carbs: '0', fat: '20' }).row!;
  assert.deepEqual([full.kcal, full.protein_g, full.carbs_g, full.fat_g], [250, 12.5, 0, 20]);
  assert.ok(read({ kcal: '250' }).problems.macros);
  assert.ok(read({ kcal: '250', protein: '101', carbs: '0', fat: '0' }).problems.macros);
});

test('a name that is already listed is refused', () => {
  assert.match(read({ name: 'RICE' }).problems.name!, /already/);
});
