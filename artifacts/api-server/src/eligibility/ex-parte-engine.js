// Agency-first neurosymbolic eligibility and ex parte renewal engine.
// Checks agency-held profiles, administrative exclusions, and agency verification records
// strictly before approved partner records (42 CFR 435.916, 435.557(b), 435.948; 7 CFR 273.24(l)).
import { audit } from '../partner-reporting/audit-log.js';
import { isStorableText, programOf } from '../partner-reporting/rules.js';
import {
  AGENCY_ADMIN_EXCLUSIONS,
  AGENCY_ADMIN_EXCLUSION_CODES,
  RULE_PACKAGE_VERSION,
  findProgram,
  normalizeJurisdictionCode,
  redactAuditDetail,
} from './program-catalog.js';
import { evaluatePolicyDecision } from './policy-engine.js';
import { runZ3 } from './z3-engine.js';

export const ELIGIBILITY_SCHEMA = [
  `create table if not exists case_eligibility_profiles (
     case_id text primary key,
     jurisdiction_code text not null default 'US',
     pathway text not null default 'magi' check (pathway in ('magi','non_magi')),
     medicaid_category text not null default 'adult_expansion'
       check (medicaid_category in ('adult_expansion','pregnant','child','parent_caretaker','aged','blind','disabled','ssi_linked','mandatory_other')),
     household_size int not null default 1 check (household_size >= 1 and household_size <= 20),
     applicant_age int not null default 30 check (applicant_age >= 0 and applicant_age <= 130),
     monthly_earned_income numeric not null default 0 check (monthly_earned_income >= 0),
     monthly_unearned_income numeric not null default 0 check (monthly_unearned_income >= 0),
     countable_resources numeric not null default 0 check (countable_resources >= 0),
     dependent_care_expenses numeric not null default 0 check (dependent_care_expenses >= 0),
     medical_expenses numeric not null default 0 check (medical_expenses >= 0),
     shelter_costs numeric not null default 0 check (shelter_costs >= 0),
     has_minor_child boolean not null default false,
     is_pregnant boolean not null default false,
     has_disability boolean not null default false,
     medicare_enrolled boolean not null default false,
     ssi_recipient boolean not null default false,
     mandatory_group boolean not null default false,
     categorically_eligible boolean not null default false,
     ssn_verified boolean not null default true,
     investment_income_annual numeric not null default 0 check (investment_income_annual >= 0),
     qualifying_children int not null default 0 check (qualifying_children >= 0 and qualifying_children <= 20),
     is_philadelphia_resident boolean,
     guardian_consent_present boolean not null default false,
     is_owner_occupied boolean,
     is_philadelphia_business boolean,
     business_gross_receipts_annual numeric check (business_gross_receipts_annual >= 0),
     updated_at timestamptz not null default now(),
     updated_by text not null default 'system')`,
  `alter table case_eligibility_profiles add column if not exists is_philadelphia_resident boolean`,
  `alter table case_eligibility_profiles add column if not exists guardian_consent_present boolean not null default false`,
  `alter table case_eligibility_profiles add column if not exists is_owner_occupied boolean`,
  `alter table case_eligibility_profiles add column if not exists is_philadelphia_business boolean`,
  `alter table case_eligibility_profiles add column if not exists business_gross_receipts_annual numeric check (business_gross_receipts_annual >= 0)`,
  `create table if not exists agency_eligibility_facts (
     id serial primary key,
     case_id text not null,
     program_code text,
     fact_kind text not null check (fact_kind in ('admin_exclusion','income_verification','resource_verification','residency_verification','household_verification')),
     fact_code text not null,
     fact_value jsonb not null default '{}'::jsonb,
     source_name text not null,
     verification_status text not null default 'verified' check (verification_status in ('verified','unverified','conflicting','stale','missing')),
     reliable boolean not null default true,
     observed_on date not null default current_date,
     citation text not null,
     recorded_by text not null,
     recorded_at timestamptz not null default now())`,
  `create index if not exists agency_eligibility_facts_case on agency_eligibility_facts (case_id, recorded_at desc)`,
  `create table if not exists eligibility_determinations (
     id serial primary key,
     case_id text not null,
     program_code text not null,
     jurisdiction_code text not null,
     pathway text not null,
     outcome text not null,
     controlling_authority text not null,
     rule_package_version text not null,
     sources_checked jsonb not null,
     z3_proof jsonb,
     missing_information jsonb not null default '[]'::jsonb,
     summary text not null,
     determined_by text not null,
     determined_at timestamptz not null default now())`,
  `create index if not exists eligibility_determinations_case on eligibility_determinations (case_id, determined_at desc)`,
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PATHWAYS = new Set(['magi', 'non_magi']);
const MEDICAID_CATEGORIES = new Set([
  'adult_expansion',
  'pregnant',
  'child',
  'parent_caretaker',
  'aged',
  'blind',
  'disabled',
  'ssi_linked',
  'mandatory_other',
]);
const FACT_KINDS = new Set([
  'admin_exclusion',
  'income_verification',
  'resource_verification',
  'residency_verification',
  'household_verification',
]);
const VERIFICATION_STATUSES = new Set(['verified', 'unverified', 'conflicting', 'stale', 'missing']);

export function validateProfileInput(body) {
  const problems = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) return ['Send a JSON object.'];
  if (body.jurisdictionCode !== undefined && (typeof body.jurisdictionCode !== 'string' || !body.jurisdictionCode.trim() || body.jurisdictionCode.length > 32)) {
    problems.push('jurisdictionCode must be a short jurisdiction code such as US, US-MD, US-DC, or US-PA-PHL.');
  }
  if (body.pathway !== undefined && !PATHWAYS.has(body.pathway)) {
    problems.push('pathway must be "magi" or "non_magi".');
  }
  if (body.medicaidCategory !== undefined && !MEDICAID_CATEGORIES.has(body.medicaidCategory)) {
    problems.push(`medicaidCategory must be one of: ${[...MEDICAID_CATEGORIES].join(', ')}.`);
  }
  const intRange = (key, min, max) => {
    if (body[key] === undefined) return;
    if (typeof body[key] !== 'number' || !Number.isInteger(body[key]) || body[key] < min || body[key] > max) {
      problems.push(`${key} must be a whole number from ${min} to ${max}.`);
    }
  };
  const moneyField = (key) => {
    if (body[key] === undefined) return;
    if (typeof body[key] !== 'number' || !Number.isFinite(body[key]) || body[key] < 0 || body[key] > 1e8) {
      problems.push(`${key} must be a non-negative dollar amount.`);
    }
  };
  intRange('householdSize', 1, 20);
  intRange('applicantAge', 0, 130);
  intRange('qualifyingChildren', 0, 20);
  moneyField('monthlyEarnedIncome');
  moneyField('monthlyUnearnedIncome');
  moneyField('countableResources');
  moneyField('dependentCareExpenses');
  moneyField('medicalExpenses');
  moneyField('shelterCosts');
  moneyField('investmentIncomeAnnual');
  if (body.businessGrossReceiptsAnnual !== undefined && body.businessGrossReceiptsAnnual !== null) {
    if (
      typeof body.businessGrossReceiptsAnnual !== 'number'
      || !Number.isFinite(body.businessGrossReceiptsAnnual)
      || body.businessGrossReceiptsAnnual < 0
      || body.businessGrossReceiptsAnnual > 1e10
    ) {
      problems.push('businessGrossReceiptsAnnual must be a non-negative dollar amount or null.');
    }
  }
  for (const flag of [
    'hasMinorChild',
    'isPregnant',
    'hasDisability',
    'medicareEnrolled',
    'ssiRecipient',
    'mandatoryGroup',
    'categoricallyEligible',
    'ssnVerified',
    'guardianConsentPresent',
  ]) {
    if (body[flag] !== undefined && typeof body[flag] !== 'boolean') {
      problems.push(`${flag} must be true or false.`);
    }
  }
  for (const nullableFlag of ['isPhiladelphiaResident', 'isOwnerOccupied', 'isPhiladelphiaBusiness']) {
    if (body[nullableFlag] !== undefined && body[nullableFlag] !== null && typeof body[nullableFlag] !== 'boolean') {
      problems.push(`${nullableFlag} must be true, false, or null.`);
    }
  }
  return problems;
}

