// Writes the equipment of the gym meals in data/dishes.json to the live project in .env.local, and nothing else. Safe to run again.
// It compares the foods, prices and recipes before and after. Run: node --env-file=.env.local scripts/tag_equipment.ts
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { readCatalog } from './build_seed.ts';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) throw new Error('Fill in the values in .env.local. See .env.example.');
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const OTHERS = [
  ['ingredients', '*', 'id'], ['official_prices', '*', 'ingredient_id'], ['dish_ingredients', '*', 'dish_id'],
  ['dishes', 'id, name, category, minutes, steps, cut_note, source', 'id'],
] as const;
const read = () => Promise.all(OTHERS.map(async ([table, columns, order]) => {
  const { data, error } = await db.from(table).select(columns).order(order);
  if (error) throw new Error(`${table}: ${error.message}`);
  return (data as unknown[]).map((row) => JSON.stringify(row)).sort();
}));

const before = await read();
const { dishes } = readCatalog();
const written = await Promise.all(dishes.map(async ({ id, equipment }) => {
  const { data, error } = await db.from('dishes').update({ equipment }).eq('id', id).select('id, equipment');
  if (error) throw new Error(`${id}: ${error.message}`);
  assert.deepEqual(data, [{ id, equipment }]);
  return id;
}));
const after = await read();
for (const [i, [table]] of OTHERS.entries()) assert.deepEqual(after[i], before[i], `${table} changed`);
console.log(`${written.length} gym meals tagged. Unchanged: ${OTHERS.map(([table], i) => `${before[i].length} ${table}`).join(', ')}.`);
