// Database tables and the starting partners, cases and ledger rows.
import crypto from 'node:crypto';
import { AUDIT_SCHEMA } from './audit-log.js';
import { STAFF_SCHEMA } from './staff-accounts.js';
import { PARTNER_KEY_SCHEMA, keyFingerprint } from './partner-signatures.js';
import { CONSENT_SCHEMA, CONSENT_PURPOSE } from './person-consent.js';
import { AGENCY_RECORDS_SCHEMA } from './monthly-results.js';
import { ELIGIBILITY_SCHEMA } from '../eligibility/ex-parte-engine.js';
import { VITA_SCHEMA } from '../eligibility/vita-workflow.js';

export const SCHEMA = [
  `create table if not exists partners (
     id serial primary key, name text not null,
     dsa_active boolean not null default false, allowed_activity_codes jsonb not null default '[]')`,
  `create table if not exists tracked_cases (case_id text primary key, jurisdiction text not null)`,
  // Date printed on the person's Medicaid noncompliance notice. The person has 30 days from receipt,
  // and receipt counts as 5 days after this date (42 CFR 435.558(a)(2), (c)(4)).
  `alter table tracked_cases add column if not exists noncompliance_notice_date date`,
  `create table if not exists submissions (
     id serial primary key, partner_id int not null references partners(id), kind text not null check (kind in ('activity','exemption')),
     case_id text not null, body jsonb not null, hours numeric not null default 0, citation text not null, status text not null default 'pending'
     check (status in ('pending','approved','returned')),
     created_at timestamptz not null default now(), reviewed_at timestamptz, review_notes text)`,
  // The risk score is gone: the queue runs oldest first, and a score is a guess about the person.
  `alter table submissions drop column if exists risk_score, drop column if exists review_band,
     drop column if exists risk_reasons, drop column if exists seeded`,
  `create index if not exists submissions_partner_time on submissions (partner_id, created_at)`,
  `create index if not exists submissions_case_time on submissions (case_id, created_at)`,
  `create table if not exists ledger_rows (
     id serial primary key, case_id text not null, month text not null, input_change text not null, source text not null,
     documented boolean not null, change_kind text not null check (change_kind in ('income','none','status')),
     income_delta int not null default 0, recorded_change int not null default 0, hours numeric not null default 0,
     created_at timestamptz not null default now())`,
  `create table if not exists rate_hits (bucket text not null, window_start timestamptz not null, hits int not null, primary key (bucket, window_start))`,
  `create table if not exists agency_settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now())`,
  ...AUDIT_SCHEMA,
  ...STAFF_SCHEMA,
  ...PARTNER_KEY_SCHEMA,
  ...CONSENT_SCHEMA,
  ...AGENCY_RECORDS_SCHEMA,
  ...ELIGIBILITY_SCHEMA,
  ...VITA_SCHEMA,
];

// Create or update every table in one transaction. A transaction-level advisory lock makes two cold
// starts at once take turns, so their CREATE OR REPLACE statements cannot collide.
export async function ensureSchema(q) {
  await runAll(q, [[`select pg_advisory_xact_lock(hashtext('partner-change-reporting schema'))`, []], ...SCHEMA.map((s) => [s, []])]);
}

// Test partners receive fresh Ed25519 keys at module load. No signing key is stored in the repository.
export const DEMO_PARTNERS = [
  { name: 'Eastside Workforce Center', dsa: true },
  { name: 'Lakeshore Job Club', dsa: true },
  { name: 'Riverbend Food Pantry', dsa: false },
  { name: 'Northgate Library Job Lab', dsa: true },
  { name: 'Harbor Adult Education', dsa: true },
  { name: 'St. Anne Community Kitchen', dsa: true },
  { name: 'Westside Reentry Services', dsa: true },
].map((p) => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
  return { ...p, privateKey, publicKeyPem, keyid: keyFingerprint(publicKeyPem) };
});
// A fresh unregistered test key exercises the refusal path.
export const UNREGISTERED_TEST_SEED = crypto.randomBytes(32).toString('base64url');
export const TRACKED_CASES = ['C-1001', 'C-1002', 'C-1003'];


const LEDGER = [
  ['C-1001', 'Feb', 'Earned income up $300', 'Wage match', true, 'income', 300, -72],
  ['C-1002', 'Apr', 'Earned income up $150', 'Wage match', true, 'income', 150, -36],
  ['C-1002', 'May', 'No input change on file', 'None', false, 'none', 0, -48],
  ['C-1002', 'Jun', 'Earned income down $200', 'Change report, pending 41 days', true, 'income', -200, 0],
  ['C-1002', 'Jul', 'Address change', 'Phone call, nothing logged', false, 'status', 0, 0],
  ['C-1003', 'Mar', 'Earned income up $100', 'Wage match', true, 'income', 100, -24],
];

// Run statements in one transaction when the database supports it (q.tx), else in order. Returns the
// rows of each statement, in order.
export async function runAll(q, statements) {
  if (q.tx) return q.tx(statements);
  const out = [];
  for (const [text, params] of statements) out.push(await q(text, params));
  return out;
}

// Reset to the starting partners, cases and ledger in one transaction. The audit log is never cleared:
// the reset itself becomes an entry.
export async function resetDemo(q) {
  await ensureSchema(q);
  const st = [['truncate submissions, agency_records, ledger_rows, rate_hits, seen_request_ids, tracked_cases, partner_consents, person_codes, person_access, person_sessions, partner_keys, partners, case_eligibility_profiles, agency_eligibility_facts, eligibility_determinations, vita_certifications, vita_returns restart identity cascade', []]];
  for (const p of DEMO_PARTNERS) {
    st.push(['insert into partners (name, dsa_active) values ($1, $2)', [p.name, p.dsa]]);
    st.push([`insert into partner_keys (partner_id, public_key_pem, fingerprint, added_by)
              select id, $2, $3, 'system' from partners where name = $1`, [p.name, p.publicKeyPem, p.keyid]]);
  }
  for (const c of TRACKED_CASES) st.push(['insert into tracked_cases (case_id, jurisdiction) values ($1, $2)', [c, 'Demo County']]);
  // The people on the three starting cases have said yes to every partner with an agreement, for 365 days.
  st.push([`insert into partner_consents (case_id, partner_id, purpose, starts_on, ends_on, granted_by)
            select c.case_id, p.id, $1, current_date, current_date + 365, 'system' from tracked_cases c cross join partners p where p.dsa_active`, [CONSENT_PURPOSE]]);
  // C-1002 got a noncompliance notice 10 days ago, so its reports go to the top of the queue.
  st.push([`update tracked_cases set noncompliance_notice_date = current_date - 10 where case_id = 'C-1002'`, []]);
  for (const r of LEDGER)
    st.push([`insert into ledger_rows (case_id, month, input_change, source, documented, change_kind, income_delta, recorded_change)
              values ($1,$2,$3,$4,$5,$6,$7,$8)`, r]);
  st.push(['insert into audit_log (actor, action, detail) values ($1, $2, $3::jsonb)', ['system', 'DEMO_RESET', '{}']]);
  await runAll(q, st);
}
