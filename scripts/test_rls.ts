// TEST-2: one household cannot read or change another's data. Uses the live project in .env.local.
// Run: npm run test:rls
// It needs the three functions on the server, and does not use Groq.
// `-- --plan` runs only one real plan for 1 day. `-- --live` runs only one real plan for 1 day, one recipe and one swap with Groq. `-- --plans` does it for 1, 3 and 7 days.
// Every rule is tested as a signed-in user or as nobody. The secret key makes and deletes the test accounts,
// tries bad and duplicate prices, and calls the database functions that only the server may use.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { ALLERGENS } from '../supabase/functions/_shared/budget.ts';
import { readCatalog } from './build_seed.ts';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const secretKey = process.env.SUPABASE_SECRET_KEY;
if (!url || !publishableKey || !secretKey) throw new Error('Fill in all three values in .env.local. See .env.example.');

const client = (key: string) => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = client(secretKey);
const nobody = client(publishableKey);

type Row = Record<string, unknown>;
type Result = { data: unknown; error: { code?: string; message: string } | null };

let passed = 0;
const failures: string[] = [];
function check(name: string, ok: boolean, detail: unknown = '') {
  if (ok) passed++;
  else failures.push(`${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`);
}
const DENIED = '42501';
const BAD_VALUE = '23514';
const DUPLICATE = '23505';
const RAISED = 'P0001';
const refused = (name: string, { data, error }: Result, code: string) =>
  check(`blocked: ${name}`, error?.code === code, { expected: code, data, error });
const noRows = (name: string, { data, error }: Result) =>
  check(`blocked: ${name}`, !error && Array.isArray(data) && data.length === 0, { data, error });
/** For steps the rest of the test needs. Stops the run, and the cleanup still happens. */
function must<R extends Result>(name: string, { data, error }: R): NonNullable<R['data']> {
  if (error || data === null || data === undefined) throw new Error(`${name}: ${error?.message ?? 'no data'}`);
  return data as NonNullable<R['data']>;
}

const userIds: string[] = [];
const clients: SupabaseClient[] = [];
const householdIds: string[] = [];

async function newMember(label: string) {
  const email = `test2-${label}-${randomUUID()}@example.com`;
  const password = randomUUID();
  const { user } = must('create test account', await admin.auth.admin.createUser({ email, password, email_confirm: true }));
  if (!user) throw new Error('create test account: no user');
  userIds.push(user.id);
  const db = client(publishableKey!);
  clients.push(db);
  must('sign in', await db.auth.signInWithPassword({ email, password }));
  const household: string = must('create household', await db.rpc('create_household', { household_name: `TEST-2 ${label}`, household_region: 'NCR' }));
  householdIds.push(household);
  return { db, household, userId: user.id };
}

const CATALOG = ['ingredients', 'price_sources', 'official_prices'];
const MEMBER_TABLES = ['households', 'household_members', 'household_prices', 'pantry_items', 'plans', 'plan_meals', 'grocery_items'];

/** One valid row and one change for each table. Members may write only to MEMBER_WRITES. */
const sampleRows = (household_id: string, plan_id: string): [string, Row, Row][] => [
  ['household_prices', { household_id, ingredient_id: 'tofu', region: 'NCR', price_centavos: 3000, price_qty: 400 }, { price_centavos: 3100 }],
  ['pantry_items', { household_id, ingredient_id: 'egg-medium', qty: 6 }, { qty: 5 }],
  ['plans', { id: plan_id, household_id, budget_centavos: 100000, days: 3, total_centavos: 90000 }, { days: 4 }],
  ['plan_meals', { plan_id, household_id, day: 1, meal: 'lunch', dish: 'Test dish', ingredients: [{ ingredient_id: 'egg-medium', qty: 2 }] }, { dish: 'Other dish' }],
  ['grocery_items', { plan_id, household_id, ingredient_id: 'egg-medium', buy_qty: 2, cost_centavos: 1800, price_label: 'Test', price_date: '2026-12-24' }, { cost_centavos: 1 }],
];
const MEMBER_WRITES = ['pantry_items'];

