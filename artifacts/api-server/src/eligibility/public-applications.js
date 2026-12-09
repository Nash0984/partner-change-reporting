// Public (no-sign-in) multi-benefit and individual-program eligibility screening
// and direct application submission workflows. Uses the live Z3 solver and
// persists submitted applications directly into the agency database so staff
// can review them in Eligibility screening and Ex parte renewals with zero re-entry.
import crypto from 'node:crypto';
import { audit } from '../partner-reporting/audit-log.js';
import { isStorableText } from '../partner-reporting/rules.js';
import {
  PHL_LOCAL_RULES_2026,
  PROGRAM_CATALOG,
  RULE_PACKAGE_VERSION,
  SNAP_RULES_2026,
  findProgram,
  monthlyFplDollars,
  normalizeJurisdictionCode,
  redactAuditDetail,
  resolveJurisdictionPackage,
} from './program-catalog.js';
import { validateProfileInput } from './ex-parte-engine.js';
import {
  filterProgramsForScope,
  jurisdictionMatchesScope,
  validateJurisdictionAgainstScope,
  validateProgramAgainstScope,
} from './instance-scope.js';
import { runZ3 } from './z3-engine.js';

export const PUBLIC_APPLICATIONS_SCHEMA = [
  `create table if not exists benefit_applications (
     id serial primary key,
     case_id text not null,
     application_kind text not null check (application_kind in ('multi_benefit', 'single_program')),
     selected_programs jsonb not null,
     jurisdiction_code text not null,
     applicant_name text not null,
     preferred_contact_method text not null check (preferred_contact_method in ('email', 'phone', 'mail', 'none')),
     contact_value text,
     household_snapshot jsonb not null,
     screening_results jsonb not null,
     attestation_signed_by text not null,
     attested_at timestamptz not null default now(),
     status text not null default 'submitted' check (status in ('submitted', 'in_review', 'approved', 'returned')),
     created_at timestamptz not null default now())`,
  `create index if not exists benefit_applications_created on benefit_applications (created_at desc, id desc)`,
  `create index if not exists benefit_applications_case on benefit_applications (case_id)`,
];

const CONTACT_METHODS = new Set(['email', 'phone', 'mail', 'none']);

function normalizeProfileSnapshot(body = {}) {
  const jurisdictionCode = normalizeJurisdictionCode(body.jurisdictionCode || 'US');
  return {
    jurisdictionCode,
    pathway: body.pathway === 'non_magi' ? 'non_magi' : 'magi',
    medicaidCategory: body.medicaidCategory || 'adult_expansion',
    householdSize: Number.isInteger(body.householdSize) ? body.householdSize : 1,
    applicantAge: Number.isInteger(body.applicantAge) ? body.applicantAge : 30,
    monthlyEarnedIncome: Number(body.monthlyEarnedIncome) || 0,
    monthlyUnearnedIncome: Number(body.monthlyUnearnedIncome) || 0,
    countableResources: Number(body.countableResources) || 0,
    dependentCareExpenses: Number(body.dependentCareExpenses) || 0,
    medicalExpenses: Number(body.medicalExpenses) || 0,
    shelterCosts: Number(body.shelterCosts) || 0,
    hasMinorChild: Boolean(body.hasMinorChild),
    isPregnant: Boolean(body.isPregnant),
    hasDisability: Boolean(body.hasDisability),
    medicareEnrolled: Boolean(body.medicareEnrolled),
    ssiRecipient: Boolean(body.ssiRecipient),
    mandatoryGroup: Boolean(body.mandatoryGroup),
    categoricallyEligible: Boolean(body.categoricallyEligible),
    ssnVerified: body.ssnVerified !== undefined ? Boolean(body.ssnVerified) : true,
    investmentIncomeAnnual: Number(body.investmentIncomeAnnual) || 0,
    qualifyingChildren: Number.isInteger(body.qualifyingChildren) ? body.qualifyingChildren : 0,
    isPhiladelphiaResident:
      body.isPhiladelphiaResident !== undefined
        ? body.isPhiladelphiaResident
        : jurisdictionCode === 'US-PA-PHL'
          ? true
          : null,
    guardianConsentPresent: Boolean(body.guardianConsentPresent),
    isOwnerOccupied: body.isOwnerOccupied !== undefined ? body.isOwnerOccupied : null,
    isPhiladelphiaBusiness: body.isPhiladelphiaBusiness !== undefined ? body.isPhiladelphiaBusiness : null,
    businessGrossReceiptsAnnual:
      body.businessGrossReceiptsAnnual !== undefined && body.businessGrossReceiptsAnnual !== null
        ? Number(body.businessGrossReceiptsAnnual)
        : null,
  };
}

