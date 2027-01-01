// Program-specific Z3 eligibility evaluators and verified-fact conflict detection.
import {
  canonicalValueSignature,
  findAgencyFactSchema,
  findVerifiedStructuredFact,
  getAgencyFactSchemas,
  isValidIsoDate,
} from './agency-fact-schemas.js';
import {
  PHL_LOCAL_RULES_2026,
  PHL_PROGRAM_RULES,
} from './figures-missing-from-shared-rules.js';
import {
  TWINS_COULD_FIT,
  decideByIncome,
  highestPregnancyPercent,
} from './income-programs.js';
import {
  AGENCY_ADMIN_EXCLUSIONS,
  RULE_PACKAGE_VERSION,
} from './program-catalog.js';
import {
  MissingSharedFigure,
  SNAP_ALLOTMENT_AREAS,
  figure,
  sharedFiguresOn,
} from './shared-rule-figures.js';
import {decideStateEitc, decideTaxCredit} from './tax-credits.js';
import {evaluatePolicyDecision} from './policy-engine.js';
import {runZ3} from './z3-engine.js';

export function collectAdminExclusions(profile, agencyFacts) {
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

// 42 CFR 435.603(d)(4) takes 5 percentage points off income only for the MAGI group with the highest income standard
// the person could qualify under. This picks that one group, so the disregard is counted once.
export const MAGI_DISREGARD_PERCENT = 5;

const isPregnant = profile =>
  Boolean(profile.isPregnant) || profile.medicaidCategory === 'pregnant';

function resolveMedicaidMagiFplPct(profile, standards) {
  const byAge = magiPercentForAge(profile, standards);
  const percent = isPregnant(profile)
    ? Math.max(standards.pregnant, byAge ?? 0)
    : byAge;
  if (percent === null) {
    throw new MissingSharedFigure('This jurisdiction has no adult group.');
  }
  return percent;
}

function magiPercentForAge(profile, standards) {
  const {applicantAge} = profile;
  if (applicantAge < 1) return standards.children.under1;
  if (applicantAge < 6) return standards.children.age1To5;
  if (applicantAge < 19 || profile.medicaidCategory === 'child')
    return standards.children.age6To18;
  if (applicantAge < 21 && standards.age19And20) return standards.age19And20;
  return standards.adult;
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

function isoDateKey(value) {
  return isValidIsoDate(value) ? Number(value.replace(/-/g, '')) : 0;
}

// Detect differing values across multiple active verified agency facts for any factCode.
export function detectVerifiedFactConflicts(activeFacts, programCode) {
  const byFactCode = new Map();
  for (const fact of activeFacts) {
    if (fact.verificationStatus !== 'verified' || !fact.reliable) continue;
    const list = byFactCode.get(fact.factCode) || [];
    list.push(fact);
    byFactCode.set(fact.factCode, list);
  }
  const conflicts = [];
  for (const [factCode, rows] of byFactCode.entries()) {
    if (rows.length < 2) continue;
    const schema = findAgencyFactSchema(
      rows[0].programCode || programCode,
      factCode,
    );
    // A record saved before a question was added holds no answer to it, which is not a different answer.
    const differs = schema
      ? schema.fields.some(
          ({name}) =>
            new Set(
              rows
                .map(row => row.factValue?.[name])
                .filter(v => v !== undefined && v !== null),
            ).size > 1,
        )
      : new Set(rows.map(row => canonicalValueSignature(row.factValue))).size >
        1;
    if (differs) {
      conflicts.push({
        item: factCode,
        reason: 'conflicting',
        detail: `Multiple verified ${factCode} records contain different eligibility values; staff review is required.`,
      });
    }
  }
  return conflicts;
}

const ALASKA_SNAP_AREA_FACT = 'alaska_snap_area';

function findAlaskaSnapArea(relevantAgencyFacts) {
  const schema = findAgencyFactSchema('SNAP', ALASKA_SNAP_AREA_FACT);
  const source = findVerifiedStructuredFact(
    relevantAgencyFacts,
    schema.factCode,
    schema.fields,
  );
  return source.complete &&
    !source.conflicting &&
    Object.hasOwn(SNAP_ALLOTMENT_AREAS, source.value.alaskaSnapArea)
    ? source.value.alaskaSnapArea
    : null;
}

function findCaliforniaChipFacts(relevantAgencyFacts) {
  const schema = findAgencyFactSchema('CHIP', 'california_chip_coverage');
  const source = findVerifiedStructuredFact(
    relevantAgencyFacts,
    schema.factCode,
    schema.fields,
  );
  return source.complete && !source.conflicting ? source.value : null;
}

function receivesSsi(profile, adminExclusions) {
  return (
    profile.ssiRecipient ||
    adminExclusions.some(e => e.code === 'ssi_recipient')
  );
}

function isAgedBlindOrDisabled(profile, adminExclusions) {
  return (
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
    )
  );
}

function tieredAssistanceRules(figures) {
  const {tiers, least_monthly_bill_cents: leastBill} = figures.value(
    'phl.tiered-assistance-program.bill-share-of-income',
  );
  const cutoffs = tiers.map(tier => tier.income_up_to_percent_of_poverty);
  return {
    ...PHL_PROGRAM_RULES.tap,
    incomeLimitFplPercent: Math.max(...cutoffs),
    tierCutoffsFplPercent: cutoffs,
    tierBillShareBasisPoints: tiers.map(tier =>
      Math.round(tier.bill_percent_of_income * 100),
    ),
    minimumMonthlyBillCents: leastBill,
  };
}

function paceRules(figures) {
  const standards = figures.value('pa.pace-and-pacenet.standards');
  const dollars = name => standards[`${name}_cents`] / 100;
  return {
    ...PHL_PROGRAM_RULES.pace,
    minimumAge: standards.least_age,
    paceSingleIncomeLimitDollars: dollars('pace_income_limit_single'),
    paceMarriedIncomeLimitDollars: dollars('pace_income_limit_married'),
    pacenetSingleIncomeLimitDollars: dollars('pacenet_income_limit_single'),
    pacenetMarriedIncomeLimitDollars: dollars('pacenet_income_limit_married'),
    paceGenericCopayDollars: dollars('pace_copay_generic'),
    paceBrandCopayDollars: dollars('pace_copay_brand'),
    pacenetGenericCopayDollars: dollars('pacenet_copay_generic'),
    pacenetBrandCopayDollars: dollars('pacenet_copay_brand'),
  };
}

// Staff record whether a UESF grant came in the last 12 and in the last 24 months, and nothing in between.
function monthsStaffRecord(months) {
  if (months !== 12 && months !== 24) {
    throw new MissingSharedFigure(
      `This portal cannot check for a UESF grant in the last ${months} months.`,
    );
  }
  return months;
}

const MEAF = 'pa.peco-matching-energy-assistance-fund.';

function meafRules(figures) {
  const months = figures.value(`${MEAF}months-between-grants`);
  const grant = figures.value(`${MEAF}largest-grant`);
  if (months !== 12 || grant.counted_per !== 'account') {
    throw new MissingSharedFigure(
      'The MEAF grant is counted in a way this portal does not record.',
    );
  }
  return {
    ...PHL_PROGRAM_RULES.meaf,
    incomeLimitFplPercent: figures.percentOfPovertyTest(
      `${MEAF}income-at-or-below-limit`,
    ),
    grantLimitDollars: grant.largest_grant_cents / 100,
  };
}

// The shared rule compares income with poverty for the same length of time, so both are given for a year, in cents.
const meafIncomeFacts = (monthlyIncomeDollars, annualFplDollars) => ({
  gross_monthly_income: Math.round(monthlyIncomeDollars * 1200),
  federal_poverty_level: annualFplDollars * 100,
});

// What the shared rules say about the same case, as a second check on the solver.
const meafEligibleInSharedRules = (figures, facts, annualFplDollars) =>
  figures.value(`${MEAF}eligible`, {
    ...meafIncomeFacts(
      facts.monthlyGrossHouseholdIncomeDollars,
      annualFplDollars,
    ),
    utility_provider: facts.isPecoResidentialCustomer ? 'PECO' : 'OTHER',
    has_shutoff_notice: facts.hasTerminationNotice,
    utility_service_terminated: facts.serviceTerminated,
    has_payment_arrangement_under_2021_puc_order:
      facts.hasPaymentArrangementUnder2021Order,
    // Staff record whether a grant came inside the wait, not the month, so a recent grant is given as this month's.
    has_received_meaf_grant: facts.meafGrantInLast12Months,
    ...(facts.meafGrantInLast12Months ? {months_since_last_meaf_grant: 0} : {}),
    // The result names the agency for the customer's own county.
    applies_for_meaf_in_county_of_residence: true,
    peco_agreed_to_other_meaf_terms: facts.pecoAgreedToOtherTerms,
    utility_termination_notice_amount: Math.round(
      facts.terminationAmountDueDollars * 100,
    ),
    customer_payment_toward_termination_notice: Math.round(
      facts.customerPaymentDollars * 100,
    ),
    other_grants_toward_termination_notice: Math.round(
      facts.otherGrantsDollars * 100,
    ),
  });

const MEAF_SUMMARIES = {
  1: 'MEAF is for a PECO customer whose service is shut off or about to be, or who has a payment arrangement under the 2021 order.',
  2: 'Income is over the MEAF limit.',
  3: 'A MEAF grant came in the last 12 months, so the household cannot get another yet.',
  7: 'MEAF is for people with a PECO home account.',
};

// The rules of one Philadelphia or Pennsylvania program: its tables from the shared rules, the rest typed here.
// How the shared rules word the yes or no tests that hold these limits.
const op = (name, ...args) => ({op: name, args});
const fact = name => ({fact: name});
const AGE = fact('age');
const CITY_ID_TEST = op(
  'or',
  op(
    'not',
    op(
      'and',
      fact('is_phl_resident'),
      op('ge', AGE, figure('minAge')),
      fact('identity_verified'),
    ),
  ),
  fact('phl_city_id_eligible'),
);
const SENIOR_FREEZE_INCOME_TEST = op(
  'le',
  fact('gross_annual_income'),
  op('if', fact('married'), figure('marriedCents'), figure('singleCents')),
);
const uesfProvider = (provider, test) =>
  op('and', op('eq', fact('utility_provider'), provider), test);
const uesfIncome = percent =>
  op(
    'le',
    op('mul', 100, fact('gross_monthly_income')),
    op('mul', percent, fact('federal_poverty_level')),
  );
const UESF_INCOME_TEST = op(
  'or',
  uesfProvider('PECO', uesfIncome(figure('pecoIncomeLimitFplPercent'))),
  uesfProvider('PWD', uesfIncome(figure('pwdIncomeLimitFplPercent'))),
);
const UESF_EMERGENCY_TEST = op(
  'or',
  uesfProvider(
    'PECO',
    op('or', fact('has_shutoff_notice'), fact('utility_service_terminated')),
  ),
  uesfProvider(
    'PWD',
    op(
      'or',
      fact('has_shutoff_notice'),
      op('ge', fact('utility_arrearage_balance'), figure('arrearsCents')),
    ),
  ),
);

export function philadelphiaRules(programCode, figures, {taxYear} = {}) {
  const sizes = count => Array.from({length: count}, (_, index) => index + 1);
  switch (programCode) {
    case 'PHL_BSRP':
      return {
        ...PHL_PROGRAM_RULES.bsrp,
        annualIncomeLimitByHouseholdSize: {
          ...figures.bySize(
            size =>
              `workbook.phl-bsrp-ami-80pct.${size}.annual-income-limit.phl`,
            sizes(8),
          ),
          perAdditional: figures.dollars(
            'phl.basic-systems-repair-program.income-limit-each-person-above-8',
          ),
        },
      };
    case 'PHL_LOOP':
      return {
        ...PHL_PROGRAM_RULES.loop,
        minOwnerOccupiedYears: figures.value(
          'register.phl-loop-min-tenure-years.default.phl',
        ),
        oneYearAssessmentIncreaseBps:
          figures.value('register.phl-loop-spike-1yr-bps.default.phl') * 100,
        fiveYearAssessmentIncreaseBps:
          figures.value('register.phl-loop-spike-5yr-bps.default.phl') * 100,
        annualIncomeLimit150Ami: figures.dollars(
          'phl.longtime-owner-occupants-program.income-limit-enrolled-before-2023',
        ),
        annualIncomeLimit120Ami: figures.bySize(
          size => `register.phl-loop-income-limit-cents.hh-size-${size}.phl`,
          sizes(10),
        ),
      };
    case 'PHL_TAP':
    case 'PHL_SPLASH':
    case 'PHL_WRAP':
      return tieredAssistanceRules(figures);
    case 'PHL_UESF': {
      const grant = figures.dollars(
        'phl.utility-emergency-services-fund.largest-grant',
      );
      const between = figures.value(
        'phl.utility-emergency-services-fund.months-between-grants',
      );
      return {
        ...PHL_PROGRAM_RULES.uesf,
        ...figures.figuresInTest('fr-phl-uesf-income-175fpl', UESF_INCOME_TEST),
        pwdArrearsMinimumDollars:
          figures.figuresInTest(
            'fr-phl-uesf-shutoff-emergency',
            UESF_EMERGENCY_TEST,
          ).arrearsCents / 100,
        pecoGrantLimitDollars: grant.peco_cents,
        pwdGrantLimitDollars: grant.water_cents,
        pecoMonthsBetweenGrants: monthsStaffRecord(between.peco_months),
        pwdMonthsBetweenGrants: monthsStaffRecord(between.water_months),
      };
    }
    case 'PA_PACE':
      return paceRules(figures);
    case 'PA_MEAF':
      return meafRules(figures);
    case 'PHL_TAX_FREEZE': {
      const standards = figures.value('phl.low-income-tax-freeze.standards');
      return {
        ...PHL_PROGRAM_RULES.taxFreeze,
        singleIncomeLimitDollars: standards.income_limit_single_cents / 100,
        marriedIncomeLimitDollars: standards.income_limit_married_cents / 100,
      };
    }
    case 'PHL_WAGE_TAX_REFUND': {
      const refund = PHL_PROGRAM_RULES.wageTaxRefund;
      // The solver sends any other claim year to staff, so the rate it is given does not matter there.
      const covered =
        taxYear >= refund.supportedTaxYearFrom &&
        taxYear <= refund.supportedTaxYearThrough;
      return {
        ...refund,
        lowIncomeRateBps: Math.round(
          figures.lowIncomeWageTaxPercent(
            covered ? taxYear : refund.supportedTaxYearThrough,
          ) * 100,
        ),
      };
    }
    case 'PHL_SENIOR_FREEZE': {
      const income = figures.figuresInTest(
        'fr-phl-tax-freeze-income',
        SENIOR_FREEZE_INCOME_TEST,
      );
      return {
        ...PHL_PROGRAM_RULES.seniorFreeze,
        ...figures.figuresInTest(
          'fr-phl-tax-freeze-age',
          op('ge', AGE, figure('minimumAge')),
        ),
        singleIncomeLimitDollars: income.singleCents / 100,
        marriedIncomeLimitDollars: income.marriedCents / 100,
      };
    }
    case 'PHL_CITY_ID':
      return {
        ...PHL_LOCAL_RULES_2026.cityId,
        ...figures.figuresInTest(
          'ontology.phl-city-id-residency',
          CITY_ID_TEST,
        ),
      };
    default:
      return undefined;
  }
}

const centsToDollars = cents =>
  `$${(cents / 100).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;

async function evaluateSsi({
  profile,
  adminExclusions,
  jurisdictionCode,
  jurisdictionPkg,
  effectiveMonthlyEarned,
  effectiveDate,
  figures,
  agencyFactsVerified,
  conflictingOrStale,
  solver,
}) {
  if (/^US-(AS|GU|PR|VI)(-|$)/.test(jurisdictionCode)) {
    return {
      z3Result: null,
      outcome: 'ineligible',
      summary: `SSI is not paid to residents of ${jurisdictionPkg.name} (20 CFR 416.202(b); 416.1603(c)).`,
    };
  }
  const year = effectiveDate.slice(0, 4);
  const rules = figures.ssi();
  const exclusions = figures.ssiIncomeExclusions();
  const livesWithOthers = profile.householdSize >= 2;
  const z3Result = await solver({
    kind: 'ssi_benefit',
    facts: {
      earnedCents: Math.round(effectiveMonthlyEarned * 100),
      unearnedCents: Math.round(profile.monthlyUnearnedIncome * 100),
      resourceCents: Math.round(profile.countableResources * 100),
      receivesSsi: receivesSsi(profile, adminExclusions),
      qualifyingCategory: isAgedBlindOrDisabled(profile, adminExclusions),
      livesWithOthers,
      agencyFactsVerified,
      conflictingOrStale,
    },
    rules: {
      individualRateDollars: rules.individualRate,
      generalExclusionDollars: exclusions.general,
      earnedIncomeExclusionDollars: exclusions.earned,
      resourceLimitIndividualDollars: rules.resourceLimitIndividual,
    },
  });
  if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
    return {
      z3Result,
      outcome: 'manual_review_required',
      summary:
        'Z3 solver could not produce a unique proof for SSI; routed to staff review.',
    };
  }
  const {outcome_code: code, countable_half_cents: half} = z3Result.model;
  const countable = centsToDollars(half / 2);
  // Income equal to the rate leaves a payment of zero, and SSA stops benefits there (20 CFR 416.1323). A supplement the
  // jurisdiction adds can still be payable above it (42 U.S.C. 1382e).
  const overFederalRate = () => {
    const noPayment = `Countable income ${countable} leaves no federal SSI payment: the ${year} rate is $${rules.individualRate} for one person.`;
    const withSupplement = figures.ssiLimitWithSupplement(jurisdictionCode);
    return withSupplement !== null &&
      half / 200 < withSupplement &&
      profile.countableResources <= rules.resourceLimitIndividual
      ? [
          'additional_info_needed',
          `${noPayment} ${jurisdictionPkg.name} has a higher limit of its own, so staff need to check whether its supplement is payable.`,
        ]
      : ['ineligible', noPayment];
  };
  const results = {
    0: [
      'eligible',
      `Within the federal SSI income limit: countable income ${countable} against the ${year} rate of $${rules.individualRate} a month. Estimated federal payment ${centsToDollars(z3Result.model.federal_payment_cents)}, before any supplement a jurisdiction adds.`,
    ],
    1: ['eligible', 'Agency records show this person already receives SSI.'],
    2: overFederalRate(),
    3: [
      'ineligible',
      `Countable resources are over the SSI limit of $${rules.resourceLimitIndividual}.`,
    ],
    4: [
      'ineligible',
      'No age 65 or older, blind or disabled category is verified on file for SSI.',
    ],
    6: [
      'additional_info_needed',
      `Income or resources are over the SSI limit for one person. Staff need to know whose they are. A spouse who also qualifies raises the limit to $${rules.coupleRate} a month and $${rules.resourceLimitCouple}, and only part of a parent or spouse’s income counts.`,
    ],
  };
  const [outcome, summary] = results[code] || [
    'additional_info_needed',
    'Agency-held facts are incomplete, stale, or conflicting; staff review is required before determining SSI.',
  ];
  return {z3Result, outcome, summary};
}

// Answers with the ids of the shared rules it read. When the release has no figure for the date or place, the case goes
// to staff review instead of being decided on an older number.
export async function evaluateProgramWithZ3(request) {
  const {prog, profile, jurisdictionPkg, pathwayOverride, effectiveDate} =
    request;
  const figures = sharedFiguresOn(effectiveDate);
  let decision;
  try {
    decision = await decideProgram({...request, figures});
  } catch (error) {
    if (!(error instanceof MissingSharedFigure)) throw error;
    decision = {
      z3Result: null,
      pathway: pathwayOverride || profile.pathway,
      outcome: 'manual_review_required',
      controllingAuthority: prog.authority,
      summary: `The shared rules release in this portal has no ${prog.label} figures for ${jurisdictionPkg.name} on ${effectiveDate}, so staff need to review this case.`,
    };
  }
  return {...decision, sharedRulesRead: [...figures.rulesRead].sort()};
}

async function decideProgram({
  prog,
  profile,
  relevantAgencyFacts,
  adminExclusions,
  jurisdictionCode,
  jurisdictionPkg,
  jurisdictionMatches,
  pathwayOverride,
  effectiveMonthlyEarned,
  totalMonthlyIncome,
  effectiveDate,
  figures,
  missingInformation,
  conflictingOrStale,
  solver,
}) {
  if (
    !jurisdictionMatches &&
    ['z3_state_eitc', 'z3_phl_program'].includes(prog.ruleEngine)
  ) {
    return {
      z3Result: null,
      pathway:
        prog.ruleEngine === 'z3_state_eitc'
          ? 'state_tax_credit'
          : 'local_program',
      outcome: 'ineligible',
      controllingAuthority: prog.authority,
      summary: `${prog.fullName} applies only to ${prog.jurisdictionScope}; case jurisdiction is ${jurisdictionCode}.`,
    };
  }
  let z3Result = null;
  let pathway = pathwayOverride || profile.pathway;
  let outcome = 'additional_info_needed';
  let controllingAuthority = prog.authority;
  let summary = '';

  if (prog.ruleEngine === 'z3_ssi') {
    ({z3Result, outcome, summary} = await evaluateSsi({
      profile,
      adminExclusions,
      jurisdictionCode,
      jurisdictionPkg,
      effectiveMonthlyEarned,
      effectiveDate,
      figures,
      agencyFactsVerified: missingInformation.length === 0,
      conflictingOrStale,
      solver,
    }));
    pathway = 'non_magi';
    controllingAuthority =
      '42 U.S.C. 1382; 20 CFR 416.202; 416.410; 416.412; 416.1112; 416.1124; 416.1205';
  } else if (prog.ruleEngine === 'z3_medicaid') {
    const useNonMagi =
      pathway === 'non_magi' ||
      profile.ssiRecipient ||
      profile.applicantAge >= 65 ||
      profile.medicareEnrolled ||
      ['aged', 'blind', 'disabled', 'ssi_linked'].includes(
        profile.medicaidCategory,
      );

    if (useNonMagi) {
      pathway = 'non_magi';
      const group = figures.medicaidOlderOrDisabled(jurisdictionCode);
      const ssi = receivesSsi(profile, adminExclusions);
      if (!group && !ssi) {
        return {
          z3Result,
          pathway,
          outcome: 'manual_review_required',
          controllingAuthority: '42 CFR 435.121; 435.230; 435.916',
          summary: `This portal has no income limit for people who are 65 or older, blind or disabled in ${jurisdictionPkg.name}. Staff need to check its SSI-related, medically needy and long-term care groups.`,
        };
      }
      const livesWithOthers = profile.householdSize >= 2;
      const incomeLimit = people => group?.incomeLimit(people) ?? 0;
      const exclusions = figures.ssiIncomeExclusions();

      z3Result = await solver({
        kind: 'medicaid_non_magi',
        facts: {
          earnedCents: Math.round(effectiveMonthlyEarned * 100),
          unearnedCents: Math.round(profile.monthlyUnearnedIncome * 100),
          countableResources: Math.round(profile.countableResources),
          ssiRecipient: ssi,
          qualifyingCategory: isAgedBlindOrDisabled(profile, adminExclusions),
          livesWithOthers,
          agencyFactsVerified: missingInformation.length === 0,
          conflictingOrStale,
        },
        rules: {
          generalExclusionDollars: exclusions.general,
          earnedIncomeExclusionDollars: exclusions.earned,
          incomeLimitDollars: incomeLimit(1),
          resourceLimitDollars: group?.individualResources ?? 0,
        },
      });

      const code = z3Result?.model?.outcome_code;
      const countable = centsToDollars(
        (z3Result?.model?.countable_half_cents ?? 0) / 2,
      );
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
        summary = `Ex parte renewed via Non-MAGI pathway: countable monthly income ${countable} is within the $${incomeLimit(1)} limit after the $${exclusions.general} and $${exclusions.earned} exclusions, and resources $${Math.round(profile.countableResources)} are within $${group.individualResources}.`;
      } else if (
        (code === 2 || code === 3) &&
        group.spendDownResources !== null &&
        profile.countableResources <= group.spendDownResources
      ) {
        // An agency has to look at every group before it denies or ends Medicaid (42 CFR 435.916).
        outcome = 'additional_info_needed';
        summary = `${
          code === 2
            ? `Countable monthly income (${countable}) is over the ${jurisdictionCode} limit ($${incomeLimit(1)})`
            : `Countable resources ($${Math.round(profile.countableResources)}) are over the ${jurisdictionCode} limit ($${group.individualResources})`
        }. ${jurisdictionPkg.name} also has a medically needy group for people who are 65 or older, blind or disabled, where medical bills can bring income down to its limit. Staff need to check that group before any denial.`;
      } else if (code === 2) {
        outcome = 'ineligible';
        summary = `Non-MAGI countable monthly income (${countable}) exceeds the ${jurisdictionCode} limit ($${incomeLimit(1)}).`;
      } else if (code === 3) {
        outcome = 'ineligible';
        summary = `Non-MAGI countable resources ($${Math.round(profile.countableResources)}) exceed the ${jurisdictionCode} limit ($${group.individualResources}).`;
      } else if (code === 4) {
        outcome = 'ineligible';
        summary =
          'No Non-MAGI Aged, Blind, Disabled, or SSI category verified on file.';
      } else if (code === 6) {
        outcome = 'additional_info_needed';
        summary = `Income or resources are over the limit for one person ($${incomeLimit(1)} a month, $${group.individualResources} in resources). Staff need to know whose they are. Only a spouse's count, and a couple's limit is $${incomeLimit(2)} a month and $${group.coupleResources}. Part of a parent's income counts for a child.`;
      } else {
        outcome = 'additional_info_needed';
        summary =
          'Agency-held facts are incomplete, stale, or conflicting; focused request required before any adverse action (42 CFR 435.916).';
      }
    } else {
      pathway = 'magi';
      const pregnant = isPregnant(profile);
      const familySize = figures.magiFamilySize(
        profile.householdSize,
        pregnant ? 1 : 0,
      );
      const baseFplPct = resolveMedicaidMagiFplPct(
        profile,
        figures.medicaid(jurisdictionCode),
      );
      z3Result = await solver({
        kind: 'medicaid_magi',
        facts: {
          monthlyIncome: totalMonthlyIncome,
          adminExcluded: adminExclusions.length > 0,
          agencyFactsVerified: missingInformation.length === 0,
          conflictingOrStale,
        },
        rules: {
          annualFplDollars: figures.poverty(familySize, jurisdictionCode),
          localPovertyMonthlyCents: figures.localPovertyMonthlyCents(
            familySize,
            jurisdictionCode,
          ),
          baseFplPct,
          disregardPct: MAGI_DISREGARD_PERCENT,
        },
      });

      const code = z3Result?.model?.outcome_code;
      const effLimit = z3Result?.model?.income_limit_dollars;
      controllingAuthority =
        code === 1
          ? '42 CFR 435.553(a); 435.603(d)(4); 435.916'
          : '42 CFR 435.603(d)(4); 435.916(b)';
      if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
        outcome = 'manual_review_required';
        summary =
          'Z3 solver could not produce a unique proof for MAGI Medicaid; routed to staff review.';
      } else if (code === 1) {
        outcome = 'excluded';
        summary = `MAGI Medicaid ex parte renewed ($${totalMonthlyIncome} <= $${effLimit} at ${baseFplPct + MAGI_DISREGARD_PERCENT}% FPL including 5% disregard) and excluded from community engagement via agency-held exclusions: ${adminExclusions.map(e => e.label).join(', ')}.`;
      } else if (code === 0) {
        outcome = 'ex_parte_renewed';
        summary = `MAGI Medicaid ex parte renewed: monthly MAGI income $${totalMonthlyIncome} <= $${effLimit} (${baseFplPct}% + 5% disregard in ${jurisdictionCode}).`;
      } else if (code === 2) {
        outcome = 'ineligible';
        summary = `Monthly MAGI income ($${totalMonthlyIncome}) exceeds the ${jurisdictionCode} limit ($${effLimit} including 5% disregard).`;
        if (pregnant) {
          const withTwins = figures.medicaidMonthlyLimit(
            figures.magiFamilySize(profile.householdSize, 2),
            jurisdictionCode,
            baseFplPct + MAGI_DISREGARD_PERCENT,
          );
          const highest = highestPregnancyPercent(
            figures.pregnancyPrograms(jurisdictionCode),
          );
          if (totalMonthlyIncome <= withTwins) {
            outcome = 'additional_info_needed';
            summary = TWINS_COULD_FIT;
          } else if (
            highest !== null &&
            totalMonthlyIncome <=
              figures.medicaidMonthlyLimit(
                familySize,
                jurisdictionCode,
                highest,
              )
          ) {
            summary +=
              ' CHIP here covers a pregnancy to a higher income, so run CHIP next.';
          }
        }
      } else {
        outcome = 'additional_info_needed';
        summary =
          'Agency-held facts are incomplete, stale, or conflicting; focused request required under 42 CFR 435.916.';
      }
    }
  } else if (prog.ruleEngine === 'z3_snap') {
    pathway = 'snap';
    controllingAuthority =
      '7 U.S.C. 2014; 7 CFR 273.2(j)(2); 7 CFR 273.8 to 273.10';
    if (jurisdictionPkg.fallbackToFederal) {
      throw new MissingSharedFigure('This jurisdiction is not set up.');
    }
    const inAlaska = jurisdictionCode.startsWith('US-AK');
    const alaskaArea = inAlaska
      ? findAlaskaSnapArea(relevantAgencyFacts)
      : null;
    if (inAlaska && !alaskaArea) {
      missingInformation.push({
        item: ALASKA_SNAP_AREA_FACT,
        reason: 'missing',
        detail:
          'Record whether the household lives in the urban, rural 1 or rural 2 area of Alaska (7 CFR 272.7). Each has its own SNAP amounts.',
      });
    }
    if (conflictingOrStale || missingInformation.length > 0) {
      outcome = 'additional_info_needed';
      summary =
        'SNAP agency-held facts are incomplete, stale, or conflicting; staff review is required before determining eligibility.';
    } else {
      const snapRules = figures.snap(jurisdictionCode, alaskaArea);
      const hasElderlyOrDisabledMember =
        profile.applicantAge >= 60 ||
        profile.hasDisability ||
        profile.ssiRecipient;
      const broadBasedPercent = figures.snapBroadBasedPercent(
        jurisdictionCode,
        {
          elderlyOrDisabled: hasElderlyOrDisabledMember,
          dependentCareCosts: profile.dependentCareExpenses > 0,
          earnedIncome: effectiveMonthlyEarned > 0,
        },
      );
      const broadBasedLimit =
        broadBasedPercent === null
          ? null
          : figures.snapBroadBasedLimit(
              profile.householdSize,
              jurisdictionCode,
              broadBasedPercent,
            );
      const mustBeUnder =
        broadBasedPercent !== null &&
        figures.snapIncomeMustBeUnderLimit(jurisdictionCode, broadBasedPercent);
      const resources = Math.round(profile.countableResources);
      const resourceLimit = hasElderlyOrDisabledMember
        ? snapRules.resourceLimitElderlyDisabled
        : snapRules.resourceLimitStandard;
      z3Result = await solver({
        kind: 'snap_benefit',
        facts: {
          householdSize: profile.householdSize,
          earnedIncome: Math.round(effectiveMonthlyEarned),
          unearnedIncome: Math.round(profile.monthlyUnearnedIncome),
          dependentCare: Math.round(profile.dependentCareExpenses),
          medicalExpenses: Math.round(profile.medicalExpenses),
          shelterCosts: Math.round(profile.shelterCosts),
          countableResources: resources,
          hasElderlyOrDisabledMember,
          // Everyone in the household has to receive SSI for SSI alone to qualify it (7 CFR 273.2(j)(2)(i)).
          categoricallyEligible:
            profile.categoricallyEligible ||
            (profile.ssiRecipient && profile.householdSize === 1),
          initialMonth: false,
        },
        rules: {
          ...snapRules,
          broadBasedGrossLimit: broadBasedLimit,
          broadBasedIncomeUnderLimit: mustBeUnder,
          broadBasedKeepsNetTest:
            figures.snapBroadBasedKeepsNetTest(jurisdictionCode),
          resourceLimit,
        },
      });

      const code = z3Result?.model?.outcome_code;
      const net = z3Result?.model?.net_income;
      if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
        outcome = 'manual_review_required';
        summary =
          'Z3 solver could not produce a unique proof for SNAP benefit calculation; routed to staff review.';
      } else if (code === 0) {
        outcome = 'eligible';
        summary = `SNAP eligible (Z3-proved): estimated monthly allotment $${z3Result.model.benefit} (net income $${net}, household share $${z3Result.model.household_share}).`;
      } else if (code === 1) {
        outcome = 'ineligible';
        summary = mustBeUnder
          ? `SNAP gross monthly income ($${totalMonthlyIncome}) has to be under the ${jurisdictionCode} gross income limit of $${broadBasedLimit} (${broadBasedPercent}% FPL).`
          : `SNAP gross monthly income ($${totalMonthlyIncome}) exceeds the ${jurisdictionCode} gross income limit (${broadBasedPercent ?? 130}% FPL).`;
      } else if (code === 2) {
        outcome = 'ineligible';
        summary = `SNAP net monthly income ($${net}) exceeds the 100% FPL net income limit.`;
      } else if (code === 5) {
        outcome = 'ineligible';
        summary = `SNAP countable resources ($${resources}) exceed the $${resourceLimit} limit for a household that is not categorically eligible.`;
      } else {
        outcome = 'ineligible';
        summary = 'SNAP net income yields a $0 monthly allotment.';
      }
    }
  } else if (prog.ruleEngine === 'z3_state_eitc') {
    pathway = 'state_tax_credit';
    ({z3Result, outcome, controllingAuthority, summary} = await decideStateEitc(
      {
        prog,
        relevantAgencyFacts,
        jurisdictionCode,
        missingInformation,
        conflictingOrStale,
        solver,
        rulesRead: figures.rulesRead,
      },
    ));
  } else if (prog.ruleEngine === 'z3_phl_program') {
    pathway = 'local_program';
    const factSchema = getAgencyFactSchemas(prog.code)[0];
    const factCode = factSchema?.factCode;
    const requiredFields = factSchema?.fields || [];
    const source = findVerifiedStructuredFact(
      relevantAgencyFacts,
      factCode,
      requiredFields,
      {detectConflicts: true},
    );
    if (
      source.conflicting &&
      !missingInformation.some(
        item => item.item === factCode && item.reason === 'conflicting',
      )
    ) {
      conflictingOrStale = true;
      missingInformation.push({
        item: factCode,
        reason: 'conflicting',
        detail: `Multiple verified ${prog.code} records contain different eligibility values; staff review is required.`,
      });
    }
    const validUtility =
      prog.code !== 'PHL_UESF' ||
      ['PECO', 'PWD'].includes(source.value.utilityCode);
    if (!source.found || !source.complete || !validUtility) {
      missingInformation.push({
        item: factCode,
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
    if (
      prog.code === 'PA_MEAF' &&
      source.complete &&
      jurisdictionCode === 'US-PA-PHL' &&
      source.value.countyOfResidence !== 'Philadelphia'
    ) {
      missingInformation.push({
        item: factCode,
        reason: 'conflicting',
        detail: `The case is in Philadelphia and the record says ${source.value.countyOfResidence} County.`,
      });
    }
    const programRules = philadelphiaRules(prog.code, figures, source.value);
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
      ...(['PHL_TAP', 'PHL_SPLASH', 'PHL_WRAP', 'PHL_UESF', 'PA_MEAF'].includes(
        prog.code,
      )
        ? {
            annualFplDollars: figures.poverty(
              profile.householdSize,
              jurisdictionCode,
            ),
          }
        : {}),
    };
    z3Result = await solver({kind: 'phl_program', facts, rules});
    const code = z3Result?.model?.outcome_code;
    controllingAuthority = programRules.citation;
    if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
      outcome = 'manual_review_required';
      summary = `Z3 could not prove one result for ${prog.code}; routed to staff review.`;
    } else if (
      prog.code === 'PA_MEAF' &&
      [0, 1, 2, 3, 6, 7].includes(code) &&
      meafEligibleInSharedRules(
        figures,
        source.value,
        rules.annualFplDollars,
      ) !==
        (code === 0)
    ) {
      outcome = 'manual_review_required';
      summary =
        'This portal and the shared rules give different MEAF answers for this case, so staff need to decide it.';
    } else if ((prog.code === 'PA_PACE' && code <= 1) || code === 0) {
      outcome = 'eligible';
      if (prog.code === 'PA_PACE') {
        summary = `${prog.fullName} eligible (Z3-proved): ${code === 0 ? 'PACE' : 'PACENET'} copay $${z3Result.model.prescription_copay_dollars} per prescription.`;
      } else if (
        prog.code === 'PHL_LOOP' &&
        !z3Result.model.assessment_cap_dollars
      ) {
        summary =
          'LOOP continues (Z3-proved): this home is already enrolled, so it keeps the assessment it was locked at.';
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
      } else if (prog.code === 'PA_MEAF') {
        const county = source.value.countyOfResidence;
        const agency = figures.value(`${MEAF}agency-by-county`)[county];
        if (!agency) {
          throw new MissingSharedFigure(
            `The shared rules have no MEAF agency for ${county} County.`,
          );
        }
        summary = `MEAF eligible (Z3-proved): a grant of $${z3Result.model.benefit_amount_dollars.toFixed(2)} toward the PECO bill. Apply at ${agency} (${county} County), which decides. Money in the fund can run out.`;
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
        PA_MEAF: 5,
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
        PA_MEAF: 4,
      }[prog.code]
    ) {
      outcome = 'additional_info_needed';
      if (!missingInformation.some(item => item.item === factCode)) {
        missingInformation.push({
          item: factCode,
          reason: 'missing',
          detail: `A required eligibility fact is not verified for ${prog.code}.`,
        });
      }
      summary = `Verified eligibility facts are incomplete or conflicting for ${prog.code}.`;
    } else if (
      ['PHL_TAP', 'PHL_SPLASH', 'PHL_WRAP'].includes(prog.code) &&
      code === 2
    ) {
      outcome = 'additional_info_needed';
      summary = `Income is over ${programRules.incomeLimitFplPercent}% of the poverty guideline. The Tiered Assistance Program also takes customers with a special hardship, such as a job loss, a new child or a serious illness, so staff need to ask about one.`;
    } else if (prog.code === 'PHL_UESF' && code === 6) {
      outcome = 'ineligible';
      summary =
        'UESF requires a LIHEAP application first while LIHEAP season is open for PECO customers (Z3-proved).';
    } else if (
      prog.code === 'PHL_UESF' &&
      code === 2 &&
      source.value.utilityCode === 'PECO' &&
      figures.has(`${MEAF}income-at-or-below-limit`) &&
      figures.value(
        `${MEAF}income-at-or-below-limit`,
        meafIncomeFacts(
          source.value.monthlyGrossHouseholdIncomeDollars,
          rules.annualFplDollars,
        ),
      )
    ) {
      outcome = 'ineligible';
      summary = `Income is over the UESF limit for a PECO bill (${programRules.pecoIncomeLimitFplPercent}% FPL) and within the limit for PECO's own MEAF grant (${meafRules(figures).incomeLimitFplPercent}% FPL), so run MEAF next.`;
    } else if (prog.code === 'PA_MEAF' && code === 6) {
      outcome = 'additional_info_needed';
      summary = `The termination notice still asks for $${z3Result.model.still_owed_dollars}, more than the largest MEAF grant of $${programRules.grantLimitDollars}. The customer has to pay or find other grants for the rest before MEAF pays, unless PECO agrees otherwise.`;
    } else if (prog.code === 'PA_MEAF' && code === 8) {
      outcome = 'additional_info_needed';
      summary =
        'Other payments already cover the termination notice, so there is nothing left for MEAF to pay. Staff need to check the amount due.';
    } else if (prog.code === 'PA_MEAF' && MEAF_SUMMARIES[code]) {
      outcome = 'ineligible';
      summary = MEAF_SUMMARIES[code];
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
        prog.code === 'PHL_SENIOR_FREEZE' && code === 1
          ? `The applicant is not ${programRules.minimumAge} or older, married to someone who is, or a surviving spouse aged ${programRules.survivingSpouseMinimumAge} or older, or does not live in the home as an owner.`
          : `${prog.fullName} requirements were not met (Z3-proved).`;
    }
  } else if (prog.ruleEngine === 'z3_tax_credit') {
    pathway = 'tax_credit';
    ({z3Result, outcome, summary} = await decideTaxCredit({
      prog,
      profile,
      effectiveMonthlyEarned,
      totalMonthlyIncome,
      effectiveDate,
      agencyFactsVerified:
        missingInformation.length === 0 && !conflictingOrStale,
      solver,
      rulesRead: figures.rulesRead,
    }));
  } else if (prog.ruleEngine === 'vita_tax_return') {
    pathway = 'vita_tax_filing';
    if (conflictingOrStale || missingInformation.length > 0) {
      outcome = 'additional_info_needed';
      summary =
        'Verified eligibility facts are incomplete or conflicting for VITA; staff review is required.';
    } else {
      const annualIncome = totalMonthlyIncome * 12;
      const cap = figures.value(
        'workbook.constants.vita-income-threshold-annual.us',
      );
      z3Result = await solver({
        kind: 'income_limit',
        facts: {incomeDollars: annualIncome},
        rules: {incomeLimitDollars: cap},
      });
      const code = z3Result?.model?.outcome_code;
      outcome = code === 0 ? 'eligible' : 'manual_review_required';
      summary =
        code === 0
          ? `Eligible for VITA free tax preparation (annual income $${annualIncome} <= $${cap} IRS VITA threshold). Proceed in the Tax & VITA workflow.`
          : `Annual income ($${annualIncome}) is over the $${cap} the IRS gives as a guide. VITA sites also help people with a disability or limited English, and some take higher incomes, so staff need to ask the site.`;
    }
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
    if (!residency.verified) {
      missingInformation.push({
        item: 'philadelphia_residency',
        reason: 'missing',
        detail:
          'Verify current Philadelphia residency before determining PHL_CITY_ID eligibility (no income or citizenship documentation required).',
      });
    }
    const rules = philadelphiaRules(prog.code, figures);
    z3Result = await solver({
      kind: 'phl_city_id',
      facts: {
        jurisdictionMatches,
        isPhiladelphiaResident: residency.value,
        residencyVerified: residency.verified,
        age: profile.applicantAge,
        agencyFactsVerified: missingInformation.length === 0,
        conflictingOrStale,
      },
      rules: {minAge: rules.minAge},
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
    // A home cannot have this with LOOP or while it has a residential tax abatement (City of Philadelphia, Homestead
    // Exemption and LOOP pages).
    const otherRelief = resolveVerifiedBooleanFact(
      null,
      relevantAgencyFacts,
      f => f.factCode === 'homestead_other_relief',
      'hasTaxAbatementOrLoop',
    );
    if (ownerOcc.value && !otherRelief.verified) {
      missingInformation.push({
        item: 'tax_abatement_or_loop',
        reason: 'missing',
        detail:
          'Record whether the home has a residential tax abatement or is in the Longtime Owner Occupants Program. A home cannot have either one and the Homestead Exemption.',
      });
    }
    const exemption = figures.dollars(
      'workbook.yaml.phl-homestead-exemption-amount-cents.phl',
    );
    const rules = PHL_LOCAL_RULES_2026.homestead;
    z3Result = await solver({
      kind: 'phl_homestead',
      facts: {
        jurisdictionMatches,
        isOwnerOccupied: ownerOcc.value,
        ownerOccupancyVerified: ownerOcc.verified,
        hasOtherRelief: otherRelief.value,
        agencyFactsVerified: missingInformation.length === 0,
        conflictingOrStale,
      },
      rules: {
        exemptionAmountDollars: exemption,
        exemptionAmountCents: exemption * 100,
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
    } else if (code === 4) {
      outcome = 'ineligible';
      summary =
        'A home with a residential tax abatement or in the Longtime Owner Occupants Program cannot also have the Homestead Exemption.';
    } else {
      outcome = 'additional_info_needed';
      summary =
        'Verified owner-occupancy facts are required before determining PHL_HOMESTEAD eligibility.';
    }
  } else if (prog.ruleEngine === 'z3_phl_birt_exempt') {
    pathway = 'phl_birt_exempt';
    const receiptsLeftOut = figures.dollars(
      'phl.business-income-and-receipts-tax.receipts-left-out',
    );
    if (jurisdictionMatches && receiptsLeftOut === 0) {
      return {
        z3Result,
        pathway,
        outcome: 'ineligible',
        controllingAuthority: PHL_LOCAL_RULES_2026.birtExempt.citation,
        summary: `Philadelphia has no small business exemption for tax year ${effectiveDate.slice(0, 4)}. Every business with Philadelphia receipts files a BIRT return.`,
      };
    }
    const receipts = resolveVerifiedNumericFact(
      profile.businessGrossReceiptsAnnual,
      relevantAgencyFacts,
      f =>
        f.factKind === 'income_verification' &&
        /birt|gross_receipts|receipts/i.test(f.factCode),
      'annualGrossReceiptsDollars',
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
        grossReceiptsThresholdDollars: receiptsLeftOut,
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
      summary = `Philadelphia BIRT Small Business Exemption eligible (Z3-proved): annual gross receipts ($${receipts.value.toLocaleString('en-US')}) are within the $${receiptsLeftOut.toLocaleString('en-US')} exemption threshold ($${exemptDollars.toLocaleString('en-US')} exempt, $0 taxable).`;
    } else if (code === 1) {
      outcome = 'ineligible';
      summary = `Annual Philadelphia gross receipts ($${receipts.value.toLocaleString('en-US')}) exceed the $${receiptsLeftOut.toLocaleString('en-US')} BIRT full-exemption threshold ($${exemptDollars.toLocaleString('en-US')} exempt, $${taxableDollars.toLocaleString('en-US')} taxable above threshold).`;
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
    pathway = 'fpl_benefit';
    ({z3Result, outcome, summary} = await decideByIncome({
      prog,
      profile,
      jurisdictionCode,
      totalMonthlyIncome,
      figures,
      californiaChipFacts: findCaliforniaChipFacts(relevantAgencyFacts),
      agencyFactsVerified:
        missingInformation.length === 0 && !conflictingOrStale,
      solver,
    }));
  }

  return {z3Result, pathway, outcome, controllingAuthority, summary};
}
