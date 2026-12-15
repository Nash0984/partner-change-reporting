// Agency-first neurosymbolic eligibility and ex parte renewal engine.
// Checks agency-held profiles, administrative exclusions, and agency verification records
// strictly before approved partner records (42 CFR 435.916, 435.557(b), 435.948; 7 CFR 273.24(l)).
import {audit} from '../partner-reporting/audit-log.js';
import {isStorableText, programOf} from '../partner-reporting/rules.js';
import {
  AGENCY_ADMIN_EXCLUSIONS,
  AGENCY_ADMIN_EXCLUSION_CODES,
  PHL_PROGRAM_RULES,
  PHL_LOCAL_RULES_2026,
  RULE_PACKAGE_VERSION,
  SNAP_RULES_2026,
  STATE_EITC_RULES_2025,
  findProgram,
  monthlyFplDollars,
  normalizeJurisdictionCode,
  redactAuditDetail,
  resolveJurisdictionPackage,
} from './program-catalog.js';
import {evaluatePolicyDecision} from './policy-engine.js';
import {runZ3} from './z3-engine.js';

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
  'alter table case_eligibility_profiles add column if not exists is_philadelphia_resident boolean',
  'alter table case_eligibility_profiles add column if not exists guardian_consent_present boolean not null default false',
  'alter table case_eligibility_profiles add column if not exists is_owner_occupied boolean',
  'alter table case_eligibility_profiles add column if not exists is_philadelphia_business boolean',
  'alter table case_eligibility_profiles add column if not exists business_gross_receipts_annual numeric check (business_gross_receipts_annual >= 0)',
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
  'create index if not exists agency_eligibility_facts_case on agency_eligibility_facts (case_id, recorded_at desc)',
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
  'create index if not exists eligibility_determinations_case on eligibility_determinations (case_id, determined_at desc)',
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
const VERIFICATION_STATUSES = new Set([
  'verified',
  'unverified',
  'conflicting',
  'stale',
  'missing',
]);

