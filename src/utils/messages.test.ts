import assert from 'node:assert/strict';
import { test } from 'node:test';
import { problemText, readLink } from './messages.ts';

test('problemText names the cause of known errors', () => {
  assert.match(problemText({ code: 'invalid_credentials', status: 400 }), /email or password/);
  assert.match(problemText({ code: 'user_already_exists', status: 422 }), /already has an account/);
  assert.match(problemText({ code: 'same_password', status: 422 }), /different/);
  assert.match(problemText({ code: 'over_email_send_rate_limit', status: 429 }), /emails/);
  assert.match(problemText({ code: 'email_address_not_authorized', status: 400 }), /cannot send email/);
  assert.equal(problemText({ code: 'otp_expired', status: 403 }), 'That code is incorrect or expired. Try again or request a new one.');
});

test('problemText recognises any rate limit by its status', () => {
  assert.match(problemText({ status: 429, message: 'x' }), /Too many tries/);
});

test('problemText recognises a lost connection from login and from data requests', () => {
  const lost = /Check your connection/;
  assert.match(problemText({ name: 'AuthRetryableFetchError', status: 0, message: '' }), lost);
  assert.match(problemText({ code: '', message: 'TypeError: Network request failed' }), lost);
  assert.match(problemText(new TypeError('fetch failed')), lost);
});

test('problemText never shows a raw server message', () => {
  assert.equal(problemText({ code: 'P0001', status: 400, message: 'secret detail' }), 'Something went wrong. Try again.');
  assert.equal(problemText({ code: 'toString' }), 'Something went wrong. Try again.');
  assert.equal(problemText(null), 'Something went wrong. Try again.');
});

test('readLink returns the code from a good link', () => {
  assert.deepEqual(readLink({ code: 'abc' }), { code: 'abc' });
});

test('readLink explains a link that failed', () => {
  // An expired email link also says access_denied, so the error code decides.
  assert.match(readLink({ error: 'access_denied', error_code: 'otp_expired' }).problem!, /link has expired/);
  assert.match(readLink({ error: 'access_denied' }).problem!, /cancelled/);
  assert.match(readLink({ error: 'server_error', error_code: 'unexpected_failure' }).problem!, /Something went wrong/);
  assert.match(readLink({}).problem!, /not complete/);
  assert.match(readLink({ code: ['a', 'b'] }).problem!, /not complete/);
});
