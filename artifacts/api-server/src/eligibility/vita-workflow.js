// VITA tax preparation, calculation, IRS Link & Learn certification gate,
// quality-review separation of duties, consent/signature, and e-file queue.
// Ported from jawn_vita_efile_diy into this app's single Neon PostgreSQL database
// with IRS Publication 1075 FTI redaction and 7-year retention tagging (IRS Pub 4600).
import crypto from 'node:crypto';
import { audit } from '../partner-reporting/audit-log.js';
import { isStorableText } from '../partner-reporting/rules.js';
import { JURISDICTION_PACKAGES, normalizeJurisdictionCode, redactAuditDetail } from './program-catalog.js';
import { evaluatePolicyDecision } from './policy-engine.js';
import { runZ3 } from './z3-engine.js';

export const VITA_CERT_TIERS = ['basic', 'advanced', 'military', 'international', 'hsa', 'puerto_rico', 'foreign_student'];
const TIER_LEVEL = {
  basic: 1,
  advanced: 2,
  military: 3,
  international: 3,
  hsa: 4,
  puerto_rico: 4,
  foreign_student: 4,
};

export const VITA_FILING_STATUSES = ['single', 'married_joint', 'married_separate', 'head_of_household'];
const RETURN_DATA_FIELDS = new Set([
  'wages',
  'selfEmploymentIncome',
  'businessExpenses',
  'investmentIncome',
  'federalWithholding',
  'qualifyingChildren',
  'qualifiedEducationExpenses',
  'marylandCounty',
  'ssnVerified',
]);
const TAX_AMOUNT_FACTS = [
  ['wages', 'wages_cents'],
  ['selfEmploymentIncome', 'self_employment_income_cents'],
  ['businessExpenses', 'business_expenses_cents'],
  ['investmentIncome', 'investment_income_cents'],
  ['federalWithholding', 'federal_withholding_cents'],
  ['qualifiedEducationExpenses', 'qualified_education_expenses_cents'],
];

function buildTaxFacts(row) {
  const data = row.return_data || {};
  const errors = [];
  const facts = {
    tax_year: Number(row.tax_year),
    filing_status: row.filing_status,
  };
  for (const key of Object.keys(data)) {
    if (!RETURN_DATA_FIELDS.has(key)) errors.push(`returnData.${key} is not a supported tax input.`);
  }
  for (const [sourceName, factName] of TAX_AMOUNT_FACTS) {
    if (!Object.hasOwn(data, sourceName)) continue;
    const value = data[sourceName];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100_000_000
      || !Number.isSafeInteger(Math.round(value * 100)) || Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) {
      errors.push(`returnData.${sourceName} must be a non-negative amount with at most two decimal places.`);
      continue;
    }
    facts[factName] = Math.round(value * 100);
  }
  if (Object.hasOwn(data, 'qualifyingChildren')) {
    const value = data.qualifyingChildren;
    if (!Number.isInteger(value) || value < 0 || value > 20) errors.push('returnData.qualifyingChildren must be a whole number from 0 to 20.');
    else facts.qualifying_children = value;
  }
  if (Object.hasOwn(data, 'marylandCounty') && data.marylandCounty !== null && data.marylandCounty !== undefined) {
    if (typeof data.marylandCounty !== 'string' || !isStorableText(data.marylandCounty) || data.marylandCounty.length > 80) {
      errors.push('returnData.marylandCounty must be a county name of 80 characters or fewer.');
    } else if (data.marylandCounty.trim()) {
      facts.maryland_county = data.marylandCounty.trim().toLowerCase();
    }
  }
  if (Object.hasOwn(data, 'ssnVerified')) {
    if (typeof data.ssnVerified !== 'boolean') errors.push('returnData.ssnVerified must be true or false.');
    else facts.ssn_verified = data.ssnVerified;
  }
  return { facts, errors };
}

