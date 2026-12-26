// TEST-2: one household cannot read or change another's data. Uses the live project in .env.local.
// Run: npm run test:rls
// Every rule is tested as a signed-in user or as nobody. The secret key only makes and deletes the
// test accounts, and tries one duplicate price that no app user is allowed to write.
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
const NO_PARENT = '23503';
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

/** One valid row for each table a member may write to. */
const sampleRows = (household_id: string, plan_id: string): [string, Row, Row][] => [
  ['plans', { id: plan_id, household_id, budget_centavos: 100000, days: 3, total_centavos: 90000 }, { days: 4 }],
  ['household_prices', { household_id, ingredient_id: 'tofu', region: 'NCR', price_centavos: 3000, price_qty: 400 }, { price_centavos: 3100 }],
  ['pantry_items', { household_id, ingredient_id: 'egg-medium', qty: 6 }, { qty: 5 }],
  ['plan_meals', { plan_id, household_id, day: 1, meal: 'lunch', dish: 'Test dish', ingredients: [{ ingredient_id: 'egg-medium', qty: 2 }] }, { dish: 'Other dish' }],
  ['grocery_items', { plan_id, household_id, ingredient_id: 'egg-medium', buy_qty: 2, cost_centavos: 1800, price_label: 'Test', price_date: '2026-12-24' }, { ticked: true }],
];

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
  const planA = randomUUID();
  const planB = randomUUID();

  console.log('\nMembers can use their own household');
  for (const [table, row, change] of sampleRows(a.household, planA)) {
    const added = await a.db.from(table).insert(row).select();
    check(`A adds to ${table}`, !added.error && added.data?.length === 1, added.error ?? '');
    const changed = await a.db.from(table).update(change).eq('household_id', a.household).select();
    check(`A changes ${table}`, !changed.error && changed.data?.length === 1, changed.error ?? '');
  }
  const setup = await a.db.from('households').update({ people: 2, allergies: ['peanut'] }).eq('id', a.household).select();
  check('A changes the setup', !setup.error && setup.data?.length === 1, setup.error ?? '');
  must('B adds a plan', await b.db.from('plans').insert(sampleRows(b.household, planB)[0][1]).select());
  const before = await everything(a.db, a.household);
  check('A sees a row in every table', Object.values(before).every((list) => (list as Row[]).length === 1), before);

  console.log("\nB cannot reach A's household");
  for (const table of MEMBER_TABLES) {
    const column = table === 'households' ? 'id' : 'household_id';
    noRows(`B reads ${table}`, await b.db.from(table).select().eq(column, a.household));
    const visible = await b.db.from(table).select(column);
    check(`B lists only their own ${table}`, !visible.error && (visible.data as unknown as Row[]).every((r) => r[column] === b.household), visible);
  }
  for (const [table, row, change] of sampleRows(a.household, planA)) {
    refused(`B adds to ${table}`, await b.db.from(table).insert({ ...row, ...(table === 'plans' && { id: randomUUID() }) }), DENIED);
    noRows(`B changes ${table}`, await b.db.from(table).update(change).eq('household_id', a.household).select());
    noRows(`B deletes from ${table}`, await b.db.from(table).delete().eq('household_id', a.household).select());
    refused(`A moves a ${table} row to B`, await a.db.from(table).update({ household_id: b.household }).eq('household_id', a.household), DENIED);
  }
  noRows("B changes A's setup", await b.db.from('households').update({ name: 'Taken' }).eq('id', a.household).select());
  refused("B attaches a meal to A's plan", await b.db.from('plan_meals')
    .insert({ plan_id: planA, household_id: b.household, day: 2, meal: 'lunch', dish: 'Test dish', ingredients: [] }), NO_PARENT);
  refused("B attaches groceries to A's plan", await b.db.from('grocery_items')
    .insert({ ...sampleRows(b.household, planA)[4][1], ingredient_id: 'tofu' }), NO_PARENT);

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
  const plan = { household_id: a.household, budget_centavos: 100000, days: 3, total_centavos: 0 };
  const price = { household_id: a.household, ingredient_id: 'oats', region: 'NCR', price_centavos: 5000, price_qty: 500 };
  for (const days of [0, 8]) refused(`CON-1: a plan of ${days} days`, await a.db.from('plans').insert({ ...plan, days }), BAD_VALUE);
  for (const amount of [0, -1]) {
    refused(`CON-2: a budget of ${amount}`, await a.db.from('plans').insert({ ...plan, budget_centavos: amount }), BAD_VALUE);
    refused(`CON-2: a price of ${amount}`, await a.db.from('household_prices').insert({ ...price, price_centavos: amount }), BAD_VALUE);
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
  for (const [table] of sampleRows(a.household, planA).reverse()) {
    const removed = await b.db.from(table).delete().eq('household_id', a.household).select();
    check(`a member deletes from ${table}`, !removed.error && removed.data?.length === 1, removed.error ?? '');
  }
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
} catch (error) {
  failures.push(`Stopped early: ${error instanceof Error ? error.message : error}`);
} finally {
  await cleanUp();
}
console.log(`\n${passed} passed, ${failures.length} failed`);
for (const failure of failures) console.log(`FAIL  ${failure}`);
process.exitCode = failures.length ? 1 : 0;
