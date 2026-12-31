// A report decision signs the day's audit checkpoint when one is due. The agency role may only read
// audit_checkpoints, so the checkpoint has to be written through the unscoped query.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {handle} from '../src/partner-reporting/routes.js';
import {
  ensureSchema,
  resetDemo,
  DEMO_PARTNERS,
} from '../src/partner-reporting/store.js';
import {signerFor, partnerCall} from './partner-request.js';
import {
  DEFAULT_TEST_AGENCY,
  provisionAgencyAdmin,
  provisionTestAgency,
  signInAgencyAdmin,
} from './agency-fixture.js';

const {privateKey} = crypto.generateKeyPairSync('ed25519');
const env = {
  PUBLIC_ORIGIN: 'https://reports.example.gov',
  AUDIT_CHECKPOINT_SIGNING_KEY: privateKey.export({
    format: 'pem',
    type: 'pkcs8',
  }),
  AGENCY_KEY: DEFAULT_TEST_AGENCY.agencyKey,
};

test('approving a report signs a due checkpoint under agency isolation', async () => {
  const pg = new PGlite();
  const q = async (text, params = []) => (await pg.query(text, params)).rows;
  q.tx = statements =>
    pg.transaction(async tx => {
      const out = [];
      for (const [text, params] of statements)
        out.push((await tx.query(text, params)).rows);
      return out;
    });
  await ensureSchema(q);
  const {agencyQuery} = await provisionTestAgency(q, {seedDemo: false});
  // A checkpoint covers only the settled start of the log, so this entry is first and two minutes old.
  await q(
    `insert into audit_log (agency_key, at, actor, action)
     values ($1, now() - interval '2 minutes', 'system', 'SETTLED')`,
    [env.AGENCY_KEY],
  );
  await resetDemo(q, agencyQuery);
  await provisionAgencyAdmin(q, {agencyKey: env.AGENCY_KEY});

  const sent = await partnerCall(
    agencyQuery,
    env,
    signerFor(DEMO_PARTNERS[0].privateKey),
    'POST',
    '/v1/activity-certifications',
    {
      clientCaseId: 'C-1001',
      activityTypeCode: 'WEX',
      hoursCertified: 40,
      activityStartDate: '2026-11-01',
      activityEndDate: '2026-11-30',
      certifyingOfficialName: 'A. Rivera',
      certifyingOfficialTitle: 'Manager',
    },
  );
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.equal(
    (await q('select count(*)::int as n from audit_checkpoints'))[0].n,
    0,
  );

  const {cookie} = await signInAgencyAdmin(agencyQuery, env);
  const decided = await handle(
    {
      method: 'POST',
      path: `/v1/staff/submissions/${sent.body.id}/decision`,
      body: {decision: 'approve'},
      headers: {cookie},
      ip: '203.0.113.7',
      agencyKey: env.AGENCY_KEY,
    },
    agencyQuery,
    {...env, AUDIT_CHECKPOINT_QUERY: q},
  );
  assert.equal(decided.status, 200, JSON.stringify(decided.body));
  assert.equal(
    (await q('select count(*)::int as n from audit_checkpoints'))[0].n,
    1,
  );
});