export function formatProfileRow(row) {
  if (!row) return null;
  return {
    caseId: row.case_id,
    jurisdictionCode: row.jurisdiction_code,
    pathway: row.pathway,
    medicaidCategory: row.medicaid_category,
    householdSize: Number(row.household_size),
    applicantAge: Number(row.applicant_age),
    monthlyEarnedIncome: Number(row.monthly_earned_income),
    monthlyUnearnedIncome: Number(row.monthly_unearned_income),
    countableResources: Number(row.countable_resources),
    dependentCareExpenses: Number(row.dependent_care_expenses),
    medicalExpenses: Number(row.medical_expenses),
    shelterCosts: Number(row.shelter_costs),
    hasMinorChild: Boolean(row.has_minor_child),
    isPregnant: Boolean(row.is_pregnant),
    hasDisability: Boolean(row.has_disability),
    medicareEnrolled: Boolean(row.medicare_enrolled),
    ssiRecipient: Boolean(row.ssi_recipient),
    mandatoryGroup: Boolean(row.mandatory_group),
    categoricallyEligible: Boolean(row.categorically_eligible),
    ssnVerified: Boolean(row.ssn_verified),
    investmentIncomeAnnual: Number(row.investment_income_annual),
    qualifyingChildren: Number(row.qualifying_children),
    isPhiladelphiaResident: row.is_philadelphia_resident === null || row.is_philadelphia_resident === undefined ? null : Boolean(row.is_philadelphia_resident),
    guardianConsentPresent: Boolean(row.guardian_consent_present),
    isOwnerOccupied: row.is_owner_occupied === null || row.is_owner_occupied === undefined ? null : Boolean(row.is_owner_occupied),
    isPhiladelphiaBusiness: row.is_philadelphia_business === null || row.is_philadelphia_business === undefined ? null : Boolean(row.is_philadelphia_business),
    businessGrossReceiptsAnnual:
      row.business_gross_receipts_annual === null || row.business_gross_receipts_annual === undefined
        ? null
        : Number(row.business_gross_receipts_annual),
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  };
}

