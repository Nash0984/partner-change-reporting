// Fills an empty local database with made-up data for the demo videos: one agency, its cases and partners, two staff
// sign-ins with authenticator codes, three signed partner reports, and the JAWN suffix switched off.
// Writes the session cookies to <work dir>/state.json. run.sh calls it after the servers have migrated the database.
import crypto from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {
  totpCode,
  secretFromUri,
} from '../../../artifacts/api-server/test/second-factor-fixture.js';
import {
  provisionAgencyAdmin,
  provisionTestAgency,
} from '../../../artifacts/api-server/test/agency-fixture.js';
import {createPgQuery} from '../../../artifacts/api-server/src/pg-client.js';
import {createAgencyScopedQuery} from '../../../artifacts/api-server/src/eligibility/agency-isolation.js';
import {
  signRequest,
  signRecord,
  keyFingerprint,
} from '../../../artifacts/api-server/src/partner-reporting/partner-signatures.js';
import {requireLocalDatabase} from './local-only.mjs';

const {DEMO_DATABASE_URL, WORK_DIR, OWNER_SETUP_CODE} = process.env;
requireLocalDatabase(DEMO_DATABASE_URL);
const BASE = 'http://localhost:8080';
const AGENCY = 'alder-valley';
const password = crypto.randomBytes(18).toString('base64url');
const q = createPgQuery(DEMO_DATABASE_URL);

// One browser-like client: keeps cookies between calls and stops on the first refused request.
function client() {
  const jar = new Map();
  const cookie = () => [...jar.values()].join('; ');
  const call = async (path, body, headers = {}) => {
    const response = await fetch(BASE + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        origin: BASE,
        cookie: cookie(),
        'content-type': 'application/json',
        ...headers,
      },
      body: body && JSON.stringify(body),
    });
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      if (!pair.endsWith('=')) jar.set(pair.split('=')[0], pair);
    }
    const text = await response.text();
    if (!response.ok)
      throw new Error(`${path} answered ${response.status}: ${text}`);
    return JSON.parse(text || '{}');
  };
  return {call, cookie};
}

async function enroll(call) {
  const {totpURI} = await call('/api/auth/two-factor/enable', {password});
  await call('/api/auth/two-factor/verify-totp', {
    code: totpCode(secretFromUri(totpURI)),
  });
}

const owner = client();
await owner.call(
  '/api/auth/sign-up/email',
  {email: 'owner@example.gov', name: 'Jordan Rivera', password},
  {'x-owner-setup-code': OWNER_SETUP_CODE},
);
await enroll(owner.call);

const {agencyQuery} = await provisionTestAgency(q, {
  agencyKey: AGENCY,
  displayName: 'Alder Valley Department of Human Services',
  hostname: 'localhost',
  jurisdictionCode: 'US',
});
const scoped = createAgencyScopedQuery(q, AGENCY);

const state = {staff: {}};
for (const [username, displayName, role] of [
  ['sam.cole', 'Sam Cole', 'caseworker'],
  ['dana.okafor', 'Dana Okafor', 'admin'],
]) {
  const email = `${username}@example.gov`;
  await provisionAgencyAdmin(agencyQuery, {
    agencyKey: AGENCY,
    username,
    displayName,
    email,
    isOwner: false,
  });
  await scoped('update staff_users set role = $2 where username = $1', [
    username,
    role,
  ]);
  const user = client();
  await user.call('/api/auth/sign-up/email', {
    email,
    name: displayName,
    password,
  });
  await enroll(user.call);
  state.staff[username] = {cookie: user.cookie()};
}

const admin = {cookie: state.staff['dana.okafor'].cookie};
for (const [partnerId, clientCaseId, activityTypeCode, hoursCertified] of [
  [5, 'C-1001', 'EDU', 42],
  [1, 'C-1002', 'WEX', 36],
  [4, 'C-1003', 'JSS', 24],
]) {
  const {privateKey, publicKey} = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({type: 'spki', format: 'pem'});
  await client().call(
    `/v1/staff/partners/${partnerId}/keys`,
    {publicKeyPem},
    admin,
  );
  const record = {
    clientCaseId,
    activityTypeCode,
    hoursCertified,
    activityStartDate: '2026-11-02',
    activityEndDate: '2026-11-30',
    certifyingOfficialName: 'A. Rivera',
    certifyingOfficialTitle: 'Program manager',
  };
  const body = {record, signature: signRecord(record, privateKey)};
  const headers = signRequest({
    method: 'POST',
    targetUri: `${BASE}/v1/activity-certifications`,
    body: JSON.stringify(body),
    privateKey,
    keyid: keyFingerprint(publicKeyPem),
  });
  await client().call('/v1/activity-certifications', body, headers);
}

await q(
  'update platform_health_settings set jawn_wordmark_enabled = false where id = 1',
);
writeFileSync(`${WORK_DIR}/state.json`, JSON.stringify(state), {mode: 0o600});
process.exit(0);
