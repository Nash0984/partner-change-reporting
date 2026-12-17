// Verifies Better Auth first-owner bootstrap, closed registration once an owner exists,
// and seamless session resolution through currentStaff / /v1/staff/session.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {ensureSchema} from '../src/partner-reporting/store.js';
import {createStaffAuth} from '../src/partner-reporting/better-auth.js';
import {handle} from '../src/partner-reporting/routes.js';

function createPglitePool(pg) {
  // Minimal pg.Pool-compatible wrapper for Better Auth's Kysely PostgresDialect.
  const wrapClient = () => ({
    query: (text, params) => pg.query(text, params),
    release: () => {},
  });
  return {
    query: (text, params) => pg.query(text, params),
    connect: async () => wrapClient(),
    end: async () => {},
    on: () => {},
  };
}

test('Better Auth creates the first platform owner, resolves /v1/staff/session, and closes open sign-up', async () => {
  const pg = new PGlite();
  const q = async (text, params = []) => (await pg.query(text, params)).rows;
  q.tx = statements =>
    pg.transaction(async tx => {
      const out = [];
      for (const [text, params = []] of statements)
        out.push((await tx.query(text, params)).rows);
      return out;
    });
  await ensureSchema(q);

  const auth = createStaffAuth({
    pool: createPglitePool(pg),
    query: q,
    env: {
      NODE_ENV: 'test',
      SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
      PUBLIC_ORIGIN: 'https://benefits.example.org',
    },
  });
  assert.ok(auth, 'Better Auth instance should be created');

  // 1. First person to sign up becomes the platform_admin owner automatically.
  const firstSignup = await auth.api.signUpEmail({
    body: {
      name: 'Graham Owner',
      email: 'graham@example.org',
      password: 'river-lantern-copper-meadow',
    },
  });
  assert.ok(firstSignup.user.id);

  // Verify staff_users has the linked platform owner row.
  const staffRows = await q(
    'select username, display_name, role, is_owner, auth_user_id, email from staff_users',
  );
  assert.equal(staffRows.length, 1);
  assert.equal(staffRows[0].role, 'platform_admin');
  assert.equal(staffRows[0].is_owner, true);
  assert.equal(staffRows[0].auth_user_id, firstSignup.user.id);
  assert.equal(staffRows[0].email, 'graham@example.org');

  // Verify /v1/staff/session resolves the Better Auth user into the staff profile.
  const sessionRes = await handle(
    {
      method: 'GET',
      path: '/v1/staff/session',
      headers: {},
      body: null,
      rawBody: Buffer.alloc(0),
      ip: '203.0.113.10',
      agencyKey: null,
      betterAuthUser: firstSignup.user,
    },
    q,
    {},
  );
  assert.equal(sessionRes.status, 200);
  assert.equal(sessionRes.body.user.role, 'platform_admin');
  assert.equal(sessionRes.body.user.isOwner, true);
  assert.equal(sessionRes.body.user.displayName, 'Graham Owner');

  // 2. Once an owner exists, uninvited sign-up is rejected.
  await assert.rejects(
    () =>
      auth.api.signUpEmail({
        body: {
          name: 'Uninvited Visitor',
          email: 'stranger@example.org',
          password: 'another-long-password-12345',
        },
      }),
    err => {
      assert.match(String(err?.body?.message || err?.message || ''), /closed/i);
      return true;
    },
  );
  const usersAfter = await q('select count(*)::int as n from staff_users');
  assert.equal(usersAfter[0].n, 1);
});
