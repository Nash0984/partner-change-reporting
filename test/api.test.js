// End-to-end tests of the API handler against an in-memory Postgres (PGlite).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { handle } from '../lib/routes.js';
import { resetDemo, DEMO_PARTNERS, UNREGISTERED_DEMO_KEY } from '../lib/store.js';
import { scoreSignals, ledgerResult, expectedChange } from '../lib/rules.js';

const env = { STAFF_TOKEN: 'test-staff-token', PUBLIC_ORIGIN: 'http://test' };
const key = (name) => DEMO_PARTNERS.find((p) => p.name.startsWith(name)).key;
let q;
const call = (method, path, body = null, headers = {}) => handle({ method, path, body, headers, ip: '127.0.0.1' }, q, env);
const asPartner = (name) => ({ 'x-partner-api-key': key(name) });
const asStaff = { 'x-staff-token': env.STAFF_TOKEN };
const activity = (o = {}) => ({ clientCaseId: 'C-1001', activityTypeCode: 'WEX', hoursCertified: 40, activityStartDate: '2026-11-01', activityEndDate: '2026-11-30', certifyingOfficialName: 'A. Rivera', certifyingOfficialTitle: 'Manager', ...o });
const exemption = (o = {}) => ({ clientCaseId: 'C-1003', exemptionBasis: 'unfit', providerStatementAttached: true, appliesFrom: '2026-11-01', certifyingOfficialName: 'A', certifyingOfficialTitle: 'B', ...o });

before(async () => {
  const pg = new PGlite();
  q = async (text, params = []) => (await pg.query(text, params)).rows;
  await resetDemo(q);
});

test('risk weights match the source service', () => {
  assert.equal(scoreSignals({ recentHour: 0, hours: 40, tracked: true, orgsOnCase30d: 0 }).score, 0);
  assert.equal(scoreSignals({ recentHour: 11, hours: 81, tracked: true, orgsOnCase30d: 0 }).score, 25);
  assert.equal(scoreSignals({ recentHour: 21, hours: 161, tracked: false, orgsOnCase30d: 4 }).score, 90);
});

test('ledger flags each kind of unexplained change', () => {
  assert.equal(expectedChange({ change_kind: 'income', income_delta: 300 }), -72);
  assert.equal(ledgerResult({ change_kind: 'income', income_delta: 300, recorded_change: -72, documented: true }), 'balanced');
  assert.equal(ledgerResult({ change_kind: 'none', recorded_change: -48 }), 'unexplained');
  assert.equal(ledgerResult({ change_kind: 'income', income_delta: -200, recorded_change: 0, documented: true }), 'not applied');
  assert.equal(ledgerResult({ change_kind: 'status', recorded_change: 0, documented: false }), 'undocumented');
});

test('clean activity report is accepted with score 0', async () => {
  const r = await call('POST', '/v1/activity-certifications', activity(), asPartner('Eastside'));
  assert.equal(r.status, 201);
  assert.equal(r.body.riskScore, 0);
});

test('bearer token form of the key is accepted', async () => {
  const r = await call('POST', '/v1/activity-certifications', activity({ hoursCertified: 10 }), { authorization: 'Bearer ' + key('Eastside') });
  assert.equal(r.status, 201);
});

test('risky report scores 70 from live signals', async () => {
  const r = await call('POST', '/v1/activity-certifications', activity({ clientCaseId: 'C-1002', activityTypeCode: 'JSS', hoursCertified: 170 }), asPartner('Lakeshore'));
  assert.equal(r.status, 201);
  assert.equal(r.body.riskScore, 70);
  assert.equal(r.body.reviewBand, 'Supervisor hold');
});

test('untracked case adds 20 points', async () => {
  const r = await call('POST', '/v1/activity-certifications', activity({ clientCaseId: 'C-9999' }), asPartner('Eastside'));
  assert.equal(r.body.riskScore, 20);
});

