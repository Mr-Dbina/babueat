import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatInviteCode, householdNameProblem, inviteMessage, parseInviteCode, pickActive, screenFor } from './household.ts';

const CODE = '0123456789ABCDEF0123';

test('parseInviteCode accepts the ways people type or paste a code', () => {
  for (const text of [CODE, CODE.toLowerCase(), ` ${CODE} `, '0123-4567-89ab-cdef-0123', '0123 4567 89AB CDEF 0123']) {
    assert.equal(parseInviteCode(text), CODE, text);
  }
});

test('parseInviteCode finds the code in the whole shared message', () => {
  assert.equal(parseInviteCode(inviteMessage('Bahay 2024', CODE)), CODE);
});

test('parseInviteCode rejects anything that is not one 20-character code', () => {
  for (const text of ['', 'hello', CODE.slice(1), `${CODE}4`, `G${CODE.slice(1)}`]) assert.equal(parseInviteCode(text), null, text);
});

test('formatInviteCode groups the code by four', () => {
  assert.equal(formatInviteCode(CODE), '0123-4567-89AB-CDEF-0123');
});

test('householdNameProblem follows the database limit of 1 to 60', () => {
  assert.equal(householdNameProblem(' Bahay '), null);
  assert.equal(householdNameProblem('a'.repeat(60)), null);
  assert.ok(householdNameProblem('   '));
  assert.ok(householdNameProblem('a'.repeat(61)));
});

test('pickActive keeps the saved household only while the user is in it', () => {
  const [a, b] = [{ id: 'a' }, { id: 'b' }];
  assert.equal(pickActive([a, b], 'b'), b);
  assert.equal(pickActive([a, b], 'gone'), a);
  assert.equal(pickActive([a, b], null), a);
  assert.equal(pickActive([], 'a'), null);
});

test('screenFor sends each account state to one screen', () => {
  const signedIn = { signedIn: true, failed: false, recovering: false, households: 1, setUp: true };
  assert.equal(screenFor({ ...signedIn, signedIn: undefined }), 'loading');
  assert.equal(screenFor({ ...signedIn, signedIn: undefined, failed: true }), 'retry');
  assert.equal(screenFor({ ...signedIn, signedIn: false, households: undefined }), 'login');
  // A failure left over from the last account must not hide the login screen.
  assert.equal(screenFor({ ...signedIn, signedIn: false, failed: true }), 'login');
  assert.equal(screenFor({ ...signedIn, households: undefined }), 'loading');
  assert.equal(screenFor({ ...signedIn, failed: true }), 'retry');
  assert.equal(screenFor({ ...signedIn, households: 0 }), 'household');
  assert.equal(screenFor(signedIn), 'home');
  assert.equal(screenFor({ ...signedIn, setUp: false }), 'setup');
  assert.equal(screenFor({ ...signedIn, households: 0, setUp: false }), 'household');
  // The new password comes first, whatever else is still loading.
  assert.equal(screenFor({ ...signedIn, recovering: true, households: undefined }), 'new-password');
});
