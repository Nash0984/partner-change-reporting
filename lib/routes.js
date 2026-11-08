// Request handling for the partner change reporting API. The database is passed in as q(text, params) => rows.
import {
  ACTIVITY_COMPONENTS, ACTIVITY_CITATION, EXEMPTION_BASES, RATE_LIMIT_PER_MINUTE, MONTHLY_HOURS_NEEDED,
  scoreSignals, reviewBand, validateActivity, validateExemption, expectedChange, ledgerResult, dollarsToReview,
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

// Rolling 60-second window: one row per key per second, summed over the last 60 seconds.
async function rateCheck(q, bucket) {
  await q(
    `insert into rate_hits (bucket, window_start, hits) values ($1, date_trunc('second', now()), 1)
     on conflict (bucket, window_start) do update set hits = rate_hits.hits + 1`, [bucket]);
  const rows = await q(
    `select coalesce(sum(hits), 0)::int as hits from rate_hits where bucket = $1 and window_start > now() - interval '60 seconds'`, [bucket]);
  await q(`delete from rate_hits where window_start < now() - interval '5 minutes'`);
  return Number(rows[0].hits);
}

// Steps every partner report goes through, in the platform's order.
async function partnerGate(q, req, checks) {
  const key = partnerKeyFrom(req.headers);
  const bucket = key ? 'key:' + keyPrefix(key) : 'ip:' + req.ip;
  const hits = await rateCheck(q, bucket);
  if (hits > RATE_LIMIT_PER_MINUTE) {
    checks.push({ check: 'Rate limit', result: 'fail', detail: `Request ${hits} in the last 60 seconds. The limit is ${RATE_LIMIT_PER_MINUTE} per key.` });
    return { stop: json(429, { success: false, error: `Too many requests. Wait one minute. The limit is ${RATE_LIMIT_PER_MINUTE} per key in any 60 seconds.`, checks }) };
  }
  checks.push({ check: 'Rate limit', result: 'pass', detail: `Request ${hits} of ${RATE_LIMIT_PER_MINUTE} in the last 60 seconds.` });
  if (!key) {
    checks.push({ check: 'Partner key', result: 'fail', detail: 'No key sent.' });
    return { stop: json(401, { success: false, error: 'Send your partner key in the X-Partner-API-Key header.', checks }) };
  }
  const found = await q('select id, name, dsa_active, allowed_activity_codes from partners where key_prefix = $1 and key_hash = $2', [keyPrefix(key), hashKey(key)]);
  if (!found.length) {
    checks.push({ check: 'Partner key', result: 'fail', detail: 'No partner matches this key prefix and SHA-256 hash.' });
    return { stop: json(401, { success: false, error: 'This key is not valid. Ask the agency for a new key.', checks }) };
  }
  const partner = found[0];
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
  const allowed = ACTIVITY_COMPONENTS.some((c) => c.code === b.activityTypeCode) || (g.partner.allowed_activity_codes || []).includes(b.activityTypeCode);
  if (!allowed) {
    checks.push({ check: 'Activity component', result: 'fail', detail: `${b.activityTypeCode} is not an approved component.` });
    return json(422, { success: false, error: 'Use one of the activity codes in allowedCodes.', allowedCodes: ACTIVITY_COMPONENTS.map((c) => c.code), checks });
  }
  checks.push({ check: 'Activity component', result: 'pass', detail: `${b.activityTypeCode} is an approved component.` });
  const body = {
    clientCaseId: b.clientCaseId, activityTypeCode: b.activityTypeCode, hoursCertified: Number(b.hoursCertified),
    activityStartDate: b.activityStartDate, activityEndDate: b.activityEndDate,
    certifyingOfficialName: b.certifyingOfficialName, certifyingOfficialTitle: b.certifyingOfficialTitle,
    supportingEvidence: b.supportingEvidence || null,
  };
  return scoreAndStore(q, g.partner, 'activity', b.clientCaseId, body, Number(b.hoursCertified), ACTIVITY_CITATION, checks);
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
  const basis = EXEMPTION_BASES.find((e) => e.id === b.exemptionBasis);
  if (!basis) {
    checks.push({ check: 'Exemption basis', result: 'fail', detail: `${b.exemptionBasis} is not a known basis.` });
    return json(422, { success: false, error: 'Use one of the bases in allowedBases.', allowedBases: EXEMPTION_BASES.filter((e) => e.claimable).map((e) => e.id), checks });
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
  const approvedHours = rows.filter((r) => r.kind === 'activity' && r.status === 'approved').reduce((t, r) => t + Number(r.body.hoursCertified || 0), 0);
  return json(200, {
    success: true, clientCaseId: caseId, organization: g.partner.name,
    note: 'Shows only reports your organization sent.',
    approvedHours, monthlyHoursNeeded: MONTHLY_HOURS_NEEDED,
    reports: rows.map((r) => ({ id: 'S-' + r.id, kind: r.kind, status: r.status, riskScore: r.risk_score, reviewBand: r.review_band, receivedAt: r.created_at, reviewedAt: r.reviewed_at, report: r.body })),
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
      id: 'S-' + r.id, organization: r.partner_name, kind: r.kind, clientCaseId: r.case_id, status: r.status,
      riskScore: r.risk_score, reviewBand: r.review_band, riskReasons: r.risk_reasons, citation: r.citation,
      receivedAt: r.created_at, reviewedAt: r.reviewed_at, reviewNotes: r.review_notes, report: r.body,
    })),
  });
}

