import assert from 'node:assert/strict';
import {once} from 'node:events';
import crypto from 'node:crypto';
import {after, before, test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {createApp} from '../src/app.ts';
import {createPgliteQuery} from './pglite-query.js';
import {migrateSchema} from '../src/partner-reporting/schema-migrations.js';
import {
  computeRetentionExpiry,
  listRetentionPolicies,
} from '../src/platform-health/retention-policy.js';
import {purgeExpiredHealthData} from '../src/platform-health/routes.js';
import {setBreachRangeLookup} from '../src/partner-reporting/staff-accounts.js';
import {enrollSecondFactor} from './second-factor-fixture.js';

const env = {
  SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
  OWNER_SETUP_CODE: 'test-only-owner-setup-code',
};
const ownerPassword = 'river lantern copper meadow';
let db;
let query;
let server;
let baseUrl;
let adminCookie;
let token;

setBreachRangeLookup(async () => '00000000000000000000000000000000000:0');

async function request(
  path,
  {method = 'GET', body, cookie, authorization, headers: extraHeaders} = {},
) {
  const headers = {...extraHeaders};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  if (authorization) headers.authorization = authorization;
  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function currentMinute() {
  const date = new Date();
  date.setUTCSeconds(0, 0);
  return date.toISOString();
}

before(async () => {
  db = new PGlite();
  query = createPgliteQuery(db);
  await migrateSchema(query);
  const app = createApp({query, env, serveStatic: false});
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server)
    await new Promise((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve())),
    );
  if (db) await db.close();
});

test('unified owner setup creates a server-backed platform admin session with platform health access', async () => {
  const statusBefore = await request('/v1/staff/owner-setup/status');
  assert.equal(statusBefore.status, 200);
  assert.deepEqual(await statusBefore.json(), {
    success: true,
    ownerExists: false,
    setupCodeRequired: true,
  });

  for (const code of [undefined, 'wrong-code']) {
    const refused = await request('/api/auth/sign-up/email', {
      method: 'POST',
      headers: {
        Origin: 'http://127.0.0.1:8080',
        ...(code && {'x-owner-setup-code': code}),
      },
      body: {
        name: 'Platform Owner',
        email: 'platform-owner@example.gov',
        password: ownerPassword,
      },
    });
    assert.equal(refused.status, 403);
    assert.equal((await refused.json()).code, 'OWNER_SETUP_CODE_REQUIRED');
  }

  const result = await request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: {
      Origin: 'http://127.0.0.1:8080',
      'x-owner-setup-code': env.OWNER_SETUP_CODE,
    },
    body: {
      name: 'Platform Owner',
      email: 'platform-owner@example.gov',
      password: ownerPassword,
    },
  });
  assert.equal(result.status, 200, await result.clone().text());
  // Platform routes need a session that passed a second factor, so the owner enrolls an authenticator first.
  adminCookie = (
    await enrollSecondFactor(
      (path, {cookie, body}) =>
        request(path, {
          method: 'POST',
          cookie,
          body,
          headers: {Origin: 'http://127.0.0.1:8080'},
        }),
      {
        cookie: result.headers.get('set-cookie').split(';')[0],
        password: ownerPassword,
      },
    )
  ).cookie;

  const session = await request('/v1/staff/session', {cookie: adminCookie});
  assert.equal(session.status, 200);
  assert.equal((await session.json()).user.role, 'platform_admin');
});

test('retention coverage enumerates programs without creating deployment defaults', async () => {
  const result = await request('/v1/platform-health/retention', {
    cookie: adminCookie,
  });
  assert.equal(result.status, 200);
  const body = await result.json();
  assert.equal(body.coverage.total, 42);
  assert.equal(body.programs.length, 42);
  assert.ok(
    body.programs.some(
      program =>
        program.programCode === 'SNAP' &&
        program.status === 'verified' &&
        program.authorityType === 'binding_law',
    ),
  );
  assert.ok(
    body.programs.some(
      program =>
        program.programCode === 'WIC' &&
        program.authority === '7 CFR 246.25(a)(2)' &&
        program.authorityType === 'binding_law',
    ),
  );
  assert.ok(
    body.programs.some(
      program =>
        program.programCode === 'CA_CALEITC' &&
        program.authorityType === 'agency_guidance',
    ),
  );
  assert.ok(
    body.programs.some(
      program =>
        program.programCode === 'SSI' &&
        program.status === 'schedule_unverified' &&
        program.authorityType === 'unverified',
    ),
  );
  assert.ok(
    body.programs.every(program => program.deploymentSchedules.length === 0),
  );
  assert.equal(listRetentionPolicies().length, 42);
});

