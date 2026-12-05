// Request handling for the partner change reporting API. The database is passed in as q(text, params) => rows.
import {
  ACTIVITY_COMPONENTS, EXEMPTION_BASES, RATE_LIMIT_PER_MINUTE, MONTHLY_HOURS_NEEDED,
  scoreSignals, reviewBand, validateActivity, validateExemption, expectedChange, ledgerResult, dollarsToReview,
  isStorableText, parseHours, jobSearchNote,
  MEDICAID_ACTIVITIES, MEDICAID_EXEMPTION_BASES, MEDICAID_MONTHLY_HOURS_NEEDED, programOf,
} from './rules.js';
import { hashKey, keyPrefix, resetDemo, DEMO_PARTNERS, UNREGISTERED_DEMO_KEY } from './store.js';
import { openApiSpec } from './openapi.js';

const json = (status, body) => ({ status, body });

function partnerKeyFrom(headers) {
  const h = headers['x-partner-api-key'];
  if (h) return String(h);
  const auth = headers.authorization || '';
  return auth.startsWith('Bearer ') ? auth.slice(7) : '';
}

// Rolling 60-second window, one row per bucket per second. The upsert takes a row lock, so
// requests in the same second count exactly; earlier seconds are already committed.
async function rateCheck(q, bucket) {
  const rows = await q(
    `with hit as (
       insert into rate_hits (bucket, window_start, hits) values ($1, date_trunc('second', now()), 1)
       on conflict (bucket, window_start) do update set hits = rate_hits.hits + 1
       returning hits, window_start)
     select (hit.hits + coalesce((select sum(r.hits) from rate_hits r
              where r.bucket = $1 and r.window_start > now() - interval '60 seconds' and r.window_start < hit.window_start), 0))::int as hits
     from hit`, [bucket]);
  await q(`delete from rate_hits where window_start < now() - interval '5 minutes'`);
  return Number(rows[0].hits);
}

// Steps every partner report goes through, in the platform's order. A matched key is limited
// per partner; a missing or unknown key is limited per client address, so it cannot use up a
// real partner's allowance.
async function partnerGate(q, req, checks) {
  const key = partnerKeyFrom(req.headers);
  const found = key && isStorableText(key) && key.length <= 200
    ? await q('select id, name, dsa_active, allowed_activity_codes from partners where key_prefix = $1 and key_hash = $2', [keyPrefix(key), hashKey(key)])
    : [];
  const partner = found[0];
  const hits = await rateCheck(q, partner ? 'partner:' + partner.id : 'ip:' + req.ip);
  if (hits > RATE_LIMIT_PER_MINUTE) {
    checks.push({ check: 'Rate limit', result: 'fail', detail: `Request ${hits} in the last 60 seconds. The limit is ${RATE_LIMIT_PER_MINUTE}.` });
    return { stop: json(429, { success: false, error: `Too many requests. Wait one minute. The limit is ${RATE_LIMIT_PER_MINUTE} in any 60 seconds.`, checks }) };
  }
  checks.push({ check: 'Rate limit', result: 'pass', detail: `Request ${hits} of ${RATE_LIMIT_PER_MINUTE} in the last 60 seconds.` });
  if (!key) {
    checks.push({ check: 'Partner key', result: 'fail', detail: 'No key sent.' });
    return { stop: json(401, { success: false, error: 'Send your partner key in the X-Partner-API-Key header.', checks }) };
  }
  if (!partner) {
    checks.push({ check: 'Partner key', result: 'fail', detail: 'No partner matches this key prefix and SHA-256 hash.' });
    return { stop: json(401, { success: false, error: 'This key is not valid. Ask the agency for a new key.', checks }) };
  }
  checks.push({ check: 'Partner key', result: 'pass', detail: `${partner.name} matched by key prefix and SHA-256 hash.` });
  if (!partner.dsa_active) {
    checks.push({ check: 'Data sharing agreement', result: 'fail', detail: 'No active agreement on file.' });
    return { stop: json(403, { success: false, code: 'DSA_REQUIRED', error: 'Your organization needs a signed data sharing agreement before it can send reports.', checks }) };
  }
  checks.push({ check: 'Data sharing agreement', result: 'pass', detail: 'Active partner data sharing agreement on file.' });
  return { partner };
}

