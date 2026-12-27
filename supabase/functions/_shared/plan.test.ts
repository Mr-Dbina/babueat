import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Ingredient, Region } from './budget.ts';
import { askGroq, choosePlan, foodsToOffer, generatePlan, PlanError, readRequest, type Ask, type Job, type PlanMeal, type Store } from './plan.ts';

// Made-up numbers chosen for easy arithmetic. They are test inputs, not app prices.
const ingredient = (id: string, price_qty: number, buy_step: number, allergens: string[] = []): Ingredient => ({ id, name: id, price_qty, buy_step, allergens });
const ingredients = [
  ingredient('rice', 1000, 100), ingredient('chicken', 1000, 100), ingredient('egg', 1, 1, ['egg']),
].map((i) => ({ ...i, unit: i.id === 'egg' ? 'pc' : 'g' }));
const official = ([['rice', 5000], ['chicken', 20000], ['egg', 900]] as const)
  .map(([ingredient_id, price_centavos]) => ({ ingredient_id, area: 'NCR' as const, price_centavos, report_date: '2026-12-24' }));
const meal = (dish: string, amounts: Record<string, number>, day = 1, name: PlanMeal['meal'] = 'lunch'): PlanMeal =>
  ({ day, meal: name, dish, ingredients: Object.entries(amounts).map(([ingredient_id, qty]) => ({ ingredient_id, qty })) });

const job = (change: Partial<Job> = {}, allergies: string[] = [], dislikes: string[] = []): Job => ({
  setup: { region: 'NCR' as Region, people: 2, appliances: ['stove'], diet: null, allergies, dislikes },
  ingredients, official, household: [], pantry: [], budget_centavos: 10000, days: 1,
  slots: [{ day: 1, meal: 'lunch' }], kept: [], replaced: null, ...change,
});
const reply = (...meals: PlanMeal[]) => JSON.stringify(Object.fromEntries(meals.map(({ day, meal, ...rest }) => [`day${day}_${meal}`, rest])));
const odd = (value: unknown) => JSON.stringify({ day1_lunch: value });
const RICE = meal('Plain rice', { rice: 200 }); // 10.00
const CHICKEN = meal('Tinola', { chicken: 1000 }); // 200.00, which is 100.00 over
const EGG = meal('Fried rice', { rice: 200, egg: 2 });

/** Answers in order. An Error is thrown. `asked` keeps the prompts. */
function groq(...answers: (string | Error)[]) {
  const asked: string[] = [];
  const ask: Ask = async (request) => {
    asked.push(request.messages[0].content);
    const next = answers[asked.length - 1];
    if (next === undefined) throw new Error('asked too often');
    if (next instanceof Error) throw next;
    return next;
  };
  return { ask, asked };
}
const code = (expected: string) => (e: unknown) => e instanceof PlanError && e.code === expected;

/** The database, with the same rules as start_plan_request and save_plan. */
function store(theJob = job()) {
  const saved: unknown[] = [];
  let running = false;
  const db: Store = {
    householdOfMeal: async (id) => (id === MEAL_ID ? HOME : null),
    isMember: async (_, user) => user === 'ana',
    start: async () => {
      if (running) throw new PlanError('already_running');
      running = true;
      return 'request-1';
    },
    load: async () => theJob,
    save: async (_, plan) => {
      saved.push(plan);
      running = false;
      return `plan-${saved.length}`;
    },
    finish: async () => { running = false; },
  };
  return { db, saved, isRunning: () => running };
}
const HOME = '11111111-1111-4111-8111-111111111111';
const MEAL_ID = '22222222-2222-4222-8222-222222222222';
const BODY = { household_id: HOME, budget_centavos: 10000, days: 1, meals: ['lunch'] };