test('platform admins register deployments without storing their ingest token in clear text', async () => {
  token = crypto.randomBytes(32).toString('base64url');
  const result = await request('/v1/platform-health/deployments', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      id: 'phila-benefits',
      displayName: 'Philadelphia Benefits API',
      programCodes: ['SNAP', 'SSI'],
      ingestToken: token,
    },
  });
  assert.equal(result.status, 201);
  assert.equal(JSON.stringify(await result.json()).includes(token), false);
  const stored = await query(
    'select ingest_secret_hash from platform_deployments where id = $1',
    ['phila-benefits'],
  );
  assert.equal(
    stored[0].ingest_secret_hash,
    crypto.createHash('sha256').update(token).digest('hex'),
  );
});

test('service events require a verified period and reject extra identifiers', async () => {
  const schedule = {
    recordScope: 'Agency-defined program health checks',
    authorityType: 'agency_guidance',
    authorityReference: 'Agency records schedule, section 4',
    sourceUrl: null,
    clockType: 'month_of_origin',
    retentionMonths: 36,
    applyToExisting: false,
  };
  const rejectedUnverified = await request(
    '/v1/platform-health/deployments/phila-benefits/programs/SNAP/retention',
    {
      method: 'PUT',
      cookie: adminCookie,
      body: {...schedule, authorityType: 'unverified'},
    },
  );
  assert.equal(rejectedUnverified.status, 422);
  const configured = await request(
    '/v1/platform-health/deployments/phila-benefits/programs/SNAP/retention',
    {method: 'PUT', cookie: adminCookie, body: schedule},
  );
  assert.equal(configured.status, 200, await configured.clone().text());

  const activePeriod = await request(
    '/v1/platform-health/periods/phila-benefits/SNAP/2026-12',
    {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        periodStartDate: '2026-12-01',
        periodEndDate: null,
        status: 'active',
        retentionAnchorDate: null,
        scopeConfirmed: true,
        holdActive: false,
        holdReasonCode: null,
      },
    },
  );
  assert.equal(activePeriod.status, 200);

  const timestamp = currentMinute();
  const event = {
    programCode: 'SNAP',
    periodKey: '2026-12',
    bucketStart: timestamp,
    routeGroup: 'other',
    method: 'GET',
    statusClass: 2,
    requestCount: 1,
    errorCount: 0,
    durationTotalMs: 8,
    durationMaxMs: 8,
  };
  const accepted = await request('/v1/platform-health/ingest', {
    method: 'POST',
    authorization: `Bearer ${token}`,
    body: event,
  });
  assert.equal(accepted.status, 202, await accepted.clone().text());

  const duplicate = await request('/v1/platform-health/ingest', {
    method: 'POST',
    authorization: `Bearer ${token}`,
    body: event,
  });
  assert.equal(duplicate.status, 202);
  assert.equal(
    (
      await query('select count(*)::int as count from platform_health_buckets')
    )[0].count,
    1,
  );

  const beforeExpiry = (
    await query(
      "select expires_at from platform_health_buckets where program_code = 'SNAP'",
    )
  )[0].expires_at;
  const changedSchedule = {
    ...schedule,
    retentionMonths: 48,
    applyToExisting: false,
  };
  const confirmation = await request(
    '/v1/platform-health/deployments/phila-benefits/programs/SNAP/retention',
    {method: 'PUT', cookie: adminCookie, body: changedSchedule},
  );
  assert.equal(confirmation.status, 409);
  assert.equal(
    (await confirmation.json()).requiresExistingDataConfirmation,
    true,
  );
  const appliedChange = await request(
    '/v1/platform-health/deployments/phila-benefits/programs/SNAP/retention',
    {
      method: 'PUT',
      cookie: adminCookie,
      body: {...changedSchedule, applyToExisting: true},
    },
  );
  assert.equal(appliedChange.status, 200, await appliedChange.clone().text());
  assert.equal((await appliedChange.json()).updatedExistingChecks, 1);
  const afterExpiry = (
    await query(
      "select expires_at from platform_health_buckets where program_code = 'SNAP'",
    )
  )[0].expires_at;
  assert.ok(new Date(afterExpiry).getTime() > new Date(beforeExpiry).getTime());

  await query(
    "update platform_health_buckets set expires_at = now() - interval '1 day' where program_code = 'SNAP'",
  );
  const expiredBeforeHold = (
    await query(
      "select expires_at from platform_health_buckets where program_code = 'SNAP'",
    )
  )[0].expires_at;
  const heldPeriod = await request(
    '/v1/platform-health/periods/phila-benefits/SNAP/2026-12',
    {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        periodStartDate: '2026-12-01',
        periodEndDate: null,
        status: 'active',
        retentionAnchorDate: null,
        scopeConfirmed: true,
        holdActive: true,
        holdReasonCode: 'audit',
      },
    },
  );
  assert.equal(heldPeriod.status, 200);
  const expiredDuringHold = (
    await query(
      "select expires_at from platform_health_buckets where program_code = 'SNAP'",
    )
  )[0].expires_at;
  assert.equal(
    new Date(expiredDuringHold).getTime(),
    new Date(expiredBeforeHold).getTime(),
  );
  assert.equal(await purgeExpiredHealthData(query), 0);
  assert.equal(
    (
      await query(
        "select count(*)::int as count from platform_health_buckets where program_code = 'SNAP'",
      )
    )[0].count,
    1,
  );

  const releasedPeriod = await request(
    '/v1/platform-health/periods/phila-benefits/SNAP/2026-12',
    {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        periodStartDate: '2026-12-01',
        periodEndDate: null,
        status: 'active',
        retentionAnchorDate: null,
        scopeConfirmed: true,
        holdActive: false,
        holdReasonCode: null,
      },
    },
  );
  assert.equal(releasedPeriod.status, 200);
  const expiredAfterRelease = (
    await query(
      "select expires_at from platform_health_buckets where program_code = 'SNAP'",
    )
  )[0].expires_at;
  assert.equal(
    new Date(expiredAfterRelease).getTime(),
    new Date(expiredBeforeHold).getTime(),
  );
  assert.equal(await purgeExpiredHealthData(query), 1);
  assert.equal(
    (
      await query(
        "select count(*)::int as count from platform_health_buckets where program_code = 'SNAP'",
      )
    )[0].count,
    0,
  );

  const reaccepted = await request('/v1/platform-health/ingest', {
    method: 'POST',
    authorization: `Bearer ${token}`,
    body: event,
  });
  assert.equal(reaccepted.status, 202);

  const auditResponse = await request('/v1/platform-health/audit', {
    cookie: adminCookie,
  });
  assert.equal(auditResponse.status, 200);
  const auditBody = await auditResponse.json();
  assert.ok(
    auditBody.entries.length > 0 &&
      typeof auditBody.entries[0].entryHash === 'string' &&
      auditBody.entries[0].entryHash.length > 0,
  );

  const extra = await request('/v1/platform-health/ingest', {
    method: 'POST',
    authorization: `Bearer ${token}`,
    body: {...event, caseId: 'C-1234'},
  });
  assert.equal(extra.status, 422);

  const unverified = await request('/v1/platform-health/ingest', {
    method: 'POST',
    authorization: `Bearer ${token}`,
    body: {...event, programCode: 'SSI', periodKey: '2026-12'},
  });
  assert.equal(unverified.status, 409);

  const configuredUnknown = await request(
    '/v1/platform-health/deployments/phila-benefits/programs/SSI/retention',
    {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        ...schedule,
        recordScope: 'Agency-defined SSI health checks',
        authorityReference: 'Agency schedule, SSI section',
        clockType: 'event_date',
        retentionMonths: 24,
      },
    },
  );
  assert.equal(configuredUnknown.status, 200);
  const unknownPeriod = await request(
    '/v1/platform-health/periods/phila-benefits/SSI/2026-12',
    {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        periodStartDate: '2026-12-01',
        periodEndDate: null,
        status: 'active',
        retentionAnchorDate: null,
        scopeConfirmed: true,
        holdActive: false,
        holdReasonCode: null,
      },
    },
  );
  assert.equal(unknownPeriod.status, 200);
  const configuredUnknownEvent = await request('/v1/platform-health/ingest', {
    method: 'POST',
    authorization: `Bearer ${token}`,
    body: {...event, programCode: 'SSI'},
  });
  assert.equal(configuredUnknownEvent.status, 202);

  await query(
    `update platform_program_retention_schedules set authority_type = 'unverified'
     where deployment_id = 'phila-benefits' and program_code = 'SSI'`,
  );
  const blockedLegacy = await request('/v1/platform-health/ingest', {
    method: 'POST',
    authorization: `Bearer ${token}`,
    body: {...event, programCode: 'SSI'},
  });
  assert.equal(blockedLegacy.status, 409);
  const reclassified = await request(
    '/v1/platform-health/deployments/phila-benefits/programs/SSI/retention',
    {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        ...schedule,
        recordScope: 'Agency-defined SSI health checks',
        authorityType: 'procurement_or_contract',
        authorityReference: 'Agency schedule, SSI section',
        clockType: 'event_date',
        retentionMonths: 24,
        applyToExisting: true,
      },
    },
  );
  assert.equal(reclassified.status, 200);
});

