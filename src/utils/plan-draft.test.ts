import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_DRAFT, draftProblems, formatQty, parseQty, readDraft } from './plan-draft.ts';

const DRAFT = { budget_centavos: 123450, days: 7, meals: ['lunch', 'dinner'] };

test('readDraft returns the saved answers', () => {
  assert.deepEqual(readDraft(JSON.stringify(DRAFT)), DRAFT);
});

test('readDraft starts again when the saved answers are missing or damaged', () => {
  const damaged = [
    null, '', '{', 'null', '[]', '5',
    ...[
      { budget_centavos: 0 }, { budget_centavos: 10.5 }, { budget_centavos: '500' },
      { days: 0 }, { days: 8 }, { days: 1.5 },
      { meals: [] }, { meals: ['brunch'] }, { meals: 'lunch' },
    ].map((change) => JSON.stringify({ ...DRAFT, ...change })),
  ];
  for (const text of damaged) assert.deepEqual(readDraft(text), DEFAULT_DRAFT, String(text));
});

test('draftProblems asks for a budget and a meal', () => {
  assert.deepEqual(draftProblems(DRAFT), {});
  assert.deepEqual(draftProblems(DEFAULT_DRAFT), {});
  assert.ok(draftProblems({ ...DRAFT, budget_centavos: 0 }).budget);
  assert.ok(draftProblems({ ...DRAFT, meals: [] }).meals);
});

test('parseQty accepts whole amounts', () => {
  assert.equal(parseQty('500'), 500);
  assert.equal(parseQty(' 1,000 '), 1000);
});

test('parseQty rejects amounts the database would refuse or misread', () => {
  for (const text of ['', '0', '-5', '1.5', '2 kg', 'abc', '1000000']) assert.equal(parseQty(text), null, text);
});

test('formatQty', () => {
  assert.equal(formatQty(1500, 'g'), '1,500 g');
  assert.equal(formatQty(1, 'pc'), '1 pc');
  assert.equal(formatQty(12, 'pc'), '12 pcs');
});