async function scoreAndStore(q, partner, kind, caseId, body, hours, citation, checks) {
  const tracked = (await q('select 1 from tracked_cases where case_id = $1', [caseId])).length > 0;
  checks.push(tracked
    ? { check: 'Case lookup', result: 'pass', detail: 'Case is in work requirement tracking.' }
    : { check: 'Case lookup', result: 'flag', detail: 'No tracking record for this case. Accepted, with 20 points added to the risk score.' });
  const recent = await q(`select count(*)::int as n from submissions where partner_id = $1 and created_at > now() - interval '1 hour'`, [partner.id]);
  const orgs = await q(`select count(distinct partner_id)::int as n from submissions where case_id = $1 and created_at > now() - interval '30 days'`, [caseId]);
  const { score, reasons } = scoreSignals({ recentHour: recent[0].n, hours, tracked, orgsOnCase30d: orgs[0].n });
  const band = reviewBand(score);
  checks.push({ check: 'Risk score', result: score < 30 ? 'pass' : 'flag',
    detail: `Score ${score} of 100. ${reasons.length ? reasons.join('; ') + '.' : 'No risk signals.'} The score orders the review queue. Staff decide.` });
  const ins = await q(
    `insert into submissions (partner_id, kind, case_id, body, hours, risk_score, review_band, risk_reasons, citation)
     values ($1,$2,$3,$4::jsonb,$5,$6,$7,$8::jsonb,$9) returning id, created_at`,
    [partner.id, kind, caseId, JSON.stringify(body), hours, score, band, JSON.stringify(reasons), citation]);
  const id = 'S-' + ins[0].id;
  await q(`insert into audit_log (actor, action, detail) values ($1, $2, $3::jsonb)`,
    ['partner:' + partner.name, kind === 'activity' ? 'ACTIVITY_REPORTED' : 'EXEMPTION_CLAIMED', JSON.stringify({ id, caseId, score })]);
  return json(201, { success: true, id, status: 'pending_review', riskScore: score, reviewBand: band, riskReasons: reasons, citation, receivedAt: ins[0].created_at, checks });
}

async function postActivity(q, req) {
  const checks = [];
  const g = await partnerGate(q, req, checks);
  if (g.stop) return g.stop;
  const b = req.body;
  const problems = validateActivity(b);
  if (problems.length) {
    checks.push({ check: 'Request shape', result: 'fail', detail: problems.join(' ') });
    return json(422, { success: false, error: 'Fix the fields listed in details and send again.', details: problems, checks });
  }
  checks.push({ check: 'Request shape', result: 'pass', detail: 'All required fields present and dates in order.' });
  const program = programOf(b);
  // Medicaid takes only the activities in 42 CFR 435.552(a); a partner's own SNAP codes do not carry over.
  const codes = program === 'medicaid' ? MEDICAID_ACTIVITIES : ACTIVITY_COMPONENTS;
  const component = codes.find((c) => c.code === b.activityTypeCode);
  const allowed = component || (program === 'snap' && (g.partner.allowed_activity_codes || []).includes(b.activityTypeCode));
  if (!allowed) {
    checks.push({ check: 'Activity component', result: 'fail', detail: `${b.activityTypeCode} is not an approved ${program === 'medicaid' ? 'Medicaid activity' : 'component'}.` });
    return json(422, { success: false, error: 'Use one of the activity codes in allowedCodes.', allowedCodes: codes.map((c) => c.code), checks });
  }
  const citation = component ? component.citation : 'Partner-approved code';
  checks.push({ check: 'Activity component', result: 'pass', detail: `${b.activityTypeCode} is an approved activity. ${citation}` });
  const note = program === 'snap' ? jobSearchNote(b.activityTypeCode, parseHours(b.hoursCertified)) : null;
  if (note) checks.push({ check: 'Time-limit hours', result: 'flag', detail: note });
  const body = {
    ...(program === 'medicaid' ? { program } : {}),
    clientCaseId: b.clientCaseId, activityTypeCode: b.activityTypeCode, hoursCertified: parseHours(b.hoursCertified),
    activityStartDate: b.activityStartDate, activityEndDate: b.activityEndDate,
    certifyingOfficialName: b.certifyingOfficialName, certifyingOfficialTitle: b.certifyingOfficialTitle,
    supportingEvidence: b.supportingEvidence || null,
  };
  return scoreAndStore(q, g.partner, 'activity', b.clientCaseId, body, body.hoursCertified, citation, checks);
}

