import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALLERGENS } from '../../supabase/functions/_shared/budget.ts';
import { findOptions } from './options.ts';
import {
  ALLERGIES, allergyLabel, applianceLabel, APPLIANCES, NO_ALLERGIES, OTHER, pickAllergies, readCustomAllergy, setupDone, setupForm, setupProblems, setupRow, toggle,
} from './setup.ts';

const NO_TARGETS = { goal: null, body_kg: null, target_kcal: null, target_protein_g: null, target_carbs_g: null, target_fat_g: null };
const EMPTY = { appliances: [], diet: null, allergies: [], dislikes: [], ...NO_TARGETS };
const FILLED = {
  appliances: ['stove'], diet: 'Less salt', allergies: ['egg'], dislikes: ['okra'],
  goal: 'build' as const, body_kg: 72.5, target_kcal: 2800, target_protein_g: 150, target_carbs_g: 0, target_fat_g: 80,
};

test('ALLERGIES offers exactly the allergens that budget.ts checks', () => {
  const offered = ALLERGIES.map((a) => a.value).filter((a) => a !== NO_ALLERGIES && a !== OTHER);
  assert.deepEqual(offered.toSorted(), ALLERGENS.toSorted());
});

test('setupDone needs an appliance', () => {
  assert.equal(setupDone(EMPTY), false);
  assert.equal(setupDone(FILLED), true);
});

test('a first setup does not assume that there are no allergies', () => {
  assert.deepEqual(setupForm(EMPTY).allergies, []);
  assert.ok(setupProblems(setupForm(EMPTY)).allergies);
});

test('a finished setup without allergies shows that answer', () => {
  assert.deepEqual(setupForm({ ...FILLED, allergies: [] }).allergies, [NO_ALLERGIES]);
});

test('setupProblems names each missing answer', () => {
  const problems = setupProblems(setupForm(EMPTY));
  assert.ok(problems.appliances);
  assert.ok(problems.allergies);
  assert.deepEqual(setupProblems(setupForm(FILLED)), {});
});

test('setupProblems follows the database limit of 200 for the diet', () => {
  assert.equal(setupProblems({ ...setupForm(FILLED), diet: ` ${'a'.repeat(200)} ` }).diet, undefined);
  assert.ok(setupProblems({ ...setupForm(FILLED), diet: 'a'.repeat(201) }).diet);
});

test('pickAllergies keeps "No allergies" and real allergies apart', () => {
  assert.deepEqual(pickAllergies(['egg'], ['egg', NO_ALLERGIES]), [NO_ALLERGIES]);
  assert.deepEqual(pickAllergies([NO_ALLERGIES], [NO_ALLERGIES, 'egg']), ['egg']);
  assert.deepEqual(pickAllergies(['egg'], ['egg', 'fish']), ['egg', 'fish']);
  assert.deepEqual(pickAllergies([NO_ALLERGIES], []), []);
});

test('setupRow returns what was loaded', () => {
  assert.deepEqual(setupRow(setupForm(FILLED)), FILLED);
});

test('setupRow never sends "none" as an allergy or a blank diet', () => {
  const row = setupRow({ ...setupForm(FILLED), allergies: [NO_ALLERGIES], diet: '  ' });
  assert.deepEqual(row.allergies, []);
  assert.equal(row.diet, null);
});

test('14 kinds of equipment are offered, and what was saved before keeps its meaning', () => {
  assert.equal(new Set(APPLIANCES.map((a) => a.value)).size, 14);
  assert.ok(!APPLIANCES.some((a) => a.value === 'fridge'));
  assert.deepEqual(['fridge', 'oven', 'baking-oven', 'charcoal'].map(applianceLabel), ['Refrigerator', 'Oven toaster', 'Oven', 'Charcoal or wood']);
  const old = { ...FILLED, appliances: ['stove', 'oven', 'fridge'] };
  assert.deepEqual(setupRow(setupForm(old)), old);
  assert.deepEqual(toggle(old.appliances, 'fridge'), ['stove', 'oven']);
  assert.deepEqual(toggle(['stove'], 'air-fryer'), ['stove', 'air-fryer']);
  assert.ok(setupProblems({ ...setupForm(FILLED), appliances: toggle(['stove'], 'stove') }).appliances);
});

test('26 allergy choices, and a search finds them by title, example or Filipino name', () => {
  assert.equal(ALLERGIES.filter((a) => a.value !== NO_ALLERGIES).length, 26);
  const cases: [string, string][] = [
    ['tree nuts', 'tree-nuts'], ['almond', 'tree-nuts'], ['CASHEW', 'tree-nuts'], ['mollusks', 'mollusks'], ['squid', 'mollusks'], ['clams', 'mollusks'],
    ['cocoa', 'cocoa'], ['chocolate', 'cocoa'], [' garlic ', 'garlic'], ['prawn', 'shellfish'], ['hipon', 'shellfish'],
  ];
  for (const [query, value] of cases) assert.ok(findOptions(ALLERGIES, query).some((o) => o.value === value), query);
  // A search without a match still offers to type the allergy.
  assert.deepEqual(findOptions(ALLERGIES, 'zzz').map((o) => o.value), [OTHER]);
  assert.deepEqual(findOptions(APPLIANCES, 'oven').map((o) => o.value), ['baking-oven', 'oven']);
});

test('allergyLabel is short and readable for every saved value', () => {
  assert.deepEqual(['tree-nuts', 'cocoa', 'egg', NO_ALLERGIES, 'other:red dye 40'].map(allergyLabel),
    ['Tree nuts', 'Cocoa / Chocolate', 'Egg', 'No allergies', 'Red dye 40']);
});

test('a typed allergy is tidied before it is saved', () => {
  const cases: [string, string][] = [['  Red   Dye 40 ', 'other:red dye 40'], ['PIÑA', 'other:piña'], ['St John’s', "other:st john's"], ['ab', 'other:ab'], ['a'.repeat(40), `other:${'a'.repeat(40)}`]];
  for (const [text, value] of cases) assert.deepEqual(readCustomAllergy(text, []), { value });
  assert.deepEqual(pickAllergies([NO_ALLERGIES], [NO_ALLERGIES, 'other:ginger']), ['other:ginger']);
});

test('a wrong typed allergy gets a reason', () => {
  const cases: [string, RegExp][] = [
    ['', /Type the name/], ['   ', /Type the name/], ['a', /at least 2/], ['a'.repeat(41), /at most 40/], ['a|b', /Use only/], ['-ab', /Use only/], ['egg!', /Use only/],
    ['GINGER ', /already/],
  ];
  for (const [text, problem] of cases) assert.match(readCustomAllergy(text, ['other:ginger']).problem ?? '', problem, text);
  assert.match(readCustomAllergy('mango', Array.from({ length: 40 }, (_, i) => `other:x${i}`)).problem ?? '', /at most 40 allergies/);
});
