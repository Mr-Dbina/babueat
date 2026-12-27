import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ALLERGENS, allergensInText } from '../supabase/functions/_shared/budget.ts';
import { buildSeed, readCatalog } from './build_seed.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const migrations = readdirSync(new URL('../supabase/migrations/', import.meta.url))
  .map((file) => read(`supabase/migrations/${file}`)).join('\n');

test('supabase/seed.sql is up to date with the price files', () => {
  assert.equal(read('supabase/seed.sql'), buildSeed());
});

test('139 ingredients have one official price each, and the other 117 have none', () => {
  const { ingredients, official_prices } = readCatalog();
  const priced = new Set(official_prices.map((p) => p.ingredient_id));
  assert.equal(official_prices.length, 139);
  assert.equal(priced.size, 139);
  assert.equal(ingredients.length, 256);
  assert.equal(new Set(ingredients.map((i) => i.id)).size, 256);
  assert.equal(new Set(ingredients.map((i) => i.name.toLowerCase())).size, 256);
  // An official price needs the amount it is for. A loose food without one still knows its step.
  for (const i of ingredients) {
    if (priced.has(i.id)) assert.ok(i.price_qty, i.id);
    assert.equal(i.price_qty === null, i.buy_step === null, i.id);
    assert.ok(!i.id.startsWith('own-'), i.id);
  }
});

test('the database accepts exactly the allergens the budget code knows', () => {
  // The two lists of phase 1, then what replaced them: one for households and one for the food tags.
  const lists = [...migrations.matchAll(/(?:<@|any \()\s*array\[(.*?)\]/gs)].map((m) => m[1].match(/[a-z-]+/g));
  const first = ALLERGENS.slice(0, 8);
  assert.deepEqual(lists, [first, first, ALLERGENS, ALLERGENS]);
});

test('a food whose name has the word of an allergen is tagged with it', () => {
  for (const { id, name, allergens } of readCatalog().ingredients) {
    for (const found of allergensInText(name, ALLERGENS)) assert.ok(allergens.includes(found), `${id}: ${found}`);
  }
});

test('money columns are integers and every table has row-level security', () => {
  const money = [...migrations.matchAll(/^\s+(\w+_centavos) (\w+)/gm)];
  assert.equal(money.length, 5);
  for (const [, column, type] of money) assert.equal(type, 'integer', column);
  const tables = [...migrations.matchAll(/create table public\.(\w+)/g)].map((m) => m[1]);
  assert.equal(tables.length, 11);
  for (const table of tables) assert.ok(migrations.includes(`alter table public.${table} enable row level security;`), table);
});