async function postExemption(q, req) {
  const checks = [];
  const g = await partnerGate(q, req, checks);
  if (g.stop) return g.stop;
  const b = req.body;
  const problems = validateExemption(b);
  if (problems.length) {
    checks.push({ check: 'Request shape', result: 'fail', detail: problems.join(' ') });
    return json(422, { success: false, error: 'Fix the fields listed in details and send again.', details: problems, checks });
  }
  checks.push({ check: 'Request shape', result: 'pass', detail: 'All required fields present and dates in order.' });
  const program = programOf(b);
  const bases = program === 'medicaid' ? MEDICAID_EXEMPTION_BASES : EXEMPTION_BASES;
  const basis = bases.find((e) => e.id === b.exemptionBasis);
  if (!basis) {
    checks.push({ check: 'Exemption basis', result: 'fail', detail: `${b.exemptionBasis} is not a known ${program === 'medicaid' ? 'Medicaid' : 'SNAP'} basis.` });
    return json(422, { success: false, error: 'Use one of the bases in allowedBases.', allowedBases: bases.filter((e) => e.claimable).map((e) => e.id), checks });
  }
  if (!basis.claimable) {
    checks.push({ check: 'Exemption basis', result: 'fail', detail: `${basis.label} is no longer an exemption. ${basis.citation}` });
    return json(422, { success: false, code: 'EXEMPTION_NOT_AVAILABLE', error: `${basis.label} is no longer an exemption from the time limit. The client may qualify under another basis.`, citation: basis.citation, checks });
  }
  checks.push({ check: 'Exemption basis', result: 'pass', detail: `${basis.label} can be claimed. ${basis.citation}` });
  if (basis.needsStatement && b.providerStatementAttached !== true) {
    checks.push({ check: 'Provider statement', result: 'fail', detail: 'This basis needs a statement from a medical or social work provider.' });
    return json(422, { success: false, code: 'STATEMENT_REQUIRED', error: 'Attach a provider statement and send again.', checks });
  }
  checks.push({ check: 'Provider statement', result: 'pass', detail: basis.needsStatement ? 'Provider statement attached.' : 'No statement needed for this basis.' });
  const body = {
    ...(program === 'medicaid' ? { program } : {}),
    clientCaseId: b.clientCaseId, exemptionBasis: basis.id, providerStatementAttached: b.providerStatementAttached === true,
    appliesFrom: b.appliesFrom, appliesThrough: b.appliesThrough || null,
    certifyingOfficialName: b.certifyingOfficialName, certifyingOfficialTitle: b.certifyingOfficialTitle,
  };
  return scoreAndStore(q, g.partner, 'exemption', b.clientCaseId, body, 0, basis.citation, checks);
}

async function getCompliance(q, req, caseId) {
  const checks = [];
  const g = await partnerGate(q, req, checks);
  if (g.stop) return g.stop;
  const rows = await q(
    `select id, kind, body, status, risk_score, review_band, created_at, reviewed_at from submissions
     where partner_id = $1 and case_id = $2 and seeded = false order by created_at desc limit 50`, [g.partner.id, caseId]);
  const totals = await q(
    `select coalesce(body->>'program', 'snap') as program, coalesce(sum(hours), 0)::float as hours from submissions
     where partner_id = $1 and case_id = $2 and seeded = false and kind = 'activity' and status = 'approved'
     group by 1`, [g.partner.id, caseId]);
  const hoursFor = (program) => Number((totals.find((t) => t.program === program) || { hours: 0 }).hours);
  return json(200, {
    success: true, clientCaseId: caseId, organization: g.partner.name,
    note: 'Shows only reports your organization sent. approvedHours counts SNAP reports; medicaid counts Medicaid reports.',
    approvedHours: hoursFor('snap'), monthlyHoursNeeded: MONTHLY_HOURS_NEEDED,
    medicaid: { approvedHours: hoursFor('medicaid'), monthlyHoursNeeded: MEDICAID_MONTHLY_HOURS_NEEDED },
    reports: rows.map((r) => ({ id: 'S-' + r.id, kind: r.kind, program: programOf(r.body), status: r.status, riskScore: r.risk_score, reviewBand: r.review_band, receivedAt: r.created_at, reviewedAt: r.reviewed_at, report: r.body })),
  });
}