export async function getEligibilityProfile(q, caseId) {
  const rows = await q('select * from case_eligibility_profiles where case_id = $1', [caseId]);
  return formatProfileRow(rows[0]);
}

export async function upsertEligibilityProfile(q, caseId, body, actor) {
  const existing = (await getEligibilityProfile(q, caseId)) || {};
  const merged = {
    jurisdictionCode: normalizeJurisdictionCode(body.jurisdictionCode ?? existing.jurisdictionCode ?? 'US'),
    pathway: body.pathway ?? existing.pathway ?? 'magi',
    medicaidCategory: body.medicaidCategory ?? existing.medicaidCategory ?? 'adult_expansion',
    householdSize: body.householdSize ?? existing.householdSize ?? 1,
    applicantAge: body.applicantAge ?? existing.applicantAge ?? 30,
    monthlyEarnedIncome: body.monthlyEarnedIncome ?? existing.monthlyEarnedIncome ?? 0,
    monthlyUnearnedIncome: body.monthlyUnearnedIncome ?? existing.monthlyUnearnedIncome ?? 0,
    countableResources: body.countableResources ?? existing.countableResources ?? 0,
    dependentCareExpenses: body.dependentCareExpenses ?? existing.dependentCareExpenses ?? 0,
    medicalExpenses: body.medicalExpenses ?? existing.medicalExpenses ?? 0,
    shelterCosts: body.shelterCosts ?? existing.shelterCosts ?? 0,
    hasMinorChild: body.hasMinorChild ?? existing.hasMinorChild ?? false,
    isPregnant: body.isPregnant ?? existing.isPregnant ?? false,
    hasDisability: body.hasDisability ?? existing.hasDisability ?? false,
    medicareEnrolled: body.medicareEnrolled ?? existing.medicareEnrolled ?? false,
    ssiRecipient: body.ssiRecipient ?? existing.ssiRecipient ?? false,
    mandatoryGroup: body.mandatoryGroup ?? existing.mandatoryGroup ?? false,
    categoricallyEligible: body.categoricallyEligible ?? existing.categoricallyEligible ?? false,
    ssnVerified: body.ssnVerified ?? existing.ssnVerified ?? true,
    investmentIncomeAnnual: body.investmentIncomeAnnual ?? existing.investmentIncomeAnnual ?? 0,
    qualifyingChildren: body.qualifyingChildren ?? existing.qualifyingChildren ?? 0,
    isPhiladelphiaResident: body.isPhiladelphiaResident !== undefined ? body.isPhiladelphiaResident : (existing.isPhiladelphiaResident ?? null),
    guardianConsentPresent: body.guardianConsentPresent ?? existing.guardianConsentPresent ?? false,
    isOwnerOccupied: body.isOwnerOccupied !== undefined ? body.isOwnerOccupied : (existing.isOwnerOccupied ?? null),
    isPhiladelphiaBusiness: body.isPhiladelphiaBusiness !== undefined ? body.isPhiladelphiaBusiness : (existing.isPhiladelphiaBusiness ?? null),
    businessGrossReceiptsAnnual:
      body.businessGrossReceiptsAnnual !== undefined
        ? body.businessGrossReceiptsAnnual
        : (existing.businessGrossReceiptsAnnual ?? null),
  };

  const rows = await q(
    `insert into case_eligibility_profiles (
       case_id, jurisdiction_code, pathway, medicaid_category, household_size, applicant_age,
       monthly_earned_income, monthly_unearned_income, countable_resources, dependent_care_expenses,
       medical_expenses, shelter_costs, has_minor_child, is_pregnant, has_disability,
       medicare_enrolled, ssi_recipient, mandatory_group, categorically_eligible, ssn_verified,
       investment_income_annual, qualifying_children, is_philadelphia_resident, guardian_consent_present,
       is_owner_occupied, is_philadelphia_business, business_gross_receipts_annual, updated_at, updated_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,now(),$28)
     on conflict (case_id) do update set
       jurisdiction_code = excluded.jurisdiction_code,
       pathway = excluded.pathway,
       medicaid_category = excluded.medicaid_category,
       household_size = excluded.household_size,
       applicant_age = excluded.applicant_age,
       monthly_earned_income = excluded.monthly_earned_income,
       monthly_unearned_income = excluded.monthly_unearned_income,
       countable_resources = excluded.countable_resources,
       dependent_care_expenses = excluded.dependent_care_expenses,
       medical_expenses = excluded.medical_expenses,
       shelter_costs = excluded.shelter_costs,
       has_minor_child = excluded.has_minor_child,
       is_pregnant = excluded.is_pregnant,
       has_disability = excluded.has_disability,
       medicare_enrolled = excluded.medicare_enrolled,
       ssi_recipient = excluded.ssi_recipient,
       mandatory_group = excluded.mandatory_group,
       categorically_eligible = excluded.categorically_eligible,
       ssn_verified = excluded.ssn_verified,
       investment_income_annual = excluded.investment_income_annual,
       qualifying_children = excluded.qualifying_children,
       is_philadelphia_resident = excluded.is_philadelphia_resident,
       guardian_consent_present = excluded.guardian_consent_present,
       is_owner_occupied = excluded.is_owner_occupied,
       is_philadelphia_business = excluded.is_philadelphia_business,
       business_gross_receipts_annual = excluded.business_gross_receipts_annual,
       updated_at = now(),
       updated_by = excluded.updated_by
     returning *`,
    [
      caseId,
      merged.jurisdictionCode,
      merged.pathway,
      merged.medicaidCategory,
      merged.householdSize,
      merged.applicantAge,
      merged.monthlyEarnedIncome,
      merged.monthlyUnearnedIncome,
      merged.countableResources,
      merged.dependentCareExpenses,
      merged.medicalExpenses,
      merged.shelterCosts,
      merged.hasMinorChild,
      merged.isPregnant,
      merged.hasDisability,
      merged.medicareEnrolled,
      merged.ssiRecipient,
      merged.mandatoryGroup,
      merged.categoricallyEligible,
      merged.ssnVerified,
      merged.investmentIncomeAnnual,
      merged.qualifyingChildren,
      merged.isPhiladelphiaResident,
      merged.guardianConsentPresent,
      merged.isOwnerOccupied,
      merged.isPhiladelphiaBusiness,
      merged.businessGrossReceiptsAnnual,
      actor,
    ],
  );
  await audit(q, actor, 'ELIGIBILITY_PROFILE_UPDATED', redactAuditDetail({
    caseId,
    jurisdictionCode: merged.jurisdictionCode,
    pathway: merged.pathway,
    medicaidCategory: merged.medicaidCategory,
    fieldsUpdated: Object.keys(body),
  }));
  return formatProfileRow(rows[0]);
}

