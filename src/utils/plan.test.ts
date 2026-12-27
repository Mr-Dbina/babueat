import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { budgetLine, mealsByDay, requestPlan, requestPrice, requestRecipe, scaleQty } from './plan.ts';

const functions = (send: typeof fetch) => createClient('http://localhost', 'key', { global: { fetch: send } }).functions;
const answer = (status: number, body: unknown) => functions(async () => Response.json(body, { status }));
const SWAP = { swap_meal_id: 'x' };

test('requestPlan sends the answers once and finishes on success', async () => {
  const sent: unknown[] = [];
  await requestPlan(functions(async (_, init) => {
    sent.push(JSON.parse(String(init!.body)));
    return Response.json({ plan_id: 'p' });
  }), SWAP);
  assert.deepEqual(sent, [SWAP]);
});

test('requestPlan explains each answer from the server', async () => {
  const cases: [number, string, RegExp][] = [
    [401, 'not_signed_in', /Log in again/], [404, 'not_found', /replaced/], [409, 'already_running', /already being made/],
    [409, 'setup_changed', /allergies/], [422, 'no_ingredients', /Edit your setup/], [429, 'daily_limit', /10 .*today/],
    [502, 'bad_reply', /Nothing was saved/], [503, 'groq_busy', /Wait a minute/],
    [500, 'server_error', /^Error: Something went wrong/], [400, 'invalid_input', /^Error: Something went wrong/],
  ];
  for (const [status, code, text] of cases) await assert.rejects(requestPlan(answer(status, { code }), SWAP), text, code);
  await assert.rejects(requestPlan(functions(async () => new Response('<html>', { status: 502 })), SWAP), /^Error: Something went wrong/);
});

test('requestPlan tells a lost connection from a slow answer', async () => {
  await assert.rejects(requestPlan(functions(async () => { throw new TypeError('Network request failed'); }), SWAP), /Check your connection/);
  const slow = functions((_, init) => new Promise((_resolve, reject) => {
    init!.signal!.addEventListener('abort', () => reject(new Error('Aborted')));
  }));
  await assert.rejects(requestPlan(slow, SWAP, 20), /took too long/);
});

test('mealsByDay puts days and meals in order', () => {
  const meal = (day: number, name: string) => ({ day, meal: name });
  assert.deepEqual(mealsByDay([meal(2, 'lunch'), meal(1, 'dinner'), meal(1, 'breakfast'), meal(1, 'snack')]), [
    { day: 1, meals: [meal(1, 'breakfast'), meal(1, 'dinner'), meal(1, 'snack')] },
    { day: 2, meals: [meal(2, 'lunch')] },
  ]);
});

test('budgetLine shows the exact shortfall in pesos', () => {
  assert.deepEqual(budgetLine(123456, 100000), { short: true, text: '₱234.56 short' });
  assert.deepEqual(budgetLine(90000, 100000), { short: false, text: '₱100.00 left' });
  assert.deepEqual(budgetLine(100000, 100000), { short: false, text: '₱0.00 left' });
});

test('requestRecipe and requestPrice return the answer, and explain an error', async () => {
  const recipe = { dish: 'Lugaw', servings: 2, ingredients: [], steps: ['Boil.'] };
  assert.deepEqual(await requestRecipe(answer(200, recipe), 'x'), recipe);
  await assert.rejects(requestRecipe(answer(429, { code: 'recipe_limit' }), 'x'), /30 new recipes/);
  await assert.rejects(requestRecipe(answer(409, { code: 'meal_changed' }), 'x'), /was swapped/);
  const price = { household_id: 'x', ingredient_id: 'rice', price_centavos: 100, price_qty: 1 };
  assert.deepEqual(await requestPrice(answer(200, { total_centavos: 5 }), price), { total_centavos: 5 });
  await assert.rejects(requestPrice(answer(409, { code: 'already_running' }), price), /price is being saved/);
});

test('scaleQty follows the servings and never gives nothing', () => {
  assert.equal(scaleQty(200, 2, 4, 'g'), 400);
  assert.equal(scaleQty(100, 3, 1, 'g'), 33);
  assert.equal(scaleQty(3, 2, 1, 'pc'), 1.5);
  assert.equal(scaleQty(1, 12, 1, 'pc'), 0.5);
  assert.equal(scaleQty(1, 12, 1, 'ml'), 1);
  // A meal without a saved size.
  assert.equal(scaleQty(200, 0, 2, 'g'), 400);
});