function staffOk(req, env) {
  return env.STAFF_TOKEN && req.headers['x-staff-token'] === env.STAFF_TOKEN;
}
const staffDenied = () => json(401, { success: false, error: 'Staff token missing or wrong. Send it in the X-Staff-Token header.' });

async function getQueue(q) {
  const rows = await q(
    `(select s.*, p.name as partner_name from submissions s join partners p on p.id = s.partner_id where s.status = 'pending' and s.seeded = false)
     union all
     (select s.*, p.name as partner_name from submissions s join partners p on p.id = s.partner_id where s.status <> 'pending' and s.seeded = false order by s.reviewed_at desc limit 20)`);
  rows.sort((a, b) => (a.status === 'pending') === (b.status === 'pending') ? (b.risk_score - a.risk_score) : (a.status === 'pending' ? -1 : 1));
  return json(200, {
    success: true,
    items: rows.map((r) => ({
      id: 'S-' + r.id, organization: r.partner_name, kind: r.kind, program: programOf(r.body), clientCaseId: r.case_id, status: r.status,
      riskScore: r.risk_score, reviewBand: r.review_band, riskReasons: r.risk_reasons, citation: r.citation,
      receivedAt: r.created_at, reviewedAt: r.reviewed_at, reviewNotes: r.review_notes, report: r.body,
    })),
  });
}

async function decide(q, req, idText) {
  const m = /^(?:S-)?(\d{1,9})$/.exec(idText);
  const decision = req.body && req.body.decision;
  if (!m || !['approve', 'return'].includes(decision))
    return json(422, { success: false, error: 'Send decision as "approve" or "return" for a report id such as S-31.' });
  const id = Number(m[1]);
  const rawNotes = req.body.notes;
  if (rawNotes !== undefined && rawNotes !== null && !(isStorableText(rawNotes) && Array.from(rawNotes).length <= 500))
    return json(422, { success: false, error: 'Notes must be plain text of 500 characters or fewer.' });
  const notes = rawNotes || null;
  const found = await q(
    `select s.id, s.kind, s.case_id, s.body, p.name as partner_name from submissions s join partners p on p.id = s.partner_id
     where s.id = $1 and s.status = 'pending' and s.seeded = false`, [id]);
  if (!found.length) return json(409, { success: false, error: 'This report was already decided or does not exist. Reload the queue.' });
  const s = found[0];
  const approve = decision === 'approve';
  const medicaid = programOf(s.body) === 'medicaid';
  const basis = (medicaid ? MEDICAID_EXEMPTION_BASES : EXEMPTION_BASES).find((e) => e.id === s.body.exemptionBasis);
  const change = s.kind === 'activity'
    ? `Partner certified ${s.body.hoursCertified} hours, ${s.body.activityTypeCode}`
    : `Exemption approved: ${basis ? basis.label : s.body.exemptionBasis}`;
  const month = new Date((s.kind === 'activity' ? s.body.activityStartDate : s.body.appliesFrom) + 'T00:00:00Z')
    .toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  // One statement: the status change, ledger row and audit entry commit together or not at all.
  // The status guard makes a second decision on the same report a no-op. The ledger tracks SNAP benefit
  // changes, so an approved Medicaid report writes the audit entry and no ledger row.
  const done = await q(
    `with upd as (
       update submissions set status = $2, reviewed_at = now(), review_notes = $3
       where id = $1 and status = 'pending' and seeded = false returning id, case_id),
     led as (
       insert into ledger_rows (case_id, month, input_change, source, documented, change_kind, hours)
       select case_id, $4, $5, $6, true, 'status', $7 from upd where $8 returning 1),
     aud as (
       insert into audit_log (actor, action, detail) select 'staff', $9, $10::jsonb from upd returning 1)
     select id from upd`,
    [id, approve ? 'approved' : 'returned', notes, month, change, `${s.partner_name}, staff approved S-${s.id}`,
      s.kind === 'activity' ? Number(s.body.hoursCertified) : 0, approve && !medicaid,
      approve ? 'REPORT_APPROVED' : 'REPORT_RETURNED', JSON.stringify({ id: 'S-' + s.id, caseId: s.case_id, notes })]);
  if (!done.length) return json(409, { success: false, error: 'This report was already decided. Reload the queue.' });
  return json(200, { success: true, id: 'S-' + s.id, status: approve ? 'approved' : 'returned' });
}

