import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HouseholdPrice, Region } from './budget.ts';
import { PlanError, type PlanMeal } from './plan.ts';
import { manilaDay, readPrice, savePrice, type PriceStore } from './price.ts';

// Made-up numbers chosen for easy arithmetic. They are test inputs, not app prices.
const HOME = '11111111-1111-4111-8111-111111111111';
const BODY = { household_id: HOME, ingredient_id: 'rice', price_centavos: 6000, price_qty: 1000 };
const meals: PlanMeal[] = [{ day: 1, meal: 'lunch', dish: 'Toyo rice', ingredients: [{ ingredient_id: 'rice', qty: 200 }, { ingredient_id: 'soy-sauce', qty: 20 }] }];
const loaded = {
  setup: { region: 'NCR' as Region, people: 2, appliances: ['stove'], diet: null, allergies: [] as string[], dislikes: [] as string[] },
  ingredients: [
    { id: 'rice', name: 'Rice', unit: 'g', price_qty: 1000, buy_step: 100, allergens: [] },
    { id: 'soy-sauce', name: 'Soy sauce', unit: 'ml', price_qty: 350, buy_step: 350, allergens: ['soy', 'wheat'] },
    { id: 'tofu', name: 'Tofu', unit: 'g', price_qty: null, buy_step: null, allergens: ['soy'] },
  ],
  official: [
    { ingredient_id: 'rice', area: 'NCR' as const, price_centavos: 5000, report_date: '2026-12-24' },
    { ingredient_id: 'soy-sauce', area: 'PH' as const, price_centavos: 2000, report_date: '2026-05-11' },
  ],
  household: [] as HouseholdPrice[], pantry: [], meals: meals as PlanMeal[] | null,
};
const code = (expected: string) => (e: unknown) => e instanceof PlanError && e.code === expected;
// 28 December in Manila, still the 27th in UTC.
const NOW = new Date('2026-12-27T16:30:00Z');

function store(change: Partial<typeof loaded> = {}, fail = false) {
  const saved: { price: HouseholdPrice; costs: Parameters<PriceStore['save']>[2] }[] = [];
  let running = false;
  const db: PriceStore = {
    isMember: async (_, user) => user === 'ana',
    start: async () => {
      if (running) throw new PlanError('already_running');
      running = true;
      return 'request-1';
    },
    load: async () => ({ ...loaded, ...change }),
    save: async (_, price, costs) => {
      if (fail) throw new PlanError('server_error');
      saved.push({ price, costs });
      running = false;
    },
    finish: async () => { running = false; },
  };
  return { db, saved, isRunning: () => running };
}

test('an own price changes the cost of that food and the total', async () => {
  const { db, saved } = store();
  // Rice 200 g at 60.00 a kilo is 12.00, and one bottle is 20.00.
  assert.equal(await savePrice(BODY, 'ana', db, NOW), 3200);
  assert.deepEqual(saved, [{
    price: { ingredient_id: 'rice', region: 'NCR', price_centavos: 6000, price_qty: 1000, paid_on: '2026-12-28' },
    costs: {
      total_centavos: 3200,
      groceries: [
        { ingredient_id: 'rice', buy_qty: 200, cost_centavos: 1200, price_label: 'Your price', price_date: '2026-12-28' },
        { ingredient_id: 'soy-sauce', buy_qty: 350, cost_centavos: 2000, price_label: 'Suggested price', price_date: '2026-05-11' },
      ],
    },
  }]);
});
test('another pack size changes the amount to buy', async () => {
  const { db, saved } = store();
  assert.equal(await savePrice({ ...BODY, ingredient_id: 'soy-sauce', price_centavos: 5000, price_qty: 1000 }, 'ana', db, NOW), 6000);
  assert.equal(saved[0].costs!.groceries[1].buy_qty, 1000);
});
test('a second price on the same day replaces the first', async () => {
  const older = [{ ingredient_id: 'rice', region: 'NCR' as const, price_centavos: 9000, price_qty: 1000, paid_on: '2026-12-28' }];
  assert.equal(await savePrice(BODY, 'ana', store({ household: older }).db, NOW), 3200);
});
test('without a plan, or for a food outside it, the price is still saved', async () => {
  const none = store({ meals: null });
  assert.equal(await savePrice({ ...BODY, ingredient_id: 'tofu' }, 'ana', none.db, NOW), null);
  assert.equal(none.saved[0].costs, null);
  assert.equal(await savePrice({ ...BODY, ingredient_id: 'tofu' }, 'ana', store().db, NOW), 3000);
});
test('a new allergy or dislike does not stop a price from being saved', async () => {
  const setup = { ...loaded.setup, allergies: ['soy'], dislikes: ['rice'] };
  assert.equal(await savePrice(BODY, 'ana', store({ setup }).db, NOW), 3200);
});
test('a planned food without a price in the new region needs a new plan', async () => {
  const withTofu = [{ ...meals[0], ingredients: [{ ingredient_id: 'tofu', qty: 100 }] }];
  const { db, saved, isRunning } = store({ meals: withTofu });
  await assert.rejects(savePrice(BODY, 'ana', db, NOW), code('setup_changed'));
  assert.deepEqual([saved.length, isRunning()], [0, false]);
});
test('bad input, another household, unknown food and a huge total are refused', async () => {
  const bad = [null, 'x', {}, ...[
    { household_id: 'x' }, { ingredient_id: 5 }, { price_centavos: 0 }, { price_centavos: 1.5 }, { price_centavos: '100' }, { price_centavos: 1e12 },
    { price_qty: 0 }, { price_qty: -1 }, { price_qty: 1e6 },
  ].map((change) => ({ ...BODY, ...change }))];
  for (const body of bad) assert.throws(() => readPrice(body), code('invalid_input'), JSON.stringify(body));
  await assert.rejects(savePrice(BODY, 'ben', store().db, NOW), code('not_found'));
  for (const change of [{ ingredient_id: 'truffle' }, { price_centavos: 999_999_999, price_qty: 1 }]) {
    const { db, isRunning } = store();
    await assert.rejects(savePrice({ ...BODY, ...change }, 'ana', db, NOW), code('invalid_input'));
    assert.equal(isRunning(), false);
  }
});
test('a price waits for a running plan, and a failed save frees the slot', async () => {
  const { db } = store();
  await db.start(HOME);
  await assert.rejects(savePrice(BODY, 'ana', db, NOW), code('already_running'));
  const failing = store({}, true);
  await assert.rejects(savePrice(BODY, 'ana', failing.db, NOW), code('server_error'));
  assert.equal(failing.isRunning(), false);
});
test('manilaDay changes at midnight in Manila', () => {
  assert.equal(manilaDay(new Date('2026-12-27T15:59:59Z')), '2026-12-27');
  assert.equal(manilaDay(new Date('2026-12-27T16:00:00Z')), '2026-12-28');
});
