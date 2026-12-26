import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {
  getCasePages,
  getStaffMenu,
  homeFor,
  mayOpen,
  type NavUser,
} from './navigation.ts';

const menu = (user: NavUser) =>
  getStaffMenu(user).flatMap(({items}) => items.map(({href}) => href));
const casePages = (user: NavUser) => getCasePages(user).map(({href}) => href);
const caseworker = {role: 'caseworker', programs: ['snap']};

void describe('staff menu', () => {
  void it('puts the review queue first for agency staff, and hides pages for administrators', () => {
    assert.deepEqual(menu(caseworker), [
      '/staff/queue',
      '/staff/applications',
      '/staff/monthly-results',
      '/staff/security',
    ]);
    assert.equal(homeFor(caseworker), '/staff/queue');
    assert.equal(mayOpen(caseworker, '/staff/audit'), false);
    assert.equal(mayOpen(caseworker, '/staff/platform-health'), false);
    assert.equal(mayOpen(caseworker, '/staff/tax-rules'), false);
  });

  void it('offers SNAP changes only to staff assigned to SNAP, as the server does', () => {
    assert.ok(casePages(caseworker).includes('/staff/ledger'));
    assert.ok(
      !casePages({role: 'caseworker', programs: ['medicaid']}).includes(
        '/staff/ledger',
      ),
    );
    assert.ok(
      !casePages({role: 'vita_preparer', programs: ['vita']}).includes(
        '/staff/correspondence',
      ),
    );
  });

  void it('opens tax pages to volunteers and to staff assigned to tax help', () => {
    for (const user of [
      {role: 'vita_preparer', programs: []},
      {role: 'caseworker', programs: ['vita']},
      {role: 'admin', programs: []},
    ])
      assert.equal(mayOpen(user, '/staff/vita/returns'), true);
    assert.equal(mayOpen(caseworker, '/staff/vita/returns'), false);
    assert.equal(
      mayOpen(
        {role: 'platform_admin', programs: ['vita']},
        '/staff/vita/returns',
      ),
      false,
    );
  });

  void it('keeps case records away from platform accounts', () => {
    const owner = {role: 'platform_admin', programs: []};
    assert.deepEqual(menu(owner), [
      '/staff/platform-health',
      '/staff/platform-health/agencies',
      '/staff/platform-health/accounts',
      '/staff/platform-health/audit',
      '/staff/security',
    ]);
    assert.deepEqual(casePages(owner), []);
    assert.equal(homeFor(owner), '/staff/platform-health');
    assert.deepEqual(menu({role: 'platform_operator', programs: []}), [
      '/staff/platform-health',
      '/staff/security',
    ]);
  });

  void it('knows which addresses are not staff pages', () => {
    assert.equal(mayOpen(caseworker, '/staff/nothing-here'), null);
  });
});