export const VITA_SCHEMA = [
  `create table if not exists vita_certifications (
     id serial primary key,
     username text not null,
     certification_tier text not null check (certification_tier in ('basic','advanced','military','international','hsa','puerto_rico','foreign_student')),
     jurisdiction_code text not null default 'US',
     expires_on date not null,
     verified_by text not null,
     created_at timestamptz not null default now())`,
  `create index if not exists vita_certifications_user on vita_certifications (username, expires_on desc)`,
  `create table if not exists vita_returns (
     id serial primary key,
     case_id text not null,
     jurisdiction_code text not null default 'US-MD',
     tax_year int not null check (tax_year between 2024 and 2030),
     filing_status text not null check (filing_status in ('single','married_joint','married_separate','head_of_household')),
     return_data jsonb not null default '{}'::jsonb,
     calculation jsonb,
     z3_credit_verification jsonb,
     status text not null default 'draft'
       check (status in ('draft','calculated','quality_reviewed','queued_efile','transmitted','rejected')),
     prepared_by text not null,
     reviewed_by text,
     reviewed_at timestamptz,
     review_notes text,
     consent_recorded_at timestamptz,
     taxpayer_signature_hash text,
     retention_tag text not null default 'tax_7yr',
     legal_hold boolean not null default false,
     created_at timestamptz not null default now(),
     updated_at timestamptz not null default now())`,
  `create index if not exists vita_returns_case on vita_returns (case_id, tax_year desc)`,
];

export function calculateFederalAndStateTax(input) {
  void input;
  throw new Error('Tax calculations require a verified, published rule package and one unique Z3 result.');
}

export async function checkActiveVitaCert(q, username, minTier) {
  const rows = await q(
    `select certification_tier, expires_on from vita_certifications
     where username = $1 and expires_on >= current_date
     order by expires_on desc`,
    [username],
  );
  if (!rows.length) {
    return {
      allowed: false,
      reason: `IRS Link & Learn certification required (minimum: ${minTier}, IRS Pub 1084 section 4.1).`,
    };
  }
  const requiredLevel = TIER_LEVEL[minTier] || 1;
  let best = rows[0];
  for (const r of rows) {
    if ((TIER_LEVEL[r.certification_tier] || 0) > (TIER_LEVEL[best.certification_tier] || 0)) best = r;
  }
  if ((TIER_LEVEL[best.certification_tier] || 0) < requiredLevel) {
    return {
      allowed: false,
      certTier: best.certification_tier,
      reason: `Operation requires ${minTier} IRS Link & Learn certification; current tier is ${best.certification_tier} (IRS Pub 5101).`,
    };
  }
  return {
    allowed: true,
    certTier: best.certification_tier,
    expiresOn: best.expires_on instanceof Date ? best.expires_on.toISOString().slice(0, 10) : best.expires_on,
  };
}

export async function recordVitaCertification(q, body, actor) {
  if (!body || typeof body.username !== 'string' || !body.username.trim()) {
    return { errorStatus: 422, error: 'username is required.' };
  }
  if (!VITA_CERT_TIERS.includes(body.certificationTier)) {
    return { errorStatus: 422, error: `certificationTier must be one of: ${VITA_CERT_TIERS.join(', ')}.` };
  }
  if (typeof body.expiresOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.expiresOn)) {
    return { errorStatus: 422, error: 'expiresOn must be a date like 2027-04-15.' };
  }
  const username = body.username.trim().toLowerCase();
  const jurisdictionCode = normalizeJurisdictionCode(body.jurisdictionCode || 'US');
  const rows = await q(
    `insert into vita_certifications (username, certification_tier, jurisdiction_code, expires_on, verified_by)
     values ($1,$2,$3,$4,$5) returning *`,
    [username, body.certificationTier, jurisdictionCode, body.expiresOn, actor],
  );
  await audit(q, actor, 'VITA_CERTIFICATION_RECORDED', {
    username,
    certificationTier: body.certificationTier,
    jurisdictionCode,
    expiresOn: body.expiresOn,
  });
  return { certification: formatCert(rows[0]) };
}

function formatCert(r) {
  return {
    id: 'VC-' + r.id,
    username: r.username,
    certificationTier: r.certification_tier,
    jurisdictionCode: r.jurisdiction_code,
    expiresOn: r.expires_on instanceof Date ? r.expires_on.toISOString().slice(0, 10) : r.expires_on,
    verifiedBy: r.verified_by,
    createdAt: r.created_at,
  };
}

export async function listVitaCertifications(q) {
  const rows = await q('select * from vita_certifications order by created_at desc, id desc limit 100');
  return rows.map(formatCert);
}

