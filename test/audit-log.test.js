// The audit log: entry hashes, refused changes, RFC 9162 tree roots and C2SP signed checkpoints.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { handle } from '../lib/routes.js';
import { resetDemo, ensureSchema, DEMO_PARTNERS } from '../lib/store.js';
import { merkleRoot, checkpointIfDue, checkAuditLog, checkpointOrigin } from '../lib/audit-log.js';

const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
const env = {
  STAFF_TOKEN: 'test-staff-token', PUBLIC_ORIGIN: 'https://reports.example.gov',
  AUDIT_CHECKPOINT_SIGNING_KEY: privateKey.export({ format: 'pem', type: 'pkcs8' }),
};
const sha256 = (...parts) => crypto.createHash('sha256').update(Buffer.concat(parts)).digest();
let q;
const call = (method, path, body = null, headers = {}) => handle({ method, path, body, headers, ip: '203.0.113.7' }, q, env);

before(async () => {
  const pg = new PGlite();
  q = async (text, params = []) => (await pg.query(text, params)).rows;
  q.tx = (statements) => pg.transaction(async (tx) => { for (const [text, params] of statements) await tx.query(text, params); });
  // Five entries from two minutes ago, before anything else, so a checkpoint has settled entries to cover.
  await ensureSchema(q);
  await q(`insert into audit_log (at, actor, action) select now() - interval '2 minutes', 'system', 'SETTLED_' || g from generate_series(1, 5) g`);
  await resetDemo(q);
});

test('RFC 9162 tree hash: empty, one leaf, and an uneven split', () => {
  assert.equal(merkleRoot([]).toString('hex'), sha256(Buffer.alloc(0)).toString('hex'));
  const leaves = ['a', 'b', 'c'].map((s) => sha256(Buffer.from([0]), Buffer.from(s)));
  assert.equal(merkleRoot([leaves[0]]), leaves[0]);
  const left = sha256(Buffer.from([1]), leaves[0], leaves[1]);
  assert.deepEqual(merkleRoot(leaves), sha256(Buffer.from([1]), left, leaves[2]));
});

test('every entry hash is SHA-256 over 0x00 and the documented entry text', async () => {
  const rows = await q(`select entry_hash, convert_to(jsonb_build_object(
      'id', id, 'at', to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      'actor', actor, 'action', action, 'detail', detail)::text, 'UTF8') as entry from audit_log`);
  assert.ok(rows.length > 0);
  for (const r of rows) assert.equal(r.entry_hash, sha256(Buffer.from([0]), Buffer.from(r.entry)).toString('hex'));
});

test('no checkpoint is served before one is signed, and none is signed without a key', async () => {
  assert.equal(await checkpointIfDue(q, { ...env, AUDIT_CHECKPOINT_SIGNING_KEY: undefined }), null);
  const r = await handle({ method: 'GET', path: '/v1/audit-log/checkpoint', headers: {}, ip: '1' }, q, { ...env, AUDIT_CHECKPOINT_SIGNING_KEY: undefined });
  assert.equal(r.status, 404);
});

test('the database refuses to change, delete or empty the audit log', async () => {
  await assert.rejects(q(`update audit_log set action = 'X'`), /cannot be changed or deleted/);
  await assert.rejects(q('delete from audit_log'), /cannot be changed or deleted/);
  await assert.rejects(q('truncate audit_log'), /cannot be changed or deleted/);
});

test('refused partner keys and staff tokens are logged without the secret', async () => {
  await call('POST', '/v1/activity-certifications', {}, { 'x-partner-api-key': 'pcr_east_wrongwrongwrong' });
  await call('GET', '/v1/staff/queue', null, { 'x-staff-token': 'guess' });
  await call('POST', '/v1/activity-certifications', {}, { 'x-partner-api-key': DEMO_PARTNERS.find((p) => !p.dsa).key });
  const rows = await q(`select actor, action, detail::text as detail from audit_log
    where action in ('PARTNER_KEY_REFUSED', 'STAFF_ACCESS_REFUSED', 'DSA_REFUSED')`);
  assert.deepEqual(rows.map((r) => r.action).sort(), ['DSA_REFUSED', 'PARTNER_KEY_REFUSED', 'STAFF_ACCESS_REFUSED']);
  for (const r of rows) {
    assert.ok(!r.detail.includes('wrongwrong') && !r.detail.includes('guess'), r.detail);
    assert.ok(r.detail.includes('203.0.113.7'), 'records where the request came from');
  }
});

test('a signed checkpoint covers settled entries, verifies, and is served in public', async () => {
  const settled = 5;
  const made = await checkpointIfDue(q, env);
  assert.ok(made);
  assert.equal(await checkpointIfDue(q, env), null, 'only one checkpoint a day');
  assert.equal((await q('select count(*)::int as n from audit_checkpoints'))[0].n, 1);

  const served = await call('GET', '/v1/audit-log/checkpoint');
  assert.equal(served.status, 200);
  const [body, signatureLine] = served.text.split('\n\n');
  const [origin, size, root] = body.split('\n');
  assert.equal(origin, checkpointOrigin(env.PUBLIC_ORIGIN));
  assert.equal(Number(size), settled);
  const leaves = (await q('select entry_hash from audit_log order by id limit $1', [settled])).map((r) => Buffer.from(r.entry_hash, 'hex'));
  assert.equal(root, merkleRoot(leaves).toString('base64'));

  const match = /^— (\S+) (\S+)\n$/.exec(signatureLine);
  assert.ok(match, signatureLine);
  assert.equal(match[1], origin);
  const raw = Buffer.from(match[2], 'base64');
  const rawKey = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  assert.deepEqual(raw.subarray(0, 4), sha256(Buffer.from(origin + '\n'), Buffer.from([1]), rawKey).subarray(0, 4));
  assert.ok(crypto.verify(null, Buffer.from(body + '\n'), publicKey, raw.subarray(4)));

  const check = await checkAuditLog(q);
  assert.deepEqual(check.changedEntryIds, []);
  assert.equal(check.checkpointMatches, true);
});

test('an edit made around the triggers is caught by the entry hash and the checkpoint', async () => {
  await q('alter table audit_log disable trigger audit_log_refuse_changes');
  await q(`update audit_log set action = 'EDITED' where id = 1`);
  await q('alter table audit_log enable trigger audit_log_refuse_changes');
  const check = await checkAuditLog(q);
  assert.deepEqual(check.changedEntryIds, [1]);
  assert.equal(check.checkpointMatches, true, 'the stored hash still matches the checkpoint');

  await q('alter table audit_log disable trigger audit_log_refuse_changes');
  await q(`update audit_log set entry_hash = audit_log_entry_hash(id, at, actor, action, detail) where id = 1`);
  await q('alter table audit_log enable trigger audit_log_refuse_changes');
  const rehashed = await checkAuditLog(q);
  assert.deepEqual(rehashed.changedEntryIds, [], 'a rewritten hash hides the edit from the row check');
  assert.equal(rehashed.checkpointMatches, false, 'but the signed checkpoint no longer matches');

  const staff = await call('GET', '/v1/staff/audit', null, { 'x-staff-token': env.STAFF_TOKEN });
  assert.equal(staff.body.check.checkpointMatches, false);
});