test('readRequest accepts a new plan or a swap', () => {
  assert.deepEqual(readRequest(BODY), BODY);
  assert.deepEqual(readRequest({ swap_meal_id: MEAL_ID }), { swap_meal_id: MEAL_ID });
});
test('readRequest refuses everything else', () => {
  const bad = [
    null, 'x', [], {}, { swap_meal_id: 'x' }, { swap_meal_id: null },
    ...[
      { household_id: 'x' }, { budget_centavos: 0 }, { budget_centavos: 1.5 }, { budget_centavos: '100' }, { budget_centavos: 1e12 },
      { days: 0 }, { days: 8 }, { days: 1.5 }, { meals: [] }, { meals: ['brunch'] }, { meals: ['lunch', 'lunch'] }, { meals: 'lunch' },
    ].map((change) => ({ ...BODY, ...change })),
  ];
  for (const body of bad) assert.throws(() => readRequest(body), code('invalid_input'), JSON.stringify(body));
});

test('a good reply is costed by the code and asked for once', async () => {
  const { ask, asked } = groq(reply(RICE));
  const plan = await choosePlan(job(), ask);
  assert.equal(asked.length, 1);
  assert.deepEqual(plan, {
    meals: [RICE], total_centavos: 1000,
    groceries: [{ ingredient_id: 'rice', buy_qty: 200, cost_centavos: 1000, price_label: 'Metro Manila price', price_date: '2026-12-24' }],
  });
});
test('Groq is offered only safe, liked and priced food, and told about the household', async () => {
  let sent = '';
  await choosePlan(job({ official: official.filter((p) => p.ingredient_id !== 'chicken') }, ['egg']), async (request) => {
    sent = JSON.stringify(request);
    return reply(RICE);
  });
  assert.match(sent, /rice \| ₱50\.00 for 1000 g/);
  assert.match(sent, /2 people/);
  assert.doesNotMatch(sent, /chicken/);
});

