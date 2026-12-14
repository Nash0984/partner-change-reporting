import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
import {handle} from '../src/partner-reporting/routes.js';
import {resetDemo} from '../src/partner-reporting/store.js';
import {setBreachRangeLookup} from '../src/partner-reporting/staff-accounts.js';
import {
  cleanupWalkthrough,
  provisionWalkthrough,
  readConfiguration,
} from '../scripts/walkthrough-staging.mjs';

setBreachRangeLookup(async () => '');

const caseIds = [
  'WALKTHROUGH-SNAP-01',
  'WALKTHROUGH-MEDICAID-01',
  'WALKTHROUGH-REFUSED-01',
];
const scriptPath = fileURLToPath(
  new URL('../scripts/walkthrough-staging.mjs', import.meta.url),
);

function config(outDir) {
  return {
    baseUrl: 'https://staging.example.test',
    caseIds,
    partnerName: 'Walkthrough Partner',
    jurisdiction: 'US-PA-PHILADELPHIA',
    consentDays: 90,
    caseworker: {
      username: 'walkthrough.caseworker',
      displayName: 'Walkthrough Caseworker',
      password: 'river meadow lantern copper orchard',
    },
    admin: {
      username: 'walkthrough.admin',
      displayName: 'Walkthrough Administrator',
      password: 'cedar meadow silver harbor orchard',
    },
    outDir,
  };
}

function database() {
  const pg = new PGlite();
  const q = async (text, params = []) => (await pg.query(text, params)).rows;
  q.tx = statements =>
    pg.transaction(async tx => {
      const out = [];
      for (const [text, params] of statements)
        out.push((await tx.query(text, params)).rows);
      return out;
    });
  return {pg, q};
}

test('setup and cleanup require an explicit staging environment and a secure staging URL', () => {
  assert.throws(
    () => readConfiguration('setup', {RECORDING_ENVIRONMENT: 'production'}),
    /NON_STAGING_ENVIRONMENT/,
  );
  assert.throws(
    () =>
      readConfiguration('cleanup', {
        RECORDING_ENVIRONMENT: 'staging',
        RECORDING_DATABASE_URL: 'postgres://staging.db.example/recording',
      }),
    /MISSING_REQUIRED_ENV/,
  );
  assert.throws(
    () =>
      readConfiguration('cleanup', {
        RECORDING_ENVIRONMENT: 'staging',
        BASE_URL: 'https://staging.example.test',
        RECORDING_CASE_SNAP: caseIds[0],
        RECORDING_CASE_MEDICAID: caseIds[1],
        RECORDING_CASE_REFUSED: caseIds[2],
        RECORDING_PARTNER_NAME: 'Walkthrough Partner',
        RECORDING_JURISDICTION: 'US-PA-PHILADELPHIA',
        RECORDING_CASEWORKER_USER: 'walkthrough.caseworker',
        RECORDING_ADMIN_USER: 'walkthrough.admin',
      }),
    /MISSING_OR_UNSAFE_RECORDING_DATABASE/,
  );

  const env = {
    RECORDING_ENVIRONMENT: 'staging',
    RECORDING_DATABASE_URL: 'postgres://staging.db.example/recording',
    BASE_URL: 'https://staging.example.test',
    RECORDING_CASE_SNAP: caseIds[0],
    RECORDING_CASE_MEDICAID: caseIds[1],
    RECORDING_CASE_REFUSED: caseIds[2],
    RECORDING_PARTNER_NAME: 'Walkthrough Partner',
    RECORDING_JURISDICTION: 'US-PA-PHILADELPHIA',
    RECORDING_CASEWORKER_USER: 'walkthrough.caseworker',
    RECORDING_ADMIN_USER: 'walkthrough.admin',
  };
  assert.deepEqual(readConfiguration('cleanup', env).caseIds, caseIds);
  assert.throws(
    () =>
      readConfiguration('cleanup', {
        ...env,
        BASE_URL: 'http://staging.example.test',
      }),
    /INSECURE_BASE_URL/,
  );
});