export function validateProfileInput(body) {
  const problems = [];
  if (!body || typeof body !== 'object' || Array.isArray(body))
    return ['Send a JSON object.'];
  if (
    body.jurisdictionCode !== undefined &&
    (typeof body.jurisdictionCode !== 'string' ||
      !body.jurisdictionCode.trim() ||
      body.jurisdictionCode.length > 32)
  ) {
    problems.push(
      'jurisdictionCode must be a short jurisdiction code such as US, US-MD, US-DC, or US-PA-PHL.',
    );
  }
  if (body.pathway !== undefined && !PATHWAYS.has(body.pathway)) {
    problems.push('pathway must be "magi" or "non_magi".');
  }
  if (
    body.medicaidCategory !== undefined &&
    !MEDICAID_CATEGORIES.has(body.medicaidCategory)
  ) {
    problems.push(
      `medicaidCategory must be one of: ${[...MEDICAID_CATEGORIES].join(', ')}.`,
    );
  }
  const intRange = (key, min, max) => {
    if (body[key] === undefined) return;
    if (
      typeof body[key] !== 'number' ||
      !Number.isInteger(body[key]) ||
      body[key] < min ||
      body[key] > max
    ) {
      problems.push(`${key} must be a whole number from ${min} to ${max}.`);
    }
  };
  const moneyField = key => {
    if (body[key] === undefined) return;
    if (
      typeof body[key] !== 'number' ||
      !Number.isFinite(body[key]) ||
      body[key] < 0 ||
      body[key] > 1e8
    ) {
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
  if (
    body.businessGrossReceiptsAnnual !== undefined &&
    body.businessGrossReceiptsAnnual !== null
  ) {
    if (
      typeof body.businessGrossReceiptsAnnual !== 'number' ||
      !Number.isFinite(body.businessGrossReceiptsAnnual) ||
      body.businessGrossReceiptsAnnual < 0 ||
      body.businessGrossReceiptsAnnual > 1e10
    ) {
      problems.push(
        'businessGrossReceiptsAnnual must be a non-negative dollar amount or null.',
      );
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
  for (const nullableFlag of [
    'isPhiladelphiaResident',
    'isOwnerOccupied',
    'isPhiladelphiaBusiness',
  ]) {
    if (
      body[nullableFlag] !== undefined &&
      body[nullableFlag] !== null &&
      typeof body[nullableFlag] !== 'boolean'
    ) {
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
    isPhiladelphiaResident:
      row.is_philadelphia_resident === null ||
      row.is_philadelphia_resident === undefined
        ? null
        : Boolean(row.is_philadelphia_resident),
    guardianConsentPresent: Boolean(row.guardian_consent_present),
    isOwnerOccupied:
      row.is_owner_occupied === null || row.is_owner_occupied === undefined
        ? null
        : Boolean(row.is_owner_occupied),
    isPhiladelphiaBusiness:
      row.is_philadelphia_business === null ||
      row.is_philadelphia_business === undefined
        ? null
        : Boolean(row.is_philadelphia_business),
    businessGrossReceiptsAnnual:
      row.business_gross_receipts_annual === null ||
      row.business_gross_receipts_annual === undefined
        ? null
        : Number(row.business_gross_receipts_annual),
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  };
}

export async function getEligibilityProfile(q, caseId) {
  const rows = await q(
    'select * from case_eligibility_profiles where case_id = $1',
    [caseId],
  );
  return formatProfileRow(rows[0]);
}

export async function upsertEligibilityProfile(q, caseId, body, actor) {
  const existing = (await getEligibilityProfile(q, caseId)) || {};
  const merged = {
    jurisdictionCode: normalizeJurisdictionCode(
      body.jurisdictionCode ?? existing.jurisdictionCode ?? 'US',
    ),
    pathway: body.pathway ?? existing.pathway ?? 'magi',
    medicaidCategory:
      body.medicaidCategory ?? existing.medicaidCategory ?? 'adult_expansion',
    householdSize: body.householdSize ?? existing.householdSize ?? 1,
    applicantAge: body.applicantAge ?? existing.applicantAge ?? 30,
    monthlyEarnedIncome:
      body.monthlyEarnedIncome ?? existing.monthlyEarnedIncome ?? 0,
    monthlyUnearnedIncome:
      body.monthlyUnearnedIncome ?? existing.monthlyUnearnedIncome ?? 0,
    countableResources:
      body.countableResources ?? existing.countableResources ?? 0,
    dependentCareExpenses:
      body.dependentCareExpenses ?? existing.dependentCareExpenses ?? 0,
    medicalExpenses: body.medicalExpenses ?? existing.medicalExpenses ?? 0,
    shelterCosts: body.shelterCosts ?? existing.shelterCosts ?? 0,
    hasMinorChild: body.hasMinorChild ?? existing.hasMinorChild ?? false,
    isPregnant: body.isPregnant ?? existing.isPregnant ?? false,
    hasDisability: body.hasDisability ?? existing.hasDisability ?? false,
    medicareEnrolled:
      body.medicareEnrolled ?? existing.medicareEnrolled ?? false,
    ssiRecipient: body.ssiRecipient ?? existing.ssiRecipient ?? false,
    mandatoryGroup: body.mandatoryGroup ?? existing.mandatoryGroup ?? false,
    categoricallyEligible:
      body.categoricallyEligible ?? existing.categoricallyEligible ?? false,
    ssnVerified: body.ssnVerified ?? existing.ssnVerified ?? true,
    investmentIncomeAnnual:
      body.investmentIncomeAnnual ?? existing.investmentIncomeAnnual ?? 0,
    qualifyingChildren:
      body.qualifyingChildren ?? existing.qualifyingChildren ?? 0,
    isPhiladelphiaResident:
      body.isPhiladelphiaResident !== undefined
        ? body.isPhiladelphiaResident
        : (existing.isPhiladelphiaResident ?? null),
    guardianConsentPresent:
      body.guardianConsentPresent ?? existing.guardianConsentPresent ?? false,
    isOwnerOccupied:
      body.isOwnerOccupied !== undefined
        ? body.isOwnerOccupied
        : (existing.isOwnerOccupied ?? null),
    isPhiladelphiaBusiness:
      body.isPhiladelphiaBusiness !== undefined
        ? body.isPhiladelphiaBusiness
        : (existing.isPhiladelphiaBusiness ?? null),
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
      on conflict (agency_key, case_id) do update set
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
  await audit(
    q,
    actor,
    'ELIGIBILITY_PROFILE_UPDATED',
    redactAuditDetail({
      caseId,
      jurisdictionCode: merged.jurisdictionCode,
      pathway: merged.pathway,
      medicaidCategory: merged.medicaidCategory,
      fieldsUpdated: Object.keys(body),
    }),
  );
  return formatProfileRow(rows[0]);
}

export function validateAgencyFactInput(body) {
  const problems = [];
  if (!body || typeof body !== 'object' || Array.isArray(body))
    return ['Send a JSON object.'];
  if (!FACT_KINDS.has(body.factKind)) {
    problems.push(`factKind must be one of: ${[...FACT_KINDS].join(', ')}.`);
  }
  if (
    typeof body.factCode !== 'string' ||
    !isStorableText(body.factCode) ||
    !body.factCode.trim() ||
    body.factCode.length > 100
  ) {
    problems.push('factCode is required (1 to 100 characters).');
  }
  if (
    body.factKind === 'admin_exclusion' &&
    !AGENCY_ADMIN_EXCLUSION_CODES.has(body.factCode)
  ) {
    problems.push(
      `admin_exclusion factCode must be one of: ${[...AGENCY_ADMIN_EXCLUSION_CODES].join(', ')}.`,
    );
  }
  if (
    body.programCode !== undefined &&
    body.programCode !== null &&
    !findProgram(body.programCode)
  ) {
    problems.push(
      'programCode must match a recognized program code or be omitted for agency-wide facts.',
    );
  }
  if (
    typeof body.sourceName !== 'string' ||
    !isStorableText(body.sourceName) ||
    !body.sourceName.trim() ||
    body.sourceName.length > 200
  ) {
    problems.push(
      'sourceName must describe the authoritative agency data source (1 to 200 characters).',
    );
  }
  if (
    body.verificationStatus !== undefined &&
    !VERIFICATION_STATUSES.has(body.verificationStatus)
  ) {
    problems.push(
      `verificationStatus must be one of: ${[...VERIFICATION_STATUSES].join(', ')}.`,
    );
  }
  if (body.reliable !== undefined && typeof body.reliable !== 'boolean') {
    problems.push('reliable must be true or false.');
  }
  if (
    body.observedOn !== undefined &&
    (typeof body.observedOn !== 'string' || !DATE_RE.test(body.observedOn))
  ) {
    problems.push('observedOn must be a date like 2026-12-09.');
  }
  return problems;
}

export async function addAgencyEligibilityFact(q, caseId, body, actor) {
  const prog = body.programCode ? findProgram(body.programCode) : null;
  const exclusionMeta = AGENCY_ADMIN_EXCLUSIONS.find(
    e => e.code === body.factCode,
  );
  const citation =
    (typeof body.citation === 'string' && body.citation.trim()) ||
    exclusionMeta?.citation ||
    '42 CFR 435.948; 435.916';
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
  await audit(
    q,
    actor,
    'AGENCY_ELIGIBILITY_FACT_RECORDED',
    redactAuditDetail({
      id: 'F-' + row.id,
      caseId,
      programCode: prog ? prog.code : null,
      factKind: row.fact_kind,
      factCode: row.fact_code,
      verificationStatus: row.verification_status,
    }),
  );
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
    observedOn:
      r.observed_on instanceof Date
        ? r.observed_on.toISOString().slice(0, 10)
        : r.observed_on,
    citation: r.citation,
    recordedBy: r.recorded_by,
    recordedAt: r.recorded_at,
  };
}

export async function listAgencyEligibilityFacts(
  q,
  caseId,
  allowedProgramKeys,
) {
  const rows = await q(
    'select * from agency_eligibility_facts where case_id = $1 order by recorded_at desc, id desc',
    [caseId],
  );
  return rows
    .filter(
      r =>
        r.program_code === null ||
        !allowedProgramKeys ||
        allowedProgramKeys.includes(r.program_code),
    )
    .map(formatFactRow);
}

// Compute active agency-held administrative exclusions from both the profile and recorded agency facts.
function collectAdminExclusions(profile, agencyFacts) {
  const found = [];
  const add = (code, source) => {
    const meta = AGENCY_ADMIN_EXCLUSIONS.find(e => e.code === code);
    if (meta && !found.some(x => x.code === code)) {
      found.push({
        code: meta.code,
        label: meta.label,
        citation: meta.citation,
        source,
      });
    }
  };
  if (profile) {
    if (profile.applicantAge < 19)
      add('age_under_19', 'Agency eligibility profile');
    if (profile.applicantAge >= 65)
      add('age_65_or_older', 'Agency eligibility profile');
    if (profile.medicareEnrolled)
      add('medicare_enrolled', 'Agency eligibility profile');
    if (profile.ssiRecipient)
      add('ssi_recipient', 'Agency eligibility profile');
    if (profile.mandatoryGroup)
      add('mandatory_eligibility_group', 'Agency eligibility profile');
    if (
      profile.pathway === 'non_magi' ||
      ['aged', 'blind', 'disabled'].includes(profile.medicaidCategory)
    ) {
      add('non_magi_abd', 'Agency eligibility profile');
    }
  }
  for (const f of agencyFacts) {
    if (
      f.factKind === 'admin_exclusion' &&
      f.verificationStatus === 'verified' &&
      f.reliable
    ) {
      add(f.factCode, `${f.sourceName} (${f.id})`);
    }
  }
  return found;
}

function resolveMedicaidMagiFplPct(profile, pkg) {
  if (profile.isPregnant || profile.medicaidCategory === 'pregnant')
    return pkg.medicaidPregnantFplPct;
  if (profile.applicantAge < 19 || profile.medicaidCategory === 'child')
    return pkg.medicaidChildFplPct;
  return pkg.medicaidAdultFplPct;
}

function resolveVerifiedBooleanFact(
  profileValue,
  relevantAgencyFacts,
  matcher,
  valueKey,
) {
  for (const f of relevantAgencyFacts) {
    if (f.verificationStatus === 'verified' && f.reliable && matcher(f)) {
      if (f.factValue && typeof f.factValue[valueKey] === 'boolean') {
        return {verified: true, value: f.factValue[valueKey]};
      }
      return {verified: true, value: true};
    }
  }
  if (typeof profileValue === 'boolean') {
    return {verified: true, value: profileValue};
  }
  return {verified: false, value: false};
}

function resolveVerifiedNumericFact(
  profileValue,
  relevantAgencyFacts,
  matcher,
  valueKey,
) {
  for (const f of relevantAgencyFacts) {
    if (f.verificationStatus === 'verified' && f.reliable && matcher(f)) {
      const raw = f.factValue?.[valueKey];
      if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
        return {verified: true, value: Math.round(raw)};
      }
    }
  }
  if (
    typeof profileValue === 'number' &&
    Number.isFinite(profileValue) &&
    profileValue >= 0
  ) {
    return {verified: true, value: Math.round(profileValue)};
  }
  return {verified: false, value: 0};
}

export function buildHouseholdPolicyFacts(
  profile,
  {
    effectiveMonthlyEarned = profile.monthlyEarnedIncome,
    totalMonthlyIncome = Math.round(
      effectiveMonthlyEarned + profile.monthlyUnearnedIncome,
    ),
    adminExclusions = [],
    agencyFactsVerified = true,
    conflictingOrStale = false,
    jurisdictionMatches = true,
    relevantAgencyFacts = [],
  } = {},
) {
  const phlResidency = resolveVerifiedBooleanFact(
    profile.isPhiladelphiaResident,
    relevantAgencyFacts,
    fact =>
      fact.factKind === 'residency_verification' ||
      fact.factCode === 'philadelphia_residency',
    'isPhiladelphiaResident',
  );
  const ownerOccupancy = resolveVerifiedBooleanFact(
    profile.isOwnerOccupied,
    relevantAgencyFacts,
    fact =>
      fact.factCode === 'owner_occupied' ||
      fact.factCode === 'homestead_occupancy',
    'isOwnerOccupied',
  );
  const phlBusiness = resolveVerifiedBooleanFact(
    profile.isPhiladelphiaBusiness,
    relevantAgencyFacts,
    fact =>
      fact.factCode === 'philadelphia_business' ||
      fact.factCode === 'birt_business',
    'isPhiladelphiaBusiness',
  );
  const grossReceipts = resolveVerifiedNumericFact(
    profile.businessGrossReceiptsAnnual,
    relevantAgencyFacts,
    fact =>
      fact.factCode === 'birt_gross_receipts' ||
      fact.factCode === 'annual_gross_receipts',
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
    ssi_recipient: Boolean(
      profile.ssiRecipient ||
      adminExclusions.some(item => item.code === 'ssi_recipient'),
    ),
    mandatory_group: Boolean(profile.mandatoryGroup),
    categorically_eligible: Boolean(profile.categoricallyEligible),
    ssn_verified: Boolean(profile.ssnVerified),
    admin_excluded: adminExclusions.length > 0,
    agency_facts_verified: Boolean(agencyFactsVerified),
    conflicting_or_stale: Boolean(conflictingOrStale),
    jurisdiction_matches: Boolean(jurisdictionMatches),
    guardian_consent_present: Boolean(profile.guardianConsentPresent),
  };
  if (phlResidency.verified)
    facts.is_philadelphia_resident = phlResidency.value;
  if (ownerOccupancy.verified) facts.is_owner_occupied = ownerOccupancy.value;
  if (phlBusiness.verified) facts.is_philadelphia_business = phlBusiness.value;
  if (grossReceipts.verified)
    facts.business_gross_receipts_annual = grossReceipts.value;
  return facts;
}

export async function evaluatePublishedBenefitProgram(
  q,
  {prog, jurisdictionCode, effectiveDate, facts, solver = runZ3},
) {
  if (!q) {
    return {
      status: 'unresolved',
      outcome: 'manual_review_required',
      pathway: 'rule_package_paused',
      controllingAuthority: prog.authority,
      rulePackageVersion: RULE_PACKAGE_VERSION,
      z3Proof: null,
      missingInformation: [
        {
          item: 'verified_rule_package',
          reason: 'paused_unverified',
          detail: 'No verified, approved, published rule package is available.',
        },
      ],
      summary: `${prog.fullName} is paused for manual review because no verified, approved, published rule package is available.`,
    };
  }

  let decision = await evaluatePolicyDecision(
    q,
    {
      family: 'benefit_eligibility',
      programCode: prog.code,
      jurisdictionCode,
      effectiveOn: effectiveDate,
      facts,
      projectDeclaredFacts: true,
    },
    solver,
  );
  if (
    decision.status !== 'resolved' &&
    decision.reasonCode === 'RULE_PACKAGE_UNAVAILABLE' &&
    (!prog.jurisdictionScope || prog.jurisdictionScope === 'US') &&
    jurisdictionCode !== 'US'
  ) {
    decision = await evaluatePolicyDecision(
      q,
      {
        family: 'benefit_eligibility',
        programCode: prog.code,
        jurisdictionCode: 'US',
        effectiveOn: effectiveDate,
        facts,
        projectDeclaredFacts: true,
      },
      solver,
    );
  }

  if (decision.status !== 'resolved') {
    const missingFacts =
      decision.reasonCode === 'REQUIRED_FACTS_MISSING_OR_INVALID';
    return {
      status: 'unresolved',
      outcome: missingFacts
        ? 'additional_info_needed'
        : 'manual_review_required',
      pathway: missingFacts ? 'missing_facts' : 'rule_package_paused',
      controllingAuthority: prog.authority,
      rulePackageVersion: RULE_PACKAGE_VERSION,
      z3Proof: null,
      missingInformation: missingFacts
        ? (decision.missingFacts || []).map(detail => ({
            item: 'required_fact',
            reason: 'missing',
            detail,
          }))
        : [
            {
              item: 'verified_rule_package',
              reason: decision.reasonCode.toLowerCase(),
              detail: decision.reason,
            },
          ],
      summary: missingFacts
        ? `Additional verified facts are needed before determining ${prog.fullName}.`
        : `${prog.fullName} is paused for manual review: ${decision.reason}`,
    };
  }

  const outputs = decision.outputs || {};
  const outcome =
    typeof outputs.outcome === 'string'
      ? outputs.outcome
      : outputs.eligible === true
        ? 'eligible'
        : 'ineligible';
  const estimatedMonthlyAllotment = Number.isInteger(
    outputs.estimated_monthly_allotment,
  )
    ? outputs.estimated_monthly_allotment
    : Number.isInteger(outputs.benefit_dollars)
      ? outputs.benefit_dollars
      : null;

  return {
    status: 'resolved',
    outcome,
    pathway:
      typeof outputs.pathway === 'string'
        ? outputs.pathway
        : facts.pathway || 'published_z3',
    controllingAuthority:
      decision.package.sources.map(source => source.citation).join('; ') ||
      prog.authority,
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
    ...(estimatedMonthlyAllotment !== null ? {estimatedMonthlyAllotment} : {}),
  };
}

function findVerifiedStructuredFact(
  relevantAgencyFacts,
  factCode,
  requiredFields,
) {
  const row = [...relevantAgencyFacts]
    .reverse()
    .find(
      fact =>
        fact.factCode === factCode &&
        fact.verificationStatus === 'verified' &&
        fact.reliable &&
        fact.factValue &&
        typeof fact.factValue === 'object' &&
        !Array.isArray(fact.factValue),
    );
  const value = row?.factValue ?? {};
  const complete = requiredFields.every(field => {
    const v = value[field.name];
    if (field.type === 'number')
      return (
        typeof v === 'number' &&
        Number.isFinite(v) &&
        v >= 0 &&
        (!field.integer || Number.isSafeInteger(v))
      );
    if (field.type === 'boolean') return typeof v === 'boolean';
    if (field.type === 'string') return typeof v === 'string' && v.length > 0;
    if (field.type === 'date') return isValidIsoDate(v);
    return false;
  });
  return {found: Boolean(row), complete, value};
}

function isValidIsoDate(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || month < 1 || month > 12) return false;
  const leapYear = year % 400 === 0 || (year % 4 === 0 && year % 100 !== 0);
  const daysInMonth = [
    31,
    leapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ][month - 1];
  return day >= 1 && day <= daysInMonth;
}

function isoDateKey(value) {
  return isValidIsoDate(value) ? Number(value.replaceAll('-', '')) : 0;
}

function taxCreditParams(programDef, qualifyingChildren) {
  // 2026 statutory thresholds (whole dollars).
  const kids = Math.min(3, Math.max(0, Number(qualifyingChildren) || 0));
  if (
    programDef.creditType === 'eitc' ||
    programDef.creditType === 'state_eitc'
  ) {
    const eitcLimits = [19104, 50434, 57310, 61555];
    return {
      incomePhaseOutLimitDollars:
        programDef.annualIncomeCapDollars || eitcLimits[kids],
      investmentIncomeLimitDollars: 11950,
      requiresQualifyingChild: false,
      requiresEarnedIncome: true,
    };
  }
  if (programDef.creditType === 'ctc') {
    return {
      incomePhaseOutLimitDollars: 200000,
      investmentIncomeLimitDollars: 0,
      requiresQualifyingChild: true,
      requiresEarnedIncome: false,
    };
  }
  if (programDef.creditType === 'aotc' || programDef.creditType === 'llc') {
    return {
      incomePhaseOutLimitDollars: 90000,
      investmentIncomeLimitDollars: 0,
      requiresQualifyingChild: false,
      requiresEarnedIncome: false,
    };
  }
  if (programDef.creditType === 'savers') {
    return {
      incomePhaseOutLimitDollars: 39500,
      investmentIncomeLimitDollars: 0,
      requiresQualifyingChild: false,
      requiresEarnedIncome: false,
    };
  }
  return {
    incomePhaseOutLimitDollars: 150000,
    investmentIncomeLimitDollars: 0,
    requiresQualifyingChild: false,
    requiresEarnedIncome: true,
  };
}

export async function runExParteDetermination(
  q,
  {
    caseId,
    programCode,
    pathwayOverride,
    jurisdictionOverride,
    effectiveOn,
    actor,
    solver = runZ3,
  },
) {
  const prog = findProgram(programCode);
  if (!prog) {
    return {errorStatus: 422, error: `Unknown programCode "${programCode}".`};
  }

  // 1. Load agency-held data FIRST (42 CFR 435.916, 435.557(b), 435.948; 7 CFR 273.24(l)).
  const profile = await getEligibilityProfile(q, caseId);
  const agencyFacts = await listAgencyEligibilityFacts(q, caseId, null);
  const relevantAgencyFacts = agencyFacts.filter(
    f => f.programCode === null || f.programCode === prog.key,
  );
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
  const approvedPartnerForProgram = partnerRows.filter(
    r => programOf(r.body) === prog.key,
  );

  const jurisdictionCode = normalizeJurisdictionCode(
    jurisdictionOverride || profile?.jurisdictionCode || 'US',
  );
  const jurisdictionPkg = resolveJurisdictionPackage(jurisdictionCode);
  const effectiveDate =
    effectiveOn && DATE_RE.test(effectiveOn)
      ? effectiveOn
      : new Date().toISOString().slice(0, 10);

  const sourcesChecked = [
    {
      order: 1,
      source: 'Agency eligibility profile and administrative exclusions',
      found: (profile ? 1 : 0) + relevantAgencyFacts.length,
      ids: relevantAgencyFacts.map(f => f.id),
      citation: '42 CFR 435.916(b); 435.553; 435.948',
    },
    {
      order: 2,
      source: 'Agency monthly wage, hours, and exemption records',
      found: agencyMonthlyRows.length,
      ids: agencyMonthlyRows.map(r => 'A-' + r.id),
      citation: '42 CFR 435.557(b); 7 CFR 273.24(l)',
    },
    {
      order: 3,
      source: 'Approved community partner records',
      found: approvedPartnerForProgram.length,
      ids: approvedPartnerForProgram.map(r => 'S-' + r.id),
      citation: '42 CFR 435.557(a)(1); 7 CFR 273.2(f)(1)(xiv)',
    },
  ];

  // Check for conflicting or stale agency facts before any determination.
  const missingInformation = [];
  let conflictingOrStale = false;
  for (const f of relevantAgencyFacts) {
    if (f.verificationStatus === 'conflicting') {
      conflictingOrStale = true;
      missingInformation.push({
        item: f.factCode,
        reason: 'conflicting',
        detail: `${f.sourceName} has conflicting data requiring staff resolution.`,
      });
    } else if (
      f.verificationStatus === 'stale' ||
      (f.observedOn && f.observedOn > effectiveDate)
    ) {
      conflictingOrStale = true;
      missingInformation.push({
        item: f.factCode,
        reason: 'stale',
        detail: `${f.sourceName} is stale or post-dated for ${effectiveDate}.`,
      });
    } else if (
      f.verificationStatus === 'missing' ||
      f.verificationStatus === 'unverified' ||
      !f.reliable
    ) {
      missingInformation.push({
        item: f.factCode,
        reason: 'unverified',
        detail: `${f.sourceName} is not yet reliably verified.`,
      });
    }
  }

  // Jurisdiction scope guard for jurisdiction-specific programs (e.g., CA_CALEITC, PHL_*, PA_PACE).
  // Programs with Z3-modeled jurisdiction scope (PHL_CITY_ID, PHL_HOMESTEAD, PHL_BIRT_EXEMPT)
  // evaluate jurisdiction scope directly inside Z3 so even out-of-jurisdiction denials carry a Z3 proof.
  const z3HandlesJurisdiction =
    prog.ruleEngine === 'z3_phl_city_id' ||
    prog.ruleEngine === 'z3_phl_homestead' ||
    prog.ruleEngine === 'z3_phl_birt_exempt' ||
    prog.ruleEngine === 'z3_phl_program' ||
    prog.ruleEngine === 'z3_state_eitc';
  const jurisdictionMatches =
    !prog.jurisdictionScope ||
    jurisdictionCode === prog.jurisdictionScope ||
    jurisdictionCode.startsWith(prog.jurisdictionScope + '-');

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
    return {determination: det};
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
      missingInformation: [
        {
          item: 'formal_rule_package',
          reason: 'unconfigured',
          detail: `No formal Z3 rule package is published for ${prog.code}; routed to staff review.`,
        },
      ],
      summary: `${prog.fullName} requires staff verification under ${prog.authority}; no automated Z3 rule package is applied.`,
      actor,
    });
    return {determination: det};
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
      missingInformation: [
        {
          item: 'case_eligibility_profile',
          reason: 'missing',
          detail:
            'Record the agency eligibility profile before running an ex parte determination.',
        },
      ],
      summary: `Agency eligibility profile is missing for case ${caseId}; cannot complete ex parte determination without agency-held facts.`,
      actor,
    });
    return {determination: det};
  }

  const adminExclusions = collectAdminExclusions(profile, relevantAgencyFacts);
  const agencyMonthlyIncome = agencyMonthlyRows
    .filter(r => r.kind === 'income' && r.monthly_income !== null)
    .reduce((maxVal, r) => Math.max(maxVal, Number(r.monthly_income)), 0);
  const effectiveMonthlyEarned = Math.max(
    profile.monthlyEarnedIncome,
    agencyMonthlyIncome,
  );
  const totalMonthlyIncome = Math.round(
    effectiveMonthlyEarned + profile.monthlyUnearnedIncome,
  );
  const fplDollars = monthlyFplDollars(profile.householdSize, jurisdictionCode);

  let z3Result = null;
  let pathway = pathwayOverride || profile.pathway;
  let outcome = 'additional_info_needed';
  let controllingAuthority = prog.authority;
  let summary = '';

  if (
    prog.ruleEngine === 'z3_medicaid' ||
    prog.ruleEngine === 'z3_medicaid_non_magi'
  ) {
    const useNonMagi =
      prog.ruleEngine === 'z3_medicaid_non_magi' ||
      pathway === 'non_magi' ||
      profile.ssiRecipient ||
      profile.applicantAge >= 65 ||
      profile.medicareEnrolled ||
      ['aged', 'blind', 'disabled', 'ssi_linked'].includes(
        profile.medicaidCategory,
      );

    if (useNonMagi) {
      pathway = 'non_magi';
      const isCouple = profile.householdSize >= 2;
      const resourceLimitDollars = isCouple
        ? jurisdictionPkg.medicaidNonMagiResourceCouple
        : jurisdictionPkg.medicaidNonMagiResourceIndividual;
      const incomeLimitDollars = Math.round(
        (fplDollars * jurisdictionPkg.medicaidNonMagiFplPct) / 100,
      );
      const qualifyingCategory =
        profile.applicantAge >= 65 ||
        profile.hasDisability ||
        profile.ssiRecipient ||
        profile.medicareEnrolled ||
        ['aged', 'blind', 'disabled', 'ssi_linked'].includes(
          profile.medicaidCategory,
        ) ||
        adminExclusions.some(e =>
          [
            'age_65_or_older',
            'medicare_enrolled',
            'ssi_recipient',
            'non_magi_abd',
          ].includes(e.code),
        );

      z3Result = await solver({
        kind: 'medicaid_non_magi',
        facts: {
          monthlyIncome: totalMonthlyIncome,
          countableResources: Math.round(profile.countableResources),
          ssiRecipient:
            profile.ssiRecipient ||
            adminExclusions.some(e => e.code === 'ssi_recipient'),
          qualifyingCategory,
          agencyFactsVerified: missingInformation.length === 0,
          conflictingOrStale,
        },
        rules: {incomeLimitDollars, resourceLimitDollars},
      });

      const code = z3Result?.model?.outcome_code;
      controllingAuthority =
        code === 1
          ? '42 CFR 435.120; 435.553(a)(3); 435.916'
          : '42 CFR 435.121; 435.230; 435.916';
      if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
        outcome = 'manual_review_required';
        summary =
          'Z3 solver could not produce a unique proof for Non-MAGI eligibility; routed to staff review.';
      } else if (code === 1) {
        outcome = 'ex_parte_renewed';
        summary =
          'Ex parte renewed via Non-MAGI SSI categorical eligibility (agency-held exclusion verified; work requirement excluded).';
      } else if (code === 0) {
        outcome = 'ex_parte_renewed';
        summary = `Ex parte renewed via Non-MAGI pathway: countable monthly income $${totalMonthlyIncome} <= $${incomeLimitDollars} and resources $${Math.round(profile.countableResources)} within limit (${resourceLimitDollars > 0 ? '$' + resourceLimitDollars : 'no asset limit'}).`;
      } else if (code === 2) {
        outcome = 'ineligible';
        summary = `Non-MAGI countable monthly income ($${totalMonthlyIncome}) exceeds the ${jurisdictionCode} limit ($${incomeLimitDollars}).`;
      } else if (code === 3) {
        outcome = 'ineligible';
        summary = `Non-MAGI countable resources ($${Math.round(profile.countableResources)}) exceed the ${jurisdictionCode} limit ($${resourceLimitDollars}).`;
      } else if (code === 4) {
        outcome = 'ineligible';
        summary =
          'No Non-MAGI Aged, Blind, Disabled, or SSI category verified on file.';
      } else {
        outcome = 'additional_info_needed';
        summary =
          'Agency-held facts are incomplete, stale, or conflicting; focused request required before any adverse action (42 CFR 435.916).';
      }
    } else {
      pathway = 'magi';
      const baseFplPct = resolveMedicaidMagiFplPct(profile, jurisdictionPkg);
      z3Result = await solver({
        kind: 'medicaid_magi',
        facts: {
          monthlyIncome: totalMonthlyIncome,
          adminExcluded: adminExclusions.length > 0,
          agencyFactsVerified: missingInformation.length === 0,
          conflictingOrStale,
        },
        rules: {monthlyFplDollars: fplDollars, baseFplPct},
      });

      const code = z3Result?.model?.outcome_code;
      const effLimit = z3Result?.model?.income_limit_dollars;
      controllingAuthority =
        code === 1
          ? `42 CFR 435.603; 435.916; ${adminExclusions.map(e => e.citation).join('; ')}`
          : '42 CFR 435.603(d)(4); 435.916';
      if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
        outcome = 'manual_review_required';
        summary =
          'Z3 solver could not produce a unique proof for MAGI Medicaid; routed to staff review.';
      } else if (code === 1) {
        outcome = 'excluded';
        summary = `MAGI Medicaid ex parte renewed ($${totalMonthlyIncome} <= $${effLimit} at ${baseFplPct + 5}% FPL including 5% disregard) and excluded from community engagement via agency-held exclusions: ${adminExclusions.map(e => e.label).join(', ')}.`;
      } else if (code === 0) {
        outcome = 'ex_parte_renewed';
        summary = `MAGI Medicaid ex parte renewed: monthly MAGI income $${totalMonthlyIncome} <= $${effLimit} (${baseFplPct}% + 5% disregard in ${jurisdictionCode}).`;
      } else if (code === 2) {
        outcome = 'ineligible';
        summary = `Monthly MAGI income ($${totalMonthlyIncome}) exceeds the ${jurisdictionCode} limit of $${effLimit} (${baseFplPct + 5}% FPL including 5% disregard).`;
      } else {
        outcome = 'additional_info_needed';
        summary =
          'Agency-held facts are incomplete, stale, or conflicting; focused request required under 42 CFR 435.916.';
      }
    }
  } else if (prog.ruleEngine === 'z3_snap') {
    pathway = 'snap';
    const hasElderlyOrDisabledMember =
      profile.applicantAge >= 60 ||
      profile.hasDisability ||
      profile.ssiRecipient;
    const bbceGrossOverride =
      jurisdictionPkg.snapBbceGrossFplPct > 130
        ? Math.round((fplDollars * jurisdictionPkg.snapBbceGrossFplPct) / 100)
        : undefined;
    z3Result = await solver({
      kind: 'snap_benefit',
      facts: {
        householdSize: profile.householdSize,
        earnedIncome: Math.round(effectiveMonthlyEarned),
        unearnedIncome: Math.round(profile.monthlyUnearnedIncome),
        dependentCare: Math.round(profile.dependentCareExpenses),
        medicalExpenses: Math.round(profile.medicalExpenses),
        shelterCosts: Math.round(profile.shelterCosts),
        hasElderlyOrDisabledMember,
        categoricallyEligible:
          profile.categoricallyEligible || profile.ssiRecipient,
        initialMonth: false,
      },
      rules: {...SNAP_RULES_2026, grossLimitOverride: bbceGrossOverride},
    });

    const code = z3Result?.model?.outcome_code;
    controllingAuthority = SNAP_RULES_2026.citation;
    if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
      outcome = 'manual_review_required';
      summary =
        'Z3 solver could not produce a unique proof for SNAP benefit calculation; routed to staff review.';
    } else if (code === 0) {
      outcome = 'eligible';
      summary = `SNAP eligible (Z3-proved): estimated monthly allotment $${z3Result.model.benefit} (net income $${z3Result.model.net_income}, household share $${z3Result.model.household_share}).`;
    } else if (code === 1) {
      outcome = 'ineligible';
      summary = `SNAP gross monthly income ($${totalMonthlyIncome}) exceeds the ${jurisdictionCode} gross income limit.`;
    } else if (code === 2) {
      outcome = 'ineligible';
      summary = `SNAP net monthly income ($${z3Result.model.net_income}) exceeds the 100% FPL net income limit.`;
    } else {
      outcome = 'ineligible';
      summary = 'SNAP net income yields a $0 monthly allotment.';
    }
  } else if (prog.ruleEngine === 'z3_state_eitc') {
    pathway = 'state_tax_credit';
    const rules = STATE_EITC_RULES_2025[prog.code];
    if (!rules) {
      outcome = 'manual_review_required';
      summary = `No tax-year 2025 rule package is registered for ${prog.code}.`;
    } else {
      const required = [
        {name: 'taxYear', type: 'number'},
        {name: 'annualEarnedIncomeCents', type: 'number'},
        {name: 'annualAgiCents', type: 'number'},
        {name: 'qualifyingChildren', type: 'number'},
      ];
      if (prog.code !== 'CA_CALEITC') {
        required.push(
          {name: 'federalEitcEligible', type: 'boolean'},
          {name: 'federalEitcCents', type: 'number'},
          {name: 'marriedFilingJointly', type: 'boolean'},
        );
      }
      if (prog.code === 'PA_EITC' || !rules.refundable) {
        required.push({name: 'stateTaxLiabilityCents', type: 'number'});
      }
      const source = findVerifiedStructuredFact(
        relevantAgencyFacts,
        'state_eitc_tax_return',
        required,
      );
      const taxYearMatches = source.value.taxYear === 2025;
      if (!source.found || !source.complete || !taxYearMatches) {
        missingInformation.push({
          item: 'state_eitc_tax_return',
          reason: 'missing',
          detail: `A verified tax-year 2025 state EITC return record is required for ${prog.code}.`,
        });
      }
      z3Result = await solver({
        kind: 'state_eitc',
        facts: {
          jurisdictionCode,
          agencyFactsVerified:
            source.complete &&
            taxYearMatches &&
            missingInformation.length === 0,
          conflictingOrStale,
          annualEarnedIncomeCents: source.value.annualEarnedIncomeCents,
          annualAgiCents: source.value.annualAgiCents,
          federalEitcCents: source.value.federalEitcCents,
          federalEitcEligible: source.value.federalEitcEligible,
          qualifyingChildren: source.value.qualifyingChildren,
          marriedFilingJointly: source.value.marriedFilingJointly,
          stateTaxLiabilityCents: source.value.stateTaxLiabilityCents,
        },
        rules: {
          ...rules,
          programCode: prog.code,
          jurisdictionScope: prog.jurisdictionScope,
        },
      });
      const code = z3Result?.model?.outcome_code;
      controllingAuthority = rules.citation;
      if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
        outcome = 'manual_review_required';
        summary = `Z3 could not prove one state EITC result for ${prog.code}; routed to staff review.`;
      } else if (code === 4) {
        outcome = 'ineligible';
        summary = `${prog.code} applies only to ${prog.jurisdictionScope}; case jurisdiction is ${jurisdictionCode} (Z3-proved).`;
      } else if (code === 3) {
        outcome = 'additional_info_needed';
        summary = `A verified tax-year 2025 tax return is required before determining ${prog.code}.`;
      } else if (code === 0) {
        outcome = 'eligible';
        summary = `${prog.fullName} eligible (Z3-proved): state credit $${((z3Result.model.state_credit_cents || 0) / 100).toFixed(2)}.`;
      } else {
        outcome = 'ineligible';
        summary = `${prog.fullName} does not meet its earned-income tax credit requirements.`;
      }
    }
  } else if (prog.ruleEngine === 'z3_phl_program') {
    pathway = 'local_program';
    const factCodeByProgram = {
      PHL_BSRP: 'phl_bsrp_rule_facts',
      PHL_LOOP: 'phl_loop_rule_facts',
      PHL_TAP: 'phl_tap_rule_facts',
      PHL_SPLASH: 'phl_tap_rule_facts',
      PHL_WRAP: 'phl_tap_rule_facts',
      PHL_UESF: 'phl_uesf_rule_facts',
      PHL_TAX_FREEZE: 'phl_tax_freeze_rule_facts',
      PHL_SENIOR_FREEZE: 'phl_senior_freeze_rule_facts',
      PHL_WAGE_TAX_REFUND: 'phl_wage_tax_refund_rule_facts',
      PA_PACE: 'pa_pace_rule_facts',
    };
    const fieldsByProgram = {
      PHL_BSRP: [
        ['annualGrossHouseholdIncomeDollars', 'number'],
        ['isHomeowner', 'boolean'],
        ['primaryResidence', 'boolean'],
        ['noOtherResidentialProperty', 'boolean'],
        ['propertyTaxesCurrent', 'boolean'],
        ['waterBillCurrent', 'boolean'],
        ['eligibleRepairEmergency', 'boolean'],
        ['approvedRepairEstimateDollars', 'number'],
      ],
      PHL_LOOP: [
        ['annualGrossHouseholdIncomeDollars', 'number'],
        ['ownerOccupiedYears', 'number'],
        ['qualifyingPurchaseAssistance', 'boolean'],
        ['primaryResidence', 'boolean'],
        ['propertyTaxesCurrentOrAgreement', 'boolean'],
        ['enrolledBefore2023', 'boolean'],
        ['oneYearAssessmentIncreaseBps', 'number'],
        ['fiveYearAssessmentIncreaseBps', 'number'],
        ['priorYearAssessmentDollars', 'number'],
        ['fiveYearLowAssessmentDollars', 'number'],
        ['currentAssessmentDollars', 'number'],
      ],
      PHL_TAP: [
        ['annualGrossHouseholdIncomeCents', 'number'],
        ['pwdAccountHolder', 'boolean'],
        ['monthlyWaterBillCents', 'number'],
      ],
      PHL_UESF: [
        ['monthlyGrossHouseholdIncomeDollars', 'number'],
        ['utilityCode', 'string'],
        ['hasTerminationNotice', 'boolean'],
        ['serviceTerminated', 'boolean'],
        ['utilityArrearsDollars', 'number'],
        ['grantInLast24Months', 'boolean'],
      ],
      PHL_TAX_FREEZE: [
        ['annualGrossHouseholdIncomeDollars', 'number'],
        ['married', 'boolean'],
        ['primaryResidence', 'boolean'],
        ['ownerOccupied', 'boolean'],
        ['delinquentPropertyTaxes', 'boolean'],
        ['currentAnnualPropertyTaxDollars', 'number'],
        ['frozenAnnualPropertyTaxDollars', 'number'],
      ],
      PHL_SENIOR_FREEZE: [
        ['annualGrossHouseholdIncomeDollars', 'number'],
        ['married', 'boolean'],
        ['primaryResidence', 'boolean'],
        ['ownerOccupied', 'boolean'],
        ['delinquentPropertyTaxes', 'boolean'],
        ['ownerOccupiedYears', 'number'],
        ['qualifyingSurvivingSpouse', 'boolean'],
        ['previouslyEnrolled', 'boolean'],
        ['currentAnnualPropertyTaxDollars', 'number'],
        ['frozenAnnualPropertyTaxDollars', 'number'],
      ],
      PHL_WAGE_TAX_REFUND: [
        ['taxYear', 'number', true],
        ['incomeEligibilityEvidenceTaxYear', 'number', true],
        ['taxPaymentDate', 'date'],
        ['taxPaymentDueDate', 'date'],
        ['petitionFiledDate', 'date'],
        ['isPhiladelphiaResident', 'boolean'],
        ['philadelphiaWageTaxableWagesCents', 'number', true],
        ['wageTaxPaidCents', 'number', true],
        ['incomeEligibilityApproved', 'boolean'],
        ['supportingDocumentsVerified', 'boolean'],
        ['cityTaxCompliance', 'boolean'],
        ['employerRefundFundsAvailable', 'boolean'],
        ['revenueApprovedRefundableTaxCents', 'number', true],
      ],
      PA_PACE: [
        ['annualGrossHouseholdIncomeDollars', 'number'],
        ['married', 'boolean'],
        ['isPennsylvaniaResident', 'boolean'],
        ['medicarePartDEnrolled', 'boolean'],
        ['hasDisabilityOrSsd', 'boolean'],
        ['prescriptionRetailCostCents', 'number'],
        ['isBrandDrug', 'boolean'],
      ],
    };
    const requiredFields = fieldsByProgram[prog.code] || [];
    const source = findVerifiedStructuredFact(
      relevantAgencyFacts,
      factCodeByProgram[prog.code],
      requiredFields.map(([name, type, integer]) => ({
        name,
        type,
        integer,
      })),
    );
    const validUtility =
      prog.code !== 'PHL_UESF' ||
      ['PECO', 'PWD'].includes(source.value.utilityCode);
    if (!source.found || !source.complete || !validUtility) {
      missingInformation.push({
        item: factCodeByProgram[prog.code],
        reason: 'missing',
        detail: `Verified program-specific agency facts are required before determining ${prog.code}.`,
      });
    }
    const annualIncome = Math.round(
      Number(source.value.annualGrossHouseholdIncomeDollars) || 0,
    );
    const monthlyIncome = Math.round(
      Number(source.value.monthlyGrossHouseholdIncomeDollars) ||
        totalMonthlyIncome,
    );
    const programRules = {
      PHL_BSRP: PHL_PROGRAM_RULES.bsrp,
      PHL_LOOP: PHL_PROGRAM_RULES.loop,
      PHL_TAP: PHL_PROGRAM_RULES.tap,
      PHL_SPLASH: PHL_PROGRAM_RULES.tap,
      PHL_WRAP: PHL_PROGRAM_RULES.tap,
      PHL_UESF: PHL_PROGRAM_RULES.uesf,
      PHL_TAX_FREEZE: PHL_PROGRAM_RULES.taxFreeze,
      PHL_SENIOR_FREEZE: PHL_PROGRAM_RULES.seniorFreeze,
      PHL_WAGE_TAX_REFUND: PHL_PROGRAM_RULES.wageTaxRefund,
      PA_PACE: PHL_PROGRAM_RULES.pace,
    }[prog.code];
    const facts = {
      jurisdictionCode,
      agencyFactsVerified:
        source.complete && validUtility && missingInformation.length === 0,
      conflictingOrStale,
      annualHouseholdIncomeDollars: annualIncome,
      monthlyHouseholdIncomeDollars: monthlyIncome,
      annualHouseholdIncomeCents:
        Number(source.value.annualGrossHouseholdIncomeCents) ||
        annualIncome * 100,
      householdSize: profile.householdSize,
      age: profile.applicantAge,
      married: Boolean(source.value.married),
      ...source.value,
      taxPaymentDateKey: isoDateKey(source.value.taxPaymentDate),
      taxPaymentDueDateKey: isoDateKey(source.value.taxPaymentDueDate),
      petitionFiledDateKey: isoDateKey(source.value.petitionFiledDate),
      utilityCode:
        source.value.utilityCode === 'PECO'
          ? 1
          : source.value.utilityCode === 'PWD'
            ? 2
            : 0,
    };
    const rules = {
      ...programRules,
      programCode: prog.code,
      jurisdictionScope: prog.jurisdictionScope,
      ...(prog.code === 'PHL_WAGE_TAX_REFUND'
        ? {}
        : {monthlyFplDollars: fplDollars}),
    };
    z3Result = await solver({kind: 'phl_program', facts, rules});
    const code = z3Result?.model?.outcome_code;
    controllingAuthority = programRules.citation;
    if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
      outcome = 'manual_review_required';
      summary = `Z3 could not prove one result for ${prog.code}; routed to staff review.`;
    } else if ((prog.code === 'PA_PACE' && code <= 1) || code === 0) {
      outcome = 'eligible';
      if (prog.code === 'PA_PACE') {
        summary = `${prog.fullName} eligible (Z3-proved): ${code === 0 ? 'PACE' : 'PACENET'} copay $${z3Result.model.prescription_copay_dollars} per prescription.`;
      } else if (prog.code === 'PHL_LOOP') {
        summary = `LOOP eligible (Z3-proved): assessed value cap $${z3Result.model.assessment_cap_dollars}; estimated annual assessment relief $${z3Result.model.benefit_amount_dollars}.`;
      } else if (
        prog.code === 'PHL_TAP' ||
        prog.code === 'PHL_SPLASH' ||
        prog.code === 'PHL_WRAP'
      ) {
        summary = `Philadelphia TAP rules eligible (Z3-proved): income tier ${z3Result.model.tap_tier}; monthly customer payment $${(z3Result.model.tap_monthly_customer_payment_cents / 100).toFixed(2)}; monthly bill relief $${(z3Result.model.tap_monthly_benefit_cents / 100).toFixed(2)}.`;
      } else if (prog.code === 'PHL_UESF') {
        summary = `UESF eligible (Z3-proved): UESF-funded grant $${z3Result.model.benefit_amount_dollars.toFixed(2)}; matching utility credit is not included.`;
      } else {
        const benefitCents =
          z3Result.model.benefit_amount_cents ??
          (z3Result.model.benefit_amount_dollars === null ||
          z3Result.model.benefit_amount_dollars === undefined
            ? 0
            : z3Result.model.benefit_amount_dollars * 100);
        summary = `${prog.fullName} eligible (Z3-proved): estimated benefit $${(benefitCents / 100).toFixed(2)}.`;
      }
    } else if (
      code ===
      {
        PHL_BSRP: 4,
        PHL_LOOP: 6,
        PHL_TAP: 4,
        PHL_SPLASH: 4,
        PHL_WRAP: 4,
        PHL_UESF: 5,
        PHL_TAX_FREEZE: 5,
        PHL_SENIOR_FREEZE: 5,
        PHL_WAGE_TAX_REFUND: 5,
        PA_PACE: 6,
      }[prog.code]
    ) {
      outcome = 'ineligible';
      summary = `${prog.fullName} applies only to ${prog.jurisdictionScope}; case jurisdiction is ${jurisdictionCode} (Z3-proved).`;
    } else if (
      code ===
      {
        PHL_BSRP: 3,
        PHL_LOOP: 5,
        PHL_TAP: 3,
        PHL_SPLASH: 3,
        PHL_WRAP: 3,
        PHL_UESF: 4,
        PHL_TAX_FREEZE: 4,
        PHL_SENIOR_FREEZE: 4,
        PHL_WAGE_TAX_REFUND: 4,
        PA_PACE: 5,
      }[prog.code]
    ) {
      outcome = 'additional_info_needed';
      if (
        !missingInformation.some(
          item => item.item === factCodeByProgram[prog.code],
        )
      ) {
        missingInformation.push({
          item: factCodeByProgram[prog.code],
          reason: 'missing',
          detail: `A required eligibility fact is not verified for ${prog.code}.`,
        });
      }
      summary = `Verified eligibility facts are incomplete or conflicting for ${prog.code}.`;
    } else if (prog.code === 'PHL_WAGE_TAX_REFUND' && code === 7) {
      outcome = 'manual_review_required';
      summary =
        'This Philadelphia Wage Tax refund rule does not cover the claim year; staff review is required.';
    } else if (prog.code === 'PHL_WAGE_TAX_REFUND' && code === 8) {
      outcome = 'ineligible';
      summary =
        'The Philadelphia Wage Tax refund petition was filed after the three-year limit.';
    } else {
      outcome = 'ineligible';
      summary =
        prog.code === 'PHL_SENIOR_FREEZE' && code === 3
          ? 'The senior freeze requires at least 10 years of owner-occupied residence.'
          : prog.code === 'PHL_SENIOR_FREEZE' && code === 1
            ? `Applicant does not meet the ${PHL_PROGRAM_RULES.seniorFreeze.minimumAge}+ age or qualifying surviving-spouse condition, or the primary-residence requirement.`
            : `${prog.fullName} requirements were not met (Z3-proved).`;
    }
  } else if (prog.ruleEngine === 'z3_tax_credit') {
    pathway = 'tax_credit';
    const params = taxCreditParams(prog, profile.qualifyingChildren);
    z3Result = await solver({
      kind: 'tax_credit',
      facts: {
        annualAgiDollars: totalMonthlyIncome * 12,
        annualEarnedDollars: Math.round(effectiveMonthlyEarned) * 12,
        annualInvestmentDollars: Math.round(profile.investmentIncomeAnnual),
        qualifyingChildren: profile.qualifyingChildren,
        ssnVerified: profile.ssnVerified,
      },
      rules: params,
    });

    const code = z3Result?.model?.outcome_code;
    if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
      outcome = 'manual_review_required';
      summary = `Z3 solver could not produce a unique proof for ${prog.code}; routed to staff review.`;
    } else if (code === 0) {
      outcome = 'eligible';
      summary = `${prog.fullName} eligible (Z3-proved): annual income $${totalMonthlyIncome * 12} within statutory limit $${params.incomePhaseOutLimitDollars}.`;
    } else if (code === 1) {
      outcome = 'ineligible';
      summary = `${prog.fullName} requires a verified SSN/TIN under ${prog.authority}.`;
    } else if (code === 2) {
      outcome = 'ineligible';
      summary = `Annual income ($${totalMonthlyIncome * 12}) exceeds ${prog.code} phase-out limit ($${params.incomePhaseOutLimitDollars}).`;
    } else if (code === 3) {
      outcome = 'ineligible';
      summary = `Annual investment income ($${Math.round(profile.investmentIncomeAnnual)}) exceeds the ${prog.code} statutory limit ($${params.investmentIncomeLimitDollars}).`;
    } else if (code === 4) {
      outcome = 'ineligible';
      summary = `${prog.fullName} requires at least one qualifying child.`;
    } else {
      outcome = 'ineligible';
      summary = `${prog.fullName} requires positive annual earned income.`;
    }
  } else if (prog.ruleEngine === 'vita_tax_return') {
    pathway = 'vita_tax_filing';
    const annualIncome = totalMonthlyIncome * 12;
    const cap = prog.annualIncomeCapDollars || 67000;
    z3Result = await solver({
      kind: 'fpl_benefit',
      facts: {
        monthlyIncome: totalMonthlyIncome,
        age: profile.applicantAge,
        hasMinorChild: profile.hasMinorChild,
        agencyFactsVerified: true,
      },
      rules: {
        monthlyFplDollars: Math.round(cap / 12),
        fplPct: 100,
        minAge: 0,
        requiresMinorChild: false,
      },
    });
    const code = z3Result?.model?.outcome_code;
    outcome = code === 0 ? 'eligible' : 'ineligible';
    summary =
      code === 0
        ? `Eligible for VITA free tax preparation (annual income $${annualIncome} <= $${cap} IRS VITA threshold). Proceed in the Tax & VITA workflow.`
        : `Annual income ($${annualIncome}) exceeds the $${cap} IRS VITA income threshold.`;
  } else if (prog.ruleEngine === 'z3_phl_city_id') {
    pathway = 'phl_city_id';
    const residency = resolveVerifiedBooleanFact(
      profile.isPhiladelphiaResident,
      relevantAgencyFacts,
      f =>
        f.factKind === 'residency_verification' &&
        (typeof f.factValue?.isPhiladelphiaResident === 'boolean' ||
          (/phl|philadelphia/i.test(f.factCode) &&
            !/owner|homestead/i.test(f.factCode))),
      'isPhiladelphiaResident',
    );
    const guardian = resolveVerifiedBooleanFact(
      profile.guardianConsentPresent ? true : null,
      relevantAgencyFacts,
      f =>
        f.factKind === 'household_verification' && /guardian/i.test(f.factCode),
      'guardianConsentPresent',
    );
    if (!residency.verified) {
      missingInformation.push({
        item: 'philadelphia_residency',
        reason: 'missing',
        detail:
          'Verify current Philadelphia residency before determining PHL_CITY_ID eligibility (no income or citizenship documentation required).',
      });
    }
    const rules = PHL_LOCAL_RULES_2026.cityId;
    z3Result = await solver({
      kind: 'phl_city_id',
      facts: {
        jurisdictionMatches,
        isPhiladelphiaResident: residency.value,
        residencyVerified: residency.verified,
        age: profile.applicantAge,
        guardianConsentPresent: guardian.verified
          ? guardian.value
          : profile.guardianConsentPresent,
        agencyFactsVerified: missingInformation.length === 0,
        conflictingOrStale,
      },
      rules: {
        minAge: rules.minAge,
        guardianConsentUnderAge: rules.guardianConsentUnderAge,
      },
    });

    const code = z3Result?.model?.outcome_code;
    controllingAuthority = rules.citation;
    if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
      outcome = 'manual_review_required';
      summary =
        'Z3 solver could not produce a unique proof for PHL_CITY_ID; routed to staff review.';
    } else if (code === 5) {
      outcome = 'ineligible';
      summary = `${prog.fullName} applies only to jurisdiction ${prog.jurisdictionScope}; case jurisdiction is ${jurisdictionCode} (Z3-proved).`;
    } else if (code === 0) {
      outcome = 'eligible';
      summary = `PHL City ID eligible (Z3-proved): verified Philadelphia resident, age ${profile.applicantAge} meets minimum age ${rules.minAge} (no income or citizenship test).`;
    } else if (code === 1) {
      outcome = 'ineligible';
      summary =
        'PHL City ID requires current Philadelphia residency under Phila. Code Ch. 21-2700 / Sec. 9-3201(3).';
    } else if (code === 2) {
      outcome = 'ineligible';
      summary = `Applicant age (${profile.applicantAge}) is below the PHL City ID minimum age of ${rules.minAge} (Phila. Municipal ID Regs. Sec. E).`;
    } else if (code === 3) {
      outcome = 'additional_info_needed';
      missingInformation.push({
        item: 'guardian_consent',
        reason: 'missing',
        detail: `Applicant under age ${rules.guardianConsentUnderAge} requires documented parent or legal guardian consent (Phila. Code Sec. 9-3201(4)).`,
      });
      summary = `PHL City ID requires documented parent or legal guardian consent for applicants under age ${rules.guardianConsentUnderAge}.`;
    } else {
      outcome = 'additional_info_needed';
      summary =
        'Verified Philadelphia residency facts are required before determining PHL_CITY_ID eligibility.';
    }
  } else if (prog.ruleEngine === 'z3_phl_homestead') {
    pathway = 'phl_homestead';
    const ownerOcc = resolveVerifiedBooleanFact(
      profile.isOwnerOccupied,
      relevantAgencyFacts,
      f =>
        f.factKind === 'residency_verification' &&
        /owner|homestead|domicile/i.test(f.factCode),
      'isOwnerOccupied',
    );
    if (!ownerOcc.verified) {
      missingInformation.push({
        item: 'owner_occupied_primary_residence',
        reason: 'missing',
        detail:
          'Verify owner-occupied primary residence status with OPA records before determining PHL_HOMESTEAD eligibility.',
      });
    }
    const rules = PHL_LOCAL_RULES_2026.homestead;
    z3Result = await solver({
      kind: 'phl_homestead',
      facts: {
        jurisdictionMatches,
        isOwnerOccupied: ownerOcc.value,
        ownerOccupancyVerified: ownerOcc.verified,
        agencyFactsVerified: missingInformation.length === 0,
        conflictingOrStale,
      },
      rules: {
        exemptionAmountDollars: rules.exemptionAmountDollars,
        exemptionAmountCents: rules.exemptionAmountCents,
      },
    });

    const code = z3Result?.model?.outcome_code;
    const appliedDollars = z3Result?.model?.applied_exemption_dollars ?? 0;
    controllingAuthority = rules.citation;
    if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
      outcome = 'manual_review_required';
      summary =
        'Z3 solver could not produce a unique proof for PHL_HOMESTEAD; routed to staff review.';
    } else if (code === 3) {
      outcome = 'ineligible';
      summary = `${prog.fullName} applies only to jurisdiction ${prog.jurisdictionScope}; case jurisdiction is ${jurisdictionCode} (Z3-proved).`;
    } else if (code === 0) {
      outcome = 'eligible';
      summary = `Philadelphia Homestead Exemption eligible (Z3-proved): owner-occupied primary residence qualifies for $${appliedDollars.toLocaleString('en-US')} assessed value reduction (no income limit).`;
    } else if (code === 1) {
      outcome = 'ineligible';
      summary =
        'Philadelphia Homestead Exemption requires the property to be an owner-occupied primary residence (Phila. Code 19-1301.1(2)(a)).';
    } else {
      outcome = 'additional_info_needed';
      summary =
        'Verified owner-occupancy facts are required before determining PHL_HOMESTEAD eligibility.';
    }
  } else if (prog.ruleEngine === 'z3_phl_birt_exempt') {
    pathway = 'phl_birt_exempt';
    const receipts = resolveVerifiedNumericFact(
      profile.businessGrossReceiptsAnnual,
      relevantAgencyFacts,
      f =>
        f.factKind === 'income_verification' &&
        /birt|gross_receipts|receipts/i.test(f.factCode),
      'annualGrossReceipts',
    );
    const phlBusiness = resolveVerifiedBooleanFact(
      profile.isPhiladelphiaBusiness !== null
        ? profile.isPhiladelphiaBusiness
        : receipts.verified
          ? true
          : null,
      relevantAgencyFacts,
      f =>
        (f.factKind === 'residency_verification' &&
          /birt|business/i.test(f.factCode)) ||
        (f.factKind === 'income_verification' &&
          typeof f.factValue?.isPhiladelphiaBusiness === 'boolean'),
      'isPhiladelphiaBusiness',
    );
    if (!receipts.verified) {
      missingInformation.push({
        item: 'business_gross_receipts_annual',
        reason: 'missing',
        detail:
          'Record verified annual Philadelphia gross receipts before determining PHL_BIRT_EXEMPT eligibility.',
      });
    }
    if (!phlBusiness.verified) {
      missingInformation.push({
        item: 'philadelphia_business_nexus',
        reason: 'missing',
        detail:
          'Verify Philadelphia business activity before determining PHL_BIRT_EXEMPT eligibility.',
      });
    }
    const rules = PHL_LOCAL_RULES_2026.birtExempt;
    z3Result = await solver({
      kind: 'phl_birt_exempt',
      facts: {
        jurisdictionMatches,
        annualGrossReceiptsDollars: receipts.value,
        isPhiladelphiaBusiness: phlBusiness.value,
        businessVerified: phlBusiness.verified,
        grossReceiptsVerified: receipts.verified,
        agencyFactsVerified: missingInformation.length === 0,
        conflictingOrStale,
      },
      rules: {
        grossReceiptsThresholdDollars: rules.grossReceiptsThresholdDollars,
      },
    });

    const code = z3Result?.model?.outcome_code;
    const exemptDollars = z3Result?.model?.exempt_receipts_dollars ?? 0;
    const taxableDollars = z3Result?.model?.taxable_receipts_dollars ?? 0;
    controllingAuthority = rules.citation;
    if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
      outcome = 'manual_review_required';
      summary =
        'Z3 solver could not produce a unique proof for PHL_BIRT_EXEMPT; routed to staff review.';
    } else if (code === 4) {
      outcome = 'ineligible';
      summary = `${prog.fullName} applies only to jurisdiction ${prog.jurisdictionScope}; case jurisdiction is ${jurisdictionCode} (Z3-proved).`;
    } else if (code === 0) {
      outcome = 'eligible';
      summary = `Philadelphia BIRT Small Business Exemption eligible (Z3-proved): annual gross receipts ($${receipts.value.toLocaleString('en-US')}) are within the $${rules.grossReceiptsThresholdDollars.toLocaleString('en-US')} exemption threshold ($${exemptDollars.toLocaleString('en-US')} exempt, $0 taxable).`;
    } else if (code === 1) {
      outcome = 'ineligible';
      summary = `Annual Philadelphia gross receipts ($${receipts.value.toLocaleString('en-US')}) exceed the $${rules.grossReceiptsThresholdDollars.toLocaleString('en-US')} BIRT full-exemption threshold ($${exemptDollars.toLocaleString('en-US')} exempt, $${taxableDollars.toLocaleString('en-US')} taxable above threshold).`;
    } else if (code === 2) {
      outcome = 'ineligible';
      summary =
        'PHL_BIRT_EXEMPT applies only to businesses operating in the City of Philadelphia (Phila. Code 19-2601).';
    } else {
      outcome = 'additional_info_needed';
      summary =
        'Verified annual Philadelphia gross receipts are required before determining PHL_BIRT_EXEMPT eligibility.';
    }
  } else {
    // z3_fpl_benefit
    pathway = 'fpl_benefit';
    const fplPct =
      prog.code === 'CHIP' ? jurisdictionPkg.chipFplPct : prog.fplPct || 150;
    z3Result = await solver({
      kind: 'fpl_benefit',
      facts: {
        monthlyIncome: totalMonthlyIncome,
        age: profile.applicantAge,
        hasMinorChild: profile.hasMinorChild || profile.qualifyingChildren > 0,
        agencyFactsVerified: missingInformation.length === 0,
      },
      rules: {
        monthlyFplDollars: fplDollars,
        fplPct,
        minAge: prog.minAge ?? 0,
        requiresMinorChild: Boolean(prog.requiresMinorChild),
      },
    });

    const code = z3Result?.model?.outcome_code;
    const limit = z3Result?.model?.income_limit_dollars;
    if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
      outcome = 'manual_review_required';
      summary = `Z3 solver could not produce a unique proof for ${prog.code}; routed to staff review.`;
    } else if (code === 0) {
      outcome = 'eligible';
      summary = `${prog.fullName} eligible (Z3-proved): monthly income $${totalMonthlyIncome} <= $${limit} (${fplPct}% FPL in ${jurisdictionCode}).`;
    } else if (code === 1) {
      outcome = 'ineligible';
      summary = `Monthly income ($${totalMonthlyIncome}) exceeds ${prog.code} limit of $${limit} (${fplPct}% FPL).`;
    } else if (code === 2) {
      outcome = 'ineligible';
      summary = `Applicant age (${profile.applicantAge}) does not meet the ${prog.code} minimum age of ${prog.minAge}.`;
    } else if (code === 3) {
      outcome = 'ineligible';
      summary = `${prog.fullName} requires a qualifying minor child in the household.`;
    } else {
      outcome = 'additional_info_needed';
      summary = `Additional verified facts needed before determining ${prog.code}.`;
    }
  }

  const z3Proof = z3Result
    ? {
        solverVersion: z3Result.solver || null,
        status: z3Result.status,
        uniqueness: z3Result.uniqueness || null,
        proofVerified:
          z3Result.status === 'sat' && z3Result.uniqueness === 'unsat',
        model: z3Result.model || null,
        smtlibPreview:
          typeof z3Result.smtlib === 'string'
            ? z3Result.smtlib.slice(0, 1200)
            : null,
      }
    : null;

  const determination = await persistDetermination(q, {
    caseId,
    programCode: prog.code,
    jurisdictionCode,
    pathway,
    outcome,
    controllingAuthority,
    rulePackageVersion: RULE_PACKAGE_VERSION,
    sourcesChecked,
    z3Proof,
    missingInformation,
    summary,
    actor,
  });

  return {determination, adminExclusions};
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
  await audit(
    q,
    rec.actor,
    'EX_PARTE_DETERMINATION_RUN',
    redactAuditDetail({
      id: 'D-' + row.id,
      caseId: rec.caseId,
      programCode: rec.programCode,
      jurisdictionCode: rec.jurisdictionCode,
      pathway: rec.pathway,
      outcome: rec.outcome,
      rulePackageVersion: rec.rulePackageVersion,
      z3Verified: Boolean(rec.z3Proof?.proofVerified),
    }),
  );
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
    .filter(
      r =>
        !allowedProgramKeys ||
        allowedProgramKeys.includes(r.program_code.toLowerCase()),
    )
    .map(formatDeterminationRow);
}