// TEST-1
test('TEST-1: an allergen in both replies is refused', async () => {
  const { ask, asked } = groq(reply(EGG), reply(EGG));
  await assert.rejects(choosePlan(job({}, ['egg']), ask), code('bad_reply'));
  assert.equal(asked.length, 2);
});
test('TEST-1: an allergen named only in the dish is refused', async () => {
  const named = { ...RICE, dish: 'Rice with itlog' };
  await assert.rejects(choosePlan(job({}, ['egg']), groq(reply(named), reply(named)).ask), code('bad_reply'));
});
test('new presets and typed allergies are enforced, and Groq reads them by name', async () => {
  for (const [allergy, dish] of [['garlic', 'Sinangag'], ['tree-nuts', 'Cashew rice'], ['mollusks', 'Rice with squid'], ['other:ginger', 'Ginger rice']]) {
    const named = { ...RICE, dish };
    const { ask, asked } = groq(reply(named), reply(named));
    await assert.rejects(choosePlan(job({}, [allergy]), ask), code('bad_reply'), allergy);
    assert.match(asked[0], new RegExp(`Allergies: ${allergy.replace('other:', '')}\\. Never use`));
    assert.doesNotMatch(asked[1], /other:/);
  }
  const { ask, asked } = groq(reply(CHICKEN), reply(RICE));
  assert.deepEqual((await choosePlan(job({}, ['other:chicken']), ask)).meals, [RICE]);
  assert.doesNotMatch(asked[0], /chicken \|/);
  const withChicken = job({ kept: [meal('Tinola', { chicken: 100 }, 1, 'breakfast')] }, ['other:chicken']);
  await assert.rejects(choosePlan(withChicken, groq().ask), code('setup_changed'));
});
test('Groq is told which oven a household has', async () => {
  const { ask, asked } = groq(reply(RICE), reply(RICE));
  for (const appliances of [['oven', 'fridge'], ['baking-oven', 'air-fryer']]) await choosePlan(job({ setup: { ...job().setup, appliances } }), ask);
  assert.match(asked[0], /Cooking equipment: oven toaster, fridge\./);
  assert.match(asked[1], /Cooking equipment: oven, air fryer\./);
});
test('one bad reply is asked again with the reason', async () => {
  const { ask, asked } = groq(reply(EGG), reply(RICE));
  assert.deepEqual((await choosePlan(job({}, ['egg']), ask)).meals, [RICE]);
  assert.match(asked[1], /egg is not allowed/);
});
test('only the refused meals are asked for again, within the budget that is left', async () => {
  const slots = [{ day: 1, meal: 'lunch' as const }, { day: 1, meal: 'dinner' as const }];
  const dinner = meal('Lugaw', { rice: 100 }, 1, 'dinner');
  const { ask, asked } = groq(reply(RICE, meal('Pepper rice', { pepper: 0 }, 1, 'dinner')), reply(dinner));
  const plan = await choosePlan(job({ slots }), ask);
  assert.deepEqual(plan.meals, [RICE, dinner]);
  assert.equal(plan.total_centavos, 1500);
  assert.match(asked[1], /Meals to choose: day1_dinner\./);
  assert.match(asked[1], /do not repeat: \["Plain rice"\]/);
  assert.match(asked[1], /at most ₱90\.00/);
});
test('every meal is a required field, so Groq cannot leave one out', async () => {
  const slots = [1, 2, 3].flatMap((day) => (['lunch', 'dinner'] as const).map((meal) => ({ day, meal })));
  let sent: Parameters<Ask>[0] | undefined;
  await assert.rejects(choosePlan(job({ slots, days: 3 }), async (request) => { sent = request; throw new PlanError('groq_busy'); }));
  const { schema } = sent!.response_format.json_schema;
  assert.deepEqual(schema.required, ['day1_lunch', 'day1_dinner', 'day2_lunch', 'day2_dinner', 'day3_lunch', 'day3_dinner']);
  assert.deepEqual(Object.keys(schema.properties), schema.required);
});
test('unknown food, a missing meal and odd shapes are refused', async () => {
  const bad = [
    reply(meal('Truffle', { truffle: 5 })), reply(), reply({ ...RICE, day: 2 }), reply({ ...RICE, meal: 'dinner' }),
    reply({ ...RICE, dish: '  ' }), reply({ ...RICE, dish: 'a'.repeat(201) }), odd({ ...RICE, dish: 5 }), odd({ ...RICE, ingredients: null }),
    odd({ ...RICE, ingredients: [null] }), reply(meal('Rice', { rice: 1e9 })), odd(null), odd(5), 'null', '[]', '{"day1_lunch":{', '',
  ];
  for (const text of bad) await assert.rejects(choosePlan(job(), groq(text, text).ask), code('bad_reply'), text);
});

test('an over-budget plan is asked again with the exact excess', async () => {
  const { ask, asked } = groq(reply(CHICKEN), reply(RICE));
  assert.equal((await choosePlan(job(), ask)).total_centavos, 1000);
  assert.match(asked[1], /₱100\.00 over/);
});
test('the first safe plan is kept when the second try is over, bad or fails', async () => {
  const dearer = meal('Two chickens', { chicken: 2000 });
  for (const second of [reply(dearer), reply(meal('Truffle', { truffle: 5 })), 'x', new PlanError('groq_busy')]) {
    const { ask, asked } = groq(reply(CHICKEN), second);
    assert.equal((await choosePlan(job(), ask)).total_centavos, 20000);
    assert.equal(asked.length, 2);
  }
});
test('no usable food stops before Groq is asked', async () => {
  const { ask, asked } = groq();
  await assert.rejects(choosePlan(job({}, ['egg'], ['rice', 'chicken']), ask), code('no_ingredients'));
  assert.equal(asked.length, 0);
});

