// Loads the shared foods with their macros, and the gym meals, into the live project in .env.local. Safe to run again.
// `supabase db push --include-seed` does not load an edited supabase/seed.sql a second time, so this does it.
// It never writes a price. Run: node --env-file=.env.local scripts/load_catalog.ts
import { createClient } from '@supabase/supabase-js';
import { readCatalog } from './build_seed.ts';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) throw new Error('Fill in the values in .env.local. See .env.example.');
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const { ingredients, dishes, dish_ingredients } = readCatalog();

for (const [table, onConflict, rows] of [
  ['ingredients', 'id', ingredients], ['dishes', 'id', dishes], ['dish_ingredients', 'dish_id,ingredient_id', dish_ingredients],
] as const) {
  const { error, count } = await db.from(table).upsert(rows as object[], { onConflict, count: 'exact' });
  if (error) throw new Error(`${table}: ${error.message}`);
  console.log(`${table}: ${count} rows written`);
}
// A food that was taken out of a dish.
for (const { id } of dishes) {
  const kept = dish_ingredients.filter((d) => d.dish_id === id).map((d) => d.ingredient_id);
  const { error } = await db.from('dish_ingredients').delete().eq('dish_id', id).not('ingredient_id', 'in', `(${kept.join(',')})`);
  if (error) throw new Error(`${id}: ${error.message}`);
}
