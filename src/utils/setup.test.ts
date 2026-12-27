import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALLERGENS } from '../../supabase/functions/_shared/budget.ts';
import { ALLERGIES, NO_ALLERGIES, pickAllergies, setupDone, setupForm, setupProblems, setupRow } from './setup.ts';

const EMPTY = { region: 'NCR' as const, people: 1, appliances: [], diet: null, allergies: [], dislikes: [] };
const FILLED = { region: 'BICOL' as const, people: 3, appliances: ['stove'], diet: 'Less salt', allergies: ['egg'], dislikes: ['okra'] };

test('ALLERGIES offers exactly the allergens that budget.ts checks', () => {
  const offered = ALLERGIES.map((a) => a.value).filter((a) => a !== NO_ALLERGIES);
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
