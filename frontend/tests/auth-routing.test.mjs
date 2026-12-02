import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getAuthenticatedDestination } from '../lib/auth-routing.ts';

test('customer accounts route to the customer profile dashboard', () => {
  assert.equal(getAuthenticatedDestination({ roleCode: 'CUSTOMER' }), '/account');
});

test('employee and admin role codes route to the ERP workspace', () => {
  for (const roleCode of ['DEVELOPER', 'EDITOR', 'MANAGER', 'ACCOUNTANT', 'ADMIN', 'OWNER']) {
    assert.equal(getAuthenticatedDestination({ roleCode }), '/dashboard');
  }
});
