import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRanges, buildSuggestion, NO_GOAL, readTargets, targetForm, type TargetRow } from './targets.ts';

const EMPTY: TargetRow = { goal: null, body_kg: null, target_kcal: null, target_protein_g: null, target_carbs_g: null, target_fat_g: null };
const FULL: TargetRow = { goal: 'cut', body_kg: 72.5, target_kcal: 1800, target_protein_g: 150, target_carbs_g: 0, target_fat_g: 60 };

test('targets are optional and come back as they were saved', () => {
  for (const row of [EMPTY, FULL]) assert.deepEqual(readTargets(targetForm(row)), { row, problems: {} });
  assert.equal(targetForm(EMPTY).goal, NO_GOAL);
  assert.equal(readTargets({ ...targetForm(EMPTY), kcal: ' 2,800 ' }).row.target_kcal, 2800);
});
test('the limits are those of the database', () => {
  const problem = (part: object) => Object.keys(readTargets({ ...targetForm(EMPTY), ...part }).problems);
  for (const [key, good, bad] of [
    ['body_kg', ['30', '300', '72.5'], ['29.9', '300.1', '72.55', 'x', '-70']], ['kcal', ['800', '10000'], ['799', '10001', '2000.5']],
    ['protein', ['0', '1000'], ['1001', '-1']], ['carbs', ['2000'], ['2001']], ['fat', ['1000'], ['1001', 'a']],
  ] as const) {
    for (const text of good) assert.deepEqual(problem({ [key]: text }), [], `${key} ${text}`);
    for (const text of bad) assert.deepEqual(problem({ [key]: text }), [key], `${key} ${text}`);
  }
});
test('the ranges for building at 80 kg are those of the PDF', () => {
  assert.deepEqual(buildRanges(80, 2500), { protein: [128, 176], carbs: [240, 400], fat: [40, 120], kcal: [2750, 3000] });
  assert.equal(buildRanges(80, null).kcal, null);
});
test('a suggestion is inside the ranges, valid, and adds up to its calories', () => {
  for (const kg of [30, 60, 80, 120, 300]) {
    const ranges = buildRanges(kg, null);
    for (const maintenance of [null, 800, 2500, 10_000]) {
      const s = buildSuggestion(kg, maintenance);
      const { row, problems } = readTargets({ ...targetForm(EMPTY), ...s });
      assert.deepEqual(problems, {}, `${kg} ${maintenance}`);
      assert.ok(row.target_protein_g! >= ranges.protein[0] && row.target_protein_g! <= ranges.protein[1]);
      assert.ok(row.target_carbs_g! >= ranges.carbs[0]);
      assert.equal(row.target_kcal === null, maintenance === null);
    }
  }
  const s = buildSuggestion(80, 2600);
  assert.ok(Math.abs(4 * Number(s.protein) + 4 * Number(s.carbs) + 9 * Number(s.fat) - Number(s.kcal)) <= 4);
});