export function validateAgencyFactInput(body) {
  const problems = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) return ['Send a JSON object.'];
  if (!FACT_KINDS.has(body.factKind)) {
    problems.push(`factKind must be one of: ${[...FACT_KINDS].join(', ')}.`);
  }
  if (typeof body.factCode !== 'string' || !isStorableText(body.factCode) || !body.factCode.trim() || body.factCode.length > 100) {
    problems.push('factCode is required (1 to 100 characters).');
  }
  if (body.factKind === 'admin_exclusion' && !AGENCY_ADMIN_EXCLUSION_CODES.has(body.factCode)) {
    problems.push(`admin_exclusion factCode must be one of: ${[...AGENCY_ADMIN_EXCLUSION_CODES].join(', ')}.`);
  }
  if (body.programCode !== undefined && body.programCode !== null && !findProgram(body.programCode)) {
    problems.push('programCode must match a recognized program code or be omitted for agency-wide facts.');
  }
  if (typeof body.sourceName !== 'string' || !isStorableText(body.sourceName) || !body.sourceName.trim() || body.sourceName.length > 200) {
    problems.push('sourceName must describe the authoritative agency data source (1 to 200 characters).');
  }
  if (body.verificationStatus !== undefined && !VERIFICATION_STATUSES.has(body.verificationStatus)) {
    problems.push(`verificationStatus must be one of: ${[...VERIFICATION_STATUSES].join(', ')}.`);
  }
  if (body.reliable !== undefined && typeof body.reliable !== 'boolean') {
    problems.push('reliable must be true or false.');
  }
  if (body.observedOn !== undefined && (typeof body.observedOn !== 'string' || !DATE_RE.test(body.observedOn))) {
    problems.push('observedOn must be a date like 2026-12-09.');
  }
  return problems;
}

export async function addAgencyEligibilityFact(q, caseId, body, actor) {
  const prog = body.programCode ? findProgram(body.programCode) : null;
  const exclusionMeta = AGENCY_ADMIN_EXCLUSIONS.find((e) => e.code === body.factCode);
  const citation = (typeof body.citation === 'string' && body.citation.trim())
    || exclusionMeta?.citation
    || '42 CFR 435.948; 435.916';
  const rows = await q(
    `insert into agency_eligibility_facts (
       case_id, program_code, fact_kind, fact_code, fact_value, source_name,
       verification_status, reliable, observed_on, citation, recorded_by)
     values ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11)
     returning *`,
    [
      caseId,
      prog ? prog.key : null,
      body.factKind,
      body.factCode.trim(),
      JSON.stringify(body.factValue ?? {}),
      body.sourceName.trim(),
      body.verificationStatus ?? 'verified',
      body.reliable ?? true,
      body.observedOn ?? new Date().toISOString().slice(0, 10),
      citation,
      actor,
    ],
  );
  const row = rows[0];
  await audit(q, actor, 'AGENCY_ELIGIBILITY_FACT_RECORDED', redactAuditDetail({
    id: 'F-' + row.id,
    caseId,
    programCode: prog ? prog.code : null,
    factKind: row.fact_kind,
    factCode: row.fact_code,
    verificationStatus: row.verification_status,
  }));
  return formatFactRow(row);
}

export function formatFactRow(r) {
  return {
    id: 'F-' + r.id,
    caseId: r.case_id,
    programCode: r.program_code,
    factKind: r.fact_kind,
    factCode: r.fact_code,
    factValue: r.fact_value,
    sourceName: r.source_name,
    verificationStatus: r.verification_status,
    reliable: Boolean(r.reliable),
    observedOn: r.observed_on instanceof Date ? r.observed_on.toISOString().slice(0, 10) : r.observed_on,
    citation: r.citation,
    recordedBy: r.recorded_by,
    recordedAt: r.recorded_at,
  };
}