test('bad input is rejected with 422', async () => {
  for (const body of [activity({ activityTypeCode: 'ZZ' }), activity({ activityStartDate: '2026-11-30', activityEndDate: '2026-11-01' }), activity({ hoursCertified: 0 })]) {
    const r = await call('POST', '/v1/activity-certifications', body, asPartner('Eastside'));
    assert.equal(r.status, 422);
  }
});

test('missing, unregistered and unauthorized keys are refused', async () => {
  assert.equal((await call('POST', '/v1/activity-certifications', activity())).status, 401);
  assert.equal((await call('POST', '/v1/activity-certifications', activity(), { 'x-partner-api-key': UNREGISTERED_DEMO_KEY })).status, 401);
  const r = await call('POST', '/v1/activity-certifications', activity(), asPartner('Riverbend'));
  assert.equal(r.status, 403);
  assert.equal(r.body.code, 'DSA_REQUIRED');
});

test('exemption rules follow the amended statute', async () => {
  assert.equal((await call('POST', '/v1/exemption-claims', exemption(), asPartner('Eastside'))).status, 201);
  for (const basis of ['homeless', 'veteran', 'former_foster_youth']) {
    const r = await call('POST', '/v1/exemption-claims', exemption({ exemptionBasis: basis }), asPartner('Eastside'));
    assert.equal(r.status, 422);
    assert.equal(r.body.code, 'EXEMPTION_NOT_AVAILABLE');
  }
  assert.equal((await call('POST', '/v1/exemption-claims', exemption({ providerStatementAttached: false }), asPartner('Eastside'))).body.code, 'STATEMENT_REQUIRED');
  assert.equal((await call('POST', '/v1/exemption-claims', exemption({ exemptionBasis: 'child_under_14', providerStatementAttached: false }), asPartner('Eastside'))).status, 201);
});

test('staff review: approval writes the ledger, a second decision is refused', async () => {
  assert.equal((await call('GET', '/v1/staff/queue')).status, 401);
  const queue = await call('GET', '/v1/staff/queue', null, asStaff);
  const scores = queue.body.items.map((i) => i.riskScore);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  const item = queue.body.items.find((i) => i.clientCaseId === 'C-1001' && i.kind === 'activity');
  assert.equal((await call('POST', `/v1/staff/submissions/${item.id}/decision`, { decision: 'approve' }, asStaff)).status, 200);
  assert.equal((await call('POST', `/v1/staff/submissions/${item.id}/decision`, { decision: 'approve' }, asStaff)).status, 409);
  const ledger = await call('GET', '/v1/staff/ledger/C-1001', null, asStaff);
  assert.ok(ledger.body.rows.some((r) => r.inputChange.startsWith('Partner certified') && r.result === 'balanced'));
});

test('a partner sees only its own reports', async () => {
  const own = await call('GET', '/v1/cases/C-1001/compliance', null, asPartner('Eastside'));
  const other = await call('GET', '/v1/cases/C-1001/compliance', null, asPartner('Lakeshore'));
  assert.ok(own.body.reports.length > 0);
  assert.equal(other.body.reports.length, 0);
});

test('seeded ledger for C-1002 shows $96 to review', async () => {
  const r = await call('GET', '/v1/staff/ledger/C-1002', null, asStaff);
  assert.equal(r.body.dollarsToReview, 96);
});

test('rate limit allows 100 requests in 60 seconds, then refuses', async () => {
  for (let i = 0; i < 100; i++) assert.notEqual((await call('POST', '/v1/activity-certifications', {}, asPartner('Northgate'))).status, 429);
  assert.equal((await call('POST', '/v1/activity-certifications', activity(), asPartner('Northgate'))).status, 429);
});

test('spec, unknown route and reset', async () => {
  assert.equal((await call('GET', '/openapi.json')).body.openapi, '3.1.0');
  assert.equal((await call('GET', '/v1/nope')).status, 404);
  assert.equal((await call('POST', '/v1/staff/reset', null, asStaff)).status, 200);
  assert.equal((await call('GET', '/v1/staff/queue', null, asStaff)).body.items.length, 0);
});