function taxCreditParams(programDef, qualifyingChildren) {
  const kids = Math.min(3, Math.max(0, Number(qualifyingChildren) || 0));
  if (programDef.creditType === 'eitc' || programDef.creditType === 'state_eitc') {
    const eitcLimits = [19104, 50434, 57310, 61555];
    return {
      incomePhaseOutLimitDollars: programDef.annualIncomeCapDollars || eitcLimits[kids],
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

async function evaluateProgramPublic(prog, profile, jurisdictionPkg, solver = runZ3) {
  const jurisdictionCode = profile.jurisdictionCode;
  const totalMonthlyIncome = Math.round(profile.monthlyEarnedIncome + profile.monthlyUnearnedIncome);
  const fplDollars = monthlyFplDollars(profile.householdSize, jurisdictionCode);

  const z3HandlesJurisdiction =
    prog.ruleEngine === 'z3_phl_city_id'
    || prog.ruleEngine === 'z3_phl_homestead'
    || prog.ruleEngine === 'z3_phl_birt_exempt';

  if (!jurisdictionMatchesScope(jurisdictionCode, prog.jurisdictionScope) && !z3HandlesJurisdiction) {
    return {
      programCode: prog.code,
      programKey: prog.key,
      label: prog.label,
      fullName: prog.fullName,
      agency: prog.agency,
      category: prog.category,
      authority: prog.authority,
      pathway: 'jurisdiction_scope',
      outcome: 'ineligible',
      summary: `${prog.fullName} applies only to ${prog.jurisdictionScope}; selected jurisdiction is ${jurisdictionCode}.`,
      z3Verified: false,
    };
  }

  let z3Result = null;
  let pathway = profile.pathway;
  let outcome = 'additional_info_needed';
  let summary = '';
  let estimatedMonthlyAllotment = null;

  if (prog.ruleEngine === 'z3_medicaid' || prog.ruleEngine === 'z3_medicaid_non_magi') {
    const useNonMagi =
      prog.ruleEngine === 'z3_medicaid_non_magi'
      || profile.pathway === 'non_magi'
      || profile.ssiRecipient
      || profile.applicantAge >= 65
      || profile.medicareEnrolled
      || ['aged', 'blind', 'disabled', 'ssi_linked'].includes(profile.medicaidCategory);

    if (useNonMagi) {
      pathway = 'non_magi';
      const isCouple = profile.householdSize >= 2;
      const resourceLimitDollars = isCouple
        ? jurisdictionPkg.medicaidNonMagiResourceCouple
        : jurisdictionPkg.medicaidNonMagiResourceIndividual;
      const incomeLimitDollars = Math.round((fplDollars * jurisdictionPkg.medicaidNonMagiFplPct) / 100);
      const qualifyingCategory =
        profile.applicantAge >= 65
        || profile.hasDisability
        || profile.ssiRecipient
        || profile.medicareEnrolled
        || ['aged', 'blind', 'disabled', 'ssi_linked'].includes(profile.medicaidCategory);

      z3Result = await solver({
        kind: 'medicaid_non_magi',
        facts: {
          monthlyIncome: totalMonthlyIncome,
          countableResources: Math.round(profile.countableResources),
          ssiRecipient: profile.ssiRecipient,
          qualifyingCategory,
          agencyFactsVerified: true,
          conflictingOrStale: false,
        },
        rules: { incomeLimitDollars, resourceLimitDollars },
      });
      const code = z3Result?.model?.outcome_code;
      if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
        outcome = 'manual_review_required';
        summary = 'Routed to agency eligibility review.';
      } else if (code === 0 || code === 1) {
        outcome = 'eligible';
        summary = code === 1
          ? 'Appears eligible via Non-MAGI SSI categorical link.'
          : `Appears eligible via Non-MAGI pathway (income $${totalMonthlyIncome} <= $${incomeLimitDollars}).`;
      } else if (code === 2) {
        outcome = 'ineligible';
        summary = `Monthly income ($${totalMonthlyIncome}) exceeds the ${jurisdictionCode} Non-MAGI limit ($${incomeLimitDollars}).`;
      } else if (code === 3) {
        outcome = 'ineligible';
        summary = `Countable resources ($${Math.round(profile.countableResources)}) exceed the ${jurisdictionCode} limit ($${resourceLimitDollars}).`;
      } else {
        outcome = 'ineligible';
        summary = 'Requires an Aged, Blind, Disabled, or SSI qualifying category.';
      }
    } else {
      pathway = 'magi';
      const baseFplPct =
        profile.isPregnant || profile.medicaidCategory === 'pregnant'
          ? jurisdictionPkg.medicaidPregnantFplPct
          : profile.applicantAge < 19 || profile.medicaidCategory === 'child'
            ? jurisdictionPkg.medicaidChildFplPct
            : jurisdictionPkg.medicaidAdultFplPct;
      z3Result = await solver({
        kind: 'medicaid_magi',
        facts: {
          monthlyIncome: totalMonthlyIncome,
          adminExcluded: false,
          agencyFactsVerified: true,
          conflictingOrStale: false,
        },
        rules: { monthlyFplDollars: fplDollars, baseFplPct },
      });
      const code = z3Result?.model?.outcome_code;
      const effLimit = z3Result?.model?.income_limit_dollars;
      if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
        outcome = 'manual_review_required';
        summary = 'Routed to agency eligibility review.';
      } else if (code === 0 || code === 1) {
        outcome = 'eligible';
        summary = `Appears eligible for MAGI Medicaid (monthly income $${totalMonthlyIncome} <= $${effLimit} at ${baseFplPct + 5}% FPL including 5% disregard).`;
      } else {
        outcome = 'ineligible';
        summary = `Monthly MAGI income ($${totalMonthlyIncome}) exceeds the ${jurisdictionCode} limit ($${effLimit}).`;
      }
    }
  } else if (prog.ruleEngine === 'z3_snap') {
    pathway = 'snap';
    const hasElderlyOrDisabledMember = profile.applicantAge >= 60 || profile.hasDisability || profile.ssiRecipient;
    const bbceGrossOverride =
      jurisdictionPkg.snapBbceGrossFplPct > 130
        ? Math.round((fplDollars * jurisdictionPkg.snapBbceGrossFplPct) / 100)
        : undefined;
    z3Result = await solver({
      kind: 'snap_benefit',
      facts: {
        householdSize: profile.householdSize,
        earnedIncome: Math.round(profile.monthlyEarnedIncome),
        unearnedIncome: Math.round(profile.monthlyUnearnedIncome),
        dependentCare: Math.round(profile.dependentCareExpenses),
        medicalExpenses: Math.round(profile.medicalExpenses),
        shelterCosts: Math.round(profile.shelterCosts),
        hasElderlyOrDisabledMember,
        categoricallyEligible: profile.categoricallyEligible || profile.ssiRecipient,
        initialMonth: false,
      },
      rules: { ...SNAP_RULES_2026, grossLimitOverride: bbceGrossOverride },
    });
    const code = z3Result?.model?.outcome_code;
    if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
      outcome = 'manual_review_required';
      summary = 'Routed to agency SNAP review.';
    } else if (code === 0) {
      outcome = 'eligible';
      estimatedMonthlyAllotment = Number(z3Result.model.benefit) || 0;
      summary = `Appears eligible for SNAP (estimated monthly allotment $${estimatedMonthlyAllotment}).`;
    } else if (code === 1) {
      outcome = 'ineligible';
      summary = `Gross monthly income ($${totalMonthlyIncome}) exceeds the ${jurisdictionCode} SNAP gross limit.`;
    } else {
      outcome = 'ineligible';
      summary = 'Net income exceeds the SNAP allotment threshold.';
    }
  } else if (prog.ruleEngine === 'z3_tax_credit') {
    pathway = 'tax_credit';
    const params = taxCreditParams(prog, profile.qualifyingChildren);
    z3Result = await solver({
      kind: 'tax_credit',
      facts: {
        annualAgiDollars: totalMonthlyIncome * 12,
        annualEarnedDollars: Math.round(profile.monthlyEarnedIncome) * 12,
        annualInvestmentDollars: Math.round(profile.investmentIncomeAnnual),
        qualifyingChildren: profile.qualifyingChildren,
        ssnVerified: profile.ssnVerified,
      },
      rules: params,
    });
    const code = z3Result?.model?.outcome_code;
    if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
      outcome = 'manual_review_required';
      summary = 'Routed to tax review.';
    } else if (code === 0) {
      outcome = 'eligible';
      summary = `Appears eligible for ${prog.label} (annual income $${(totalMonthlyIncome * 12).toLocaleString('en-US')} within $${params.incomePhaseOutLimitDollars.toLocaleString('en-US')} limit).`;
    } else if (code === 4) {
      outcome = 'ineligible';
      summary = `${prog.label} requires at least one qualifying child.`;
    } else if (code === 5) {
      outcome = 'ineligible';
      summary = `${prog.label} requires earned income.`;
    } else {
      outcome = 'ineligible';
      summary = `Does not meet ${prog.label} statutory income or filing limits.`;
    }
  } else if (prog.ruleEngine === 'vita_tax_return') {
    pathway = 'vita_tax_filing';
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
    if (z3Result?.status === 'sat' && z3Result?.uniqueness === 'unsat' && code === 0) {
      outcome = 'eligible';
      summary = `Appears eligible for free VITA tax preparation (annual income $${(totalMonthlyIncome * 12).toLocaleString('en-US')} <= $${cap.toLocaleString('en-US')}).`;
    } else {
      outcome = 'ineligible';
      summary = `Annual income exceeds the VITA free tax preparation cap ($${cap.toLocaleString('en-US')}).`;
    }
  } else if (prog.ruleEngine === 'z3_phl_city_id') {
    pathway = 'phl_city_id';
    const rules = PHL_LOCAL_RULES_2026.cityId;
    const isResident = profile.isPhiladelphiaResident ?? jurisdictionCode === 'US-PA-PHL';
    z3Result = await solver({
      kind: 'phl_city_id',
      facts: {
        jurisdictionMatches: jurisdictionCode === 'US-PA-PHL',
        isPhiladelphiaResident: Boolean(isResident),
        residencyVerified: typeof isResident === 'boolean',
        age: profile.applicantAge,
        guardianConsentPresent: profile.guardianConsentPresent,
        agencyFactsVerified: true,
        conflictingOrStale: false,
      },
      rules: { minAge: rules.minAge, guardianConsentUnderAge: rules.guardianConsentUnderAge },
    });
    const code = z3Result?.model?.outcome_code;
    if (z3Result?.status === 'sat' && z3Result?.uniqueness === 'unsat' && code === 0) {
      outcome = 'eligible';
      summary = 'Appears eligible for Philadelphia City ID (no income or citizenship test).';
    } else if (code === 1) {
      outcome = 'ineligible';
      summary = 'Applies to Philadelphia residents.';
    } else if (code === 2) {
      outcome = 'ineligible';
      summary = `Applicant must be at least age ${rules.minAge}.`;
    } else if (code === 3) {
      outcome = 'additional_info_needed';
      summary = 'Guardian consent is required for applicants under age 14.';
    } else {
      outcome = 'ineligible';
      summary = 'Applies only in the City of Philadelphia (US-PA-PHL).';
    }
  } else if (prog.ruleEngine === 'z3_phl_homestead') {
    pathway = 'phl_homestead';
    const rules = PHL_LOCAL_RULES_2026.homestead;
    z3Result = await solver({
      kind: 'phl_homestead',
      facts: {
        jurisdictionMatches: jurisdictionCode === 'US-PA-PHL',
        isPhiladelphiaResident: Boolean(profile.isPhiladelphiaResident ?? jurisdictionCode === 'US-PA-PHL'),
        residencyVerified: true,
        isOwnerOccupied: Boolean(profile.isOwnerOccupied),
        ownerOccupancyVerified: typeof profile.isOwnerOccupied === 'boolean',
        agencyFactsVerified: true,
        conflictingOrStale: false,
      },
      rules: { exemptionAmountDollars: rules.exemptionAmountDollars },
    });
    const code = z3Result?.model?.outcome_code;
    if (z3Result?.status === 'sat' && z3Result?.uniqueness === 'unsat' && code === 0) {
      outcome = 'eligible';
      summary = `Appears eligible for Philadelphia Homestead Exemption ($${rules.exemptionAmountDollars.toLocaleString('en-US')} assessment reduction).`;
    } else if (code === 3) {
      outcome = 'additional_info_needed';
      summary = 'Confirm whether you own and occupy the Philadelphia residence as your primary home.';
    } else {
      outcome = 'ineligible';
      summary = 'Requires an owner-occupied primary residence in Philadelphia (US-PA-PHL).';
    }
  } else if (prog.ruleEngine === 'z3_phl_birt_exempt') {
    pathway = 'phl_birt_exempt';
    const rules = PHL_LOCAL_RULES_2026.birtExempt;
    const receipts = profile.businessGrossReceiptsAnnual;
    z3Result = await solver({
      kind: 'phl_birt_exempt',
      facts: {
        jurisdictionMatches: jurisdictionCode === 'US-PA-PHL',
        isPhiladelphiaBusiness: Boolean(profile.isPhiladelphiaBusiness),
        businessVerified: typeof profile.isPhiladelphiaBusiness === 'boolean',
        grossReceiptsAnnualDollars: receipts ?? 0,
        grossReceiptsVerified: typeof receipts === 'number',
        agencyFactsVerified: true,
        conflictingOrStale: false,
      },
      rules: { grossReceiptsThresholdDollars: rules.grossReceiptsThresholdDollars },
    });
    const code = z3Result?.model?.outcome_code;
    if (z3Result?.status === 'sat' && z3Result?.uniqueness === 'unsat' && code === 0) {
      outcome = 'eligible';
      summary = `Appears eligible for Philadelphia BIRT Small Business Exemption (receipts within $${rules.grossReceiptsThresholdDollars.toLocaleString('en-US')}).`;
    } else if (code === 3) {
      outcome = 'additional_info_needed';
      summary = 'Confirm whether you operate a Philadelphia business and enter annual gross receipts.';
    } else {
      outcome = 'ineligible';
      summary = 'Applies to Philadelphia businesses with annual gross receipts of $100,000 or less.';
    }
  } else {
    pathway = 'fpl_benefit';
    const fplPct = prog.code === 'CHIP' ? jurisdictionPkg.chipFplPct : (prog.fplPct || 150);
    z3Result = await solver({
      kind: 'fpl_benefit',
      facts: {
        monthlyIncome: totalMonthlyIncome,
        age: profile.applicantAge,
        hasMinorChild: profile.hasMinorChild || profile.qualifyingChildren > 0,
        agencyFactsVerified: true,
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
      summary = 'Routed to agency eligibility review.';
    } else if (code === 0) {
      outcome = 'eligible';
      summary = `Appears eligible for ${prog.label} (monthly income $${totalMonthlyIncome} <= $${limit} at ${fplPct}% FPL).`;
    } else if (code === 1) {
      outcome = 'ineligible';
      summary = `Monthly income ($${totalMonthlyIncome}) exceeds ${prog.label} limit ($${limit}).`;
    } else if (code === 2) {
      outcome = 'ineligible';
      summary = `${prog.label} requires minimum age ${prog.minAge}.`;
    } else {
      outcome = 'ineligible';
      summary = `${prog.label} requires a qualifying minor child in the household.`;
    }
  }

  return {
    programCode: prog.code,
    programKey: prog.key,
    label: prog.label,
    fullName: prog.fullName,
    agency: prog.agency,
    category: prog.category,
    authority: prog.authority,
    pathway,
    outcome,
    summary,
    z3Verified: Boolean(z3Result && z3Result.status === 'sat' && z3Result.uniqueness === 'unsat'),
    ...(estimatedMonthlyAllotment !== null ? { estimatedMonthlyAllotment } : {}),
  };
}

export async function screenPublicEligibility(body, solver = runZ3, instanceScope = null) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { errorStatus: 422, error: 'Send a JSON object with profile facts.' };
  }
  const profileInput = body.profile && typeof body.profile === 'object' ? body.profile : body;
  const effectiveInput =
    instanceScope?.locked && !profileInput.jurisdictionCode
      ? { ...profileInput, jurisdictionCode: instanceScope.jurisdictionCode }
      : profileInput;
  const problems = validateProfileInput(effectiveInput);
  if (problems.length) {
    return { errorStatus: 422, error: problems[0], details: problems };
  }
  const profile = normalizeProfileSnapshot(effectiveInput);
  const jurisdictionProblem = validateJurisdictionAgainstScope(instanceScope, profile.jurisdictionCode);
  if (jurisdictionProblem) {
    return { errorStatus: 422, error: jurisdictionProblem };
  }
  const jurisdictionPkg = resolveJurisdictionPackage(profile.jurisdictionCode);

  let targetPrograms;
  if (Array.isArray(body.programCodes) && body.programCodes.length > 0) {
    targetPrograms = [];
    for (const raw of body.programCodes) {
      const found = findProgram(raw);
      if (!found) {
        return { errorStatus: 422, error: `Unknown programCode "${raw}".` };
      }
      const progProblem = validateProgramAgainstScope(instanceScope, found.code, profile.jurisdictionCode);
      if (progProblem) {
        return { errorStatus: 422, error: progProblem };
      }
      if (!targetPrograms.some((p) => p.code === found.code)) {
        targetPrograms.push(found);
      }
    }
  } else {
    targetPrograms = filterProgramsForScope(instanceScope, profile.jurisdictionCode);
  }

  const results = [];
  for (const prog of targetPrograms) {
    results.push(await evaluateProgramPublic(prog, profile, jurisdictionPkg, solver));
  }

  const eligiblePrograms = results.filter((r) => r.outcome === 'eligible');
  const actionNeededPrograms = results.filter((r) => r.outcome === 'additional_info_needed' || r.outcome === 'manual_review_required');

  return {
    rulePackageVersion: RULE_PACKAGE_VERSION,
    jurisdictionCode: profile.jurisdictionCode,
    evaluatedCount: results.length,
    eligibleCount: eligiblePrograms.length,
    actionNeededCount: actionNeededPrograms.length,
    results,
  };
}