function formatReturn(r) {
  return {
    id: 'TR-' + r.id,
    caseId: r.case_id,
    jurisdictionCode: r.jurisdiction_code,
    taxYear: Number(r.tax_year),
    filingStatus: r.filing_status,
    returnData: r.return_data,
    calculation: r.calculation,
    z3CreditVerification: r.z3_credit_verification,
    rulePackageId: r.rule_package_id ? 'RP-' + r.rule_package_id : null,
    decisionEvidence: r.decision_evidence || null,
    status: r.status,
    preparedBy: r.prepared_by,
    reviewedBy: r.reviewed_by,
    reviewedAt: r.reviewed_at,
    reviewNotes: r.review_notes,
    consentRecordedAt: r.consent_recorded_at,
    taxpayerSignatureHash: r.taxpayer_signature_hash,
    retentionTag: r.retention_tag,
    legalHold: Boolean(r.legal_hold),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function createVitaReturn(q, body, staff) {
  const cert = await checkActiveVitaCert(q, staff.username, 'basic');
  if (!cert.allowed) {
    await audit(q, 'staff:' + staff.username, 'VITA_CERT_REFUSED', { action: 'create_return', reason: cert.reason });
    return { errorStatus: 403, code: 'IRS_CERT_REQUIRED', error: cert.reason };
  }
  if (!body || typeof body.caseId !== 'string' || !isStorableText(body.caseId) || !body.caseId.trim()) {
    return { errorStatus: 422, error: 'caseId is required.' };
  }
  if (body.taxYear === undefined || body.taxYear === null || body.taxYear === '') {
    return { errorStatus: 422, error: 'taxYear is required.' };
  }
  const taxYear = Number(body.taxYear);
  if (!Number.isInteger(taxYear) || taxYear < 2024 || taxYear > 2030) {
    return { errorStatus: 422, error: 'taxYear must be between 2024 and 2030.' };
  }
  if (!VITA_FILING_STATUSES.includes(body.filingStatus)) {
    return { errorStatus: 422, error: `filingStatus must be one of: ${VITA_FILING_STATUSES.join(', ')}.` };
  }
  if (typeof body.jurisdictionCode !== 'string' || !body.jurisdictionCode.trim()) {
    return { errorStatus: 422, error: 'jurisdictionCode is required.' };
  }
  const jurisdictionCode = normalizeJurisdictionCode(body.jurisdictionCode);
  if (!JURISDICTION_PACKAGES[jurisdictionCode]) {
    return { errorStatus: 422, error: 'jurisdictionCode must identify a supported jurisdiction. No federal fallback is applied.' };
  }
  const returnData = body.returnData && typeof body.returnData === 'object' && !Array.isArray(body.returnData)
    ? body.returnData
    : {};
  const inputCheck = buildTaxFacts({ tax_year: taxYear, filing_status: body.filingStatus, return_data: returnData });
  if (inputCheck.errors.length) {
    return { errorStatus: 422, error: 'Fix the tax inputs before saving.', details: inputCheck.errors };
  }
  const rows = await q(
    `insert into vita_returns (case_id, jurisdiction_code, tax_year, filing_status, return_data, prepared_by, retention_tag)
     values ($1,$2,$3,$4,$5::jsonb,$6,'tax_7yr') returning *`,
    [body.caseId.trim(), jurisdictionCode, taxYear, body.filingStatus, JSON.stringify(returnData), staff.username],
  );
  const row = rows[0];
  await audit(q, 'staff:' + staff.username, 'VITA_RETURN_CREATED', redactAuditDetail({
    id: 'TR-' + row.id,
    caseId: row.case_id,
    taxYear: row.tax_year,
    jurisdictionCode: row.jurisdiction_code,
    retentionTag: 'tax_7yr',
    fieldsProvided: Object.keys(returnData),
  }));
  return { taxReturn: formatReturn(row) };
}

export async function listVitaReturns(q, caseId) {
  const rows = caseId
    ? await q('select * from vita_returns where case_id = $1 order by id desc limit 50', [caseId])
    : await q('select * from vita_returns order by id desc limit 50');
  return rows.map(formatReturn);
}

function parseReturnId(raw) {
  const m = /^(?:TR-)?(\d{1,9})$/.exec(String(raw || ''));
  return m ? Number(m[1]) : null;
}

export async function calculateVitaReturn(q, idRaw, staff, solver = runZ3) {
  const id = parseReturnId(idRaw);
  if (!id) return { errorStatus: 422, error: 'Invalid return id.' };
  const cert = await checkActiveVitaCert(q, staff.username, 'basic');
  if (!cert.allowed) return { errorStatus: 403, code: 'IRS_CERT_REQUIRED', error: cert.reason };

  const found = await q('select * from vita_returns where id = $1', [id]);
  if (!found.length) return { errorStatus: 404, error: 'Tax return not found.' };
  const row = found[0];
  if (['queued_efile', 'transmitted'].includes(row.status)) {
    return { errorStatus: 409, code: 'RETURN_LOCKED_FOR_EFILE', error: 'Return is locked for e-file.' };
  }

  const inputCheck = buildTaxFacts(row);
  if (inputCheck.errors.length) {
    return { errorStatus: 422, error: 'Fix the tax inputs before calculating.', details: inputCheck.errors };
  }

  const effectiveOn = `${row.tax_year}-12-31`;
  const decision = await evaluatePolicyDecision(q, {
    family: 'tax_calculation',
    programCode: 'VITA',
    jurisdictionCode: row.jurisdiction_code,
    effectiveOn,
    facts: inputCheck.facts,
    projectDeclaredFacts: true,
  }, solver);

  if (decision.status !== 'resolved') {
    await audit(q, 'staff:' + staff.username, 'VITA_RETURN_CALCULATION_UNRESOLVED', {
      id: 'TR-' + id,
      caseId: row.case_id,
      taxYear: row.tax_year,
      jurisdictionCode: row.jurisdiction_code,
      reasonCode: decision.reasonCode,
    });
    return {
      errorStatus: 409,
      code: decision.reasonCode,
      error: decision.reason,
      decisionEvidence: decision,
    };
  }

  const rulePackageNumericId = Number(String(decision.package.id).replace(/^RP-/, ''));
  const calc = {
    taxYear: Number(row.tax_year),
    filingStatus: row.filing_status,
    jurisdictionCode: row.jurisdiction_code,
    effectiveOn,
    rulePackage: {
      id: decision.package.id,
      packageKey: decision.package.packageKey,
      version: decision.package.version,
      jurisdictionCode: decision.package.jurisdictionCode,
      contentDigest: decision.package.contentDigest,
      effectiveFrom: decision.package.effectiveFrom,
      effectiveTo: decision.package.effectiveTo,
    },
    outputs: decision.outputs,
    citations: decision.package.sources.map((source) => source.citation),
  };
  const z3Verification = {
    packageId: decision.package.id,
    packageVersion: `${decision.package.packageKey}@${decision.package.version}`,
    contentDigest: decision.package.contentDigest,
    solverVersion: decision.solver.version,
    status: decision.solver.status,
    uniqueness: decision.solver.uniqueness,
    proofVerified: decision.solver.proofVerified,
    proofDigest: decision.solver.proofDigest,
    eligibleByZ3: Boolean(decision.outputs.eitc_eligible ?? (Number(decision.outputs.eitc_cents ?? 0) > 0)),
  };

  // Recalculation voids prior quality review & signature (IRS Pub 5101).
  const updated = (await q(
    `update vita_returns
     set calculation = $2::jsonb, z3_credit_verification = $3::jsonb,
         rule_package_id = $4, decision_evidence = $5::jsonb, status = 'calculated',
         reviewed_by = null, reviewed_at = null, review_notes = null,
         consent_recorded_at = null, taxpayer_signature_hash = null, updated_at = now()
     where id = $1 returning *`,
    [id, JSON.stringify(calc), JSON.stringify(z3Verification), rulePackageNumericId, JSON.stringify(decision)],
  ))[0];

  await audit(q, 'staff:' + staff.username, 'VITA_RETURN_CALCULATED', {
    id: 'TR-' + id,
    caseId: row.case_id,
    taxYear: row.tax_year,
    rulePackageId: decision.package.id,
    contentDigest: decision.package.contentDigest,
    z3Verified: z3Verification.proofVerified,
  });
  return { taxReturn: formatReturn(updated) };
}

export async function qualityReviewVitaReturn(q, idRaw, body, staff) {
  const id = parseReturnId(idRaw);
  if (!id) return { errorStatus: 422, error: 'Invalid return id.' };

  // IRS Pub 5101 section 3: Quality Reviewer must hold Advanced cert or higher.
  const cert = await checkActiveVitaCert(q, staff.username, 'advanced');
  if (!cert.allowed) {
    await audit(q, 'staff:' + staff.username, 'VITA_QR_CERT_REFUSED', { id: 'TR-' + id, reason: cert.reason });
    return { errorStatus: 403, code: 'IRS_CERT_REQUIRED', error: cert.reason };
  }

  const found = await q('select * from vita_returns where id = $1', [id]);
  if (!found.length) return { errorStatus: 404, error: 'Tax return not found.' };
  const row = found[0];
  if (row.status !== 'calculated') {
    return { errorStatus: 409, error: 'Calculate the return before quality review.' };
  }
  if (!row.rule_package_id || row.decision_evidence?.solver?.proofVerified !== true) {
    return {
      errorStatus: 409,
      code: 'VERIFIED_RULE_PROOF_REQUIRED',
      error: 'Return must have a verified published rule package and Z3 proof before quality review.',
    };
  }

  // Separation of duties (IRS Pub 5101): preparer cannot quality-review their own return.
  if (row.prepared_by === staff.username) {
    await audit(q, 'staff:' + staff.username, 'VITA_SOD_VIOLATION_DENIED', {
      id: 'TR-' + id,
      caseId: row.case_id,
      reason: 'quality_reviewer_equals_preparer',
    });
    return {
      errorStatus: 422,
      code: 'SEPARATION_OF_DUTIES_VIOLATION',
      error: 'The preparer of record cannot perform the independent quality review (IRS Pub 5101).',
    };
  }

  const notes = typeof body?.notes === 'string' && isStorableText(body.notes) ? body.notes.slice(0, 500) : null;
  const updated = (await q(
    `update vita_returns
     set status = 'quality_reviewed', reviewed_by = $2, reviewed_at = now(), review_notes = $3, updated_at = now()
     where id = $1 returning *`,
    [id, staff.username, notes],
  ))[0];
  await audit(q, 'staff:' + staff.username, 'VITA_QUALITY_REVIEW_APPROVED', {
    id: 'TR-' + id,
    caseId: row.case_id,
    preparedBy: row.prepared_by,
    reviewedBy: staff.username,
  });
  return { taxReturn: formatReturn(updated) };
}

export async function queueVitaReturnForEfile(q, idRaw, body, staff) {
  const id = parseReturnId(idRaw);
  if (!id) return { errorStatus: 422, error: 'Invalid return id.' };
  const found = await q('select * from vita_returns where id = $1', [id]);
  if (!found.length) return { errorStatus: 404, error: 'Tax return not found.' };
  const row = found[0];
  if (row.status !== 'quality_reviewed' || !row.reviewed_by) {
    return { errorStatus: 409, code: 'QUALITY_REVIEW_REQUIRED', error: 'Independent quality review is required before queueing for e-file (IRS Pub 5101).' };
  }
  if (!row.rule_package_id || row.decision_evidence?.solver?.proofVerified !== true) {
    return {
      errorStatus: 409,
      code: 'VERIFIED_RULE_PROOF_REQUIRED',
      error: 'Return must have a verified published rule package and Z3 proof before queueing for e-file.',
    };
  }
  if (body?.consentAccepted !== true || typeof body?.signerName !== 'string' || !body.signerName.trim()) {
    return { errorStatus: 422, code: 'CONSENT_AND_SIGNATURE_REQUIRED', error: 'Taxpayer IRS consent and e-signature name are required (Form 8879 / ESIGN Act).' };
  }
  const sigHash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ id: row.id, taxYear: row.tax_year, calculation: row.calculation, signerName: body.signerName.trim() }))
    .digest('hex');
  const updated = (await q(
    `update vita_returns
     set status = 'queued_efile', consent_recorded_at = now(), taxpayer_signature_hash = $2, updated_at = now()
     where id = $1 returning *`,
    [id, sigHash],
  ))[0];
  await audit(q, 'staff:' + staff.username, 'VITA_RETURN_QUEUED_EFILE', {
    id: 'TR-' + id,
    caseId: row.case_id,
    taxYear: row.tax_year,
    signatureHashPrefix: sigHash.slice(0, 16),
    retentionTag: row.retention_tag,
  });
  return { taxReturn: formatReturn(updated) };
}
