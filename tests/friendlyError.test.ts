import test from 'node:test';
import assert from 'node:assert/strict';
import { friendlyError, logError, UserFacingError } from '../lib/friendlyError';

const FB = 'Could not save that.';

test('UserFacingError message is shown as is', () => {
  assert.equal(friendlyError(new UserFacingError('Pick a name first.'), FB), 'Pick a name first.');
});

test('network and timeout errors', () => {
  const want = "Can't reach the server. Check your connection and try again.";
  assert.equal(friendlyError(new Error('Network request failed'), FB), want);
  assert.equal(friendlyError(new TypeError('Failed to fetch'), FB), want);
  assert.equal(friendlyError(new Error('The request timed out'), FB), want);
  assert.equal(friendlyError({ status: 0 }, FB), want);
});

test('rate limiting', () => {
  const want = 'Too many tries in a row. Give it a minute and try again.';
  assert.equal(friendlyError(new Error('rate_limited'), FB), want);
  assert.equal(friendlyError({ status: 429 }, FB), want);
  assert.equal(friendlyError('Too many requests', FB), want);
});

test('session ended', () => {
  const want = 'Your session has ended. Please sign in again.';
  assert.equal(friendlyError(new Error('JWT expired'), FB), want);
  assert.equal(friendlyError(new Error('authentication required'), FB), want);
  assert.equal(friendlyError(new Error('Not signed in'), FB), want);
  assert.equal(friendlyError({ status: 401 }, FB), want);
  assert.equal(friendlyError({ code: 'PGRST301', message: 'x' }, FB), want);
});

test('no access', () => {
  const want = "You don't have access to that.";
  assert.equal(friendlyError(new Error('not_allowed'), FB), want);
  assert.equal(friendlyError(new Error('permission denied for table x'), FB), want);
  assert.equal(
    friendlyError(new Error('new row violates row-level security policy for table "x"'), FB),
    want
  );
  assert.equal(friendlyError({ status: 403 }, FB), want);
});

test('allow-listed server messages pass through, case-insensitive and trimmed', () => {
  assert.equal(
    friendlyError(new Error('  that connection request no longer exists '), FB),
    'That connection request no longer exists'
  );
  assert.equal(
    friendlyError(new Error('You can keep up to 20 repeating expenses.'), FB),
    'You can keep up to 20 repeating expenses.'
  );
  assert.equal(
    friendlyError(new Error('Only a declined request can be sent again'), FB),
    'Only a declined request can be sent again'
  );
});

test('mapped server messages', () => {
  assert.equal(friendlyError(new Error('not a member of group 123'), FB), "You're no longer in this circle.");
  assert.equal(friendlyError(new Error('Not a member of this group'), FB), "You're no longer in this circle.");
  assert.equal(friendlyError(new Error('amount must be positive'), FB), 'Enter an amount above zero.');
  assert.equal(friendlyError(new Error('settlement amount must be positive'), FB), 'Enter an amount above zero.');
  assert.equal(
    friendlyError(new Error('you can only add people you are connected with'), FB),
    "You can only add people you're connected with."
  );
  assert.equal(
    friendlyError(new Error('splits total 90 but the expense is 100'), FB),
    "The split doesn't add up to the total. Check the amounts."
  );
});

test('raw database text returns the fallback', () => {
  assert.equal(friendlyError(new Error('duplicate key value violates unique constraint "x"'), FB), FB);
  assert.equal(friendlyError(new Error('relation "users" does not exist'), FB), FB);
  assert.equal(friendlyError(null, FB), FB);
  assert.equal(friendlyError(undefined), 'Something went wrong. Please try again.');
});

test('logError does not throw outside dev', () => {
  assert.doesNotThrow(() => logError('test', new Error('x')));
});