test('both CLI commands stop before setup when staging is not explicitly selected', () => {
  for (const action of ['setup', 'cleanup']) {
    const result = spawnSync(process.execPath, [scriptPath, action], {
      encoding: 'utf8',
      env: {PATH: process.env.PATH, RECORDING_ENVIRONMENT: 'production'},
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /RECORDING GUARD BLOCKED/);
    assert.match(result.stderr, /NON_STAGING_ENVIRONMENT/);
  }
});

test('setup provisions only walkthrough fixtures and cleanup returns and disables them', async () => {
  const {pg, q} = database();
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'walkthrough-cleanup-'));
  try {
    await resetDemo(q);
    await q(
      "insert into partners (name, dsa_active, partner_type, status) values ($1, true, 'employer', 'approved')",
      ['Walkthrough Partner'],
    );

    const setupConfig = config(outDir);
    await provisionWalkthrough(q, setupConfig);
    await provisionWalkthrough(q, setupConfig);

    assert.equal(
      (
        await q(
          'select case_id from tracked_cases where case_id = any($1::text[])',
          [caseIds],
        )
      ).length,
      3,
    );
    assert.equal(
      (
        await q(
          `select id from partner_consents
         where case_id = any($1::text[]) and status = 'active' and current_date between starts_on and ends_on`,
          [caseIds],
        )
      ).length,
      1,
    );
    assert.equal(
      (
        await q(
          `select id from partner_consents
         where case_id = any($1::text[]) and status = 'active' and current_date between starts_on and ends_on`,
          [[caseIds[1], caseIds[2]]],
        )
      ).length,
      0,
    );
    assert.equal(
      (
        await q(
          "select username from staff_users where username like 'walkthrough.%'",
        )
      ).length,
      2,
    );
    assert.deepEqual(
      (
        await q(
          `select a.program from staff_program_assignments a join staff_users u on u.id = a.user_id
         where u.username = 'walkthrough.caseworker' order by a.program`,
        )
      ).map(row => row.program),
      ['snap'],
    );
    assert.deepEqual(
      (
        await q(
          `select a.program from staff_program_assignments a join staff_users u on u.id = a.user_id
         where u.username = 'walkthrough.admin' order by a.program`,
        )
      ).map(row => row.program),
      ['medicaid', 'snap'],
    );

    const partner = (
      await q('select id from partners where name = $1', [
        'Walkthrough Partner',
      ])
    )[0];
    await q(
      `insert into submissions (partner_id, kind, case_id, body, hours, citation, status)
       values ($1, 'activity', $2, '{}'::jsonb, 0, 'test', 'pending'),
              ($1, 'activity', 'C-1001', '{}'::jsonb, 0, 'test', 'pending')`,
      [partner.id, caseIds[0]],
    );
    fs.writeFileSync(path.join(outDir, 'report-id.txt'), 'S-1');
    fs.writeFileSync(path.join(outDir, 'person-code.txt'), 'sensitive handoff');
    fs.writeFileSync(path.join(outDir, 'keep.txt'), 'unrelated');

    const result = await cleanupWalkthrough(q, setupConfig);
    assert.equal(result.revokedConsents, 1);
    assert.equal(result.returnedReports, 1);
    assert.equal(result.disabledAccounts, 2);
    assert.deepEqual(result.removedHandoffFiles.sort(), [
      'person-code.txt',
      'report-id.txt',
    ]);
    assert.equal(fs.existsSync(path.join(outDir, 'keep.txt')), true);
    assert.equal(
      (
        await q('select status from submissions where case_id = $1', [
          caseIds[0],
        ])
      )[0].status,
      'returned',
    );
    assert.equal(
      (await q("select status from submissions where case_id = 'C-1001'"))[0]
        .status,
      'pending',
    );
    assert.equal(
      (
        await q(
          "select count(*)::int as n from staff_users where disabled_at is not null and username like 'walkthrough.%'",
        )
      )[0].n,
      2,
    );
  } finally {
    fs.rmSync(outDir, {recursive: true, force: true});
    await pg.close();
  }
});

test('staging health reports only the configured environment, not connection details', async () => {
  const response = await handle(
    {method: 'GET', path: '/v1/health', headers: {}, ip: '127.0.0.1'},
    async () => [{n: 3}],
    {RECORDING_ENVIRONMENT: 'staging'},
  );
  assert.equal(response.body.recordingEnvironment, 'staging');
  assert.equal('databaseUrl' in response.body, false);
});
