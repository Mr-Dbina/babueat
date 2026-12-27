import assert from 'node:assert/strict';
import { test } from 'node:test';
import { screenFor } from './household.ts';

test('screenFor sends each account state to one screen', () => {
  const signedIn = { signedIn: true, failed: false, recovering: false, loaded: true, setUp: true };
  assert.equal(screenFor({ ...signedIn, signedIn: undefined }), 'loading');
  assert.equal(screenFor({ ...signedIn, signedIn: undefined, failed: true }), 'retry');
  assert.equal(screenFor({ ...signedIn, signedIn: false, loaded: false }), 'login');
  // A failure left over from the last account must not hide the login screen.
  assert.equal(screenFor({ ...signedIn, signedIn: false, failed: true }), 'login');
  assert.equal(screenFor({ ...signedIn, loaded: false }), 'loading');
  assert.equal(screenFor({ ...signedIn, failed: true }), 'retry');
  assert.equal(screenFor(signedIn), 'home');
  assert.equal(screenFor({ ...signedIn, setUp: false }), 'setup');
  // The new password comes first, whatever else is still loading.
  assert.equal(screenFor({ ...signedIn, recovering: true, loaded: false }), 'new-password');
});