const kept = [meal('Sinangag', { rice: 150 }, 1, 'breakfast')];
test('a swap changes one meal and adds up the whole plan again', async () => {
  const plan = await choosePlan(job({ kept, replaced: 'Tinola' }), groq(reply(meal('Lugaw', { rice: 150 }))).ask);
  assert.deepEqual(plan.meals.map((m) => m.dish), ['Lugaw']);
  assert.equal(plan.total_centavos, 1500);
});
test('a swap that returns the same dish is asked again', async () => {
  const { ask, asked } = groq(reply({ ...RICE, dish: 'tinola ' }), reply(RICE));
  assert.equal((await choosePlan(job({ kept, replaced: 'Tinola' }), ask)).meals[0].dish, 'Plain rice');
  assert.equal(asked.length, 2);
});
test('a swap costs a kept meal whose food is now disliked, but refuses one that is now an allergy', async () => {
  const withEgg = [meal('Fried rice', { egg: 1 }, 1, 'breakfast')];
  assert.equal((await choosePlan(job({ kept: withEgg, replaced: 'x' }, [], ['egg']), groq(reply(RICE)).ask)).total_centavos, 1900);
  await assert.rejects(choosePlan(job({ kept: withEgg, replaced: 'x' }, ['egg']), groq(reply(RICE)).ask), code('setup_changed'));
});

test('a saved plan returns its ID', async () => {
  const { db, saved } = store();
  assert.equal(await generatePlan(BODY, 'ana', db, groq(reply(RICE)).ask), 'plan-1');
  assert.equal(saved.length, 1);
});
test('another household is not found, for a plan and for a swap', async () => {
  const { db, isRunning } = store();
  for (const body of [BODY, { swap_meal_id: MEAL_ID }]) await assert.rejects(generatePlan(body, 'ben', db, groq().ask), code('not_found'));
  await assert.rejects(generatePlan({ swap_meal_id: HOME }, 'ana', db, groq().ask), code('not_found'));
  assert.equal(isRunning(), false);
});

// TEST-5, through the real Groq call with only the network replaced
const http = (status: number, body: unknown) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
const content = (text: string) => ({ choices: [{ message: { content: text } }] });
test('TEST-5: busy, slow, failing or unreadable Groq saves nothing and frees the slot', async () => {
  const slow = (_: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason));
  });
  const cases: [string, typeof fetch, string][] = [
    ['429', http(429, 'x'), 'groq_busy'], ['too many tokens', http(413, 'x'), 'groq_busy'], ['500', http(500, 'x'), 'groq_busy'],
    ['offline', async () => { throw new TypeError('fetch failed'); }, 'groq_busy'], ['slow', slow as typeof fetch, 'groq_busy'],
    ['bad JSON', http(200, content('{"meals":[')), 'bad_reply'], ['not JSON at all', http(200, '<html>'), 'bad_reply'],
    ['no content', http(200, {}), 'bad_reply'], ['schema failure', http(400, 'x'), 'bad_reply'], ['wrong key', http(401, 'x'), 'server_error'],
  ];
  // Keeps Node running while the slow case waits, because AbortSignal.timeout does not.
  const alive = setTimeout(() => {}, 5000);
  for (const [name, fake, expected] of cases) {
    const { db, saved, isRunning } = store();
    const ask = askGroq('key', AbortSignal.timeout(50), fake);
    await assert.rejects(generatePlan(BODY, 'ana', db, ask), code(expected), name);
    assert.deepEqual([saved.length, isRunning()], [0, false], name);
  }
  clearTimeout(alive);
});

test('askGroq waits when Groq gives a short time, and only once', async () => {
  let calls = 0;
  const limited = (wait: string, answers: number) => async () => {
    calls++;
    return calls <= answers ? new Response('x', { status: 429, headers: { 'retry-after': wait } }) : Response.json(content('ok'));
  };
  const run = (send: typeof fetch) => {
    calls = 0;
    return askGroq('key', AbortSignal.timeout(5000), send)({} as Parameters<Ask>[0]);
  };
  assert.equal(await run(limited('0.01', 1)), 'ok');
  await assert.rejects(run(limited('0.01', 2)), code('groq_busy'));
  assert.equal(calls, 2);
  await assert.rejects(run(limited('60', 1)), code('groq_busy'));
  assert.equal(calls, 1);
});