test('the same program can use different schedules across agency deployments', async () => {
  const secondToken = crypto.randomBytes(32).toString('base64url');
  const created = await request('/v1/platform-health/deployments', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      id: 'maryland-benefits',
      displayName: 'Maryland Benefits API',
      programCodes: ['SNAP'],
      ingestToken: secondToken,
    },
  });
  assert.equal(created.status, 201);
  const configured = await request(
    '/v1/platform-health/deployments/maryland-benefits/programs/SNAP/retention',
    {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        recordScope: 'Maryland agency-defined SNAP health checks',
        authorityType: 'binding_law',
        authorityReference: 'Maryland schedule section 8',
        sourceUrl: null,
        clockType: 'event_date',
        retentionMonths: 12,
        applyToExisting: false,
      },
    },
  );
  assert.equal(configured.status, 200);
  const result = await request('/v1/platform-health/retention', {
    cookie: adminCookie,
  });
  const body = await result.json();
  const snapSchedules = body.programs.find(
    program => program.programCode === 'SNAP',
  ).deploymentSchedules;
  assert.equal(
    snapSchedules.find(schedule => schedule.deploymentId === 'phila-benefits')
      .retentionMonths,
    48,
  );
  assert.equal(
    snapSchedules.find(
      schedule => schedule.deploymentId === 'maryland-benefits',
    ).retentionMonths,
    12,
  );
});

