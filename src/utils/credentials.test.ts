import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanCode, codeProblem, emailProblem, newPasswordProblem } from './credentials.ts';

test('emailProblem', () => {
  assert.equal(emailProblem(' ana@example.com '), null);
  for (const bad of ['', '  ', 'ana', 'ana@', 'ana@example', 'a b@example.com']) assert.ok(emailProblem(bad), bad);
});

test('newPasswordProblem', () => {
  assert.equal(newPasswordProblem('12345678'), null);
  assert.ok(newPasswordProblem(''));
  assert.ok(newPasswordProblem('1234567'));
});

test('cleanCode accepts a code typed or pasted with spaces and text', () => {
  assert.equal(cleanCode('123456'), '123456');
  assert.equal(cleanCode(' 012 345\n'), '012345');
  assert.equal(cleanCode('Code: 123-456'), '123456');
  assert.equal(cleanCode('1234567'), '123456');
  assert.equal(cleanCode('abc'), '');
});

test('codeProblem asks for all six digits', () => {
  assert.equal(codeProblem('012345'), null);
  assert.match(codeProblem('12345')!, /6-digit/);
  assert.match(codeProblem('')!, /6-digit/);
});