test('TEST-6: a double tap makes one plan', async () => {
  const { db, saved } = store();
  const ask = groq(reply(RICE)).ask;
  const results = await Promise.allSettled([generatePlan(BODY, 'ana', db, ask), generatePlan(BODY, 'ana', db, ask)]);
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.ok(code('already_running')((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason));
  assert.equal(saved.length, 1);
});

test('the largest question stays small enough for the token limit of the free plan', async () => {
  const slots = [1, 2, 3, 4, 5, 6, 7].flatMap((day) => (['breakfast', 'lunch', 'dinner', 'snack'] as const).map((meal) => ({ day, meal })));
  let sent: Parameters<Ask>[0] | undefined;
  // As many foods as the real price list.
  const many = Array.from({ length: 78 }, (_, i) => ({ ...ingredients[0], id: `ingredient-number-${i}` }));
  const prices = many.map(({ id }) => ({ ...official[0], ingredient_id: id }));
  await assert.rejects(choosePlan(job({ slots, days: 7, ingredients: many, official: prices }), async (request) => { sent = request; throw new PlanError('groq_busy'); }));
  // Groq counts the schema too, and counts what `$ref` points to once for each meal. A list of food IDs there costs thousands.
  assert.doesNotMatch(JSON.stringify(sent!.response_format), /ingredient-number/);
});

test('Groq gets at most 80 foods: what is at home, staples and own prices first', () => {
  const food = (id: string, label = 'Metro Manila price') =>
    ({ ...ingredient(id, 1000, 100), price: { price_centavos: 100, price_qty: 1000, buy_step: 100, label, date: '2026-12-24' } });
  const others = Array.from({ length: 200 }, (_, i) => food(`food-${i}`));
  const all = [...others, food('mine', 'Your price, Bicol'), food('garlic'), food('at-home')];
  const ids = (random: () => number) => foodsToOffer(all, [{ ingredient_id: 'at-home', qty: 1 }], random).map((f) => f.id);
  assert.equal(ids(Math.random).length, 80);
  assert.deepEqual(ids(Math.random).slice(0, 3), ['at-home', 'garlic', 'mine']);
  let n = 0;
  assert.notDeepEqual(ids(() => 0).toSorted(), ids(() => 1 - ++n / 1000).toSorted());
  assert.equal(foodsToOffer(others.slice(0, 80), []).length, 80);
});

test('a name such as "Garlic-Free Rice" is cleaned, and a name with the allergen is still refused', async () => {
  const name = async (dish: string) => {
    const { ask, asked } = groq(reply({ ...RICE, dish }), reply(RICE));
    const plan = await choosePlan(job({}, ['egg', 'garlic']), ask);
    return [plan.meals[0].dish, asked.length];
  };
  // Groq writes the hyphen as U+2011.
  assert.deepEqual(await name('Tuyo-Style Tilapia with Garlic\u2011Free Rice'), ['Tuyo-Style Tilapia with Rice', 1]);
  assert.deepEqual(await name('Chicken\u2011Neck Fried Rice (Egg\u2011Free)'), ['Chicken\u2011Neck Fried Rice', 1]);
  assert.deepEqual(await name('Chicken Tinola (No Garlic)'), ['Chicken Tinola', 1]);
  assert.deepEqual(await name('Garlic Rice'), ['Plain rice', 2]);
  assert.deepEqual(await name('Egg\u2011Free Garlic Rice'), ['Plain rice', 2]);
  assert.deepEqual(await name('Garlic\u2011Free'), ['Plain rice', 2]);
});

test('cleaning a dish name never hides an allergen', async () => {
  const tries = async (first: PlanMeal) => {
    const { ask, asked } = groq(reply(first), reply(RICE));
    const garlic = { ...ingredient('garlic', 1000, 100, ['garlic']), unit: 'g' };
    const plan = await choosePlan(job({ ingredients: [...ingredients, garlic] }, ['egg', 'garlic']), ask);
    return [plan.meals[0].dish, asked.length];
  };
  const refused = [
    'Garlic Rice', 'Garlic Fried Rice', 'Egg-Free Garlic Rice', 'Rice (No Egg, With Garlic Sauce)', 'Rice (without egg but extra garlic)',
    'Garlic Free-Range Chicken', 'Garlic Free\u2011Range Chicken', 'Garlic Free\u2010Range Chicken', 'Garlic Free Range Chicken', 'Garlic Free From Farm Chicken',
  ];
  for (const dish of refused) assert.deepEqual(await tries({ ...RICE, dish }), ['Plain rice', 2], dish);
  const cleaned = [
    ['Garlic-Free Rice', 'Rice'], ['Garlic\u2010Free Rice', 'Rice'], ['Garlic\u2011Free Rice', 'Rice'], ['Chicken (No Egg)', 'Chicken'],
  ];
  for (const [dish, left] of cleaned) assert.deepEqual(await tries({ ...RICE, dish }), [left, 1], dish);
  // The ingredients are still checked when the name is clean.
  assert.deepEqual(await tries(meal('Garlic\u2011Free Rice', { rice: 200, garlic: 5 })), ['Plain rice', 2]);
  assert.deepEqual(await tries(meal('Chicken (No Egg)', { chicken: 100, egg: 1 })), ['Plain rice', 2]);
});

// Phase 11: gym meals
const GYM = { id: 'egg-bowl', name: 'Egg bowl', steps: ['Boil the eggs.'], cut_note: 'Use less rice.', equipment: [['stove', 'charcoal']], dish_ingredients: [
  { ingredient_id: 'egg', qty: 5, scaled_qty: [3, 4, 5, 6, 7] }, { ingredient_id: 'rice', qty: 100, cut_qty: 50 },
] };
const PICK = { swap_meal_id: MEAL_ID, dish_id: 'egg-bowl', is_cut: true };

test('readRequest accepts a gym meal, and refuses a broken one', () => {
  assert.deepEqual(readRequest(PICK), PICK);
  const bad = [{ dish_id: 'Egg bowl' }, { dish_id: '' }, { dish_id: null }, { dish_id: 5 }, { is_cut: undefined }, { is_cut: 'yes' }, { swap_meal_id: 'x' }];
  for (const part of bad) assert.throws(() => readRequest({ ...PICK, ...part }), code('invalid_input'), JSON.stringify(part));
});
test('a gym meal is saved without Groq and with its own kind of request', async () => {
  const theJob = job({ kept: [RICE], replaced: 'Tinola', dish: GYM });
  const { db, saved } = store({ ...theJob, setup: { ...theJob.setup, body_kg: 60 } });
  const kinds: string[] = [];
  const { ask, asked } = groq();
  await generatePlan(PICK, 'ana', { ...db, start: (home, kind) => { kinds.push(kind); return db.start(home, kind); } }, ask);
  assert.deepEqual([kinds, asked.length], [['dish'], 0]);
  // 3 eggs and 50 g of rice for each of 2 people, with 200 g of rice from the meal that stays.
  assert.deepEqual(saved, [{
    meals: [{ day: 1, meal: 'lunch', dish: 'Egg bowl', ingredients: [{ ingredient_id: 'egg', qty: 6 }, { ingredient_id: 'rice', qty: 100 }], dish_id: 'egg-bowl', is_cut: true }],
    total_centavos: 6900,
    groceries: [
      { ingredient_id: 'rice', buy_qty: 300, cost_centavos: 1500, price_label: 'Metro Manila price', price_date: '2026-12-24' },
      { ingredient_id: 'egg', buy_qty: 6, cost_centavos: 5400, price_label: 'Metro Manila price', price_date: '2026-12-24' },
    ],
  }]);
});
test('a gym meal that is refused frees the slot', async () => {
  const { db, saved, isRunning } = store(job({ dish: GYM }, ['egg']));
  await assert.rejects(generatePlan(PICK, 'ana', db, groq().ask), code('dish_blocked'));
  assert.deepEqual([saved.length, isRunning()], [0, false]);
});
test('a swap by Groq has no gym meal in it, so the database clears the old one', async () => {
  const plan = await choosePlan(job({ replaced: 'Egg bowl' }), groq(reply(RICE)).ask);
  assert.ok(!('dish_id' in plan.meals[0]) && !('is_cut' in plan.meals[0]));
});
test('a kept gym meal may have a food without a price, and a meal from Groq may not', async () => {
  const foods = [...ingredients, { ...ingredient('salmon', 1000, 100), unit: 'g' }];
  const kept = { ...meal('Salmon', { salmon: 100 }), dish_id: 'salmon-bowl', dishes: { steps: ['Boil it.'] } };
  const plan = await choosePlan(job({ ingredients: foods, kept: [kept] }), groq(reply(RICE)).ask);
  assert.equal(plan.total_centavos, 1000);
  await assert.rejects(choosePlan(job({ ingredients: foods, kept: [{ ...kept, dish_id: null }] }), groq(reply(RICE)).ask), code('setup_changed'));
});
test('Groq reads what a price gives without bone, shell and peel', async () => {
  const { ask, asked } = groq(reply(RICE));
  await choosePlan(job({ ingredients: ingredients.map((i) => (i.id === 'chicken' ? { ...i, edible_pct: 68 } : i)), pantry: [{ ingredient_id: 'chicken', qty: 500 }] }), ask);
  assert.match(asked[0], /chicken \| ₱200\.00 for 680 g \| 68/);
  assert.match(asked[0], /chicken 340 g/);
});

// Phase 12: plans that match the targets
const fed = ingredients.map((i) => ({
  ...i, food_group: { rice: 'grain', chicken: 'chicken', egg: 'egg' }[i.id], ...{
    rice: { kcal: 365, protein_g: 7, carbs_g: 80, fat_g: 1 }, chicken: { kcal: 120, protein_g: 22, carbs_g: 0, fat_g: 3 }, egg: { kcal: 63, protein_g: 5, carbs_g: 0, fat_g: 4 },
  }[i.id],
}));
const aiming = (change: Partial<Job> = {}, allergies: string[] = []) => {
  const base = job({ ingredients: fed, budget_centavos: 30000, ...change }, allergies);
  return { ...base, setup: { ...base.setup, people: 1, target_kcal: 2000, target_protein_g: 120, target_carbs_g: null, target_fat_g: null } };
};
test('Groq reads the share of each meal and the macros only when there are targets', async () => {
  const { ask, asked } = groq(reply(RICE), reply(RICE));
  await choosePlan(aiming(), ask);
  await choosePlan(job({ ingredients: fed }), ask);
  assert.match(asked[0], /Aim for one person: lunch 700 kcal 42 g protein\./);
  assert.match(asked[0], /chicken \| ₱200\.00 for 1000 g \| 100 \| 120\/22/);
  assert.doesNotMatch(asked[1], /kcal|Aim for/);
});
test('the code sets the portions, and the total is for the amounts that are saved', async () => {
  const plan = await choosePlan(aiming(), groq(reply(meal('Tinola', { chicken: 50, rice: 20 }))).ask);
  const [chicken, rice] = plan.meals[0].ingredients.map((i) => i.qty);
  const kcal = 1.2 * chicken + 3.65 * rice;
  assert.ok(Math.abs(kcal - 700) <= 35 && 0.22 * chicken + 0.07 * rice >= 42, `${chicken} g and ${rice} g`);
  assert.equal(plan.total_centavos, Math.ceil(chicken / 100) * 2000 + Math.ceil(rice / 100) * 500);
});
test('portions never bring an allergen or a dislike into a plan', async () => {
  const { ask, asked } = groq(reply(EGG), reply(RICE));
  assert.deepEqual((await choosePlan(aiming({}, ['egg']), ask)).meals[0].ingredients.map((i) => i.ingredient_id), ['rice']);
  assert.doesNotMatch(asked[0], /egg \|/);
});
test('a swap keeps the amounts of the other meals', async () => {
  const stays = [meal('Sinangag', { rice: 150 }, 1, 'breakfast')];
  const plan = await choosePlan(aiming({ kept: stays, replaced: 'Tinola' }), groq(reply(meal('Lugaw', { rice: 60, egg: 1 }))).ask);
  assert.deepEqual(plan.meals.map((m) => m.dish), ['Lugaw']);
  assert.deepEqual(stays[0].ingredients, [{ ingredient_id: 'rice', qty: 150 }]);
});
test('a long plan with targets shows Groq fewer foods, and always the filling ones', async () => {
  const many = [...Array.from({ length: 150 }, (_, i) => `food-${i}`), 'chicken-breast'];
  const change = {
    ingredients: many.map((id) => ({ ...ingredient(id, 1000, 100), unit: 'g', kcal: 100, protein_g: 5, carbs_g: 1, fat_g: 1 })),
    official: many.map((ingredient_id) => ({ ingredient_id, area: 'NCR' as const, price_centavos: 5000, report_date: '2026-12-24' })),
  };
  const slots = [1, 2, 3, 4, 5, 6, 7].flatMap((day) => (['breakfast', 'lunch', 'dinner'] as const).map((name) => ({ day, meal: name })));
  const offered = async (theJob: Job) => {
    let text = '';
    await assert.rejects(choosePlan(theJob, async (request) => { text = request.messages[0].content; throw new PlanError('groq_busy'); }));
    return text.split('\n').filter((line) => / \| ₱/.test(line)).map((line) => line.split(' ')[0]);
  };
  const long = await offered(aiming({ ...change, slots, days: 7 }));
  assert.equal(long.length, 50);
  assert.ok(long.includes('chicken-breast'));
  assert.equal((await offered(aiming(change))).length, 80);
  assert.equal((await offered(job({ ...change, slots, days: 7 }))).length, 80);
});

// Seen live: 4 of 21 meals were refused only for water, and asking again went over Groq's limit.
test('plain water in an answer is left out without asking again', async () => {
  for (const water of ['water', 'Water', ' WATER ', 'tap water', 'tap-water', 'drinking water', 'drinking_water', 'ice', 'ice cubes']) {
    const { ask, asked } = groq(reply(meal('Lugaw', { rice: 100, [water]: 500 })));
    assert.deepEqual((await choosePlan(job(), ask)).meals, [meal('Lugaw', { rice: 100 })], water);
    assert.equal(asked.length, 1, water);
  }
});
test('a meal of only water is refused, and never saved empty', async () => {
  const only = reply(meal('Ice water', { water: 500, ice: 5 }));
  const { db, saved } = store();
  await assert.rejects(generatePlan(BODY, 'ana', db, groq(only, only).ask), code('bad_reply'));
  assert.equal(saved.length, 0);
});
test('a food that only has water in its name is still checked', async () => {
  for (const name of ['coconut water', 'water spinach', 'canned tuna in water', 'watermelon', 'rice water']) {
    const text = reply(meal('Lugaw', { rice: 100, [name]: 50 }));
    await assert.rejects(choosePlan(job(), groq(text, text).ask), code('bad_reply'), name);
  }
  // With a price it is kept, and an allergy to it still counts.
  const listed = {
    ingredients: [...ingredients, { ...ingredient('water-spinach', 1000, 100), unit: 'g' }],
    official: [...official, { ingredient_id: 'water-spinach', area: 'NCR' as const, price_centavos: 5000, report_date: '2026-12-24' }],
  };
  const spinach = meal('Adobong gulay', { rice: 100, 'water-spinach': 50 });
  const plan = await choosePlan(job(listed), groq(reply(spinach)).ask);
  assert.deepEqual([plan.meals, plan.total_centavos], [[spinach], 1000]);
  await assert.rejects(choosePlan(job(listed, ['other:water spinach']), groq(reply(spinach), reply(spinach)).ask), code('bad_reply'));
});