const eggs = (qty: number) => ({ ingredient_id: 'egg-medium', buy_qty: qty, cost_centavos: qty * 900, price_label: 'Test', price_date: '2026-12-24' });
const rice = { ingredient_id: 'rice-regular', buy_qty: 200, cost_centavos: 1000, price_label: 'Test', price_date: '2026-12-24' };
const newPlan = (ingredient_id = 'egg-medium') => ({
  budget_centavos: 100000, days: 1, total_centavos: 2800, groceries: [eggs(2), rice],
  meals: [
    { day: 1, meal: 'lunch', dish: 'Test dish', ingredients: [{ ingredient_id, qty: 2 }] },
    { day: 1, meal: 'dinner', dish: 'Test rice', ingredients: [{ ingredient_id: 'rice-regular', qty: 200 }] },
  ],
});
/** What generate-plan does around Groq. */
const start = (for_household: string, request_kind = 'plan') => admin.rpc('start_plan_request', { for_household, request_kind });
/** What save-price does. */
async function savePrice(household: string, new_costs: Row | null, change: Row = {}) {
  const request: string = must('start a price', await start(household, 'price'));
  const new_price = { ingredient_id: 'egg-medium', region: 'NCR', price_centavos: 24000, price_qty: 30, paid_on: '2026-12-28', ...change };
  const result = await admin.rpc('save_price', { request, new_price, new_costs });
  if (result.error) must('finish the request', await admin.from('plan_requests').update({ finished_at: new Date().toISOString() }).eq('id', request).select());
  return result;
}
async function save(household: string, new_plan: Row, swap_meal: string | null = null) {
  const request: string = must('start a request', await start(household));
  const result = await admin.rpc('save_plan', { request, new_plan, swap_meal });
  if (result.error) must('finish the request', await admin.from('plan_requests').update({ finished_at: new Date().toISOString() }).eq('id', request).select());
  return result;
}

const everything = async (db: SupabaseClient, household: string) => {
  const all: Row = {};
  for (const table of MEMBER_TABLES) {
    all[table] = must(`read ${table}`, await db.from(table).select().eq(table === 'households' ? 'id' : 'household_id', household));
  }
  return all;
};