test('operator accounts can read cross-agency health but cannot change settings', async () => {
  const created = await request('/v1/staff/users', {
    method: 'POST',
    cookie: adminCookie,
    body: {
      username: 'health-operator',
      displayName: 'Health Operator',
      email: 'health-operator@example.gov',
      role: 'platform_operator',
    },
  });
  assert.equal(created.status, 201);
  const operator = await created.json();
  assert.equal(operator.temporaryPassword, undefined);
  assert.equal(operator.user.email, 'health-operator@example.gov');
  const programAccess = await request(
    '/v1/staff/users/health-operator/program-access',
    {
      method: 'POST',
      cookie: adminCookie,
      body: {programs: ['snap']},
    },
  );
  assert.equal(programAccess.status, 422);
  const assignmentCount = await query(
    `select count(*)::int as count from staff_program_assignments a
     join staff_users u on u.id = a.user_id where u.username = 'health-operator'`,
  );
  assert.equal(assignmentCount[0].count, 0);

  const operatorSignUp = await request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: {Origin: 'http://127.0.0.1:8080'},
    body: {
      name: 'Health Operator',
      email: 'health-operator@example.gov',
      password: 'harbor meadow copper lantern',
    },
  });
  assert.equal(operatorSignUp.status, 200, await operatorSignUp.clone().text());
  const operatorCookie = (
    await enrollSecondFactor(
      (path, {cookie, body}) =>
        request(path, {
          method: 'POST',
          cookie,
          body,
          headers: {Origin: 'http://127.0.0.1:8080'},
        }),
      {
        cookie: operatorSignUp.headers.get('set-cookie').split(';')[0],
        password: 'harbor meadow copper lantern',
      },
    )
  ).cookie;

  const overview = await request('/v1/platform-health/overview?window=1h', {
    cookie: operatorCookie,
  });
  assert.equal(overview.status, 200);
  const overviewBody = await overview.json();
  assert.equal(overviewBody.totals.checks, 2);
  assert.equal(overviewBody.totals.errors, 0);

  const settings = await request('/v1/platform-health/settings', {
    method: 'PUT',
    cookie: operatorCookie,
    body: {errorRatePercent: 10, errorWindowMinutes: 10, staleAfterMinutes: 20},
  });
  assert.equal(settings.status, 403);
  const branding = await request('/v1/platform-health/product-branding', {
    method: 'PUT',
    cookie: operatorCookie,
    body: {jawnWordmarkEnabled: false},
  });
  assert.equal(branding.status, 403);

  // Background maintenance runs once a day, so opening the alerts page has to find a service that went quiet.
  await query(
    "update platform_health_buckets set bucket_start = bucket_start - interval '1 day'",
  );
  await query('delete from platform_health_alerts');
  const alerts = await request('/v1/platform-health/alerts', {
    cookie: operatorCookie,
  });
  assert.equal(alerts.status, 200);
  assert.ok(
    (await alerts.json()).alerts.some(
      alert => alert.alert_type === 'data_stale' && alert.status === 'open',
    ),
  );
});

