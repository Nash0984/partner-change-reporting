// Verifies Better Auth first-owner bootstrap, closed registration once an owner exists,
// and seamless session resolution through currentStaff / /v1/staff/session.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {ensureSchema} from '../src/partner-reporting/store.js';
import {
  createStaffAuth,
  deliverMagicLinkEmail,
} from '../src/partner-reporting/better-auth.js';
import {handle} from '../src/partner-reporting/routes.js';

const OWNER_SETUP_CODE = 'test-only-owner-setup-code';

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

test('magic-link email uses configured providers and fails when none are configured', async () => {
  const requests = [];
  await deliverMagicLinkEmail(
    {
      email: 'operator@example.org',
      url: 'https://benefits.example.org/api/auth/magic-link/verify?token=test',
    },
    {
      RESEND_API_KEY: 'test-only-key',
      AUTH_EMAIL_FROM: 'Benefits Portal <no-reply@example.org>',
    },
    async (url, options) => {
      requests.push({url, options});
      return {ok: true};
    },
  );

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.resend.com/emails');
  assert.equal(
    requests[0].options.headers.Authorization,
    'Bearer test-only-key',
  );
  assert.deepEqual(JSON.parse(requests[0].options.body).to, [
    'operator@example.org',
  ]);

  await assert.rejects(
    () =>
      deliverMagicLinkEmail(
        {email: 'operator@example.org', url: 'https://example.org/sign-in'},
        {
          REPLIT_CONNECTORS_HOSTNAME: 'connectors.example.test',
          AUTH_EMAIL_FROM: 'Benefits Portal <no-reply@example.org>',
        },
        async () => {
          throw new Error('Resend should not be called without its API key');
        },
      ),
    /Email sign-in links are not configured/,
  );
});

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
      OWNER_SETUP_CODE,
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
    headers: new Headers({'x-owner-setup-code': OWNER_SETUP_CODE}),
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

test('Better Auth plugins support email magic links, passkey schema, and agency OIDC/SAML SSO registration', async () => {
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

  const sentLinks = [];
  const auth = createStaffAuth({
    pool: createPglitePool(pg),
    query: q,
    env: {
      NODE_ENV: 'test',
      SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
      OWNER_SETUP_CODE,
      PUBLIC_ORIGIN: 'https://benefits.example.org',
      SSO_TRUSTED_ISSUER_ORIGINS: 'https://idp.maryland.example.gov',
    },
    sendMagicLink: async payload => {
      sentLinks.push(payload);
    },
  });

  // 1. Magic link generates and delivers a real one-time verification URL.
  const ownerSignup = await auth.api.signUpEmail({
    body: {
      name: 'Graham Owner',
      email: 'graham@example.org',
      password: 'river-lantern-copper-meadow',
    },
    headers: new Headers({'x-owner-setup-code': OWNER_SETUP_CODE}),
  });
  assert.ok(ownerSignup.user.id);

  await auth.api.signInMagicLink({
    body: {
      email: 'graham@example.org',
      callbackURL: '/staff/queue',
    },
    headers: new Headers(),
  });
  assert.equal(sentLinks.length, 1);
  assert.equal(sentLinks[0].email, 'graham@example.org');
  assert.match(sentLinks[0].url, /\/api\/auth\/magic-link\/verify\?token=/);

  // 2. Passkey and SSO provider tables exist and accept an agency OIDC provider registration.
  const passkeyRows = await q('select count(*)::int as n from passkey');
  assert.equal(passkeyRows[0].n, 0);

  const signInHeaders = await auth.api.signInEmail({
    body: {
      email: 'graham@example.org',
      password: 'river-lantern-copper-meadow',
    },
    asResponse: true,
  });
  const cookieHeader = signInHeaders.headers.get('set-cookie');
  assert.ok(cookieHeader, 'sign-in should set Better Auth session cookie');

  // Untrusted OIDC issuer origin is refused by SSRF protection.
  await assert.rejects(
    () =>
      auth.api.registerSSOProvider({
        body: {
          providerId: 'untrusted-oidc',
          issuer: 'https://untrusted.example.net',
          domain: 'untrusted.example.net',
          oidcConfig: {
            clientId: 'client',
            clientSecret: 'secret',
          },
        },
        headers: new Headers({cookie: cookieHeader.split(';')[0]}),
      }),
    err => {
      assert.equal(err?.body?.code, 'discovery_untrusted_origin');
      return true;
    },
  );

  // SAML 2.0 agency SSO provider registers and persists in "ssoProvider".
  const registered = await auth.api.registerSSOProvider({
    body: {
      providerId: 'maryland-dhs-saml',
      issuer: 'https://idp.maryland.example.gov/saml',
      domain: 'maryland.example.gov',
      samlConfig: {
        entryPoint: 'https://idp.maryland.example.gov/saml/sso',
        cert: '-----BEGIN CERTIFICATE-----\nMIIBTESTCERT\n-----END CERTIFICATE-----',
        callbackUrl:
          'https://benefits.example.org/api/auth/sso/saml2/callback/maryland-dhs-saml',
        idpMetadata: {
          entityID: 'https://idp.maryland.example.gov/saml',
          singleSignOnService: [
            {
              Binding: 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect',
              Location: 'https://idp.maryland.example.gov/saml/sso',
            },
          ],
          cert: '-----BEGIN CERTIFICATE-----\nMIIBTESTCERT\n-----END CERTIFICATE-----',
        },
      },
    },
    headers: new Headers({cookie: cookieHeader.split(';')[0]}),
  });
  assert.equal(registered.providerId, 'maryland-dhs-saml');
  assert.equal(registered.domain, 'maryland.example.gov');

  const providers = await q(
    'select "providerId", domain from "ssoProvider" where "providerId" = $1',
    ['maryland-dhs-saml'],
  );
  assert.equal(providers.length, 1);
  assert.equal(providers[0].domain, 'maryland.example.gov');

  // 3. Unconfigured email sender fails explicitly rather than silently succeeding.
  const unconfiguredAuth = createStaffAuth({
    pool: createPglitePool(pg),
    query: q,
    env: {
      NODE_ENV: 'test',
      SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
      PUBLIC_ORIGIN: 'https://benefits.example.org',
    },
  });
  await assert.rejects(
    () =>
      unconfiguredAuth.api.signInMagicLink({
        body: {email: 'graham@example.org', callbackURL: '/staff/queue'},
        headers: new Headers(),
      }),
    err => {
      assert.equal(err?.statusCode, 503);
      return true;
    },
  );

  // 4. Mobile Bearer token flow: sign-in issues set-auth-token header, Bearer resolves session, sign-out revokes it.
  const mobileSignIn = await auth.api.signInEmail({
    body: {
      email: 'graham@example.org',
      password: 'river-lantern-copper-meadow',
    },
    asResponse: true,
  });
  const bearerToken = mobileSignIn.headers.get('set-auth-token');
  assert.ok(
    bearerToken,
    'Better Auth bearer plugin should emit set-auth-token',
  );
  const bearerSession = await auth.api.getSession({
    headers: new Headers({authorization: `Bearer ${bearerToken}`}),
  });
  assert.equal(bearerSession?.user?.email, 'graham@example.org');
  await auth.api.signOut({
    headers: new Headers({authorization: `Bearer ${bearerToken}`}),
  });
  const afterSignOut = await auth.api.getSession({
    headers: new Headers({authorization: `Bearer ${bearerToken}`}),
  });
  assert.equal(afterSignOut, null);
});