async function run() {
  const a = await newMember('a');
  const b = await newMember('b');
  const planA: string = must('server saves a plan for A', await save(a.household, newPlan()));
  must('server saves a plan for B', await save(b.household, newPlan()));
  for (const { household } of [a, b]) {
    const { error } = await savePrice(household, null, { ingredient_id: 'tofu', price_centavos: 3000, price_qty: 400 });
    check('the server saves a price', !error, error ?? '');
  }

  console.log('\nMembers can use their own household');
  for (const [table, row, change] of sampleRows(a.household, planA).filter(([table]) => MEMBER_WRITES.includes(table))) {
    const added = await a.db.from(table).insert(row).select();
    check(`A adds to ${table}`, !added.error && added.data?.length === 1, added.error ?? '');
    const changed = await a.db.from(table).update(change).eq('household_id', a.household).select();
    check(`A changes ${table}`, !changed.error && changed.data?.length === 1, changed.error ?? '');
  }
  const setup = await a.db.from('households').update({ people: 2, allergies: ['peanut'] }).eq('id', a.household).select();
  check('A changes the setup', !setup.error && setup.data?.length === 1, setup.error ?? '');
  const ticked = await a.db.from('grocery_items').update({ ticked: true }).eq('plan_id', planA).select();
  check('A ticks groceries', !ticked.error && ticked.data?.length === 2, ticked.error ?? '');

  console.log('\nOnly the server writes plans and prices');
  for (const [table, row, change] of sampleRows(a.household, planA).filter(([table]) => !MEMBER_WRITES.includes(table))) {
    refused(`A adds to their own ${table}`, await a.db.from(table).insert(row), DENIED);
    refused(`A changes their own ${table}`, await a.db.from(table).update(change).eq('household_id', a.household), DENIED);
    refused(`A deletes from their own ${table}`, await a.db.from(table).delete().eq('household_id', a.household), DENIED);
  }
  for (const [who, db] of [['A', a.db], ['nobody', nobody]] as const) {
    refused(`${who} starts a request`, await db.rpc('start_plan_request', { for_household: a.household }), DENIED);
    refused(`${who} starts a recipe`, await db.rpc('start_plan_request', { for_household: a.household, request_kind: 'recipe' }), DENIED);
    refused(`${who} calls save_price`, await db.rpc('save_price', { request: randomUUID(), new_price: {} }), DENIED);
    refused(`${who} calls save_plan`, await db.rpc('save_plan', { request: randomUUID(), new_plan: newPlan() }), DENIED);
    refused(`${who} reads plan_requests`, await db.from('plan_requests').select(), DENIED);
    refused(`${who} deletes plan_requests`, await db.from('plan_requests').delete().eq('household_id', a.household), DENIED);
  }
  const before = await everything(a.db, a.household);
  check('A sees rows in every table', Object.values(before).every((list) => (list as Row[]).length > 0), before);

  console.log("\nB cannot reach A's household");
  for (const table of MEMBER_TABLES) {
    const column = table === 'households' ? 'id' : 'household_id';
    noRows(`B reads ${table}`, await b.db.from(table).select().eq(column, a.household));
    const visible = await b.db.from(table).select(column);
    check(`B lists only their own ${table}`, !visible.error && (visible.data as unknown as Row[]).every((r) => r[column] === b.household), visible);
  }
  for (const [table, row, change] of sampleRows(a.household, planA)) {
    refused(`B adds to ${table}`, await b.db.from(table).insert(row), DENIED);
    const changed = await b.db.from(table).update(change).eq('household_id', a.household).select();
    const deleted = await b.db.from(table).delete().eq('household_id', a.household).select();
    if (MEMBER_WRITES.includes(table)) {
      noRows(`B changes ${table}`, changed);
      noRows(`B deletes from ${table}`, deleted);
    } else {
      refused(`B changes ${table}`, changed, DENIED);
      refused(`B deletes from ${table}`, deleted, DENIED);
    }
    refused(`A moves a ${table} row to B`, await a.db.from(table).update({ household_id: b.household }).eq('household_id', a.household), DENIED);
  }
  noRows("B changes A's setup", await b.db.from('households').update({ name: 'Taken' }).eq('id', a.household).select());
  noRows("B ticks A's groceries", await b.db.from('grocery_items').update({ ticked: false }).eq('household_id', a.household).select());

  console.log('\nHouseholds and memberships change only through the functions');
  refused('B adds themselves to A', await b.db.from('household_members').insert({ household_id: a.household, user_id: b.userId }), DENIED);
  refused('B moves their membership to A', await b.db.from('household_members').update({ household_id: a.household }).eq('user_id', b.userId), DENIED);
  refused("B removes A's membership", await b.db.from('household_members').delete().eq('household_id', a.household), DENIED);
  refused('A adds a household directly', await a.db.from('households').insert({ name: 'Direct', region: 'NCR' }), DENIED);
  refused('A deletes a household', await a.db.from('households').delete().eq('id', a.household), DENIED);
  refused('A picks an invite code', await a.db.from('households').update({ invite_code: 'EASY' }).eq('id', a.household), DENIED);

  console.log('\nNobody signed in');
  for (const table of [...MEMBER_TABLES, ...CATALOG]) refused(`nobody reads ${table}`, await nobody.from(table).select(), DENIED);
  for (const [table, row] of sampleRows(a.household, planA)) refused(`nobody adds to ${table}`, await nobody.from(table).insert(row), DENIED);
  refused('nobody creates a household', await nobody.rpc('create_household', { household_name: 'x', household_region: 'NCR' }), DENIED);
  refused('nobody joins a household', await nobody.rpc('join_household_by_invite_code', { code: 'x' }), DENIED);

  console.log('\nPrices are loaded and read only');
  const catalog: Record<string, Row[]> = readCatalog();
  const sorted = (list: Row[]) => list.map((r) => JSON.stringify(Object.entries(r).sort())).sort();
  for (const table of CATALOG) {
    const found = must(`read ${table}`, await a.db.from(table).select()) as Row[];
    check(`${table} matches the ${catalog[table].length} rows in data/`, isDeepStrictEqual(sorted(found), sorted(catalog[table])), `found ${found.length}`);
    const key = table === 'official_prices' ? 'ingredient_id' : 'id';
    refused(`A adds to ${table}`, await a.db.from(table).insert(catalog[table][0]), DENIED);
    refused(`A changes ${table}`, await a.db.from(table).update({ [key]: 'x' }).eq(key, 'no-such-row'), DENIED);
    refused(`A deletes from ${table}`, await a.db.from(table).delete().eq(key, 'no-such-row'), DENIED);
  }

  console.log('\nBad values are refused');
  const plan = { household_id: a.household, budget_centavos: 100000, days: 3, total_centavos: 0, status: 'replaced' };
  const price = { household_id: a.household, ingredient_id: 'oats', region: 'NCR', price_centavos: 5000, price_qty: 500 };
  for (const days of [0, 8]) refused(`CON-1: a plan of ${days} days`, await admin.from('plans').insert({ ...plan, days }), BAD_VALUE);
  for (const amount of [0, -1]) {
    refused(`CON-2: a budget of ${amount}`, await admin.from('plans').insert({ ...plan, budget_centavos: amount }), BAD_VALUE);
    refused(`CON-2: a price of ${amount}`, await admin.from('household_prices').insert({ ...price, price_centavos: amount }), BAD_VALUE);
  }
  refused('CON-3: a second price from one source', await admin.from('official_prices').insert(catalog.official_prices[0]), DUPLICATE);
  refused('an allergy the budget code does not know', await a.db.from('households').update({ allergies: ['peanuts'] }).eq('id', a.household), BAD_VALUE);

  check("A's data is unchanged after all of this", isDeepStrictEqual(await everything(a.db, a.household), before));


  console.log('\nInvite codes');
  const [{ invite_code }] = must('read invite code', await a.db.from('households').select('invite_code').eq('id', a.household));
  check('the code is long', /^[0-9A-F]{20}$/.test(invite_code));
  for (const code of ['', 'WRONG', '0'.repeat(20), invite_code.slice(0, 19), '%']) {
    const { data, error } = await b.db.rpc('join_household_by_invite_code', { code });
    check(`wrong code of ${code.length} characters returns nothing`, !error && data === null, { data, error });
  }
  noRows('B still cannot read the household', await b.db.from('households').select().eq('id', a.household));
  const typed = invite_code.toLowerCase().replace(/(.{5})(?=.)/g, '$1-');
  for (const attempt of ['joins', 'joins twice']) {
    const { data, error } = await b.db.rpc('join_household_by_invite_code', { code: typed });
    check(`B ${attempt} with the right code`, !error && data === a.household, error ?? '');
  }
  const shared = await b.db.from('plans').select().eq('id', planA);
  check("B now sees A's plan", !shared.error && shared.data?.length === 1, shared.error ?? '');
  const members = await a.db.from('household_members').select().eq('household_id', a.household);
  check('the household has two members', members.data?.length === 2, members.error ?? '');
  for (const table of MEMBER_WRITES) {
    const removed = await b.db.from(table).delete().eq('household_id', a.household).select();
    check(`a member deletes from ${table}`, !removed.error && removed.data?.length === 1, removed.error ?? '');
  }
}

