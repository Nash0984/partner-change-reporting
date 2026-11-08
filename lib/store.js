// Database tables and synthetic demo data. Every key and case here is made up.
import crypto from 'node:crypto';

export const SCHEMA = [
  `create table if not exists partners (
     id serial primary key, name text not null, key_prefix text not null, key_hash text not null unique,
     dsa_active boolean not null default false, allowed_activity_codes jsonb not null default '[]')`,
  `create table if not exists tracked_cases (case_id text primary key, jurisdiction text not null)`,
  `create table if not exists submissions (
     id serial primary key, partner_id int not null references partners(id), kind text not null check (kind in ('activity','exemption')),
     case_id text not null, body jsonb not null, hours numeric not null default 0, risk_score int not null, review_band text not null,
     risk_reasons jsonb not null default '[]', citation text not null, status text not null default 'pending'
     check (status in ('pending','approved','returned')), seeded boolean not null default false,
     created_at timestamptz not null default now(), reviewed_at timestamptz, review_notes text)`,
  `create index if not exists submissions_partner_time on submissions (partner_id, created_at)`,
  `create index if not exists submissions_case_time on submissions (case_id, created_at)`,
  `create table if not exists ledger_rows (
     id serial primary key, case_id text not null, month text not null, input_change text not null, source text not null,
     documented boolean not null, change_kind text not null check (change_kind in ('income','none','status')),
     income_delta int not null default 0, recorded_change int not null default 0, hours numeric not null default 0,
     created_at timestamptz not null default now())`,
  `create table if not exists rate_hits (bucket text not null, window_start timestamptz not null, hits int not null, primary key (bucket, window_start))`,
  `create table if not exists audit_log (id serial primary key, at timestamptz not null default now(), actor text not null, action text not null, detail jsonb not null default '{}')`,
];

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

// Reset to the starting scenario. Times are relative to now, so the risk signals work on any day.
export async function resetDemo(q) {
  for (const s of SCHEMA) await q(s);
  await q('truncate submissions, ledger_rows, rate_hits, audit_log, tracked_cases, partners restart identity cascade');
  for (const p of DEMO_PARTNERS)
    await q('insert into partners (name, key_prefix, key_hash, dsa_active) values ($1,$2,$3,$4)', [p.name, keyPrefix(p.key), hashKey(p.key), p.dsa]);
  for (const c of TRACKED_CASES) await q('insert into tracked_cases (case_id, jurisdiction) values ($1, $2)', [c, 'Demo County']);
  // Four other organizations reported on C-1002 in the last 30 days.
  for (const [pid, days] of [[4, 3], [5, 6], [6, 9], [7, 12]])
    await q(`insert into submissions (partner_id, kind, case_id, body, hours, risk_score, review_band, citation, status, seeded, created_at, reviewed_at)
             values ($1,'activity','C-1002',$2::jsonb,20,0,'Standard',$3,'approved',true, now() - ($4 || ' days')::interval, now() - ($4 || ' days')::interval)`,
      [pid, JSON.stringify({ note: 'seeded history' }), 'seeded history', String(days)]);
  // Lakeshore Job Club sent 24 reports in the last hour.
  await q(`insert into submissions (partner_id, kind, case_id, body, hours, risk_score, review_band, citation, status, seeded, created_at, reviewed_at)
           select 2,'activity','C-2' || lpad(g::text,3,'0'), '{"note":"seeded history"}'::jsonb, 10, 0, 'Standard', 'seeded history', 'approved', true,
                  now() - interval '10 minutes', now() - interval '10 minutes'
           from generate_series(1,24) g`);
  for (const r of LEDGER)
    await q(`insert into ledger_rows (case_id, month, input_change, source, documented, change_kind, income_delta, recorded_change)
             values ($1,$2,$3,$4,$5,$6,$7,$8)`, r);
  await q(`insert into audit_log (actor, action, detail) values ('system','DEMO_RESET','{}'::jsonb)`);
}
