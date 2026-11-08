// Program rules for partner-reported changes. Pure functions, no database.
// Risk weights match the community partner certification service in the
// author's own platform. Exemption bases follow section 6(o)(3) of the Food
// and Nutrition Act (7 U.S.C. 2015(o)(3)) as amended by P.L. 119-21 sec. 10102(a).

// Six E&T components from 7 CFR 273.7(e)(2), plus community service, which counts toward the
// time limit as unpaid work the agency verifies (7 CFR 273.24(a)(2)(iii)), not as an E&T component.
export const ACTIVITY_COMPONENTS = [
  { code: 'JSS', label: 'Supervised job search or job search training', citation: '7 CFR 273.7(e)(2)(i)-(ii)' },
  { code: 'EDU', label: 'Education', citation: '7 CFR 273.7(e)(2)(vi)' },
  { code: 'WEX', label: 'Work experience', citation: '7 CFR 273.7(e)(2)(iv)' },
  { code: 'OJT', label: 'On-the-job training', citation: '7 CFR 273.7(e)(2)(iv)(A)(2)' },
  { code: 'VTR', label: 'Vocational or job skills training', citation: '7 CFR 273.7(e)(2)(vi)(A)' },
  { code: 'WKF', label: 'Workfare', citation: '7 CFR 273.7(e)(2)(iii)' },
  { code: 'CSR', label: 'Community service (unpaid work)', citation: '7 CFR 273.24(a)(2)(iii)' },
];

// Job search counts toward the 80-hour time-limit requirement only as a subsidiary activity
// making up less than half of it (7 CFR 273.24(a)(3)(iii)).
export function jobSearchNote(code, hours) {
  if (code !== 'JSS' || hours < 40) return null;
  return `Job search counts toward the 80-hour time-limit requirement only when it is under half the hours. ${hours} hours of job search alone will not meet it (7 CFR 273.24(a)(3)(iii)).`;
}

export const EXEMPTION_BASES = [
  { id: 'unfit', label: 'Physically or mentally unfit for work', claimable: true, needsStatement: true,
    citation: '7 U.S.C. 2015(o)(3); 7 CFR 273.24(c)(2)' },
  { id: 'pregnant', label: 'Pregnant', claimable: true, needsStatement: false,
    citation: '7 U.S.C. 2015(o)(3); 7 CFR 273.24(c)(6)' },
  { id: 'child_under_14', label: 'Parent or household member responsible for a child under 14', claimable: true, needsStatement: false,
    citation: '7 U.S.C. 2015(o)(3) as amended by P.L. 119-21 sec. 10102(a)' },
  { id: 'work_rule_exempt', label: 'Exempt from the general work rules under section 6(d)(2)', claimable: true, needsStatement: false,
    citation: '7 U.S.C. 2015(o)(3); 7 CFR 273.7(b)' },
  { id: 'indian', label: 'Indian, Urban Indian or California Indian', claimable: true, needsStatement: false,
    citation: '7 U.S.C. 2015(o)(3) as amended by P.L. 119-21 sec. 10102(a)' },
  { id: 'homeless', label: 'Homeless', claimable: false,
    citation: 'Removed by P.L. 119-21 sec. 10102(a). 7 CFR 273.24(c)(7) still lists it; the statute controls.' },
  { id: 'veteran', label: 'Veteran', claimable: false,
    citation: 'Removed by P.L. 119-21 sec. 10102(a). 7 CFR 273.24(c)(8) still lists it; the statute controls.' },
  { id: 'former_foster_youth', label: 'Former foster youth age 24 or under', claimable: false,
    citation: 'Removed by P.L. 119-21 sec. 10102(a). 7 CFR 273.24(c) still lists it; the statute controls.' },
];

export const RATE_LIMIT_PER_MINUTE = 100;
export const MONTHLY_HOURS_NEEDED = 80;

// Same weights as the platform's calculateFraudScore.
export function scoreSignals({ recentHour, hours, tracked, orgsOnCase30d }) {
  let score = 0;
  const reasons = [];
  if (recentHour > 20) { score += 30; reasons.push('more than 20 reports from this organization in the last hour (+30)'); }
  else if (recentHour > 10) { score += 15; reasons.push('more than 10 reports from this organization in the last hour (+15)'); }
  if (hours > 160) { score += 25; reasons.push('more than 160 hours (+25)'); }
  else if (hours > 80) { score += 10; reasons.push('more than 80 hours (+10)'); }
  if (!tracked) { score += 20; reasons.push('case is not in work requirement tracking (+20)'); }
  if (orgsOnCase30d > 3) { score += 15; reasons.push('more than 3 organizations reported on this case in 30 days (+15)'); }
  return { score: Math.min(score, 100), reasons };
}

