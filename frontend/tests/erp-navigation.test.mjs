import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getVisibleNavigationGroups } from '../lib/erp-navigation.ts';

function visibleHrefs(permissions) {
  return getVisibleNavigationGroups(permissions).flatMap((group) => group.items.map((item) => item.href));
}

test('shows dashboard and only modules whose existing permissions are present', () => {
  assert.deepEqual(visibleHrefs(['projects.read', 'teams.read', 'finance.invoices.read']), [
    '/dashboard', '/projects', '/teams', '/invoices',
  ]);
});

test('recomputes navigation when restored permissions change', () => {
  const before = visibleHrefs(['projects.read']);
  const after = visibleHrefs(['projects.read', 'roles.read']);
  assert.deepEqual(before, ['/dashboard', '/projects']);
  assert.deepEqual(after, ['/dashboard', '/projects', '/roles']);
});

test('does not invent task or settings permissions or navigation entries', () => {
  assert.deepEqual(visibleHrefs(['projects.tasks.manage', 'finance.dashboard.read']), ['/dashboard']);
});
