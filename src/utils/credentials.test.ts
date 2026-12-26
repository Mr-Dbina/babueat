import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emailProblem, newPasswordProblem } from './credentials.ts';

test('emailProblem', () => {
  assert.equal(emailProblem(' ana@example.com '), null);
  for (const bad of ['', '  ', 'ana', 'ana@', 'ana@example', 'a b@example.com']) assert.ok(emailProblem(bad), bad);
});

test('newPasswordProblem', () => {
  assert.equal(newPasswordProblem('12345678'), null);
  assert.ok(newPasswordProblem(''));
  assert.ok(newPasswordProblem('1234567'));
});