/** TEST-1 and TEST-6 in the database. It checks the last rules itself, whatever the server code does. */
async function savingPlans() {
  const { db, household } = await newMember('plans');
  console.log('\nSaving and swapping');
  const current = async () => must('read current plan', await db.from('plans').select('id, total_centavos').eq('household_id', household).eq('status', 'current'));
  const groceries = async (plan: string) =>
    must('read groceries', await db.from('grocery_items').select('ingredient_id, buy_qty, ticked').eq('plan_id', plan).order('ingredient_id'));

  const second: string = must('second plan', await save(household, newPlan()));
  const now = await current();
  check('a new plan replaces the old one', now.length === 1 && now[0].id === second, now);

  must('tick', await db.from('grocery_items').update({ ticked: true }).eq('plan_id', second).select());
  const meals = must('read meals', await db.from('plan_meals').select().eq('plan_id', second).order('meal'));
  const lunch = meals.find((m) => m.meal === 'lunch')!;
  const swapped = { ...newPlan(), total_centavos: 3700, groceries: [eggs(3), rice], meals: [{ dish: 'Swapped dish', ingredients: [{ ingredient_id: 'egg-medium', qty: 3 }] }] };
  const swap = await save(household, swapped, lunch.id);
  check('a swap keeps the same plan', !swap.error && swap.data === second && (await current())[0].total_centavos === 3700, swap);
  const after = must('read meals', await db.from('plan_meals').select().eq('plan_id', second).order('meal'));
  check('a swap changes only that meal', isDeepStrictEqual(after, meals.map((m) => (m === lunch ? { ...m, ...swapped.meals[0] } : m))), after);
  const list = await groceries(second);
  check('a tick stays only where the amount is the same', isDeepStrictEqual(list, [
    { ingredient_id: 'egg-medium', buy_qty: 3, ticked: false }, { ingredient_id: 'rice-regular', buy_qty: 200, ticked: true },
  ]), list);

  // US-9: a tray of 30 changes the amount of eggs, and the tick stays because the shopper entered this price.
  must('tick', await db.from('grocery_items').update({ ticked: true }).eq('plan_id', second).select());
  const costs = { total_centavos: 25000, groceries: [{ ...eggs(30), cost_centavos: 24000, price_label: 'Your price' }, { ...rice, buy_qty: 300 }] };
  const priced = await savePrice(household, costs);
  check('a price saves the new total', !priced.error && (await current())[0].total_centavos === 25000, priced);
  const pricedList = await groceries(second);
  check('the tick stays on the food with the new price, and only there when the amount changes', isDeepStrictEqual(pricedList, [
    { ingredient_id: 'egg-medium', buy_qty: 30, ticked: true }, { ingredient_id: 'rice-regular', buy_qty: 300, ticked: false },
  ]), pricedList);
  const again = await savePrice(household, costs, { price_centavos: 21000 });
  const own = must('read prices', await db.from('household_prices').select('price_centavos, price_qty').eq('household_id', household).eq('ingredient_id', 'egg-medium'));
  check('a second price on one day replaces the first', !again.error && isDeepStrictEqual(own, [{ price_centavos: 21000, price_qty: 30 }]), own);
  const half = await savePrice(household, { total_centavos: 1, groceries: [{ ...rice, ingredient_id: 'truffle' }] }, { price_centavos: 1 });
  const kept = must('read prices', await db.from('household_prices').select('price_centavos').eq('household_id', household).eq('ingredient_id', 'egg-medium'));
  check('a price whose costs cannot be saved leaves nothing behind', !!half.error && kept[0].price_centavos === 21000 &&
    (await current())[0].total_centavos === 25000 && isDeepStrictEqual(await groceries(second), pricedList), { half, kept });

  must('B becomes allergic to egg', await db.from('households').update({ allergies: ['egg'] }).eq('id', household).select());
  const count = async () => must('count plans', await db.from('plans').select('id').eq('household_id', household)).length;
  const plans = await count();
  refused('TEST-1: a plan with an allergen', await save(household, { ...newPlan(), allergies: ['egg'] }), RAISED);
  must('B is no longer allergic', await db.from('households').update({ allergies: [] }).eq('id', household).select());
  refused('a plan with unknown food', await save(household, newPlan('truffle')), RAISED);
  check('a refused plan leaves nothing behind', (await count()) === plans && (await current())[0]?.id === second);

  const taps = await Promise.all([start(household), start(household), start(household)]);
  check('TEST-6: three taps at once start one request', taps.filter((t) => !t.error).length === 1 &&
    taps.every((t) => !t.error || t.error.message === 'already_running'), taps);
  const request = taps.find((t) => !t.error)?.data;
  must('save', await admin.rpc('save_plan', { request, new_plan: newPlan() }));
  refused('one request saves a second plan', await admin.rpc('save_plan', { request, new_plan: newPlan() }), RAISED);

  const pricing: string = must('start a price', await start(household, 'price'));
  for (const kind of ['plan', 'price']) {
    const { error } = await start(household, kind);
    check(`blocked: a ${kind} while a price is saved`, error?.message === 'already_running', error ?? '');
  }
  refused('a price request saves a plan', await admin.rpc('save_plan', { request: pricing, new_plan: newPlan() }), RAISED);
  const recipe = await start(household, 'recipe');
  check('a recipe does not wait for a price', !recipe.error, recipe);
  must('finish the price', await admin.from('plan_requests').update({ finished_at: new Date().toISOString() }).eq('id', pricing).select());
  const planning = await start(household);
  check('a plan does not wait for a recipe', !planning.error, planning);
  must('save', await admin.rpc('save_plan', { request: planning.data, new_plan: newPlan() }));

  // Plans and swaps so far: 6. Prices and recipes do not count. The tenth is the last one.
  for (let used = 6; used < 10; used++) must(`request ${used + 1}`, await save(household, newPlan()));
  const eleventh = await start(household);
  check('blocked: the 11th request of the day', eleventh.error?.message === 'daily_limit', eleventh);
  const free = await savePrice(household, null);
  check('a price is still possible after 10 plans', !free.error, free);
  const recipes = Array.from({ length: 28 }, () => ({ household_id: household, kind: 'recipe', finished_at: new Date().toISOString() }));
  must('use 28 more recipes', await admin.from('plan_requests').insert(recipes).select());
  const thirtieth = await start(household, 'recipe');
  check('the 30th new recipe of the day is allowed', !thirtieth.error, thirtieth);
  const over = await start(household, 'recipe');
  check('blocked: the 31st new recipe of the day', over.error?.message === 'recipe_limit', over);
  must('move the requests to yesterday', await admin.from('plan_requests').update({ manila_day: '2026-01-01' }).eq('household_id', household).select());
  check('the next day starts at zero', !(await start(household)).error);
}

