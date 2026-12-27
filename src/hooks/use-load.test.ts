import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterFailure } from './use-load.ts';

test('a failed refresh keeps what is on the screen and marks it as not updated', () => {
  assert.deepEqual(afterFailure({ data: ['rice'] }, new Error('offline')), { data: ['rice'], stale: true });
});

test('"no plan yet" is an answer too, so a failed refresh keeps it', () => {
  assert.deepEqual(afterFailure({ data: null }, new Error('offline')), { data: null, stale: true });
});

test('a failed first load shows the problem', () => {
  assert.deepEqual(afterFailure({}, new Error('offline')), { problem: 'offline' });
  assert.deepEqual(afterFailure({}, 'x'), { problem: 'Something went wrong. Try again.' });
});
