// End-to-end tests of the Express API server against in-memory Postgres (PGlite).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../src/app.ts';
import { resetDemo, DEMO_PARTNERS } from '../src/partner-reporting/store.js';
import { signRequest, signRecord } from '../src/partner-reporting/partner-signatures.js';
import { setBreachRangeLookup } from '../src/partner-reporting/staff-accounts.js';
import { signerFor } from './partner-request.js';

setBreachRangeLookup(async () => '');
const env = { OWNER_SETUP_CODE: 'owner-setup-code-for-tests-0123456789abcdef' };
let server, base;
const eastside = signerFor(DEMO_PARTNERS.find((p) => p.name.startsWith('Eastside')).privateKey);

function signedPost(path, record, extra = {}) {
  const body = JSON.stringify({ record, signature: signRecord(record, eastside.privateKey), ...extra });
  const headers = signRequest({ method: 'POST', targetUri: base + path, body, privateKey: eastside.privateKey, keyid: eastside.keyid });
  return fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
}

const report = {
  clientCaseId: 'C-1001',
  activityTypeCode: 'WEX',
  hoursCertified: 40,
  activityStartDate: '2026-11-01',
  activityEndDate: '2026-11-30',
  certifyingOfficialName: 'A. Rivera',
  certifyingOfficialTitle: 'Manager',
};

before(async () => {
  const pg = new PGlite();
  const q = async (text, params = []) => (await pg.query(text, params)).rows;
  q.tx = (statements) => pg.transaction(async (tx) => {
    const out = [];
    for (const [text, params] of statements) out.push((await tx.query(text, params)).rows);
    return out;
  });
  await resetDemo(q);
  const app = createApp({ query: q, env });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

test('GET /api/healthz reports ok when the schema is ready', async () => {
  const res = await fetch(`${base}/api/healthz`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ok' });
});

test('GET /openapi.json serves the 3.1.0 spec and reflects forwarded origin headers', async () => {
  const res = await fetch(`${base}/openapi.json`, {
    headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'example.test' },
  });
  assert.equal(res.status, 200);
  const spec = await res.json();
  assert.equal(spec.openapi, '3.1.0');
  assert.match(JSON.stringify(spec), /https:\/\/example\.test/);
});

test('OPTIONS preflight returns CORS headers and an empty body', async () => {
  const res = await fetch(`${base}/v1/activity-certifications`, { method: 'OPTIONS' });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(await res.text(), '');
});

test('a signed partner report is accepted with no-store cache headers', async () => {
  const res = await signedPost('/v1/activity-certifications', report);
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal((await res.json()).success, true);
});

test('malformed JSON gets a 4xx, not a 500', async () => {
  const res = await fetch(`${base}/v1/activity-certifications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{not json',
  });
  assert.ok(res.status >= 400 && res.status < 500, `status ${res.status}`);
});

test('only the last x-forwarded-for address counts, so a forged first entry cannot dodge the rate limit', async () => {
  const hit = (xff) => fetch(`${base}/v1/activity-certifications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': xff },
    body: '{}',
  });
  let last;
  for (let i = 0; i < 101; i++) last = await hit(`10.0.0.${i % 200}, 2.2.2.2`);
  assert.equal(last.status, 429);
  assert.equal((await hit('6.6.6.6, 2.2.2.2')).status, 429);
  assert.notEqual((await hit('6.6.6.6, 3.3.3.3')).status, 429);
});

test('a request body over 1 MB gets 413 with CORS headers', async () => {
  const res = await fetch(`${base}/v1/activity-certifications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pad: 'x'.repeat(2 * 1024 * 1024) }),
  });
  assert.equal(res.status, 413);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
});

test('a body just under 1 MB is still read', async () => {
  const res = await signedPost('/v1/activity-certifications', report, { pad: 'x'.repeat(900 * 1024) });
  assert.notEqual(res.status, 413);
});

test('staff owner setup sets its HttpOnly cookie through Express, and checkpoint returns 404 without signing key', async () => {
  const setup = await fetch(`${base}/v1/staff/owner-setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      code: env.OWNER_SETUP_CODE,
      username: 'owner',
      displayName: 'Agency Owner',
      password: 'river lantern copper meadow',
    }),
  });
  assert.equal(setup.status, 201);
  const cookie = setup.headers.get('set-cookie');
  assert.match(cookie, /^staff_session=[A-Za-z0-9_-]{43}; HttpOnly; Secure; SameSite=Strict/);
  const session = await fetch(`${base}/v1/staff/session`, { headers: { cookie: cookie.split(';')[0] } });
  assert.equal((await session.json()).user.username, 'owner');
  const checkpoint = await fetch(`${base}/v1/audit-log/checkpoint`);
  assert.equal(checkpoint.status, 404);
});