/** private.known_allergies, tried as a signed-in member, and the check for an allergy that was added while Groq was choosing. */
async function allergyRules() {
  const { db, household } = await newMember('allergies');
  console.log('\nAllergies');
  const set = (allergies: unknown) => db.from('households').update({ allergies }).eq('id', household).select('allergies');
  const good: [string, string[]][] = [
    ['all 25 presets', ALLERGENS], ...ALLERGENS.map((a): [string, string[]] => [a, [a]]), ['no allergies', []],
    ...['other:ginger', 'other:red dye 40', 'other:piña', "other:st john's", 'other:ab', `other:${'a'.repeat(40)}`].map((a): [string, string[]] => [a, ['garlic', a]]),
  ];
  for (const [name, list] of good) {
    const saved = await set(list);
    check(`a member saves ${name}`, !saved.error && isDeepStrictEqual(saved.data, [{ allergies: list }]), saved);
  }
  const bad = ['other', 'other:', 'other:a', 'other: ginger', 'other:ginger ', 'other:Ginger', 'other:-ab', 'other:a|b', 'other:a\nb', `other:${'a'.repeat(41)}`, 'peanuts', 'Garlic', ''];
  for (const a of bad) refused(`the allergy ${JSON.stringify(a)}`, await set(['egg', a]), BAD_VALUE);
  refused('an empty value in the list', await set([null]), BAD_VALUE);
  refused('41 allergies', await set(Array.from({ length: 41 }, (_, i) => `other:food ${i}`)), BAD_VALUE);
  refused('a typed allergy as a food tag', await admin.from('ingredients').update({ allergens: ['other:ginger'] }).eq('id', 'ginger'), BAD_VALUE);

  const plans = async () => must('count plans', await db.from('plans').select('id').eq('household_id', household)).length;
  const cases: [string, string[], string[] | undefined, boolean][] = [
    ['a typed allergy that the server did not check', ['other:ginger'], [], false],
    ['a preset that the server did not check', ['milk', 'garlic'], ['milk'], false],
    ['a server that does not send the allergies', ['garlic'], undefined, false],
    ['allergies that were all checked', ['garlic', 'other:ginger'], ['garlic', 'other:ginger'], true],
    ['an allergy that was removed meanwhile', [], ['garlic'], true],
  ];
  for (const [name, now, checked, allowed] of cases) {
    must('set allergies', await set(now));
    const before = await plans();
    const { error } = await save(household, { ...newPlan(), allergies: checked });
    const added = (await plans()) - before;
    check(`save_plan ${allowed ? 'accepts' : 'refuses'} ${name}`, allowed ? !error && added === 1 : error?.message === 'setup_changed' && added === 0, { error, added });
  }
}

