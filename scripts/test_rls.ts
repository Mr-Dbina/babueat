// TEST-2: one household cannot read or change another's data. Uses the live project in .env.local.
// Run: npm run test:rls
// Add `-- --plans` to also make real plans with Groq. Needs generate-plan on the server.
// Every rule is tested as a signed-in user or as nobody. The secret key makes and deletes the test accounts,
// tries one duplicate price, and calls the two plan functions that only the server may use.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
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
  const household: string = must('create household', await db.rpc('create_household', { household_name: `TEST-2 ${label}`, household_region: 'NCR' }));
  householdIds.push(household);
  return { db, household, userId: user.id };
}

const CATALOG = ['ingredients', 'price_sources', 'official_prices'];
const MEMBER_TABLES = ['households', 'household_members', 'household_prices', 'pantry_items', 'plans', 'plan_meals', 'grocery_items'];

/** One valid row and one change for each table. Members may write to the first two. */
const sampleRows = (household_id: string, plan_id: string): [string, Row, Row][] => [
  ['household_prices', { household_id, ingredient_id: 'tofu', region: 'NCR', price_centavos: 3000, price_qty: 400 }, { price_centavos: 3100 }],
  ['pantry_items', { household_id, ingredient_id: 'egg-medium', qty: 6 }, { qty: 5 }],
  ['plans', { id: plan_id, household_id, budget_centavos: 100000, days: 3, total_centavos: 90000 }, { days: 4 }],
  ['plan_meals', { plan_id, household_id, day: 1, meal: 'lunch', dish: 'Test dish', ingredients: [{ ingredient_id: 'egg-medium', qty: 2 }] }, { dish: 'Other dish' }],
  ['grocery_items', { plan_id, household_id, ingredient_id: 'egg-medium', buy_qty: 2, cost_centavos: 1800, price_label: 'Test', price_date: '2026-12-24' }, { cost_centavos: 1 }],
];
const MEMBER_WRITES = ['household_prices', 'pantry_items'];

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
const start = (for_household: string) => admin.rpc('start_plan_request', { for_household });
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

  console.log('\nOnly the server writes plans');
  for (const [table, row, change] of sampleRows(a.household, planA).filter(([table]) => !MEMBER_WRITES.includes(table))) {
    refused(`A adds to their own ${table}`, await a.db.from(table).insert(row), DENIED);
    refused(`A changes their own ${table}`, await a.db.from(table).update(change).eq('household_id', a.household), DENIED);
    refused(`A deletes from their own ${table}`, await a.db.from(table).delete().eq('household_id', a.household), DENIED);
  }
  for (const [who, db] of [['A', a.db], ['nobody', nobody]] as const) {
    refused(`${who} starts a request`, await db.rpc('start_plan_request', { for_household: a.household }), DENIED);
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
    refused(`CON-2: a price of ${amount}`, await a.db.from('household_prices').insert({ ...price, price_centavos: amount }), BAD_VALUE);
  }
  refused('CON-3: a second price from one source', await admin.from('official_prices').insert(catalog.official_prices[0]), DUPLICATE);
  refused('an allergy the budget code does not know', await a.db.from('households').update({ allergies: ['peanuts'] }).eq('id', a.household), BAD_VALUE);

  check("A's data is unchanged after all of this", isDeepStrictEqual(await everything(a.db, a.household), before));

  await savingPlans(b);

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
async function savingPlans({ db, household }: { db: SupabaseClient; household: string }) {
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

  must('B becomes allergic to egg', await db.from('households').update({ allergies: ['egg'] }).eq('id', household).select());
  const count = async () => must('count plans', await db.from('plans').select('id').eq('household_id', household)).length;
  const plans = await count();
  refused('TEST-1: a plan with an allergen', await save(household, newPlan()), RAISED);
  must('B is no longer allergic', await db.from('households').update({ allergies: [] }).eq('id', household).select());
  refused('a plan with unknown food', await save(household, newPlan('truffle')), RAISED);
  check('a refused plan leaves nothing behind', (await count()) === plans && (await current())[0]?.id === second);

  const taps = await Promise.all([start(household), start(household), start(household)]);
  check('TEST-6: three taps at once start one request', taps.filter((t) => !t.error).length === 1 &&
    taps.every((t) => !t.error || t.error.message === 'already_running'), taps);
  const request = taps.find((t) => !t.error)?.data;
  must('save', await admin.rpc('save_plan', { request, new_plan: newPlan() }));
  refused('one request saves a second plan', await admin.rpc('save_plan', { request, new_plan: newPlan() }), RAISED);

  // Plans and swaps so far: 6. The tenth is the last one.
  for (let used = 6; used < 10; used++) must(`request ${used + 1}`, await save(household, newPlan()));
  const eleventh = await start(household);
  check('blocked: the 11th request of the day', eleventh.error?.message === 'daily_limit', eleventh);
  must('move the requests to yesterday', await admin.from('plan_requests').update({ manila_day: '2026-01-01' }).eq('household_id', household).select());
  check('the next day starts at zero', !(await start(household)).error);
}

/** Phase 7: real plans from Groq. Its free plan allows 8,000 tokens a minute, so it waits between plans. */
async function realPlans() {
  const { db, household } = await newMember('plans');
  must('setup', await db.from('households').update({ people: 2, appliances: ['stove'], allergies: ['egg'] }).eq('id', household).select());
  const ask = async (body: Row) => {
    const began = Date.now();
    const { error } = await db.functions.invoke('generate-plan', { body });
    const code = error && await error.context?.text?.().catch(() => '');
    return { ok: !error, detail: `${((Date.now() - began) / 1000).toFixed(1)} s ${error ? `${error.message} ${code}` : ''}` };
  };
  const read = async () => must('read the plan', await db.from('plans')
    .select('budget_centavos, total_centavos, plan_meals(id, day, meal, dish), grocery_items(cost_centavos)').eq('household_id', household).eq('status', 'current').single());
  const wait = () => new Promise((resolve) => setTimeout(resolve, Number(process.env.GROQ_PAUSE ?? 62_000)));

  console.log('\nReal plans');
  for (const days of [1, 3, 7]) {
    const { ok, detail } = await ask({ household_id: household, budget_centavos: days * 40000, days, meals: ['breakfast', 'lunch', 'dinner'] });
    check(`a plan for ${days} days, ${detail}`, ok);
    if (ok) {
      const plan = await read();
      const sum = plan.grocery_items.reduce((total, g) => total + g.cost_centavos, 0);
      check(`${days * 3} meals, total ${plan.total_centavos} of ${plan.budget_centavos} centavos`, plan.plan_meals.length === days * 3 && sum === plan.total_centavos);
      for (const m of plan.plan_meals.slice(0, 3)) console.log(`      day ${m.day} ${m.meal}: ${m.dish}`);
    }
    await wait();
  }
  const [meal] = (await read()).plan_meals;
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
  await run();
  if (process.argv.includes('--plans')) await realPlans();
} catch (error) {
  failures.push(`Stopped early: ${error instanceof Error ? error.message : error}`);
} finally {
  await cleanUp();
}
console.log(`\n${passed} passed, ${failures.length} failed`);
for (const failure of failures) console.log(`FAIL  ${failure}`);
process.exitCode = failures.length ? 1 : 0;