async function decide(q, req, idText) {
  const id = Number(String(idText).replace(/^S-/, ''));
  const decision = req.body && req.body.decision;
  if (!Number.isInteger(id) || !['approve', 'return'].includes(decision))
    return json(422, { success: false, error: 'Send decision as "approve" or "return".' });
  const notes = (req.body.notes && String(req.body.notes).slice(0, 500)) || null;
  const rows = await q(
    `update submissions set status = $2, reviewed_at = now(), review_notes = $3
     where id = $1 and status = 'pending' and seeded = false returning id, kind, case_id, body, partner_id`,
    [id, decision === 'approve' ? 'approved' : 'returned', notes]);
  if (!rows.length) return json(409, { success: false, error: 'This report was already decided or does not exist. Reload the queue.' });
  const s = rows[0];
  const partner = (await q('select name from partners where id = $1', [s.partner_id]))[0];
  if (decision === 'approve') {
    const basis = EXEMPTION_BASES.find((e) => e.id === s.body.exemptionBasis);
    const change = s.kind === 'activity'
      ? `Partner certified ${s.body.hoursCertified} hours, ${s.body.activityTypeCode}`
      : `Exemption approved: ${basis ? basis.label : s.body.exemptionBasis}`;
    const month = new Date(s.kind === 'activity' ? s.body.activityStartDate : s.body.appliesFrom).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    await q(`insert into ledger_rows (case_id, month, input_change, source, documented, change_kind, hours) values ($1,$2,$3,$4,true,'status',$5)`,
      [s.case_id, month, change, `${partner.name}, staff approved S-${s.id}`, s.kind === 'activity' ? Number(s.body.hoursCertified) : 0]);
  }
  await q(`insert into audit_log (actor, action, detail) values ('staff', $1, $2::jsonb)`,
    [decision === 'approve' ? 'REPORT_APPROVED' : 'REPORT_RETURNED', JSON.stringify({ id: 'S-' + s.id, caseId: s.case_id, notes })]);
  return json(200, { success: true, id: 'S-' + s.id, status: decision === 'approve' ? 'approved' : 'returned' });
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
      });
    if (method === 'POST' && path === '/v1/activity-certifications') return await postActivity(q, req);
    if (method === 'POST' && path === '/v1/exemption-claims') return await postExemption(q, req);
    let m = path.match(/^\/v1\/cases\/([^/]+)\/compliance$/);
    if (method === 'GET' && m) return await getCompliance(q, req, decodeURIComponent(m[1]));
    if (path.startsWith('/v1/staff/')) {
      if (!staffOk(req, env)) return staffDenied();
      if (method === 'GET' && path === '/v1/staff/queue') return await getQueue(q);
      if (method === 'GET' && path === '/v1/staff/audit') return await getAudit(q);
      if (method === 'POST' && path === '/v1/staff/reset') { await resetDemo(q); return json(200, { success: true, reset: true }); }
      m = path.match(/^\/v1\/staff\/submissions\/([^/]+)\/decision$/);
      if (method === 'POST' && m) return await decide(q, req, decodeURIComponent(m[1]));
      m = path.match(/^\/v1\/staff\/ledger\/([^/]+)$/);
      if (method === 'GET' && m) return await getLedger(q, decodeURIComponent(m[1]));
    }
    return json(404, { success: false, error: `No route for ${method} ${path}. See /openapi.json.` });
  } catch (err) {
    console.error('request failed', method, path, err);
    return json(500, { success: false, error: 'The server hit an error. Try again. If it repeats, tell the agency.' });
  }
}