const invoke = async (db: SupabaseClient, name: string, body: Row) => {
  const { data, error } = await db.functions.invoke(name, { body });
  return { data, code: error ? (await error.context?.json?.().catch(() => null))?.code ?? error.message : null };
};

/** save-price and get-recipe on the server, with a saved recipe so that Groq is not needed. */
async function serverFunctions() {
  const { db, household } = await newMember('functions');
  console.log('\nServer functions');
  const plan: string = must('a plan', await save(household, newPlan()));
  const [meal] = must('read the meal', await db.from('plan_meals').select('id, servings').eq('plan_id', plan).eq('meal', 'lunch'));
  check('a meal remembers how many people it is for', meal.servings === 1, meal);
  must('tick', await db.from('grocery_items').update({ ticked: true }).eq('plan_id', plan).select());

  const price = { household_id: household, ingredient_id: 'egg-medium', price_centavos: 30000, price_qty: 30 };
  const priced = await invoke(db, 'save-price', price);
  const [now] = must('read the plan', await db.from('plans').select('total_centavos, grocery_items(ingredient_id, cost_centavos, price_label, ticked)').eq('id', plan));
  const egg = now.grocery_items.find((g) => g.ingredient_id === 'egg-medium');
  check('save-price: 2 eggs from a tray of 30 at 300.00 cost 20.00', egg?.cost_centavos === 2000 && egg.price_label === 'Your price' && egg.ticked, { priced, now });
  check('save-price: the total is the sum of the list', !priced.code && priced.data.total_centavos === now.total_centavos &&
    now.total_centavos === now.grocery_items.reduce((sum, g) => sum + g.cost_centavos, 0), { priced, now });

  const steps = ['Boil the eggs for 10 minutes.'];
  must('save steps', await admin.from('plan_meals').update({ steps }).eq('id', meal.id).select());
  const count = async () => must('count recipes', await admin.from('plan_requests').select('id').eq('household_id', household).eq('kind', 'recipe')).length;
  const before = await count();
  const saved = await invoke(db, 'get-recipe', { meal_id: meal.id });
  check('get-recipe: a saved recipe is free', isDeepStrictEqual(saved.data?.steps, steps) && (await count()) === before, saved);

  const outsider = await newMember('outsider');
  for (const [name, body] of [['get-recipe', { meal_id: meal.id }], ['save-price', price]] as const) {
    const other = await invoke(outsider.db, name, body);
    check(`blocked: ${name} for another household`, other.code === 'not_found', other);
    const anonymous = await invoke(nobody, name, body);
    check(`blocked: ${name} without a login`, anonymous.code === 'not_signed_in', anonymous);
  }
  must('an egg allergy', await db.from('households').update({ allergies: ['egg'] }).eq('id', household).select());
  const unsafe = await invoke(db, 'get-recipe', { meal_id: meal.id });
  check('TEST-1: a saved recipe with a new allergy is not returned', unsafe.code === 'setup_changed' && !unsafe.data, unsafe);
  const garlic: string = must('a plan with garlic', await save(household, { ...newPlan('garlic'), allergies: ['egg'] }));
  const [fried] = must('read the meal', await db.from('plan_meals').select('id').eq('plan_id', garlic).eq('meal', 'lunch'));
  must('save steps', await admin.from('plan_meals').update({ steps }).eq('id', fried.id).select());
  for (const allergy of ['garlic', 'other:garlic']) {
    must('a new allergy', await db.from('households').update({ allergies: [allergy] }).eq('id', household).select());
    const reopened = await invoke(db, 'get-recipe', { meal_id: fried.id });
    check(`get-recipe: a saved recipe is not returned after adding ${allergy}`, reopened.code === 'setup_changed' && !reopened.data, reopened);
  }
  must('no allergy', await db.from('households').update({ allergies: [] }).eq('id', household).select());
}

