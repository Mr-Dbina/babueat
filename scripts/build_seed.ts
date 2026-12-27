// Turns the food, macro, price and dish files in data/ into supabase/seed.sql.
// Run: node scripts/build_seed.ts
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import type { DishIngredient } from '../supabase/functions/_shared/dish.ts';

const root = new URL('../', import.meta.url);

function rows(path: string): Record<string, string>[] {
  const [head, ...lines] = readFileSync(new URL(path, root), 'utf8').trim().split(/\r?\n/)
    .map((line) => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => m[1]?.replaceAll('""', '"') ?? m[2]));
  return lines.map((cells) => {
    assert.equal(cells.length, head.length, `${path}: wrong number of columns in ${cells[0]}`);
    return Object.fromEntries(head.map((key, i) => [key, cells[i]]));
  });
}

function wholeNumber(text: string, where: string) {
  assert.match(text, /^[1-9]\d*$/, `${where}: "${text}" is not a whole number above zero`);
  return Number(text);
}

type DishFile = {
  id: string; name: string; category: string; minutes: number; steps: string[]; cut_note: string | null; equipment: string[][]; source: string;
  /** What the PDF says for 80 kg. Only the tests use it. */
  pdf_80kg: Record<'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fiber_g', number>;
  ingredients: DishIngredient[];
};
export const readDishFile = (): DishFile[] => JSON.parse(readFileSync(new URL('data/dishes.json', root), 'utf8'));

/** The rows of every table that the app only reads, exactly as the database should hold them. */
export function readCatalog() {
  const numbers = new Map(rows('data/nutrition.csv').map((r) => [r.ingredient_id, r]));
  const macro = (text: string, where: string) => {
    if (!text) return null;
    assert.match(text, /^\d+(\.\d)?$/, `${where}: "${text}" is not a number`);
    return Number(text);
  };
  function readMacros(id: string) {
    const m = numbers.get(id);
    assert.ok(m, `${id} is not in data/nutrition.csv`);
    return {
      kcal: macro(m.kcal, id), protein_g: macro(m.protein_g, id), carbs_g: macro(m.carbs_g, id), fat_g: macro(m.fat_g, id), fiber_g: macro(m.fiber_g, id),
      macro_source: m.macro_source || null, macro_ref: m.macro_ref || null, macro_estimated: m.macro_estimated === 'yes',
      edible_pct: macro(m.edible_pct, id),
    };
  }
  const ingredients = rows('data/ingredients.csv').map((r) => ({
    id: r.id,
    name: r.name,
    market: r.market,
    food_group: r.food_group,
    unit: r.unit,
    price_qty: r.price_qty ? wholeNumber(r.price_qty, r.id) : null,
    buy_step: r.buy_step ? wholeNumber(r.buy_step, r.id) : null,
    allergens: r.allergens ? r.allergens.split('|') : [],
    ...readMacros(r.id),
  }));
  const price_sources = rows('data/prices/sources.csv')
    .map(({ id, name, area, report_date, price_kind, url }) => ({ id, name, area, report_date, price_kind, url }));
  const official_prices = rows('data/prices/official_prices.csv').map((r) => ({
    ingredient_id: r.ingredient_id,
    price_source_id: r.source_id,
    price_centavos: wholeNumber(r.price_centavos, r.ingredient_id),
  }));
  const file = readDishFile();
  const dishes = file.map(({ id, name, category, minutes, steps, cut_note, equipment, source }) =>
    ({ id, name, category, minutes, steps, cut_note, equipment, source }));
  const dish_ingredients = file.flatMap((d) => d.ingredients.map(({ ingredient_id, qty, cut_qty = null, scaled_qty = null }) =>
    ({ dish_id: d.id, ingredient_id, qty, cut_qty, scaled_qty })));
  return { ingredients, price_sources, official_prices, dishes, dish_ingredients };
}

type Value = string | number | boolean | null | string[] | number[] | string[][];
const text = (value: string) => `'${value.replaceAll("'", "''")}'`;
const sql = (value: Value): string => {
  if (value === null) return 'null';
  // A sentence can have commas and quotes, so only short words go in the {a,b} form.
  if (Array.isArray(value)) return value.every((v) => /^[\w-]+$/.test(String(v))) ? text(`{${value.join(',')}}`) : `array[${value.map(sql).join(', ')}]`;
  return typeof value !== 'string' ? String(value) : text(value);
};

function upsert(table: string, key: string[], list: Record<string, Value>[]) {
  // `equipment` is the only jsonb column.
  const columns = Object.keys(list[0]);
  const updates = columns.filter((c) => !key.includes(c)).map((c) => `${c} = excluded.${c}`);
  return `insert into public.${table} (${columns.join(', ')}) values
${list.map((row) => `  (${columns.map((c) => (c === 'equipment' ? text(JSON.stringify(row[c])) : sql(row[c]))).join(', ')})`).join(',\n')}
on conflict (${key.join(', ')}) do update set ${updates.join(', ')};
`;
}

export function buildSeed() {
  const { ingredients, price_sources, official_prices, dishes, dish_ingredients } = readCatalog();
  return `-- Made by scripts/build_seed.ts from data/. Do not edit by hand. Safe to run again.

${upsert('price_sources', ['id'], price_sources)}
${upsert('ingredients', ['id'], ingredients)}
${upsert('official_prices', ['ingredient_id', 'price_source_id'], official_prices)}
${upsert('dishes', ['id'], dishes)}
${upsert('dish_ingredients', ['dish_id', 'ingredient_id'], dish_ingredients)}
-- Drop a food that was taken out of a dish.
delete from public.dish_ingredients
where (dish_id, ingredient_id) not in (
${dish_ingredients.map((d) => `    (${text(d.dish_id)}, ${text(d.ingredient_id)})`).join(',\n')}
  );

-- Drop a price that was removed from one of these reports. Older reports are kept.
delete from public.official_prices
where price_source_id in (${price_sources.map((s) => text(s.id)).join(', ')})
  and (ingredient_id, price_source_id) not in (
${official_prices.map((p) => `    (${text(p.ingredient_id)}, ${text(p.price_source_id)})`).join(',\n')}
  );
`;
}

if (import.meta.main) {
  writeFileSync(new URL('supabase/seed.sql', root), buildSeed());
  const { ingredients, official_prices, dishes } = readCatalog();
  console.log(`Wrote supabase/seed.sql: ${ingredients.length} ingredients, ${official_prices.length} official prices, ${dishes.length} dishes.`);
}
