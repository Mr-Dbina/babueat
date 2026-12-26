// Turns the price files in data/ into supabase/seed.sql.
// Run: node scripts/build_seed.ts
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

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

/** The rows of ingredients, price_sources and official_prices, exactly as the database should hold them. */
export function readCatalog() {
  const ingredients = rows('data/ingredients.csv').map((r) => ({
    id: r.id,
    name: r.name,
    market: r.market,
    food_group: r.food_group,
    unit: r.unit,
    price_qty: r.price_qty ? wholeNumber(r.price_qty, r.id) : null,
    buy_step: r.buy_step ? wholeNumber(r.buy_step, r.id) : null,
    allergens: r.allergens ? r.allergens.split('|') : [],
  }));
  const price_sources = rows('data/prices/sources.csv')
    .map(({ id, name, area, report_date, price_kind, url }) => ({ id, name, area, report_date, price_kind, url }));
  const official_prices = rows('data/prices/official_prices.csv').map((r) => ({
    ingredient_id: r.ingredient_id,
    price_source_id: r.source_id,
    price_centavos: wholeNumber(r.price_centavos, r.ingredient_id),
  }));
  return { ingredients, price_sources, official_prices };
}

type Value = string | number | null | string[];
const text = (value: string) => `'${value.replaceAll("'", "''")}'`;
const sql = (value: Value): string => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return text(`{${value.join(',')}}`);
  return typeof value === 'number' ? String(value) : text(value);
};

function upsert(table: string, key: string[], list: Record<string, Value>[]) {
  const columns = Object.keys(list[0]);
  const updates = columns.filter((c) => !key.includes(c)).map((c) => `${c} = excluded.${c}`);
  return `insert into public.${table} (${columns.join(', ')}) values
${list.map((row) => `  (${columns.map((c) => sql(row[c])).join(', ')})`).join(',\n')}
on conflict (${key.join(', ')}) do update set ${updates.join(', ')};
`;
}

export function buildSeed() {
  const { ingredients, price_sources, official_prices } = readCatalog();
  return `-- Made by scripts/build_seed.ts from data/. Do not edit by hand. Safe to run again.

${upsert('price_sources', ['id'], price_sources)}
${upsert('ingredients', ['id'], ingredients)}
${upsert('official_prices', ['ingredient_id', 'price_source_id'], official_prices)}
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
  const { ingredients, official_prices } = readCatalog();
  console.log(`Wrote supabase/seed.sql: ${ingredients.length} ingredients, ${official_prices.length} official prices.`);
}