export async function listAgencyEligibilityFacts(q, caseId, allowedProgramKeys) {
  const rows = await q('select * from agency_eligibility_facts where case_id = $1 order by recorded_at desc, id desc', [caseId]);
  return rows
    .filter((r) => r.program_code === null || !allowedProgramKeys || allowedProgramKeys.includes(r.program_code))
    .map(formatFactRow);
}

// Compute active agency-held administrative exclusions from both the profile and recorded agency facts.
function collectAdminExclusions(profile, agencyFacts) {
  const found = [];
  const add = (code, source) => {
    const meta = AGENCY_ADMIN_EXCLUSIONS.find((e) => e.code === code);
    if (meta && !found.some((x) => x.code === code)) {
      found.push({ code: meta.code, label: meta.label, citation: meta.citation, source });
    }
  };
  if (profile) {
    if (profile.applicantAge < 19) add('age_under_19', 'Agency eligibility profile');
    if (profile.applicantAge >= 65) add('age_65_or_older', 'Agency eligibility profile');
    if (profile.medicareEnrolled) add('medicare_enrolled', 'Agency eligibility profile');
    if (profile.ssiRecipient) add('ssi_recipient', 'Agency eligibility profile');
    if (profile.mandatoryGroup) add('mandatory_eligibility_group', 'Agency eligibility profile');
    if (profile.pathway === 'non_magi' || ['aged', 'blind', 'disabled'].includes(profile.medicaidCategory)) {
      add('non_magi_abd', 'Agency eligibility profile');
    }
  }
  for (const f of agencyFacts) {
    if (f.factKind === 'admin_exclusion' && f.verificationStatus === 'verified' && f.reliable) {
      add(f.factCode, `${f.sourceName} (${f.id})`);
    }
  }
  return found;
}

export function buildHouseholdPolicyFacts(profile, {
  effectiveMonthlyEarned = profile.monthlyEarnedIncome,
  totalMonthlyIncome = Math.round(effectiveMonthlyEarned + profile.monthlyUnearnedIncome),
  adminExclusions = [],
  agencyFactsVerified = true,
  conflictingOrStale = false,
  jurisdictionMatches = true,
  relevantAgencyFacts = [],
} = {}) {
  const phlResidency = resolveVerifiedBooleanFact(
    profile.isPhiladelphiaResident,
    relevantAgencyFacts,
    (f) => f.factKind === 'residency_verification' || f.factCode === 'philadelphia_residency',
    'isPhiladelphiaResident',
  );
  const ownerOcc = resolveVerifiedBooleanFact(
    profile.isOwnerOccupied,
    relevantAgencyFacts,
    (f) => f.factCode === 'owner_occupied' || f.factCode === 'homestead_occupancy',
    'isOwnerOccupied',
  );
  const phlBiz = resolveVerifiedBooleanFact(
    profile.isPhiladelphiaBusiness,
    relevantAgencyFacts,
    (f) => f.factCode === 'philadelphia_business' || f.factCode === 'birt_business',
    'isPhiladelphiaBusiness',
  );
  const receipts = resolveVerifiedNumericFact(
    profile.businessGrossReceiptsAnnual,
    relevantAgencyFacts,
    (f) => f.factCode === 'birt_gross_receipts' || f.factCode === 'annual_gross_receipts',
    'annualGrossReceiptsDollars',
  );

  const facts = {
    pathway: profile.pathway,
    medicaid_category: profile.medicaidCategory,
    household_size: Math.round(profile.householdSize),
    applicant_age: Math.round(profile.applicantAge),
    monthly_earned_income: Math.round(effectiveMonthlyEarned),
    monthly_unearned_income: Math.round(profile.monthlyUnearnedIncome),
    monthly_total_income: Math.round(totalMonthlyIncome),
    countable_resources: Math.round(profile.countableResources),
    dependent_care_expenses: Math.round(profile.dependentCareExpenses),
    medical_expenses: Math.round(profile.medicalExpenses),
    shelter_costs: Math.round(profile.shelterCosts),
    investment_income_annual: Math.round(profile.investmentIncomeAnnual),
    qualifying_children: Math.round(profile.qualifyingChildren),
    has_minor_child: Boolean(profile.hasMinorChild),
    is_pregnant: Boolean(profile.isPregnant),
    has_disability: Boolean(profile.hasDisability),
    medicare_enrolled: Boolean(profile.medicareEnrolled),
    ssi_recipient: Boolean(profile.ssiRecipient || adminExclusions.some((e) => e.code === 'ssi_recipient')),
    mandatory_group: Boolean(profile.mandatoryGroup),
    categorically_eligible: Boolean(profile.categoricallyEligible),
    ssn_verified: Boolean(profile.ssnVerified),
    admin_excluded: adminExclusions.length > 0,
    agency_facts_verified: Boolean(agencyFactsVerified),
    conflicting_or_stale: Boolean(conflictingOrStale),
    jurisdiction_matches: Boolean(jurisdictionMatches),
    guardian_consent_present: Boolean(profile.guardianConsentPresent),
  };
  if (phlResidency.verified) facts.is_philadelphia_resident = phlResidency.value;
  if (ownerOcc.verified) facts.is_owner_occupied = ownerOcc.value;
  if (phlBiz.verified) facts.is_philadelphia_business = phlBiz.value;
  if (receipts.verified) facts.business_gross_receipts_annual = receipts.value;
  return facts;
}

