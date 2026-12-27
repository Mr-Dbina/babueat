import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDate, groupGroceries, priceLine, withPending } from './groceries.ts';

const foods = [
  { id: 'soy-sauce', name: 'Soy sauce', market: 'supermarket' as const },
  { id: 'rice', name: 'Rice', market: 'palengke' as const },
  { id: 'egg', name: 'Egg', market: 'palengke' as const },
];
const item = (ingredient_id: string, ticked = false) => ({ ingredient_id, ticked });

test('groceries are split into Palengke and Supermarket, sorted by name', () => {
  const groups = groupGroceries([item('soy-sauce'), item('rice'), item('egg')], foods);
  assert.deepEqual(groups.map((g) => [g.label, g.rows.map((r) => r.food.id)]), [['Palengke', ['egg', 'rice']], ['Supermarket', ['soy-sauce']]]);
});
test('a market with nothing to buy is left out', () => {
  assert.deepEqual(groupGroceries([item('rice')], foods).map((g) => g.market), ['palengke']);
  assert.deepEqual(groupGroceries([], foods), []);
});

test('a tap shows at once, and goes back when it was refused', () => {
  const saved = [item('rice'), item('egg', true)];
  assert.deepEqual(withPending(saved, { rice: true, egg: false }), [item('rice', true), item('egg', false)]);
  assert.deepEqual(withPending(saved, {}), saved);
});

test('dates and prices are written for people', () => {
  assert.equal(formatDate('2026-12-24'), '24 Dec 2026');
  assert.equal(formatDate('2026-05-01'), '1 May 2026');
  const price = { price_centavos: 4550, price_qty: 1000, buy_step: 100, label: 'Your price', date: '2026-12-24' };
  assert.equal(priceLine(price, 'g'), '₱45.50 for 1,000 g');
});
