import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { REGION_NAMES } from '../../supabase/functions/_shared/budget.ts';
import { pricesFrom, regionOf } from './region.ts';

const at = (region: string | null, subregion: string | null = null, city: string | null = null, isoCountryCode: string | null = 'PH') =>
  regionOf({ region, subregion, city, isoCountryCode });

test('a province, a region name or a city gives the region', () => {
  assert.equal(at('Bicol', 'Albay', 'Legazpi City'), 'BICOL');
  assert.equal(at('Bicol Region'), 'BICOL');
  assert.equal(at('Metro Manila', null, 'Quezon City'), 'NCR');
  assert.equal(at('Quezon Province'), 'CALABARZON');
  assert.equal(at('Mountain Province'), 'CAR');
  assert.equal(at('Province of Cebu'), 'CENTRAL_VISAYAS');
  assert.equal(at(null, null, 'Parañaque'), 'NCR');
});

test('the province wins over an old region name', () => {
  assert.equal(at('Western Visayas', 'Negros Occidental'), 'NEGROS_ISLAND');
});

test('every region is found by its own name', () => {
  for (const [id, name] of Object.entries(REGION_NAMES)) assert.equal(at(name), id);
});

test('another country or an unknown place gives nothing', () => {
  assert.equal(at('California', 'Laguna', null, 'US'), null);
  assert.equal(at('Nowhere'), null);
  assert.equal(at(null), null);
});

test('the database accepts exactly these regions', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261229130000_regions_and_own_foods.sql', import.meta.url), 'utf8');
  const list = sql.match(/region in \(([\s\S]*?)\)/)![1].match(/[A-Z_]+/g)!;
  assert.deepEqual(list.toSorted(), ['PH', ...Object.keys(REGION_NAMES)].toSorted());
});

test('an unknown location is said plainly', () => {
  assert.match(pricesFrom('PH'), /not set/);
  assert.match(pricesFrom('BICOL'), /Prices for Bicol/);
});