export async function evaluatePublishedBenefitProgram(q, { prog, jurisdictionCode, effectiveDate, facts, solver = runZ3 }) {
  if (!q) {
    return {
      status: 'unresolved',
      outcome: 'manual_review_required',
      pathway: 'rule_package_paused',
      controllingAuthority: prog.authority,
      rulePackageVersion: RULE_PACKAGE_VERSION,
      z3Proof: null,
      missingInformation: [{ item: 'verified_rule_package', reason: 'paused_unverified', detail: 'No verified, approved, published rule package is available.' }],
      summary: `${prog.fullName} is paused for manual review because no verified, approved, published rule package is available.`,
    };
  }
  let decision = await evaluatePolicyDecision(q, {
    family: 'benefit_eligibility',
    programCode: prog.code,
    jurisdictionCode,
    effectiveOn: effectiveDate,
    facts,
    projectDeclaredFacts: true,
  }, solver);
  if (
    decision.status !== 'resolved'
    && decision.reasonCode === 'RULE_PACKAGE_UNAVAILABLE'
    && (!prog.jurisdictionScope || prog.jurisdictionScope === 'US')
    && jurisdictionCode !== 'US'
  ) {
    decision = await evaluatePolicyDecision(q, {
      family: 'benefit_eligibility',
      programCode: prog.code,
      jurisdictionCode: 'US',
      effectiveOn: effectiveDate,
      facts,
      projectDeclaredFacts: true,
    }, solver);
  }

  if (decision.status !== 'resolved') {
    const isMissingFacts = decision.reasonCode === 'REQUIRED_FACTS_MISSING_OR_INVALID';
    return {
      status: 'unresolved',
      outcome: isMissingFacts ? 'additional_info_needed' : 'manual_review_required',
      pathway: isMissingFacts ? 'missing_facts' : 'rule_package_paused',
      controllingAuthority: prog.authority,
      rulePackageVersion: RULE_PACKAGE_VERSION,
      z3Proof: null,
      missingInformation: isMissingFacts
        ? (decision.missingFacts || []).map((detail) => ({ item: 'required_fact', reason: 'missing', detail }))
        : [{ item: 'verified_rule_package', reason: decision.reasonCode.toLowerCase(), detail: decision.reason }],
      summary: isMissingFacts
        ? `Additional verified facts are needed before determining ${prog.fullName}.`
        : `${prog.fullName} is paused for manual review: ${decision.reason}`,
    };
  }

  const outputs = decision.outputs || {};
  const outcome = typeof outputs.outcome === 'string'
    ? outputs.outcome
    : outputs.eligible === true
      ? 'eligible'
      : 'ineligible';
  const estimatedMonthlyAllotment = Number.isInteger(outputs.estimated_monthly_allotment)
    ? outputs.estimated_monthly_allotment
    : Number.isInteger(outputs.benefit_dollars)
      ? outputs.benefit_dollars
      : null;

  return {
    status: 'resolved',
    outcome,
    pathway: typeof outputs.pathway === 'string' ? outputs.pathway : (facts.pathway || 'published_z3'),
    controllingAuthority: decision.package.sources.map((s) => s.citation).join('; ') || prog.authority,
    rulePackageVersion: `${decision.package.packageKey}@${decision.package.version}`,
    z3Proof: {
      solverVersion: decision.solver.version,
      status: decision.solver.status,
      uniqueness: decision.solver.uniqueness,
      proofVerified: true,
      proofDigest: decision.solver.proofDigest,
      packageId: decision.package.id,
      contentDigest: decision.package.contentDigest,
      model: outputs,
      smtlibPreview: null,
    },
    missingInformation: [],
    summary: `${prog.fullName} ${outcome} (Z3-proved under ${decision.package.packageKey}@${decision.package.version} for ${decision.package.jurisdictionCode} effective ${decision.package.effectiveFrom}).`,
    ...(estimatedMonthlyAllotment !== null ? { estimatedMonthlyAllotment } : {}),
  };
}

function resolveVerifiedBooleanFact(profileValue, relevantAgencyFacts, matcher, valueKey) {
  for (const f of relevantAgencyFacts) {
    if (f.verificationStatus === 'verified' && f.reliable && matcher(f)) {
      if (f.factValue && typeof f.factValue[valueKey] === 'boolean') {
        return { verified: true, value: f.factValue[valueKey] };
      }
      return { verified: true, value: true };
    }
  }
  if (typeof profileValue === 'boolean') {
    return { verified: true, value: profileValue };
  }
  return { verified: false, value: false };
}

function resolveVerifiedNumericFact(profileValue, relevantAgencyFacts, matcher, valueKey) {
  for (const f of relevantAgencyFacts) {
    if (f.verificationStatus === 'verified' && f.reliable && matcher(f)) {
      const raw = f.factValue?.[valueKey];
      if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
        return { verified: true, value: Math.round(raw) };
      }
    }
  }
  if (typeof profileValue === 'number' && Number.isFinite(profileValue) && profileValue >= 0) {
    return { verified: true, value: Math.round(profileValue) };
  }
  return { verified: false, value: 0 };
}


