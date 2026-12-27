// TEST-2: one household cannot read or change another's data. Uses the live project in .env.local.
// Run: npm run test:rls
// It needs the three functions on the server, and does not use Groq.
// `-- --plan` runs only one real plan for 1 day, and `-- --week` only one for 7 days, both with targets. `-- --live` runs only one real plan for 1 day, one recipe and one swap with Groq. `-- --plans` does it for 1, 3 and 7 days.
// Every rule is tested as a signed-in user or as nobody. The secret key makes and deletes the test accounts,
// tries bad and duplicate prices, and calls the database functions that only the server may use.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { ALLERGENS, choosePrice, type Region } from '../supabase/functions/_shared/budget.ts';
import { dayMatch, type DayMeal } from '../supabase/functions/_shared/match.ts';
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
const householdIds: string[] = [];

async function newMember(label: string) {
  const email = `test2-${label}-${randomUUID()}@example.com`;
  const password = randomUUID();
  const { user } = must('create test account', await admin.auth.admin.createUser({ email, password, email_confirm: true }));
  if (!user) throw new Error('create test account: no user');
  userIds.push(user.id);
  const db = client(publishableKey!);
  must('sign in', await db.auth.signInWithPassword({ email, password }));
  const { id: household } = must('open the record', await db.rpc('open_my_household').returns<{ id: string }>()) as { id: string };
  householdIds.push(household);
  must('set the region', await db.from('households').update({ region: 'NCR' }).eq('id', household).select());
  return { db, household, userId: user.id };
}

