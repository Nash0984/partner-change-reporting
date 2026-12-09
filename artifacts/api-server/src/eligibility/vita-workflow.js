// VITA tax preparation, calculation, IRS Link & Learn certification gate,
// quality-review separation of duties, consent/signature, and e-file queue.
// Ported from jawn_vita_efile_diy into this app's single Neon PostgreSQL database
// with IRS Publication 1075 FTI redaction and 7-year retention tagging (IRS Pub 4600).
import crypto from 'node:crypto';
import { audit } from '../partner-reporting/audit-log.js';
import { isStorableText } from '../partner-reporting/rules.js';
import { normalizeJurisdictionCode, redactAuditDetail } from './program-catalog.js';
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

// 2025/2026 federal tax parameters (whole dollars) aligned with jawn_vita_efile_diy.
const FEDERAL_STD_DEDUCTION = {
  2025: { single: 15000, married_joint: 30000, married_separate: 15000, head_of_household: 22500 },
  2026: { single: 15750, married_joint: 31500, married_separate: 15750, head_of_household: 23625 },
};

const FEDERAL_BRACKETS_SINGLE_2026 = [
  { limit: 11925, rate: 0.10 },
  { limit: 48475, rate: 0.12 },
  { limit: 103350, rate: 0.22 },
  { limit: 197300, rate: 0.24 },
  { limit: Infinity, rate: 0.32 },
];

const EITC_PARAMS_2026 = [
  { maxCredit: 649, phaseInRate: 0.0765, phaseOutStartSingle: 10620, phaseOutEndSingle: 19104, phaseOutRate: 0.0765 },
  { maxCredit: 4328, phaseInRate: 0.34, phaseOutStartSingle: 23350, phaseOutEndSingle: 50434, phaseOutRate: 0.1598 },
  { maxCredit: 7152, phaseInRate: 0.40, phaseOutStartSingle: 23350, phaseOutEndSingle: 57310, phaseOutRate: 0.2106 },
  { maxCredit: 8046, phaseInRate: 0.45, phaseOutStartSingle: 23350, phaseOutEndSingle: 61555, phaseOutRate: 0.2106 },
];

const MD_COUNTY_RATES = {
  baltimore_city: 0.032,
  montgomery: 0.032,
  prince_georges: 0.032,
  anne_arundel: 0.0281,
  howard: 0.032,
  baltimore_county: 0.032,
  frederick: 0.0296,
  default: 0.03,
};

function progressiveTax(taxableDollars, filingStatus) {
  const mult = filingStatus === 'married_joint' ? 2 : 1;
  let tax = 0;
  let prev = 0;
  for (const b of FEDERAL_BRACKETS_SINGLE_2026) {
    const cap = b.limit === Infinity ? Infinity : b.limit * mult;
    if (taxableDollars <= prev) break;
    tax += Math.round((Math.min(taxableDollars, cap) - prev) * b.rate);
    prev = cap;
  }
  return tax;
}