export async function runExParteDetermination(q, { caseId, programCode, pathwayOverride, jurisdictionOverride, effectiveOn, actor, solver = runZ3 }) {
  const prog = findProgram(programCode);
  if (!prog) {
    return { errorStatus: 422, error: `Unknown programCode "${programCode}".` };
  }

  // 1. Load agency-held data FIRST (42 CFR 435.916, 435.557(b), 435.948; 7 CFR 273.24(l)).
  const profile = await getEligibilityProfile(q, caseId);
  const agencyFacts = await listAgencyEligibilityFacts(q, caseId, null);
  const relevantAgencyFacts = agencyFacts.filter((f) => f.programCode === null || f.programCode === prog.key);
  const agencyMonthlyRows = await q(
    'select * from agency_records where case_id = $1 and (program is null or program = $2) order by month desc, id desc',
    [caseId, prog.key],
  );

  // 2. Load approved partner records SECOND (never pending/returned partner records).
  const partnerRows = await q(
    `select s.id, s.kind, s.body, s.status, s.hours, p.name as partner_name
     from submissions s join partners p on p.id = s.partner_id
     where s.case_id = $1 and s.status = 'approved' order by s.id desc`,
    [caseId],
  );
  const approvedPartnerForProgram = partnerRows.filter((r) => programOf(r.body) === prog.key);

  const jurisdictionCode = normalizeJurisdictionCode(jurisdictionOverride || profile?.jurisdictionCode || 'US');
  const effectiveDate = effectiveOn && DATE_RE.test(effectiveOn) ? effectiveOn : new Date().toISOString().slice(0, 10);

  const sourcesChecked = [
    {
      order: 1,
      source: 'Agency eligibility profile and administrative exclusions',
      found: (profile ? 1 : 0) + relevantAgencyFacts.length,
      ids: relevantAgencyFacts.map((f) => f.id),
      citation: '42 CFR 435.916(b); 435.553; 435.948',
    },
    {
      order: 2,
      source: 'Agency monthly wage, hours, and exemption records',
      found: agencyMonthlyRows.length,
      ids: agencyMonthlyRows.map((r) => 'A-' + r.id),
      citation: '42 CFR 435.557(b); 7 CFR 273.24(l)',
    },
    {
      order: 3,
      source: 'Approved community partner records',
      found: approvedPartnerForProgram.length,
      ids: approvedPartnerForProgram.map((r) => 'S-' + r.id),
      citation: '42 CFR 435.557(a)(1); 7 CFR 273.2(f)(1)(xiv)',
    },
  ];

  // Check for conflicting or stale agency facts before any determination.
  const missingInformation = [];
  let conflictingOrStale = false;
  for (const f of relevantAgencyFacts) {
    if (f.verificationStatus === 'conflicting') {
      conflictingOrStale = true;
      missingInformation.push({ item: f.factCode, reason: 'conflicting', detail: `${f.sourceName} has conflicting data requiring staff resolution.` });
    } else if (f.verificationStatus === 'stale' || (f.observedOn && f.observedOn > effectiveDate)) {
      conflictingOrStale = true;
      missingInformation.push({ item: f.factCode, reason: 'stale', detail: `${f.sourceName} is stale or post-dated for ${effectiveDate}.` });
    } else if (f.verificationStatus === 'missing' || f.verificationStatus === 'unverified' || !f.reliable) {
      missingInformation.push({ item: f.factCode, reason: 'unverified', detail: `${f.sourceName} is not yet reliably verified.` });
    }
  }

  // Jurisdiction scope guard for jurisdiction-specific programs (e.g., CA_CALEITC, PHL_*, PA_PACE).
  // Programs with Z3-modeled jurisdiction scope (PHL_CITY_ID, PHL_HOMESTEAD, PHL_BIRT_EXEMPT)
  // evaluate jurisdiction scope directly inside Z3 so even out-of-jurisdiction denials carry a Z3 proof.
  const z3HandlesJurisdiction =
    prog.ruleEngine === 'z3_phl_city_id'
    || prog.ruleEngine === 'z3_phl_homestead'
    || prog.ruleEngine === 'z3_phl_birt_exempt';
  const jurisdictionMatches =
    !prog.jurisdictionScope
    || jurisdictionCode === prog.jurisdictionScope
    || jurisdictionCode.startsWith(prog.jurisdictionScope + '-');

  if (!jurisdictionMatches && !z3HandlesJurisdiction) {
    const det = await persistDetermination(q, {
      caseId,
      programCode: prog.code,
      jurisdictionCode,
      pathway: 'jurisdiction_scope',
      outcome: 'ineligible',
      controllingAuthority: prog.authority,
      rulePackageVersion: RULE_PACKAGE_VERSION,
      sourcesChecked,
      z3Proof: null,
      missingInformation: [],
      summary: `${prog.fullName} applies only to jurisdiction ${prog.jurisdictionScope}; case jurisdiction is ${jurisdictionCode}.`,
      actor,
    });
    return { determination: det };
  }

  // Programs without formal Z3 rules explicitly route to manual review rather than guessing.
  if (prog.ruleEngine === 'manual_review_required') {
    const det = await persistDetermination(q, {
      caseId,
      programCode: prog.code,
      jurisdictionCode,
      pathway: 'manual_review',
      outcome: 'manual_review_required',
      controllingAuthority: prog.authority,
      rulePackageVersion: RULE_PACKAGE_VERSION,
      sourcesChecked,
      z3Proof: null,
      missingInformation: [{ item: 'formal_rule_package', reason: 'unconfigured', detail: `No formal Z3 rule package is published for ${prog.code}; routed to staff review.` }],
      summary: `${prog.fullName} requires staff verification under ${prog.authority}; no automated Z3 rule package is applied.`,
      actor,
    });
    return { determination: det };
  }

  if (!profile) {
    const det = await persistDetermination(q, {
      caseId,
      programCode: prog.code,
      jurisdictionCode,
      pathway: pathwayOverride || 'magi',
      outcome: 'additional_info_needed',
      controllingAuthority: prog.authority,
      rulePackageVersion: RULE_PACKAGE_VERSION,
      sourcesChecked,
      z3Proof: null,
      missingInformation: [{ item: 'case_eligibility_profile', reason: 'missing', detail: 'Record the agency eligibility profile before running an ex parte determination.' }],
      summary: `Agency eligibility profile is missing for case ${caseId}; cannot complete ex parte determination without agency-held facts.`,
      actor,
    });
    return { determination: det };
  }

  const adminExclusions = collectAdminExclusions(profile, relevantAgencyFacts);
  const agencyMonthlyIncome = agencyMonthlyRows
    .filter((r) => r.kind === 'income' && r.monthly_income !== null)
    .reduce((maxVal, r) => Math.max(maxVal, Number(r.monthly_income)), 0);
  const effectiveMonthlyEarned = Math.max(profile.monthlyEarnedIncome, agencyMonthlyIncome);
  const totalMonthlyIncome = Math.round(effectiveMonthlyEarned + profile.monthlyUnearnedIncome);

  const facts = buildHouseholdPolicyFacts(
    { ...profile, pathway: pathwayOverride || profile.pathway },
    {
      effectiveMonthlyEarned,
      totalMonthlyIncome,
      adminExclusions,
      agencyFactsVerified: missingInformation.length === 0,
      conflictingOrStale,
      jurisdictionMatches,
      relevantAgencyFacts,
    },
  );

  const evaluated = await evaluatePublishedBenefitProgram(q, {
    prog,
    jurisdictionCode,
    effectiveDate,
    facts,
    solver,
  });

  const combinedMissing = [...missingInformation, ...(evaluated.missingInformation || [])];
  const determination = await persistDetermination(q, {
    caseId,
    programCode: prog.code,
    jurisdictionCode,
    pathway: evaluated.pathway,
    outcome: evaluated.outcome,
    controllingAuthority: evaluated.controllingAuthority,
    rulePackageVersion: evaluated.rulePackageVersion,
    sourcesChecked,
    z3Proof: evaluated.z3Proof,
    missingInformation: combinedMissing,
    summary: evaluated.summary,
    actor,
  });

  return { determination, adminExclusions };
}