export function reviewBand(score) {
  if (score < 30) return 'Standard';
  if (score < 60) return 'Priority review';
  return 'Supervisor hold';
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
// Real calendar dates only: 2026-02-30 fails because it does not round-trip.
export function isDate(s) {
  if (typeof s !== 'string' || !DATE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
// Text Postgres can store: no NUL characters, no lone surrogates.
export function isStorableText(s) {
  return typeof s === 'string' && !s.includes('\u0000') && s.isWellFormed();
}
function text(s) { return isStorableText(s) && s.trim().length > 0 && s.length <= 200; }
// Hours: a JSON number, or a plain decimal string such as "40" or "12.5".
export function parseHours(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  if (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v)) return Number(v);
  return NaN;
}

export function validateActivity(b) {
  const problems = [];
  if (!b || typeof b !== 'object') return ['Send a JSON object.'];
  if (!text(b.clientCaseId)) problems.push('clientCaseId is required.');
  if (!text(b.activityTypeCode)) problems.push('activityTypeCode is required.');
  const hours = parseHours(b.hoursCertified);
  if (!(hours > 0 && hours <= 744)) problems.push('hoursCertified must be a number above 0 and at most 744, such as 40.');
  if (!isDate(b.activityStartDate)) problems.push('activityStartDate must be a date like 2026-11-01.');
  if (!isDate(b.activityEndDate)) problems.push('activityEndDate must be a date like 2026-11-30.');
  if (isDate(b.activityStartDate) && isDate(b.activityEndDate) && b.activityEndDate < b.activityStartDate)
    problems.push('activityEndDate must be on or after activityStartDate.');
  if (!text(b.certifyingOfficialName)) problems.push('certifyingOfficialName is required.');
  if (!text(b.certifyingOfficialTitle)) problems.push('certifyingOfficialTitle is required.');
  if (b.supportingEvidence !== undefined && b.supportingEvidence !== null && !(isStorableText(b.supportingEvidence) && b.supportingEvidence.length <= 2000))
    problems.push('supportingEvidence must be text of 2,000 characters or fewer.');
  return problems;
}

export function validateExemption(b) {
  const problems = [];
  if (!b || typeof b !== 'object') return ['Send a JSON object.'];
  if (!text(b.clientCaseId)) problems.push('clientCaseId is required.');
  if (!text(b.exemptionBasis)) problems.push('exemptionBasis is required.');
  if (b.providerStatementAttached !== undefined && typeof b.providerStatementAttached !== 'boolean')
    problems.push('providerStatementAttached must be true or false.');
  if (!isDate(b.appliesFrom)) problems.push('appliesFrom must be a date like 2026-11-01.');
  if (b.appliesThrough !== undefined && b.appliesThrough !== null && b.appliesThrough !== '') {
    if (!isDate(b.appliesThrough)) problems.push('appliesThrough must be a date like 2026-11-30.');
    else if (isDate(b.appliesFrom) && b.appliesThrough < b.appliesFrom) problems.push('appliesThrough must be on or after appliesFrom.');
  }
  if (!text(b.certifyingOfficialName)) problems.push('certifyingOfficialName is required.');
  if (!text(b.certifyingOfficialTitle)) problems.push('certifyingOfficialTitle is required.');
  return problems;
}

// Case ledger. Dollar effect uses one illustrative marginal rule:
// $1 of earned income lowers the benefit by $0.24 (30% of net income after the 20% earned income deduction).
export function expectedChange(row) {
  return row.change_kind === 'income' ? Math.round(-0.24 * row.income_delta) : 0;
}
export function ledgerResult(row) {
  const expected = expectedChange(row);
  if (row.change_kind === 'none') return row.recorded_change !== 0 ? 'unexplained' : 'balanced';
  if (!row.documented) return 'undocumented';
  if (row.recorded_change === expected) return 'balanced';
  return row.recorded_change === 0 ? 'not applied' : 'mismatch';
}
export function dollarsToReview(rows) {
  let total = 0;
  for (const r of rows) {
    const s = ledgerResult(r);
    if (s === 'unexplained' || s === 'mismatch' || s === 'not applied') total += Math.abs(r.recorded_change - expectedChange(r));
  }
  return total;
}
