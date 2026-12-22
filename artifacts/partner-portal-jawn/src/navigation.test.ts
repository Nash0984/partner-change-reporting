import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {getWorkspaceNavItems} from './navigation.ts';

void describe('getWorkspaceNavItems', () => {
  void it('shows all public entry points and staff sign-in when signed out', () => {
    const hrefs = getWorkspaceNavItems(null).map(item => item.href);
    assert.deepEqual(hrefs, [
      '/staff/queue',
      '/apply',
      '/consent',
      '/developer/api',
    ]);
  });

  void it('shows Review reports and agency case workflows to agency caseworkers', () => {
    const hrefs = getWorkspaceNavItems({
      role: 'caseworker',
      programs: ['snap'],
    }).map(item => item.href);

    assert.ok(hrefs.includes('/staff/queue'));
    assert.ok(hrefs.includes('/staff/ledger'));
    assert.ok(hrefs.includes('/staff/correspondence'));
    assert.ok(hrefs.includes('/staff/security'));
    assert.ok(!hrefs.includes('/staff/audit'));
    assert.ok(!hrefs.includes('/staff/platform-health'));
  });

  void it('keeps agency case-record links hidden from platform accounts', () => {
    const adminHrefs = getWorkspaceNavItems({
      role: 'platform_admin',
      programs: [],
    }).map(item => item.href);

    assert.ok(adminHrefs.includes('/staff/platform-health'));
    assert.ok(adminHrefs.includes('/staff/platform-health/accounts'));
    assert.ok(adminHrefs.includes('/staff/platform-health/agencies'));
    assert.ok(adminHrefs.includes('/staff/security'));
    assert.ok(!adminHrefs.includes('/staff/queue'));
    assert.ok(!adminHrefs.includes('/staff/ledger'));
    assert.ok(!adminHrefs.includes('/staff/eligibility'));

    const operatorHrefs = getWorkspaceNavItems({
      role: 'platform_operator',
      programs: [],
    }).map(item => item.href);

    assert.ok(operatorHrefs.includes('/staff/platform-health'));
    assert.ok(!operatorHrefs.includes('/staff/platform-health/accounts'));
    assert.ok(!operatorHrefs.includes('/staff/queue'));
  });
});