async function persistDetermination(q, rec) {
  const rows = await q(
    `insert into eligibility_determinations (
       case_id, program_code, jurisdiction_code, pathway, outcome,
       controlling_authority, rule_package_version, sources_checked, z3_proof,
       missing_information, summary, determined_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12)
     returning *`,
    [
      rec.caseId,
      rec.programCode,
      rec.jurisdictionCode,
      rec.pathway,
      rec.outcome,
      rec.controllingAuthority,
      rec.rulePackageVersion,
      JSON.stringify(rec.sourcesChecked),
      rec.z3Proof ? JSON.stringify(rec.z3Proof) : null,
      JSON.stringify(rec.missingInformation),
      rec.summary,
      rec.actor,
    ],
  );
  const row = rows[0];
  await audit(q, rec.actor, 'EX_PARTE_DETERMINATION_RUN', redactAuditDetail({
    id: 'D-' + row.id,
    caseId: rec.caseId,
    programCode: rec.programCode,
    jurisdictionCode: rec.jurisdictionCode,
    pathway: rec.pathway,
    outcome: rec.outcome,
    rulePackageVersion: rec.rulePackageVersion,
    z3Verified: Boolean(rec.z3Proof?.proofVerified),
  }));
  return formatDeterminationRow(row);
}

export function formatDeterminationRow(r) {
  return {
    id: 'D-' + r.id,
    caseId: r.case_id,
    programCode: r.program_code,
    jurisdictionCode: r.jurisdiction_code,
    pathway: r.pathway,
    outcome: r.outcome,
    controllingAuthority: r.controlling_authority,
    rulePackageVersion: r.rule_package_version,
    sourcesChecked: r.sources_checked,
    z3Proof: r.z3_proof,
    missingInformation: r.missing_information,
    summary: r.summary,
    determinedBy: r.determined_by,
    determinedAt: r.determined_at,
  };
}

export async function listCaseDeterminations(q, caseId, allowedProgramKeys) {
  const rows = await q(
    'select * from eligibility_determinations where case_id = $1 order by determined_at desc, id desc limit 50',
    [caseId],
  );
  return rows
    .filter((r) => !allowedProgramKeys || allowedProgramKeys.includes(r.program_code.toLowerCase()))
    .map(formatDeterminationRow);
}