export function validatePublicApplicationInput(body) {
  const problems = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return ['Send a JSON object for the benefit application.'];
  }
  if (!['multi_benefit', 'single_program'].includes(body.applicationKind)) {
    problems.push('applicationKind must be "multi_benefit" or "single_program".');
  }
  if (!Array.isArray(body.selectedPrograms) || body.selectedPrograms.length === 0 || body.selectedPrograms.length > 41) {
    problems.push('Choose at least one program to apply for.');
  } else {
    for (const code of body.selectedPrograms) {
      if (!findProgram(code)) {
        problems.push(`Unknown program "${code}".`);
        break;
      }
    }
  }
  if (!body.profile || typeof body.profile !== 'object' || Array.isArray(body.profile)) {
    problems.push('Household screening profile is required.');
  } else {
    problems.push(...validateProfileInput(body.profile));
  }
  if (typeof body.applicantName !== 'string' || !isStorableText(body.applicantName) || !body.applicantName.trim() || body.applicantName.trim().length > 120) {
    problems.push('Enter the applicant full name (1 to 120 characters).');
  }
  if (!CONTACT_METHODS.has(body.preferredContactMethod)) {
    problems.push('preferredContactMethod must be email, phone, mail, or none.');
  }
  if (body.preferredContactMethod && body.preferredContactMethod !== 'none') {
    if (typeof body.contactValue !== 'string' || !isStorableText(body.contactValue) || !body.contactValue.trim() || body.contactValue.trim().length > 200) {
      problems.push('Enter your contact details for the selected contact method (1 to 200 characters).');
    }
  }
  if (body.attestationAccepted !== true) {
    problems.push('Confirm the application attestation before submitting.');
  }
  if (typeof body.attestationSignedBy !== 'string' || !isStorableText(body.attestationSignedBy) || !body.attestationSignedBy.trim() || body.attestationSignedBy.trim().length > 120) {
    problems.push('Type your full name to sign the application attestation.');
  }
  return problems;
}