test('platform administrators can toggle the shared JAWN wordmark setting', async () => {
  const anonymous = await request('/v1/platform-health/product-branding', {
    method: 'PUT',
    body: {jawnWordmarkEnabled: false},
  });
  assert.equal(anonymous.status, 401);

  const initial = await request('/v1/design-theme');
  assert.equal(initial.status, 200);
  assert.equal((await initial.json()).jawnWordmarkEnabled, true);

  const invalid = await request('/v1/platform-health/product-branding', {
    method: 'PUT',
    cookie: adminCookie,
    body: {jawnWordmarkEnabled: 'false'},
  });
  assert.equal(invalid.status, 422);

  const disabled = await request('/v1/platform-health/product-branding', {
    method: 'PUT',
    cookie: adminCookie,
    body: {jawnWordmarkEnabled: false},
  });
  assert.equal(disabled.status, 200);
  assert.equal((await disabled.json()).jawnWordmarkEnabled, false);
  const publicDisabled = await request('/v1/design-theme');
  assert.equal((await publicDisabled.json()).jawnWordmarkEnabled, false);

  const auditEntry = (
    await query(
      `select detail from audit_log
       where action = 'PLATFORM_JAWN_WORDMARK_CHANGED'
       order by id desc limit 1`,
    )
  )[0];
  assert.equal(auditEntry.detail.oldValue, true);
  assert.equal(auditEntry.detail.newValue, false);
  assert.ok(Number.isInteger(auditEntry.detail.changedByUserId));
  assert.equal(auditEntry.detail.changedByUsername, 'platform.owner');

  const enabled = await request('/v1/platform-health/product-branding', {
    method: 'PUT',
    cookie: adminCookie,
    body: {jawnWordmarkEnabled: true},
  });
  assert.equal(enabled.status, 200);
  assert.equal((await enabled.json()).jawnWordmarkEnabled, true);
  const publicEnabled = await request('/v1/design-theme');
  assert.equal((await publicEnabled.json()).jawnWordmarkEnabled, true);
});

test("retention expiry uses each deployment's configured clock and duration", () => {
  assert.equal(
    computeRetentionExpiry(
      'SNAP',
      '2024-01-15T12:00:00.000Z',
      {
        status: 'active',
        scopeConfirmed: true,
      },
      {
        authorityType: 'binding_law',
        clockType: 'month_of_origin',
        retentionMonths: 36,
        recordScope: 'Agency-defined program records',
      },
    ),
    '2027-02-01T00:00:00.000Z',
  );
  assert.equal(
    computeRetentionExpiry(
      'SSI',
      '2024-01-15T12:00:00.000Z',
      {
        status: 'closed',
        periodEndDate: '2024-12-31',
        scopeConfirmed: true,
      },
      {
        authorityType: 'agency_guidance',
        clockType: 'period_end',
        retentionMonths: 24,
        recordScope: 'Agency-defined program records',
      },
    ),
    '2027-01-01T00:00:00.000Z',
  );
  assert.equal(
    computeRetentionExpiry(
      'SNAP',
      '2024-01-15T12:00:00.000Z',
      {
        status: 'active',
        scopeConfirmed: true,
      },
      {
        authorityType: 'unverified',
        clockType: 'month_of_origin',
        retentionMonths: 36,
        recordScope: 'Agency-defined program records',
      },
    ),
    null,
  );
});
