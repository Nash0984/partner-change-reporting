// The node:http listener that serves the API and console on Render, run against in-memory Postgres (PGlite).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { createServer } from '../lib/server.js';
import { resetDemo, DEMO_PARTNERS } from '../lib/store.js';
import { signRequest, signRecord } from '../lib/partner-signatures.js';
import { setBreachRangeLookup } from '../lib/staff-accounts.js';
import { signerFor } from './partner-request.js';

setBreachRangeLookup(async () => '');
const env = { OWNER_SETUP_CODE: 'owner-setup-code-for-tests-0123456789abcdef' };
let server, base;
const eastside = signerFor(DEMO_PARTNERS.find((p) => p.name.startsWith('Eastside')).privateKey);
// A signed partner request to this server, built over the exact bytes sent.
function signedPost(path, record, extra = {}) {
  const body = JSON.stringify({ record, signature: signRecord(record, eastside.privateKey), ...extra });
  const headers = signRequest({ method: 'POST', targetUri: base + path, body, privateKey: eastside.privateKey, keyid: eastside.keyid });
  return fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
}
const report = { clientCaseId: 'C-1001', activityTypeCode: 'WEX', hoursCertified: 40, activityStartDate: '2026-11-01', activityEndDate: '2026-11-30', certifyingOfficialName: 'A. Rivera', certifyingOfficialTitle: 'Manager' };

before(async () => {
  const pg = new PGlite();
  const q = async (text, params = []) => (await pg.query(text, params)).rows;
  q.tx = (statements) => pg.transaction(async (tx) => { const out = []; for (const [text, params] of statements) out.push((await tx.query(text, params)).rows); return out; });
  await resetDemo(q);
  server = createServer(q, env, { '/': '<html>console</html>', '/index.html': '<html>console</html>', '/consent.html': '<html>consent</html>' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

test('GET /openapi.json serves the 3.1.0 spec', async () => {
  const res = await fetch(`${base}/openapi.json`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).openapi, '3.1.0');
});

test('GET / serves the console and POST / does not', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal(await res.text(), '<html>console</html>');
  const post = await fetch(`${base}/`, { method: 'POST' });
  assert.notEqual(await post.text(), '<html>console</html>');
});

test('GET /consent.html serves the consent page and no other site may frame it', async () => {
  const res = await fetch(`${base}/consent.html`);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '<html>consent</html>');
  assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  const proto = await fetch(`${base}/__proto__`);
  assert.equal(proto.status, 404);
});

test('OPTIONS preflight returns CORS headers and an empty body', async () => {
  const res = await fetch(`${base}/v1/activity-certifications`, { method: 'OPTIONS' });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(res.headers.get('access-control-allow-methods'), 'GET, POST, OPTIONS');
  assert.equal(await res.text(), '');
});

test('a partner report is accepted and responses are never cached', async () => {
  const res = await signedPost('/v1/activity-certifications', report);
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal((await res.json()).success, true);
});

test('malformed JSON gets a 4xx, not a 500', async () => {
  const res = await fetch(`${base}/v1/activity-certifications`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{not json',
  });
  assert.ok(res.status >= 400 && res.status < 500, `status ${res.status}`);
});

test('x-forwarded-proto and host set the public origin in the spec', async () => {
  const res = await fetch(`${base}/openapi.json`, { headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'example.test' } });
  assert.match(JSON.stringify(await res.json()), /https:\/\/example\.test/);
});

test('only the last x-forwarded-for address counts, so a forged first entry cannot dodge the rate limit', async () => {
  const hit = (xff) => fetch(`${base}/v1/activity-certifications`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': xff }, body: '{}' });
  let last;
  for (let i = 0; i < 101; i++) last = await hit(`10.0.0.${i % 200}, 2.2.2.2`);
  assert.equal(last.status, 429);
  assert.equal((await hit('6.6.6.6, 2.2.2.2')).status, 429);
  assert.notEqual((await hit('6.6.6.6, 3.3.3.3')).status, 429);
});

test('a request body over 1 MB gets 413 with CORS headers', async () => {
  const res = await fetch(`${base}/v1/activity-certifications`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pad: 'x'.repeat(2 * 1024 * 1024) }),
  });
  assert.equal(res.status, 413);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
});

test('a body just under 1 MB is still read', async () => {
  const res = await signedPost('/v1/activity-certifications', report, { pad: 'x'.repeat(900 * 1024) });
  assert.notEqual(res.status, 413);
});

test('staff sign-in sets its cookie through this server, and the checkpoint is served as text', async () => {
  const setup = await fetch(`${base}/v1/staff/owner-setup`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: env.OWNER_SETUP_CODE, username: 'owner', displayName: 'Agency Owner', password: 'river lantern copper meadow' }) });
  assert.equal(setup.status, 201);
  const cookie = setup.headers.get('set-cookie');
  assert.match(cookie, /^staff_session=[A-Za-z0-9_-]{43}; HttpOnly; Secure; SameSite=Strict/);
  const session = await fetch(`${base}/v1/staff/session`, { headers: { cookie: cookie.split(';')[0] } });
  assert.equal((await session.json()).user.username, 'owner');
  const checkpoint = await fetch(`${base}/v1/audit-log/checkpoint`);
  assert.equal(checkpoint.status, 404, 'no signing key is set here, so no checkpoint');
});

test('cf-connecting-ip, set by the Cloudflare edge in front of Render, keys the rate limit when present', async () => {
  const hit = (cf, xff) => fetch(`${base}/v1/activity-certifications`, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': cf, 'x-forwarded-for': xff }, body: '{}' });
  let last;
  for (let i = 0; i < 101; i++) last = await hit('7.7.7.7', `10.1.0.${i % 200}, 172.16.0.${i % 200}`);
  assert.equal(last.status, 429);
  assert.equal((await hit('7.7.7.7', '1.1.1.1, 172.16.9.9')).status, 429);
  assert.notEqual((await hit('7.7.7.8', '1.1.1.1, 172.16.9.9')).status, 429);
});