async function getLedger(q, caseId) {
  const rows = await q('select * from ledger_rows where case_id = $1 order by id', [caseId]);
  const out = rows.map((r) => ({
    month: r.month, inputChange: r.input_change, source: r.source, documented: r.documented,
    expectedChange: r.change_kind === 'none' ? null : expectedChange(r), recordedChange: r.recorded_change,
    hours: Number(r.hours), result: ledgerResult(r),
  }));
  return json(200, {
    success: true, clientCaseId: caseId, rows: out,
    balanced: out.filter((r) => r.result === 'balanced').length,
    dollarsToReview: dollarsToReview(rows), partnerHours: out.reduce((t, r) => t + r.hours, 0), monthlyHoursNeeded: MONTHLY_HOURS_NEEDED,
  });
}

async function getAudit(q) {
  const rows = await q('select at, actor, action, detail from audit_log order by id desc limit 40');
  return json(200, { success: true, entries: rows });
}

// Decode one path segment. Bad escapes, NUL and lone surrogates return null.
function segment(raw) {
  try {
    const v = decodeURIComponent(raw);
    return isStorableText(v) && v.length <= 100 ? v : null;
  } catch { return null; }
}
const badPath = () => json(400, { success: false, error: 'The case or report id in the path is not valid.' });

export async function handle(req, q, env) {
  const { method, path } = req;
  if (method === 'OPTIONS') return { status: 204, body: null };
  try {
    if (method === 'GET' && path === '/openapi.json') return json(200, openApiSpec(env.PUBLIC_ORIGIN));
    if (method === 'GET' && path === '/v1/health') {
      const r = await q('select count(*)::int as n from partners');
      return json(200, { success: true, database: 'connected', partners: r[0].n });
    }
    if (method === 'GET' && path === '/v1/demo/credentials')
      return json(200, {
        success: true, note: 'Synthetic demo credentials. No real people or agencies.',
        partners: DEMO_PARTNERS.map((p) => ({ organization: p.name, key: p.key, dataSharingAgreement: p.dsa })),
        unregisteredKey: UNREGISTERED_DEMO_KEY, staffToken: env.STAFF_TOKEN,
        activityCodes: ACTIVITY_COMPONENTS, exemptionBases: EXEMPTION_BASES,
        medicaid: { activityCodes: MEDICAID_ACTIVITIES, exemptionBases: MEDICAID_EXEMPTION_BASES },
      });
    if (method === 'POST' && path === '/v1/activity-certifications') return await postActivity(q, req);
    if (method === 'POST' && path === '/v1/exemption-claims') return await postExemption(q, req);
    let m = path.match(/^\/v1\/cases\/([^/]+)\/compliance$/);
    if (method === 'GET' && m) { const id = segment(m[1]); return id === null ? badPath() : await getCompliance(q, req, id); }
    if (path.startsWith('/v1/staff/')) {
      if (!staffOk(req, env)) return staffDenied();
      if (method === 'GET' && path === '/v1/staff/queue') return await getQueue(q);
      if (method === 'GET' && path === '/v1/staff/audit') return await getAudit(q);
      if (method === 'POST' && path === '/v1/staff/reset') { await resetDemo(q); return json(200, { success: true, reset: true }); }
      m = path.match(/^\/v1\/staff\/submissions\/([^/]+)\/decision$/);
      if (method === 'POST' && m) { const id = segment(m[1]); return id === null ? badPath() : await decide(q, req, id); }
      m = path.match(/^\/v1\/staff\/ledger\/([^/]+)$/);
      if (method === 'GET' && m) { const id = segment(m[1]); return id === null ? badPath() : await getLedger(q, id); }
    }
    return json(404, { success: false, error: `No route for ${method} ${path}. See /openapi.json.` });
  } catch (err) {
    console.error('request failed', method, path, err);
    return json(500, { success: false, error: 'The server hit an error. Try again. If it repeats, tell the agency.' });
  }
}
