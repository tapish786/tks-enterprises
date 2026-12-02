import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getCustomerAvatarInitials } from '../lib/customer-profile.ts';

test('customer avatar fallback uses initials and handles missing names', () => {
  assert.equal(getCustomerAvatarInitials('Tapish Kumar Sharma'), 'TK');
  assert.equal(getCustomerAvatarInitials('  customer  '), 'C');
  assert.equal(getCustomerAvatarInitials(''), 'T');
});
