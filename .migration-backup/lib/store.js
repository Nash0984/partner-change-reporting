// Database tables and the starting partners, cases and ledger rows.
import crypto from 'node:crypto';
import { AUDIT_SCHEMA } from './audit-log.js';
import { STAFF_SCHEMA } from './staff-accounts.js';

export const SCHEMA = [
  `create table if not exists partners (
     id serial primary key, name text not null, key_prefix text not null, key_hash text not null unique,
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
  ...AUDIT_SCHEMA,
  ...STAFF_SCHEMA,
];

// Create or update every table in one transaction. A transaction-level advisory lock makes two cold
// starts at once take turns, so their CREATE OR REPLACE statements cannot collide.
export async function ensureSchema(q) {
  await runAll(q, [[`select pg_advisory_xact_lock(hashtext('partner-change-reporting schema'))`, []], ...SCHEMA.map((s) => [s, []])]);
}

export const DEMO_PARTNERS = [
  { name: 'Eastside Workforce Center', key: 'pcr_east_4X5jQVMT3SNYlO3C', dsa: true },
  { name: 'Lakeshore Job Club', key: 'pcr_lake_oKEURwDnx6Rp4_aJ', dsa: true },
  { name: 'Riverbend Food Pantry', key: 'pcr_river_4uLMW-uPfkJ6robn', dsa: false },
  { name: 'Northgate Library Job Lab', key: 'pcr_north_8Gdnd7b0mhE5WiAV', dsa: true },
  { name: 'Harbor Adult Education', key: 'pcr_harbor_veJEma-NkiRwR23l', dsa: true },
  { name: 'St. Anne Community Kitchen', key: 'pcr_stanne_DEGRZI2K1uXPYfyO', dsa: true },
  { name: 'Westside Reentry Services', key: 'pcr_west_s0viz-f9ewBnXE6G', dsa: true },
];
export const UNREGISTERED_DEMO_KEY = 'pcr_fake_notARealKey000000';
export const TRACKED_CASES = ['C-1001', 'C-1002', 'C-1003'];

export function hashKey(key) { return crypto.createHash('sha256').update(key).digest('hex'); }
export function keyPrefix(key) { return key.substring(0, 8); }

const LEDGER = [
  ['C-1001', 'Feb', 'Earned income up $300', 'Wage match', true, 'income', 300, -72],
  ['C-1002', 'Apr', 'Earned income up $150', 'Wage match', true, 'income', 150, -36],
  ['C-1002', 'May', 'No input change on file', 'None', false, 'none', 0, -48],
  ['C-1002', 'Jun', 'Earned income down $200', 'Change report, pending 41 days', true, 'income', -200, 0],
  ['C-1002', 'Jul', 'Address change', 'Phone call, nothing logged', false, 'status', 0, 0],
  ['C-1003', 'Mar', 'Earned income up $100', 'Wage match', true, 'income', 100, -24],
];

// Run statements in one transaction when the database supports it (q.tx), else in order.
export async function runAll(q, statements) {
  if (q.tx) return q.tx(statements);
  for (const [text, params] of statements) await q(text, params);
}

// Reset to the starting partners, cases and ledger in one transaction. The audit log is never cleared:
// the reset itself becomes an entry.
export async function resetDemo(q) {
  await ensureSchema(q);
  const st = [['truncate submissions, ledger_rows, rate_hits, tracked_cases, partners restart identity cascade', []]];
  for (const p of DEMO_PARTNERS)
    st.push(['insert into partners (name, key_prefix, key_hash, dsa_active) values ($1,$2,$3,$4)', [p.name, keyPrefix(p.key), hashKey(p.key), p.dsa]]);
  for (const c of TRACKED_CASES) st.push(['insert into tracked_cases (case_id, jurisdiction) values ($1, $2)', [c, 'Demo County']]);
  // C-1002 got a noncompliance notice 10 days ago, so its reports go to the top of the queue.
  st.push([`update tracked_cases set noncompliance_notice_date = current_date - 10 where case_id = 'C-1002'`, []]);
  for (const r of LEDGER)
    st.push([`insert into ledger_rows (case_id, month, input_change, source, documented, change_kind, income_delta, recorded_change)
              values ($1,$2,$3,$4,$5,$6,$7,$8)`, r]);
  st.push(['insert into audit_log (actor, action, detail) values ($1, $2, $3::jsonb)', ['system', 'DEMO_RESET', '{}']]);
  await runAll(q, st);
}