/** US-7: a tick reaches another signed-in member over Realtime, and nobody outside the household. */
async function ticksArrive() {
  console.log('\nRealtime');
  const [a, b, outsider] = await Promise.all([newMember('sender'), newMember('receiver'), newMember('listener')]);
  const plan: string = must('a plan', await save(a.household, newPlan()));
  const [{ invite_code }] = must('read invite code', await a.db.from('households').select('invite_code'));
  must('B joins', await b.db.rpc('join_household_by_invite_code', { code: invite_code }));
  const listen = async (db: SupabaseClient) => {
    const events: Row[] = [];
    await new Promise<void>((resolve, reject) => {
      const late = setTimeout(() => reject(new Error('Realtime did not start within 20 seconds')), 20_000);
      db.channel(`test:${randomUUID()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'grocery_items', filter: `household_id=eq.${a.household}` }, (e) => events.push({ table: e.table, event: e.eventType, ...e.new }))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'plans', filter: `household_id=eq.${a.household}` }, (e) => events.push({ table: e.table, event: e.eventType, ...e.new }))
        // Without a filter, as an attacker would: row-level security does not cover these events.
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'grocery_items' }, (e) => events.push({ table: e.table, event: e.eventType, ...e.old }))
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'plans' }, (e) => events.push({ table: e.table, event: e.eventType, ...e.old }))
        .on('system', {}, (e) => {
          clearTimeout(late);
          if (e.status === 'ok') resolve();
          else reject(new Error(`Realtime: ${e.message}`));
        })
        .subscribe();
    });
    return events;
  };
  const [seen, leaked] = await Promise.all([listen(b.db), listen(outsider.db)]);
  const until = async (found: () => boolean) => {
    for (const end = Date.now() + 15_000; !found() && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 100));
    return found();
  };
  const began = Date.now();
  must('A ticks the eggs', await a.db.from('grocery_items').update({ ticked: true }).eq('plan_id', plan).eq('ingredient_id', 'egg-medium').select());
  const arrived = await until(() => seen.some((e) => e.table === 'grocery_items' && e.ingredient_id === 'egg-medium' && e.ticked === true));
  check(`client B receives client A's tick, ${Date.now() - began} ms`, arrived, seen);
  const { error } = await savePrice(a.household, { total_centavos: 4200, groceries: [eggs(2), rice] });
  check('client B receives the new total', !error && await until(() => seen.some((e) => e.table === 'plans' && e.total_centavos === 4200)), seen);
  // This list has no rice, so its row is deleted. The changed plan is what tells the other phone to load the list again.
  const removed = await savePrice(a.household, { total_centavos: 1800, groceries: [eggs(2)] });
  check('client B is told to refresh when a grocery is removed', !removed.error &&
    await until(() => seen.some((e) => e.table === 'plans' && e.event === 'UPDATE' && e.total_centavos === 1800)), { removed, seen });
  const left = must('B reads the list', await b.db.from('grocery_items').select('ingredient_id').eq('plan_id', plan));
  check('client B then reads the list without that grocery', isDeepStrictEqual(left, [{ ingredient_id: 'egg-medium' }]), left);
  // The same changes would have reached the outsider by now.
  await new Promise((resolve) => setTimeout(resolve, 2000));
  const deletes = (events: Row[]) => events.filter((e) => e.event === 'DELETE');
  check(`SEC-1: an outsider receives 0 DELETE events, got ${deletes(leaked).length}`, deletes(leaked).length === 0, deletes(leaked));
  check(`SEC-1: a member receives 0 DELETE events, got ${deletes(seen).length}`, deletes(seen).length === 0, deletes(seen));
  check('blocked: someone outside the household receives nothing', leaked.length === 0, leaked);
}

/** Real plans from Groq. Its free plan allows 8,000 tokens a minute, so it waits between plans. */
async function realPlans() {
  const one = process.argv.includes('--plan');
  const live = one || process.argv.includes('--live');
  const { db, household } = await newMember('plans');
  must('setup', await db.from('households').update({ people: 2, appliances: ['stove'], allergies: ['egg', 'garlic', 'other:ginger'] }).eq('id', household).select());
  const ask = async (body: Row) => {
    const began = Date.now();
    const { error } = await db.functions.invoke('generate-plan', { body });
    const code = error && await error.context?.text?.().catch(() => '');
    return { ok: !error, detail: `${((Date.now() - began) / 1000).toFixed(1)} s ${error ? `${error.message} ${code}` : ''}` };
  };
  const read = async () => must('read the plan', await db.from('plans')
    .select('budget_centavos, total_centavos, plan_meals(id, day, meal, dish, ingredients), grocery_items(cost_centavos)').eq('household_id', household).eq('status', 'current').single());
  const wait = () => new Promise((resolve) => setTimeout(resolve, Number(process.env.GROQ_PAUSE ?? 62_000)));

  console.log('\nReal plans');
  for (const days of live ? [1] : [1, 3, 7]) {
    const { ok, detail } = await ask({ household_id: household, budget_centavos: days * 40000, days, meals: ['breakfast', 'lunch', 'dinner'] });
    check(`a plan for ${days} days, ${detail}`, ok);
    if (ok) {
      const plan = await read();
      const sum = plan.grocery_items.reduce((total, g) => total + g.cost_centavos, 0);
      check(`${days * 3} meals, total ${plan.total_centavos} of ${plan.budget_centavos} centavos`, plan.plan_meals.length === days * 3 && sum === plan.total_centavos);
      for (const m of plan.plan_meals.slice(0, 3)) console.log(`      day ${m.day} ${m.meal}: ${m.dish}`);
      const used = plan.plan_meals.flatMap((m) => [m.dish, ...m.ingredients.map((i: { ingredient_id: string }) => i.ingredient_id)]).join(', ');
      check('no egg, garlic or ginger in it', !/egg(?!plant)|garlic|ginger/i.test(used), used);
    }
    if (!live) await wait();
  }
  if (one) return;
  const [meal] = (await read()).plan_meals;
  for (const name of ['a new recipe', 'the same recipe again']) {
    const began = Date.now();
    const { data, code } = await invoke(db, 'get-recipe', { meal_id: meal.id });
    check(`${name} for ${meal.dish}, ${data?.steps?.length} steps, ${((Date.now() - began) / 1000).toFixed(1)} s ${code ?? ''}`, !code && data.steps.length > 0);
    if (name === 'a new recipe') for (const step of data?.steps ?? []) console.log(`      ${step}`);
  }
  const used = must('count recipes', await admin.from('plan_requests').select('id').eq('household_id', household).eq('kind', 'recipe')).length;
  check('two openings used one recipe', used === 1, String(used));
  if (live) await wait();
  const { ok, detail } = await ask({ swap_meal_id: meal.id });
  const swapped = (await read()).plan_meals.find((m) => m.id === meal.id);
  check(`a swap from ${meal.dish} to ${swapped?.dish}, ${detail}`, ok && swapped?.dish !== meal.dish);
}

async function cleanUp() {
  const problems: string[] = [];
  if (householdIds.length) {
    const { error } = await admin.from('households').delete().in('id', householdIds);
    if (error) problems.push(`households ${householdIds.join(', ')}: ${error.message}`);
  }
  for (const id of userIds) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) problems.push(`user ${id}: ${error.message}`);
  }
  for (const [table, column, ids] of [['households', 'id', householdIds], ['household_members', 'user_id', userIds]] as const) {
    const { data, error } = await admin.from(table).select(column).in(column, ids);
    if (error || data?.length) problems.push(`${table}: ${error?.message ?? `${data?.length} rows left`}`);
  }
  console.log('\nCleanup');
  check('test accounts and households are deleted', problems.length === 0, `Delete these by hand: ${problems.join('; ')}`);
}

try {
  // Each part has its own households, so they run at the same time.
  const groqOnly = process.argv.includes('--live') || process.argv.includes('--plan');
  const parts = groqOnly ? [] : [run, savingPlans, allergyRules, serverFunctions, ticksArrive];
  if (process.argv.includes('--plans') || groqOnly) parts.push(realPlans);
  for (const part of await Promise.allSettled(parts.map((start) => start()))) {
    if (part.status === 'rejected') failures.push(`Stopped early: ${part.reason instanceof Error ? part.reason.message : part.reason}`);
  }
} finally {
  // An open Realtime connection would keep this script running.
  for (const db of clients) db.realtime.disconnect();
  await cleanUp();
}
console.log(`\n${passed} passed, ${failures.length} failed`);
for (const failure of failures) console.log(`FAIL  ${failure}`);
process.exitCode = failures.length ? 1 : 0;