async function ensureApplicationsTable(q) {
  for (const stmt of PUBLIC_APPLICATIONS_SCHEMA) {
    await q(stmt);
  }
}

export async function submitPublicApplication(q, body, solver = runZ3, instanceScope = null) {
  const problems = validatePublicApplicationInput(body);
  if (problems.length) {
    return { errorStatus: 422, error: problems[0], details: problems };
  }

  await ensureApplicationsTable(q);

  const normalizedPrograms = Array.from(
    new Set(body.selectedPrograms.map((raw) => findProgram(raw).code)),
  );
  const profile = normalizeProfileSnapshot(
    instanceScope?.locked && !body.profile.jurisdictionCode
      ? { ...body.profile, jurisdictionCode: instanceScope.jurisdictionCode }
      : body.profile,
  );
  const jurisdictionProblem = validateJurisdictionAgainstScope(instanceScope, profile.jurisdictionCode);
  if (jurisdictionProblem) {
    return { errorStatus: 422, error: jurisdictionProblem };
  }
  for (const code of normalizedPrograms) {
    const progProblem = validateProgramAgainstScope(instanceScope, code, profile.jurisdictionCode);
    if (progProblem) {
      return { errorStatus: 422, error: progProblem };
    }
  }
  const screen = await screenPublicEligibility(
    { profile, programCodes: normalizedPrograms },
    solver,
    instanceScope,
  );
  if (screen.errorStatus) return screen;

  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const caseId = `APP-${datePart}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const contactValue =
    body.preferredContactMethod === 'none'
      ? null
      : body.contactValue.trim();

  const appRows = await q(
    `insert into benefit_applications (
       case_id, application_kind, selected_programs, jurisdiction_code,
       applicant_name, preferred_contact_method, contact_value,
       household_snapshot, screening_results, attestation_signed_by)
     values ($1,$2,$3::jsonb,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10)
     returning *`,
    [
      caseId,
      body.applicationKind,
      JSON.stringify(normalizedPrograms),
      profile.jurisdictionCode,
      body.applicantName.trim(),
      body.preferredContactMethod,
      contactValue,
      JSON.stringify(profile),
      JSON.stringify(screen.results),
      body.attestationSignedBy.trim(),
    ],
  );

  // Sync the applicant's household facts directly into case_eligibility_profiles so staff
  // can immediately run ex parte verification or screening with zero duplicate entry.
  await q(
    `insert into case_eligibility_profiles (
       case_id, jurisdiction_code, pathway, medicaid_category, household_size, applicant_age,
       monthly_earned_income, monthly_unearned_income, countable_resources, dependent_care_expenses,
       medical_expenses, shelter_costs, has_minor_child, is_pregnant, has_disability,
       medicare_enrolled, ssi_recipient, mandatory_group, categorically_eligible, ssn_verified,
       investment_income_annual, qualifying_children, is_philadelphia_resident, guardian_consent_present,
       is_owner_occupied, is_philadelphia_business, business_gross_receipts_annual, updated_at, updated_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,now(),'applicant:public')
     on conflict (case_id) do nothing`,
    [
      caseId,
      profile.jurisdictionCode,
      profile.pathway,
      profile.medicaidCategory,
      profile.householdSize,
      profile.applicantAge,
      profile.monthlyEarnedIncome,
      profile.monthlyUnearnedIncome,
      profile.countableResources,
      profile.dependentCareExpenses,
      profile.medicalExpenses,
      profile.shelterCosts,
      profile.hasMinorChild,
      profile.isPregnant,
      profile.hasDisability,
      profile.medicareEnrolled,
      profile.ssiRecipient,
      profile.mandatoryGroup,
      profile.categoricallyEligible,
      profile.ssnVerified,
      profile.investmentIncomeAnnual,
      profile.qualifyingChildren,
      profile.isPhiladelphiaResident,
      profile.guardianConsentPresent,
      profile.isOwnerOccupied,
      profile.isPhiladelphiaBusiness,
      profile.businessGrossReceiptsAnnual,
    ],
  );

  const row = appRows[0];
  await audit(q, 'applicant:public', 'PUBLIC_APPLICATION_SUBMITTED', redactAuditDetail({
    id: 'BA-' + row.id,
    caseId,
    applicationKind: row.application_kind,
    programCount: normalizedPrograms.length,
    selectedPrograms: normalizedPrograms,
    jurisdictionCode: profile.jurisdictionCode,
  }));

  return {
    application: {
      id: 'BA-' + row.id,
      caseId: row.case_id,
      applicationKind: row.application_kind,
      selectedPrograms: row.selected_programs,
      jurisdictionCode: row.jurisdiction_code,
      preferredContactMethod: row.preferred_contact_method,
      status: row.status,
      screeningResults: row.screening_results,
      submittedAt: row.created_at,
    },
  };
}

export async function listStaffApplications(q, staff) {
  await ensureApplicationsTable(q);
  const rows = await q(
    'select * from benefit_applications order by created_at desc, id desc limit 50',
  );
  const isAdmin = staff.role === 'admin';
  const allowedKeys = new Set(Array.isArray(staff.programs) ? staff.programs : []);

  return rows
    .map((r) => {
      const selected = Array.isArray(r.selected_programs) ? r.selected_programs : [];
      const visibleSelected = isAdmin
        ? selected
        : selected.filter((code) => {
            const p = findProgram(code);
            return p && allowedKeys.has(p.key);
          });
      if (!isAdmin && visibleSelected.length === 0) return null;
      const results = Array.isArray(r.screening_results) ? r.screening_results : [];
      const visibleResults = isAdmin
        ? results
        : results.filter((res) => allowedKeys.has(String(res.programKey || '').toLowerCase()));
      return {
        id: 'BA-' + r.id,
        caseId: r.case_id,
        applicationKind: r.application_kind,
        selectedPrograms: visibleSelected,
        jurisdictionCode: r.jurisdiction_code,
        applicantName: r.applicant_name,
        preferredContactMethod: r.preferred_contact_method,
        status: r.status,
        screeningResults: visibleResults,
        submittedAt: r.created_at,
      };
    })
    .filter(Boolean);
}