export function calculateFederalAndStateTax(input) {
  const taxYear = Number(input.taxYear) || 2026;
  const filingStatus = VITA_FILING_STATUSES.includes(input.filingStatus) ? input.filingStatus : 'single';
  const wages = Math.max(0, Math.round(Number(input.wages) || 0));
  const selfEmploymentGross = Math.max(0, Math.round(Number(input.selfEmploymentIncome) || 0));
  const businessExpenses = Math.max(0, Math.round(Number(input.businessExpenses) || 0));
  const investmentIncome = Math.max(0, Math.round(Number(input.investmentIncome) || 0));
  const withholding = Math.max(0, Math.round(Number(input.federalWithholding) || 0));
  const qualifyingChildren = Math.max(0, Math.min(20, Math.trunc(Number(input.qualifyingChildren) || 0)));
  const educationExpenses = Math.max(0, Math.round(Number(input.qualifiedEducationExpenses) || 0));

  const netProfit = Math.max(0, selfEmploymentGross - businessExpenses);
  const seEarnings = Math.round(netProfit * 0.9235);
  const seTax = Math.round(seEarnings * 0.153);
  const deductibleSeTax = Math.round(seTax * 0.5);

  const earnedIncome = wages + netProfit;
  const totalIncome = wages + netProfit + investmentIncome;
  const agi = Math.max(0, totalIncome - deductibleSeTax);
  const stdTable = FEDERAL_STD_DEDUCTION[taxYear] || FEDERAL_STD_DEDUCTION[2026];
  const standardDeduction = stdTable[filingStatus];
  const taxableIncome = Math.max(0, agi - standardDeduction);
  const incomeTaxBeforeCredits = progressiveTax(taxableIncome, filingStatus) + seTax;

  // EITC (26 USC 32)
  let eitc = 0;
  if (filingStatus !== 'married_separate' && investmentIncome <= 11950 && earnedIncome > 0) {
    const p = EITC_PARAMS_2026[Math.min(3, qualifyingChildren)];
    const jointBump = filingStatus === 'married_joint' ? 7120 : 0;
    const start = p.phaseOutStartSingle + jointBump;
    const end = p.phaseOutEndSingle + jointBump;
    const basis = Math.max(earnedIncome, agi);
    if (basis <= end) {
      const phaseIn = Math.min(Math.round(earnedIncome * p.phaseInRate), p.maxCredit);
      const reduction = basis > start ? Math.round((basis - start) * p.phaseOutRate) : 0;
      eitc = Math.max(0, phaseIn - reduction);
    }
  }

  // CTC / ACTC (26 USC 24)
  const ctcPhaseStart = filingStatus === 'married_joint' ? 400000 : 200000;
  const ctcReduction = Math.ceil(Math.max(0, agi - ctcPhaseStart) / 1000) * 50;
  const rawCtc = Math.max(0, qualifyingChildren * 2000 - ctcReduction);
  const nonRefundableCtc = Math.min(rawCtc, incomeTaxBeforeCredits);
  const refundableActc = Math.min(rawCtc - nonRefundableCtc, qualifyingChildren * 1700);
  const ctcTotal = nonRefundableCtc + refundableActc;

  // Education Credit (AOC — 26 USC 25A)
  let aoc = 0;
  let aocRefundable = 0;
  if (educationExpenses > 0 && agi < (filingStatus === 'married_joint' ? 180000 : 90000)) {
    const rawAoc = educationExpenses <= 2000
      ? educationExpenses
      : Math.min(2500, 2000 + Math.round((educationExpenses - 2000) * 0.25));
    aoc = rawAoc;
    aocRefundable = Math.min(1000, Math.round(aoc * 0.4));
  }

  const taxAfterNonRefundable = Math.max(0, incomeTaxBeforeCredits - nonRefundableCtc - (aoc - aocRefundable));
  const totalRefundableCredits = eitc + refundableActc + aocRefundable;
  const netFederalTax = taxAfterNonRefundable - totalRefundableCredits;
  const federalRefund = Math.max(0, withholding - netFederalTax);

  // Maryland state calculation when jurisdiction is US-MD
  let stateTax = null;
  if (normalizeJurisdictionCode(input.jurisdictionCode) === 'US-MD') {
    const mdStd = filingStatus === 'married_joint' ? 5150 : 2550;
    const mdTaxable = Math.max(0, agi - mdStd);
    const mdState = Math.round(mdTaxable * 0.0475);
    const countyKey = (input.marylandCounty || 'default').toLowerCase().replace(/[^a-z_]/g, '');
    const countyRate = MD_COUNTY_RATES[countyKey] ?? MD_COUNTY_RATES.default;
    const mdCounty = Math.round(mdTaxable * countyRate);
    const mdEitc = Math.round(eitc * 0.45);
    stateTax = {
      jurisdictionCode: 'US-MD',
      taxableIncome: mdTaxable,
      stateTax: mdState,
      countyTax: mdCounty,
      countyRate,
      marylandEitc: mdEitc,
      netStateTax: mdState + mdCounty - mdEitc,
      citation: 'Md. Code, Tax-Gen. 10-105; 10-704 (Form 502)',
    };
  }

  return {
    taxYear,
    filingStatus,
    totalIncome,
    adjustedGrossIncome: agi,
    standardDeduction,
    taxableIncome,
    selfEmploymentTax: seTax,
    incomeTaxBeforeCredits,
    credits: {
      eitc,
      childTaxCredit: ctcTotal,
      refundableActc,
      americanOpportunityCredit: aoc,
      aocRefundable,
      totalCredits: eitc + ctcTotal + aoc,
    },
    federalWithholding: withholding,
    netFederalTax,
    federalRefund,
    stateTax,
    citations: [
      '26 U.S.C. 1 (Federal Tax Brackets)',
      '26 U.S.C. 63 (Standard Deduction)',
      '26 U.S.C. 32 (Earned Income Tax Credit)',
      '26 U.S.C. 24 (Child Tax Credit)',
      ...(aoc > 0 ? ['26 U.S.C. 25A (American Opportunity Tax Credit)'] : []),
      ...(stateTax ? [stateTax.citation] : []),
    ],
  };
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
  const taxYear = Number(body.taxYear) || 2026;
  if (!Number.isInteger(taxYear) || taxYear < 2024 || taxYear > 2030) {
    return { errorStatus: 422, error: 'taxYear must be between 2024 and 2030.' };
  }
  if (!VITA_FILING_STATUSES.includes(body.filingStatus)) {
    return { errorStatus: 422, error: `filingStatus must be one of: ${VITA_FILING_STATUSES.join(', ')}.` };
  }
  const jurisdictionCode = normalizeJurisdictionCode(body.jurisdictionCode || 'US-MD');
  const returnData = body.returnData && typeof body.returnData === 'object' && !Array.isArray(body.returnData)
    ? body.returnData
    : {};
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

  const d = row.return_data || {};
  const calc = calculateFederalAndStateTax({
    taxYear: row.tax_year,
    filingStatus: row.filing_status,
    jurisdictionCode: row.jurisdiction_code,
    wages: d.wages,
    selfEmploymentIncome: d.selfEmploymentIncome,
    businessExpenses: d.businessExpenses,
    investmentIncome: d.investmentIncome,
    federalWithholding: d.federalWithholding,
    qualifyingChildren: d.qualifyingChildren,
    qualifiedEducationExpenses: d.qualifiedEducationExpenses,
    marylandCounty: d.marylandCounty,
  });

  // Verify EITC statutory bounds through the live Z3 solver.
  const kids = Math.min(3, Math.max(0, Math.trunc(Number(d.qualifyingChildren) || 0)));
  const eitcLimits = [19104, 50434, 57310, 61555];
  const jointBump = row.filing_status === 'married_joint' ? 7120 : 0;
  const z3Eitc = await solver({
    kind: 'tax_credit',
    facts: {
      annualAgiDollars: calc.adjustedGrossIncome,
      annualEarnedDollars: Math.max(0, Math.round(Number(d.wages) || 0) + Math.max(0, Math.round(Number(d.selfEmploymentIncome) || 0) - Math.round(Number(d.businessExpenses) || 0))),
      annualInvestmentDollars: Math.round(Number(d.investmentIncome) || 0),
      qualifyingChildren: kids,
      ssnVerified: d.ssnVerified !== false,
    },
    rules: {
      incomePhaseOutLimitDollars: eitcLimits[kids] + jointBump,
      investmentIncomeLimitDollars: 11950,
      requiresQualifyingChild: false,
      requiresEarnedIncome: true,
    },
  });

  const z3Verification = {
    credit: 'EITC',
    citation: '26 U.S.C. 32',
    solverVersion: z3Eitc?.solver || null,
    status: z3Eitc?.status || 'failed',
    uniqueness: z3Eitc?.uniqueness || null,
    proofVerified: z3Eitc?.status === 'sat' && z3Eitc?.uniqueness === 'unsat',
    eligibleByZ3: z3Eitc?.model?.outcome_code === 0,
  };

  // Recalculation voids prior quality review & signature (IRS Pub 5101).
  const updated = (await q(
    `update vita_returns
     set calculation = $2::jsonb, z3_credit_verification = $3::jsonb, status = 'calculated',
         reviewed_by = null, reviewed_at = null, review_notes = null,
         consent_recorded_at = null, taxpayer_signature_hash = null, updated_at = now()
     where id = $1 returning *`,
    [id, JSON.stringify(calc), JSON.stringify(z3Verification)],
  ))[0];

  await audit(q, 'staff:' + staff.username, 'VITA_RETURN_CALCULATED', {
    id: 'TR-' + id,
    caseId: row.case_id,
    taxYear: row.tax_year,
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