const CATALOG = ['ingredients', 'price_sources', 'official_prices', 'dishes', 'dish_ingredients'];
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
  const setup = await a.db.from('households').update({ region: 'BICOL', allergies: ['peanut'] }).eq('id', a.household).select();
  check('A changes the setup', !setup.error && setup.data?.length === 1, setup.error ?? '');
  const ticked = await a.db.from('grocery_items').update({ ticked: true }).eq('plan_id', planA).select();
  check('A ticks groceries', !ticked.error && ticked.data?.length === 2, ticked.error ?? '');

  const eaten = await a.db.from('plan_meals').update({ eaten_at: '2026-12-27T04:00:00Z' }).eq('plan_id', planA).select('id');
  check('A marks the meals of the current plan as eaten', !eaten.error && eaten.data?.length === 2, eaten);

  console.log('\nOnly the server writes plans and prices');
  for (const change of [
    { ingredients: [] }, { dish_id: 'grilled-bangus' }, { is_cut: true }, { servings: 2 }, { steps: ['x'] }, { day: 2 }, { meal: 'snack' }, { eaten_at: null, dish: 'Other dish' },
  ]) refused(`A changes ${Object.keys(change).join(' and ')} of a meal`, await a.db.from('plan_meals').update(change).eq('plan_id', planA), DENIED);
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
  refused('A changes the number of people', await a.db.from('households').update({ people: 2 }).eq('id', a.household), DENIED);
  refused('the server saves 2 people', await admin.from('households').update({ people: 2 }).eq('id', a.household), BAD_VALUE);
  refused('a region that does not exist', await a.db.from('households').update({ region: 'MARS' }).eq('id', a.household), BAD_VALUE);
  noRows("B changes A's setup", await b.db.from('households').update({ region: 'CAR' }).eq('id', a.household).select());
  noRows("B marks A's meal as eaten", await b.db.from('plan_meals').update({ eaten_at: null }).eq('household_id', a.household).select());
  refused('nobody marks a meal as eaten', await nobody.from('plan_meals').update({ eaten_at: null }).eq('household_id', a.household), DENIED);
  noRows("B ticks A's groceries", await b.db.from('grocery_items').update({ ticked: false }).eq('household_id', a.household).select());

  console.log('\nHouseholds and memberships change only through the functions');
  refused('B adds themselves to A', await b.db.from('household_members').insert({ household_id: a.household, user_id: b.userId }), DENIED);
  refused('B moves their membership to A', await b.db.from('household_members').update({ household_id: a.household }).eq('user_id', b.userId), DENIED);
  refused("B removes A's membership", await b.db.from('household_members').delete().eq('household_id', a.household), DENIED);
  refused('A adds a household directly', await a.db.from('households').insert({ name: 'Direct', region: 'NCR' }), DENIED);
  refused('A deletes a household', await a.db.from('households').delete().eq('id', a.household), DENIED);
  refused('the server adds a second account to a record', await admin.from('household_members').insert({ household_id: a.household, user_id: b.userId }), DUPLICATE);
  const again = await Promise.all([a.db.rpc('open_my_household'), a.db.rpc('open_my_household')]);
  check('opening the record again returns the same one', again.every((r) => !r.error && (r.data as unknown as Row).id === a.household), again);
  for (const [name, args] of [['create_household', { household_name: 'x', household_region: 'NCR' }], ['join_household_by_invite_code', { code: 'x' }]] as const) {
    const gone = await b.db.rpc(name, args);
    check(`${name} is gone`, gone.error?.code === 'PGRST202', gone);
  }

  console.log('\nNobody signed in');
  for (const table of [...MEMBER_TABLES, ...CATALOG]) refused(`nobody reads ${table}`, await nobody.from(table).select(), DENIED);
  for (const [table, row] of sampleRows(a.household, planA)) refused(`nobody adds to ${table}`, await nobody.from(table).insert(row), DENIED);
  refused('nobody opens a record', await nobody.rpc('open_my_household'), DENIED);

  console.log('\nPrices are loaded and read only');
  const catalog: Record<string, Row[]> = readCatalog();
  const sorted = (list: Row[]) => list.map((r) => JSON.stringify(Object.entries(r).sort())).sort();
  for (const table of CATALOG) {
    const found = must(`read ${table}`, await a.db.from(table).select(Object.keys(catalog[table][0]).join(','))) as unknown as Row[];
    check(`${table} matches the ${catalog[table].length} rows in data/`, isDeepStrictEqual(sorted(found), sorted(catalog[table])), `found ${found.length}`);
    const key = table === 'official_prices' || table === 'dish_ingredients' ? 'ingredient_id' : 'id';
    refused(`A adds to ${table}`, await a.db.from(table).insert(catalog[table][0]), DENIED);
    refused(`A changes ${table}`, await a.db.from(table).update({ [key]: 'x' }).eq(key, 'no-such-row'), DENIED);
    // Own foods may be deleted, so for this table the rules answer and not the grants.
    if (table === 'ingredients') noRows('A deletes a shared food', await a.db.from(table).delete().eq('id', 'oats').select());
    else refused(`A deletes from ${table}`, await a.db.from(table).delete().eq(key, 'no-such-row'), DENIED);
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
  const eat = (plan: string) => db.from('plan_meals').update({ eaten_at: '2026-12-27T04:00:00+00:00' }).eq('plan_id', plan).select('id');
  must('both meals are eaten', await eat(second));

  must('tick', await db.from('grocery_items').update({ ticked: true }).eq('plan_id', second).select());
  const meals = must('read meals', await db.from('plan_meals').select().eq('plan_id', second).order('meal'));
  const lunch = meals.find((m) => m.meal === 'lunch')!;
  const swapped = { ...newPlan(), total_centavos: 3700, groceries: [eggs(3), rice], meals: [{ dish: 'Swapped dish', ingredients: [{ ingredient_id: 'egg-medium', qty: 3 }] }] };
  const swap = await save(household, swapped, lunch.id);
  check('a swap keeps the same plan', !swap.error && swap.data === second && (await current())[0].total_centavos === 3700, swap);
  const after = must('read meals', await db.from('plan_meals').select().eq('plan_id', second).order('meal'));
  check('a swap changes only that meal', isDeepStrictEqual(after, meals.map((m) => (m === lunch ? { ...m, ...swapped.meals[0], eaten_at: null } : m))), after);
  check('a swap clears Eaten of that meal only', after.every((m) => (m.eaten_at === null) === (m.id === lunch.id)), after);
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
  noRows('a meal of a replaced plan is marked as eaten', await eat(second));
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

/** Two first calls at the same moment must not make two records. */
async function firstOpen() {
  console.log('\nFirst open');
  const email = `test2-first-${randomUUID()}@example.com`;
  const password = randomUUID();
  const { user } = must('create test account', await admin.auth.admin.createUser({ email, password, email_confirm: true }));
  userIds.push(user!.id);
  const db = client(publishableKey!);
  must('sign in', await db.auth.signInWithPassword({ email, password }));
  const opened = await Promise.all(Array.from({ length: 5 }, () => db.rpc('open_my_household')));
  const ids = new Set(opened.map((r) => (r.data as unknown as Row | null)?.id));
  householdIds.push(...[...ids].filter((id) => typeof id === 'string'));
  check('5 first calls at once make one record', opened.every((r) => !r.error) && ids.size === 1, opened);
  const [row] = must('read it', await db.from('households').select('region, people, appliances'));
  check('a new record has no location and no answers', isDeepStrictEqual(row, { region: 'PH', people: 1, appliances: [] }), row);
}

/** Foods that one account adds. The service key passes the rules, so the server functions are tried too. */
async function ownFoods() {
  const [a, b] = await Promise.all([newMember('food-a'), newMember('food-b')]);
  console.log('\nOwn foods');
  const id = `own-test-${randomUUID().slice(0, 8)}`;
  const food = { id, name: 'Test bar', market: 'supermarket', food_group: 'own', unit: 'g', household_id: a.household, allergens: ['milk'] };
  const added = await a.db.from('ingredients').insert(food).select('id');
  check('A adds a food', !added.error && added.data?.length === 1, added);
  noRows('B reads it', await b.db.from('ingredients').select().eq('id', id));
  noRows('B deletes it', await b.db.from('ingredients').delete().eq('id', id).select());
  refused('B puts it in food at home', await b.db.from('pantry_items').insert({ household_id: b.household, ingredient_id: id, qty: 1 }), DENIED);
  refused("B adds a food to A's list", await b.db.from('ingredients').insert({ ...food, id: `${id}b` }), DENIED);
  refused('A adds a shared food', await a.db.from('ingredients').insert({ ...food, id: 'test-shared', household_id: null }), DENIED);
  refused('A changes a food', await a.db.from('ingredients').update({ allergens: [] }).eq('id', id), DENIED);
  refused('nobody adds a food', await nobody.from('ingredients').insert({ ...food, id: `${id}c` }), DENIED);
  for (const [name, change] of [
    ['an own food with a shared ID', { id: 'test-shared' }], ['a name of 1 letter', { name: 'x' }], ['an unknown allergen', { allergens: ['dust'] }],
    ['half of the nutrition', { kcal: 10 }], ['negative calories', { kcal: -1, protein_g: 0, carbs_g: 0, fat_g: 0 }],
  ] as const) refused(name, await a.db.from('ingredients').insert({ ...food, id: `${id}d`, ...change }), BAD_VALUE);

  const price = { ingredient_id: id, price_centavos: 5000, price_qty: 100 };
  const stolen = await invoke(b.db, 'save-price', { household_id: b.household, ...price });
  check("blocked: B prices A's food", stolen.code === 'invalid_input', stolen);
  const priced = await invoke(a.db, 'save-price', { household_id: a.household, ...price });
  check('A prices the food', !priced.code, priced);
  const pantry = await a.db.from('pantry_items').insert({ household_id: a.household, ingredient_id: id, qty: 5 }).select();
  check('A puts it in food at home', !pantry.error, pantry);
  const plan = { ...newPlan(), groceries: [{ ...rice, ingredient_id: id }], meals: [{ day: 1, meal: 'snack', dish: 'Test bar', ingredients: [{ ingredient_id: id, qty: 100 }] }] };
  must('a plan with it', await save(a.household, { ...plan, allergies: [] }));
  noRows('A deletes a food that a plan uses', await a.db.from('ingredients').delete().eq('id', id).select());
  const spare = { ...food, id: `${id}e`, name: 'Spare bar' };
  must('another food', await a.db.from('ingredients').insert(spare).select('id'));
  const spared = await invoke(a.db, 'save-price', { household_id: a.household, ...price, ingredient_id: spare.id });
  const gone = await a.db.from('ingredients').delete().eq('id', spare.id).select('id');
  const left = must('read prices', await a.db.from('household_prices').select('id').eq('ingredient_id', spare.id));
  check('A deletes an unused food together with its price', !spared.code && gone.data?.length === 1 && left.length === 0, { spared, gone, left });
}

/** US-12: targets, and gym meals through generate-plan. Groq is not used. */
async function gymMeals() {
  const [a, b] = await Promise.all([newMember('gym-a'), newMember('gym-b')]);
  console.log('\nGym meals and targets');
  const { db, household } = a;
  const set = (change: Row) => db.from('households').update(change).eq('id', household).select();
  const targets = { goal: 'build', body_kg: 61.5, target_kcal: 2800, target_protein_g: 150, target_carbs_g: 300, target_fat_g: 80 };
  const saved = await set({ ...targets, appliances: ['stove'] });
  check('a member saves a goal, a weight and targets', !saved.error && isDeepStrictEqual({ ...saved.data[0], ...targets }, saved.data[0]), saved);
  const COLUMNS = 'goal, body_kg, target_kcal, target_protein_g, target_carbs_g, target_fat_g';
  noRows("B reads A's targets", await b.db.from('households').select(COLUMNS).eq('id', household));
  noRows("B changes A's targets", await b.db.from('households').update({ target_kcal: 900 }).eq('id', household).select());
  refused('nobody reads targets', await nobody.from('households').select(COLUMNS), DENIED);
  for (const bad of [{ goal: 'bulk' }, { body_kg: 29 }, { body_kg: 301 }, { target_kcal: 799 }, { target_kcal: 10001 }, { target_protein_g: -1 }]) {
    refused(`the setup ${JSON.stringify(bad)}`, await set(bad), BAD_VALUE);
  }
  refused('4 amounts for 5 weights', await admin.from('dish_ingredients').update({ scaled_qty: [1, 2, 3, 4] }).eq('dish_id', 'grilled-bangus').eq('ingredient_id', 'bangus'), BAD_VALUE);
  refused('a shared food with macros and no source', await admin.from('ingredients').update({ macro_source: null }).eq('id', 'oats'), BAD_VALUE);

  const plan: string = must('a plan', await save(household, newPlan()));
  const read = async () => must('read the plan', await db.from('plan_meals').select('id, meal, dish, ingredients, dish_id, is_cut, eaten_at').eq('plan_id', plan).order('meal'));
  const lunch = (await read()).find((m) => m.meal === 'lunch')!;
  check('a normal meal has no gym meal', lunch.dish_id === null && lunch.is_cut === false, lunch);
  const now = async () => (await read()).find((m) => m.id === lunch.id)!;
  const kinds = async (kind: string) => must('count requests', await admin.from('plan_requests').select('id').eq('household_id', household).eq('kind', kind)).length;
  // Uses up the day, so a gym meal that counted would be refused.
  const rest = Array.from({ length: 10 - await kinds('plan') }, () => ({ household_id: household, kind: 'plan', finished_at: new Date().toISOString() }));
  must('use the other plans of today', await admin.from('plan_requests').insert(rest).select());

  const pick = (dish_id: string, is_cut = false, who = db) => invoke(who, 'generate-plan', { swap_meal_id: lunch.id, dish_id, is_cut });
  const picked = await pick('salmon-kangkong-kamote');
  const salmon = await now();
  const amount = (meal: typeof salmon, id: string) => (meal.ingredients as { ingredient_id: string; qty: number }[]).find((i) => i.ingredient_id === id)?.qty;
  check('a gym meal is saved after 10 plans', !picked.code && salmon.dish_id === 'salmon-kangkong-kamote' && !salmon.is_cut, { picked, salmon });
  check('its protein fits 61.5 kg', amount(salmon, 'salmon') === 119, salmon);
  const list = must('read groceries', await db.from('grocery_items').select('ingredient_id, buy_qty, cost_centavos').eq('plan_id', plan));
  const [total] = must('read the total', await db.from('plans').select('total_centavos').eq('id', plan));
  check('food without a price is not in the list or the total', !list.some((g) => ['salmon', 'kangkong'].includes(g.ingredient_id)) &&
    total.total_centavos === list.reduce((sum, g) => sum + g.cost_centavos, 0), { list, total });
  // 250 g of peeled kamote is 348 g with its peel.
  check('peel is added to what is bought', list.find((g) => g.ingredient_id === 'kamote')?.buy_qty === 400, list);

  const own = await invoke(db, 'save-price', { household_id: household, ingredient_id: 'salmon', price_centavos: 90000, price_qty: 1000 });
  const added = must('read groceries', await db.from('grocery_items').select('buy_qty, cost_centavos').eq('plan_id', plan).eq('ingredient_id', 'salmon'));
  check('a price for the salmon puts it in the list', !own.code && isDeepStrictEqual(added, [{ buy_qty: 200, cost_centavos: 18000 }]), { own, added });

  const recipe = await invoke(db, 'get-recipe', { meal_id: lunch.id });
  check('get-recipe gives the steps of the gym meal and uses no recipe', recipe.data?.steps?.length === 6 && (await kinds('recipe')) === 0, recipe);

  const regular = await pick('shrimp-kalabasa-gata');
  const before = await now();
  must('eat it', await db.from('plan_meals').update({ eaten_at: new Date().toISOString() }).eq('id', lunch.id).select('id'));
  const cut = await pick('shrimp-kalabasa-gata', true);
  const after = await now();
  check('the cut version changes the amounts of the same meal', !regular.code && !cut.code && !before.is_cut && after.is_cut && after.dish_id === before.dish_id &&
    amount(before, 'rice-regular') === 78 && amount(after, 'rice-regular') === 43 && amount(after, 'shrimp') === amount(before, 'shrimp'), { regular, cut, before, after });

  check('changing the version clears Eaten', after.eaten_at === null, after);

  for (const [appliances, dish, expected] of [
    [['rice-cooker'], 'beef-bistek', 'dish_equipment'], [['microwave'], 'grilled-bangus', 'dish_equipment'], [['refrigerator'], 'beef-bistek', 'dish_equipment'],
    [['induction-cooker', 'oven'], 'tortang-talong-beef', 'dish_equipment'], [['induction-cooker', 'baking-oven'], 'tortang-talong-beef', null],
    [['rice-cooker'], 'overnight-oats-yogurt', null], [['stove'], 'shrimp-kalabasa-gata', null],
  ] as [string[], string, string | null][]) {
    must('the kitchen', await set({ appliances }));
    const tried = await pick(dish);
    check(`${expected ? 'blocked: ' : ''}${dish} with only ${appliances.join(' and ')}`, tried.code === expected && ((await now()).dish_id === dish) === !expected, tried);
  }

  must('a shellfish allergy', await set({ allergies: ['shellfish'] }));
  const recipeNow = await invoke(db, 'get-recipe', { meal_id: lunch.id });
  check('TEST-1: the steps of a gym meal with a new allergy are not returned', recipeNow.code === 'setup_changed', recipeNow);
  for (const [name, setup, dish] of [
    ['a tagged allergy', { allergies: ['fish'] }, 'grilled-bangus'], ['a typed allergy that only the steps name', { allergies: ['other:vinegar'] }, 'lean-tapsilog'],
    ['a dislike', { allergies: [], dislikes: ['tofu'] }, 'monggo-tokwa-bowl'],
  ] as [string, Row, string][]) {
    must('the setup', await set(setup));
    const blocked = await pick(dish);
    check(`blocked: a gym meal with ${name}`, blocked.code === 'dish_blocked' && (await now()).dish_id === 'shrimp-kalabasa-gata', blocked);
  }
  must('no limits', await set({ allergies: [], dislikes: [] }));
  for (const [name, dish, is_cut, expected, who] of [
    ['a gym meal that does not exist', 'no-such-dish', false, 'invalid_input', db], ['a cut version that does not exist', 'grilled-bangus', true, 'invalid_input', db],
    ["B picks for A's plan", 'grilled-bangus', false, 'not_found', b.db], ['nobody picks', 'grilled-bangus', false, 'not_signed_in', nobody],
  ] as [string, string, boolean, string, SupabaseClient][]) {
    const bad = await pick(dish, is_cut, who);
    check(`blocked: ${name}`, bad.code === expected, bad);
  }
  check('gym meals used none of the 10 plans', (await kinds('plan')) === 10, await kinds('plan'));

  must('a new day', await admin.from('plan_requests').update({ manila_day: '2026-01-01' }).eq('household_id', household).select());
  must('a normal swap', await save(household, { ...newPlan(), allergies: [], meals: [newPlan().meals[0]] }, lunch.id));
  const normal = await now();
  check('a normal swap clears the gym meal', normal.dish_id === null && normal.is_cut === false && normal.dish === 'Test dish', normal);
}

const TARGETS = { target_kcal: 2500, target_protein_g: 156, target_carbs_g: 300, target_fat_g: 75 };
/** Prints each day against its targets, with the numbers that the app shows. */
function showMatch(plan: { budget_centavos: number; plan_meals: object[] }) {
  const { ingredients, official_prices, price_sources } = readCatalog();
  const official = official_prices.map((p) => {
    const { area, report_date } = price_sources.find((s) => s.id === p.price_source_id)!;
    return { ...p, area: area as Region, report_date };
  });
  const foods = ingredients.map((i) => ({ ...i, price: choosePrice(i, 'NCR', official, []) }));
  const meals = plan.plan_meals as DayMeal[];
  for (const day of [...new Set(meals.map((m) => m.day))].sort()) {
    const { targets, total, short } = dayMatch(day, meals, { foods, pantry: [], budget_centavos: plan.budget_centavos, targets: TARGETS, people: 1 })!;
    const off = (100 * (total.kcal / targets.target_kcal! - 1)).toFixed(1);
    console.log(`      day ${day}: ${total.atLeast ? 'at least ' : ''}${Math.round(total.kcal)} of ${targets.target_kcal} kcal (${off}%), ${Math.round(total.protein_g)} of ${targets.target_protein_g} g protein, ` +
      `${Math.round(total.carbs_g)} of ${targets.target_carbs_g} g carbs, ${Math.round(total.fat_g)} of ${targets.target_fat_g} g fat. ${short ? JSON.stringify(short) : 'Fits.'}`);
  }
}

/** Real plans from Groq. Its free plan allows 8,000 tokens a minute, so it waits between plans. */
async function realPlans() {
  const week = process.argv.includes('--week');
  const one = week || process.argv.includes('--plan');
  const live = one || process.argv.includes('--live');
  const { db, household } = await newMember('plans');
  must('setup', await db.from('households').update({ appliances: ['stove'], allergies: ['egg', 'garlic', 'other:ginger'], ...TARGETS }).eq('id', household).select());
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
  for (const days of week ? [7] : live ? [1] : [1, 3, 7]) {
    const { ok, detail } = await ask({ household_id: household, budget_centavos: days * 40000, days, meals: ['breakfast', 'lunch', 'dinner'] });
    check(`a plan for ${days} days, ${detail}`, ok);
    if (ok) {
      const plan = await read();
      const sum = plan.grocery_items.reduce((total, g) => total + g.cost_centavos, 0);
      check(`${days * 3} meals, total ${plan.total_centavos} of ${plan.budget_centavos} centavos`, plan.plan_meals.length === days * 3 && sum === plan.total_centavos);
      for (const m of plan.plan_meals.slice(0, 3)) console.log(`      day ${m.day} ${m.meal}: ${m.dish}`);
      showMatch(plan);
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
  const groqOnly = ['--live', '--plan', '--week'].some((flag) => process.argv.includes(flag));
  const parts = groqOnly ? [] : [run, savingPlans, allergyRules, serverFunctions, firstOpen, ownFoods, gymMeals];
  if (process.argv.includes('--plans') || groqOnly) parts.push(realPlans);
  for (const part of await Promise.allSettled(parts.map((start) => start()))) {
    if (part.status === 'rejected') failures.push(`Stopped early: ${part.reason instanceof Error ? part.reason.message : part.reason}`);
  }
} finally {
  await cleanUp();
}
console.log(`\n${passed} passed, ${failures.length} failed`);
for (const failure of failures) console.log(`FAIL  ${failure}`);
process.exitCode = failures.length ? 1 : 0;
