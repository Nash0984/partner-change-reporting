// Isolated Z3 SMT solver worker thread.
// Ported from jawn_the_younger's worker architecture (z3Worker.js) with proof production
// and uniqueness verification for MAGI Medicaid, Non-MAGI Medicaid, SNAP, FPL benefit programs,
// and federal/state tax credits.
import { parentPort, workerData } from 'node:worker_threads';
import { init, killThreads } from 'z3-solver';

function lookupTable(table, size) {
  const s = Math.max(1, Math.trunc(Number(size) || 1));
  if (table[s] !== undefined) return table[s];
  const keys = Object.keys(table).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  const maxKey = keys[keys.length - 1];
  return table[maxKey] + (s - maxKey) * (table.perAdditional || 0);
}

function lookupStdDeduction(table, size) {
  const s = Math.max(1, Math.trunc(Number(size) || 1));
  if (table[s] !== undefined) return table[s];
  return table[6] ?? 291;
}

const api = await init();
try {
  api.setParam('proof', 'true');
  const c = new api.Context('eligibility');
  const solver = new c.Solver();
  solver.set('timeout', 5000);
  await solveJob(c, solver, api.getFullVersion(), workerData);
} catch (err) {
  parentPort.postMessage({
    status: 'failed',
    reasonCode: 'solver_execution_failed',
    error: err instanceof Error ? err.message : 'Solver execution failed',
  });
} finally {
  try {
    await killThreads(api.em);
  } catch {
    // Ignore Emscripten worker teardown races
  }
  parentPort.close();
}

async function solveJob(c, solver, solverVersion, job) {
  const values = {};
  const integer = (name, value) => {
    const v = c.Int.const(name);
    solver.add(v.eq(Math.trunc(Number(value) || 0)));
    values[name] = v;
    return v;
  };
  const derived = (name, expression) => {
    const v = c.Int.const(name);
    solver.add(v.eq(expression));
    values[name] = v;
    return v;
  };
  const max = (a, b) => c.If(c.Int.val(a).ge(b), a, b);
  const nonnegative = (a) => c.If(a.ge(0), a, 0);
  const jurisdictionMatch = (facts, rules) => {
    const caseCode = c.String.val(String(facts.jurisdictionCode || ''));
    const scope = String(rules.jurisdictionScope || '');
    const exact = caseCode.eq(c.String.val(scope));
    const descendant = c.String.val(`${scope}-`).prefixOf(caseCode);
    return derived('jurisdiction_matches', c.If(c.Or(exact, descendant), 1, 0));
  };

  const { kind, facts, rules } = job;
  let outputs = ['outcome_code'];

  if (kind === 'rule_package') {
    const definition = job.definition;
    if (!definition || !Array.isArray(definition.facts) || !Array.isArray(definition.outputs)
      || !definition.expressions || !facts || typeof facts !== 'object' || Array.isArray(facts)) {
      throw new Error('The compiled rule package is malformed.');
    }
    const factExpressions = new Map();
    for (const fact of definition.facts) {
      if (!Object.hasOwn(facts, fact.name)) throw new Error('The compiled rule package has missing facts.');
      const value = facts[fact.name];
      if (fact.type === 'boolean') {
        if (typeof value !== 'boolean') throw new Error('The compiled rule package has invalid boolean facts.');
        factExpressions.set(fact.name, c.Bool.val(value));
      } else if (fact.type === 'enum') {
        const valueIndex = fact.values.indexOf(value);
        if (valueIndex < 0) throw new Error('The compiled rule package has invalid enum facts.');
        factExpressions.set(fact.name, c.Int.val(valueIndex));
      } else {
        if (!Number.isSafeInteger(value)) throw new Error('The compiled rule package has invalid integer facts.');
        factExpressions.set(fact.name, c.Int.val(value));
      }
    }
    const compile = (expression) => {
      if (!expression || typeof expression !== 'object' || Array.isArray(expression)) {
        throw new Error('The compiled rule package contains a malformed expression.');
      }
      const compilePair = () => [compile(expression.left), compile(expression.right)];
      switch (expression.op) {
        case 'fact':
          if (!factExpressions.has(expression.name)) throw new Error('The compiled rule package references an unknown fact.');
          return factExpressions.get(expression.name);
        case 'const':
          if (expression.type === 'boolean') return c.Bool.val(expression.value);
          if (expression.type === 'enum') {
            const valueIndex = expression.values.indexOf(expression.value);
            if (valueIndex < 0) throw new Error('The compiled rule package has an invalid enum constant.');
            return c.Int.val(valueIndex);
          }
          return c.Int.val(expression.value);
        case 'not':
          return c.Not(compile(expression.value));
        case 'and':
          return c.And(...expression.values.map(compile));
        case 'or':
          return c.Or(...expression.values.map(compile));
        case 'add': {
          const [left, right] = compilePair();
          return left.add(right);
        }
        case 'sub': {
          const [left, right] = compilePair();
          return left.sub(right);
        }
        case 'min': {
          const [left, right] = compilePair();
          return c.If(left.le(right), left, right);
        }
        case 'max': {
          const [left, right] = compilePair();
          return c.If(left.ge(right), left, right);
        }
        case 'eq': {
          const [left, right] = compilePair();
          return left.eq(right);
        }
        case 'ne': {
          const [left, right] = compilePair();
          return left.neq(right);
        }
        case 'lt': {
          const [left, right] = compilePair();
          return left.lt(right);
        }
        case 'lte': {
          const [left, right] = compilePair();
          return left.le(right);
        }
        case 'gt': {
          const [left, right] = compilePair();
          return left.gt(right);
        }
        case 'gte': {
          const [left, right] = compilePair();
          return left.ge(right);
        }
        case 'scale':
          return compile(expression.value).mul(expression.numerator).div(expression.denominator);
        case 'floor_div':
          return compile(expression.value).div(expression.divisor);
        case 'if':
          return c.If(compile(expression.condition), compile(expression.then), compile(expression.else));
        default:
          throw new Error('The compiled rule package uses an unsupported expression.');
      }
    };
    outputs = definition.outputs.map((output) => {
      const result = compile(definition.expressions[output.name]);
      const integerResult = output.type === 'boolean' ? c.If(result, 1, 0) : result;
      derived(output.name, integerResult);
      return output.name;
    });
  } else if (kind === 'medicaid_magi') {
    // 42 CFR 435.603 MAGI Medicaid: apply 5% FPL disregard (435.603(d)(4)) to base limit.
    const monthlyIncome = integer('monthly_magi_income', facts.monthlyIncome);
    const fplDollars = integer('monthly_fpl_dollars', rules.monthlyFplDollars);
    const basePct = integer('base_fpl_pct', rules.baseFplPct);
    const effectivePct = derived('effective_fpl_pct', basePct.add(5));
    const incomeLimit = derived('income_limit_dollars', fplDollars.mul(effectivePct).add(50).div(100));
    const excluded = integer('admin_excluded', facts.adminExcluded ? 1 : 0);
    const verified = integer('agency_facts_verified', facts.agencyFactsVerified ? 1 : 0);
    const conflictingOrStale = integer('conflicting_or_stale', facts.conflictingOrStale ? 1 : 0);

    // outcome_code: 0 = eligible / ex_parte_renewed, 1 = excluded_from_work_req_and_eligible,
    // 2 = over_income_ineligible, 3 = additional_info_needed
    const incomeEligible = monthlyIncome.le(incomeLimit);
    derived(
      'outcome_code',
      c.If(
        conflictingOrStale.eq(1),
        3,
        c.If(
          verified.eq(0),
          3,
          c.If(
            incomeEligible,
            c.If(excluded.eq(1), 1, 0),
            2,
          ),
        ),
      ),
    );
    outputs = ['outcome_code', 'income_limit_dollars', 'effective_fpl_pct'];
  } else if (kind === 'medicaid_non_magi') {
    // 42 CFR 435.120 / 435.121 / 435.230 Non-MAGI Aged, Blind, Disabled & SSI categorical link.
    const monthlyIncome = integer('monthly_countable_income', facts.monthlyIncome);
    const countableResources = integer('countable_resources', facts.countableResources);
    const incomeLimit = integer('non_magi_income_limit', rules.incomeLimitDollars);
    const resourceLimit = integer('non_magi_resource_limit', rules.resourceLimitDollars);
    const resourceTestEnabled = integer('resource_test_enabled', rules.resourceLimitDollars > 0 ? 1 : 0);
    const ssiRecipient = integer('ssi_recipient', facts.ssiRecipient ? 1 : 0);
    const qualifyingCategory = integer('qualifying_non_magi_category', facts.qualifyingCategory ? 1 : 0);
    const verified = integer('agency_facts_verified', facts.agencyFactsVerified ? 1 : 0);
    const conflictingOrStale = integer('conflicting_or_stale', facts.conflictingOrStale ? 1 : 0);

    const resourcePass = c.Or(resourceTestEnabled.eq(0), countableResources.le(resourceLimit));
    const incomePass = monthlyIncome.le(incomeLimit);

    // outcome_code: 0 = eligible (non-MAGI), 1 = eligible_categorical_ssi,
    // 2 = over_income, 3 = over_resources, 4 = no_qualifying_category, 5 = additional_info_needed
    derived(
      'outcome_code',
      c.If(
        conflictingOrStale.eq(1),
        5,
        c.If(
          verified.eq(0),
          5,
          c.If(
            ssiRecipient.eq(1),
            1,
            c.If(
              qualifyingCategory.eq(0),
              4,
              c.If(
                c.Not(incomePass),
                2,
                c.If(c.Not(resourcePass), 3, 0),
              ),
            ),
          ),
        ),
      ),
    );
    outputs = ['outcome_code', 'non_magi_income_limit', 'non_magi_resource_limit'];
  } else if (kind === 'snap_benefit') {
    // Ported directly from jawn_the_younger's SNAP formal model (7 CFR 273.9 / 273.10).
    const earned = integer('earned_income', facts.earnedIncome);
    const unearned = integer('unearned_income', facts.unearnedIncome);
    const care = integer('dependent_care', facts.dependentCare);
    const medical = integer('medical_expenses', facts.medicalExpenses);
    const shelter = integer('shelter_costs', facts.shelterCosts);
    const gross = derived('gross_income', earned.add(unearned));
    const earnedDeduction = derived('earned_deduction', earned.mul(rules.earnedIncomeDeductionPercent).add(50).div(100));
    const medicalDeduction = derived(
      'medical_deduction',
      facts.hasElderlyOrDisabledMember ? nonnegative(medical.sub(rules.excessMedicalThreshold)) : c.Int.val(0),
    );
    const beforeShelter = derived(
      'income_before_shelter',
      nonnegative(
        gross
          .sub(earnedDeduction)
          .sub(lookupStdDeduction(rules.standardDeduction, facts.householdSize))
          .sub(medicalDeduction)
          .sub(care),
      ),
    );
    const half = derived('half_income', beforeShelter.mul(rules.excessShelterHalfIncomePercent).add(50).div(100));
    const excess = nonnegative(shelter.sub(half));
    const shelterDeduction = derived(
      'shelter_deduction',
      facts.hasElderlyOrDisabledMember
        ? excess
        : c.If(excess.le(rules.maximumExcessShelterDeduction), excess, rules.maximumExcessShelterDeduction),
    );
    const net = derived('net_income', nonnegative(beforeShelter.sub(shelterDeduction)));
    const share = derived('household_share', net.mul(rules.householdSharePercent).add(99).div(100));
    const allotment = derived('allotment_before_minimum', c.Int.val(lookupTable(rules.maximumAllotment, facts.householdSize)).sub(share));
    const grossLimit = rules.grossLimitOverride ?? lookupTable(rules.grossMonthlyIncomeLimit, facts.householdSize);
    const netLimit = lookupTable(rules.netMonthlyIncomeLimit, facts.householdSize);
    const grossFails =
      facts.categoricallyEligible || facts.hasElderlyOrDisabledMember ? c.Bool.val(false) : gross.gt(grossLimit);
    const netFails = facts.categoricallyEligible ? c.Bool.val(false) : net.gt(netLimit);

    // 0 = benefit, 1 = not_eligible_gross, 2 = not_eligible_net, 3 = no_benefit_initial_month, 4 = no_benefit
    const outcome = derived(
      'outcome_code',
      c.If(
        grossFails,
        1,
        c.If(
          netFails,
          2,
          facts.initialMonth
            ? c.If(allotment.lt(rules.initialMonthMinimumAllotment), 3, c.If(allotment.le(0), 4, 0))
            : facts.householdSize <= rules.minimumBenefitHouseholdSize
              ? 0
              : c.If(allotment.le(0), 4, 0),
        ),
      ),
    );
    derived(
      'benefit',
      c.If(
        outcome.eq(0),
        !facts.initialMonth && facts.householdSize <= rules.minimumBenefitHouseholdSize
          ? max(rules.minimumBenefit, allotment)
          : allotment,
        0,
      ),
    );
    outputs = ['outcome_code', 'benefit', 'net_income', 'household_share'];
  } else if (kind === 'fpl_benefit') {
    // Formal Z3 eligibility verification for FPL-thresholded federal/state/local benefit programs.
    const monthlyIncome = integer('monthly_income', facts.monthlyIncome);
    const fplDollars = integer('monthly_fpl_dollars', rules.monthlyFplDollars);
    const limitPct = integer('income_limit_fpl_pct', rules.fplPct);
    const incomeLimit = derived('income_limit_dollars', fplDollars.mul(limitPct).add(50).div(100));
    const age = integer('applicant_age', facts.age);
    const minAge = integer('min_age_required', rules.minAge ?? 0);
    const hasMinorChild = integer('has_minor_child', facts.hasMinorChild ? 1 : 0);
    const requiresMinorChild = integer('requires_minor_child', rules.requiresMinorChild ? 1 : 0);
    const verified = integer('agency_facts_verified', facts.agencyFactsVerified ? 1 : 0);

    const ageOk = age.ge(minAge);
    const childOk = c.Or(requiresMinorChild.eq(0), hasMinorChild.eq(1));
    const incomeOk = monthlyIncome.le(incomeLimit);

    // 0 = eligible, 1 = over_income, 2 = age_not_met, 3 = household_composition_not_met, 4 = additional_info_needed
    derived(
      'outcome_code',
      c.If(
        verified.eq(0),
        4,
        c.If(
          c.Not(ageOk),
          2,
          c.If(
            c.Not(childOk),
            3,
            c.If(incomeOk, 0, 1),
          ),
        ),
      ),
    );
    outputs = ['outcome_code', 'income_limit_dollars'];
  } else if (kind === 'tax_credit') {
    // Formal Z3 verification of federal/state tax credit statutory bounds (IRC 32, 24, 25A, 21, 25B).
    const annualIncome = integer('annual_agi_dollars', facts.annualAgiDollars);
    const earnedIncome = integer('annual_earned_dollars', facts.annualEarnedDollars);
    const investmentIncome = integer('annual_investment_dollars', facts.annualInvestmentDollars);
    const phaseOutLimit = integer('income_phaseout_limit_dollars', rules.incomePhaseOutLimitDollars);
    const investmentLimit = integer('investment_income_limit_dollars', rules.investmentIncomeLimitDollars);
    const qualifyingChildren = integer('qualifying_children', facts.qualifyingChildren);
    const requiresQualifyingChild = integer('requires_qualifying_child', rules.requiresQualifyingChild ? 1 : 0);
    const requiresEarnedIncome = integer('requires_earned_income', rules.requiresEarnedIncome ? 1 : 0);
    const ssnVerified = integer('ssn_verified', facts.ssnVerified ? 1 : 0);

    const ssnOk = ssnVerified.eq(1);
    const incomeOk = annualIncome.le(phaseOutLimit);
    const investOk = c.Or(investmentLimit.eq(0), investmentIncome.le(investmentLimit));
    const childOk = c.Or(requiresQualifyingChild.eq(0), qualifyingChildren.ge(1));
    const earnedOk = c.Or(requiresEarnedIncome.eq(0), earnedIncome.gt(0));

    // 0 = eligible, 1 = ssn_unverified, 2 = over_income_limit, 3 = over_investment_limit,
    // 4 = missing_qualifying_child, 5 = missing_earned_income
    derived(
      'outcome_code',
      c.If(
        c.Not(ssnOk),
        1,
        c.If(
          c.Not(earnedOk),
          5,
          c.If(
            c.Not(childOk),
            4,
            c.If(
              c.Not(investOk),
              3,
              c.If(incomeOk, 0, 2),
            ),
          ),
        ),
      ),
    );
    outputs = ['outcome_code', 'income_phaseout_limit_dollars'];
  } else if (kind === 'state_eitc') {
    const programCode = rules.programCode;
    const jurisdictionMatches = jurisdictionMatch(facts, rules);
    const verified = integer('agency_facts_verified', facts.agencyFactsVerified ? 1 : 0);
    const conflicting = integer('conflicting_or_stale', facts.conflictingOrStale ? 1 : 0);
    const earnedCents = integer('annual_earned_income_cents', facts.annualEarnedIncomeCents);
    const agiCents = integer('annual_agi_cents', facts.annualAgiCents);
    const federalCreditCents = integer('federal_eitc_cents', facts.federalEitcCents);
    const federalEligible = integer('federal_eitc_eligible', facts.federalEitcEligible ? 1 : 0);
    const qualifyingChildren = integer('qualifying_children', facts.qualifyingChildren);
    const jointFiler = integer('married_filing_jointly', facts.marriedFilingJointly ? 1 : 0);
    const taxLiabilityCents = integer('state_tax_liability_cents', facts.stateTaxLiabilityCents);
    let credit;
    let incomeLimitCents = 0;
    let refundable = rules.refundable ? 1 : 0;
    let eligibility;

    if (programCode === 'CA_CALEITC') {
      const childIndex = Math.min(3, Math.max(0, Math.trunc(Number(facts.qualifyingChildren) || 0)));
      const schedule = rules.calEitcByChildren[childIndex];
      const cap = integer('annual_income_cap_cents', Math.round(rules.annualIncomeCapDollars * 100));
      const phaseInEnd = integer('phase_in_end_cents', schedule.phaseInEndCents);
      const phaseInRate = integer('phase_in_rate_bps', schedule.phaseInRateBps);
      const maxCredit = integer('maximum_credit_cents', schedule.maxCreditCents);
      const phaseOutStart = integer('phase_out_start_cents', schedule.phaseOutStartCents);
      const phaseOutEnd = integer('phase_out_end_cents', schedule.phaseOutEndCents);
      const phaseInIncome = c.If(earnedCents.le(phaseInEnd), earnedCents, phaseInEnd);
      const phaseInCredit = c.If(
        phaseInIncome.mul(phaseInRate).div(10000).le(maxCredit),
        phaseInIncome.mul(phaseInRate).div(10000),
        maxCredit,
      );
      const phaseOutCredit = c.If(
        agiCents.le(phaseOutStart),
        phaseInCredit,
        c.If(
          agiCents.ge(phaseOutEnd),
          0,
          phaseInCredit.mul(phaseOutEnd.sub(agiCents)).div(phaseOutEnd.sub(phaseOutStart)),
        ),
      );
      incomeLimitCents = cap;
      credit = c.If(
        c.And(earnedCents.gt(0), agiCents.le(cap)),
        phaseOutCredit,
        0,
      );
      eligibility = c.And(earnedCents.gt(0), agiCents.le(cap));
    } else {
      const childIndex = c.If(qualifyingChildren.le(0), 0,
        c.If(qualifyingChildren.eq(1), 1, c.If(qualifyingChildren.eq(2), 2, 3)));
      const singleLimits = rules.federalIncomeLimitDollars.single.map((value) => c.Int.val(value * 100));
      const jointLimits = rules.federalIncomeLimitDollars.joint.map((value) => c.Int.val(value * 100));
      const limitForChildren = (limits) => c.If(
        childIndex.eq(0), limits[0],
        c.If(childIndex.eq(1), limits[1], c.If(childIndex.eq(2), limits[2], limits[3])),
      );
      incomeLimitCents = derived(
        'federal_income_limit_cents',
        c.If(jointFiler.eq(1), limitForChildren(jointLimits), limitForChildren(singleLimits)),
      );
      const ratePercent = programCode === 'DC_EITC'
        ? c.If(qualifyingChildren.gt(0), rules.childRatePercent, rules.childlessRatePercent)
        : c.Int.val(rules.ratePercent);
      const calculatedCredit = federalCreditCents.mul(ratePercent).div(100);
      credit = refundable
        ? calculatedCredit
        : c.If(calculatedCredit.le(taxLiabilityCents), calculatedCredit, taxLiabilityCents);
      eligibility = c.And(
        federalEligible.eq(1),
        earnedCents.gt(0),
        federalCreditCents.gt(0),
        agiCents.le(incomeLimitCents),
      );
    }

    const status = derived(
      'outcome_code',
      c.If(
        jurisdictionMatches.eq(0),
        4,
        c.If(
          c.Or(verified.eq(0), conflicting.eq(1)),
          3,
          c.If(eligibility, 0, 1),
        ),
      ),
    );
    derived('state_credit_cents', c.If(status.eq(0), credit, 0));
    derived('state_credit_refundable', refundable);
    outputs = ['outcome_code', 'jurisdiction_matches', 'state_credit_cents', 'state_credit_refundable'];
    if (programCode === 'CA_CALEITC') outputs.push('annual_income_cap_cents');
    else outputs.push('federal_income_limit_cents');
  } else if (kind === 'phl_program') {
    const programCode = rules.programCode;
    const jurisdictionMatches = jurisdictionMatch(facts, rules);
    const verified = integer('agency_facts_verified', facts.agencyFactsVerified ? 1 : 0);
    const conflicting = integer('conflicting_or_stale', facts.conflictingOrStale ? 1 : 0);
    const annualIncome = integer('annual_household_income_dollars', facts.annualHouseholdIncomeDollars);
    const monthlyIncome = integer('monthly_household_income_dollars', facts.monthlyHouseholdIncomeDollars);
    const householdSize = Math.max(1, Math.trunc(Number(facts.householdSize) || 1));
    const married = integer('married_household', facts.married ? 1 : 0);
    const age = integer('applicant_age', facts.age);
    const zero = c.Int.val(0);
    const minExpr = (left, right) => c.If(left.le(right), left, right);

    if (programCode === 'PHL_BSRP') {
      const incomeLimit = integer(
        'annual_income_limit_dollars',
        lookupTable(rules.annualIncomeLimitByHouseholdSize, householdSize),
      );
      const homeowner = integer('is_homeowner', facts.isHomeowner ? 1 : 0);
      const primaryResidence = integer('primary_residence', facts.primaryResidence ? 1 : 0);
      const noOtherProperty = integer('no_other_residential_property', facts.noOtherResidentialProperty ? 1 : 0);
      const taxesCurrent = integer('property_taxes_current', facts.propertyTaxesCurrent ? 1 : 0);
      const waterCurrent = integer('water_bill_current', facts.waterBillCurrent ? 1 : 0);
      const eligibleEmergency = integer('eligible_repair_emergency', facts.eligibleRepairEmergency ? 1 : 0);
      const repairEstimate = integer('approved_repair_estimate_dollars', facts.approvedRepairEstimateDollars);
      const categoricalPass = c.And(
        homeowner.eq(1), primaryResidence.eq(1), noOtherProperty.eq(1),
        taxesCurrent.eq(1), waterCurrent.eq(1), eligibleEmergency.eq(1),
      );
      const status = derived(
        'outcome_code',
        c.If(jurisdictionMatches.eq(0), 4, c.If(c.Or(verified.eq(0), conflicting.eq(1)), 3,
          c.If(annualIncome.gt(incomeLimit), 2, c.If(categoricalPass, 0, 1)))),
      );
      derived('benefit_amount_dollars', c.If(status.eq(0), repairEstimate, zero));
      outputs = ['outcome_code', 'jurisdiction_matches', 'annual_income_limit_dollars', 'benefit_amount_dollars'];
    } else if (programCode === 'PHL_LOOP') {
      const legacyEnrollment = integer('loop_legacy_enrollment', facts.enrolledBefore2023 ? 1 : 0);
      const incomeLimit120 = lookupTable(rules.annualIncomeLimit120Ami, householdSize);
      const incomeLimit150 = lookupTable(rules.annualIncomeLimit150Ami, householdSize);
      const incomeLimit = derived(
        'annual_income_limit_dollars',
        c.If(legacyEnrollment.eq(1), incomeLimit150, incomeLimit120),
      );
      const yearsOwned = integer('owner_occupied_years', facts.ownerOccupiedYears);
      const purchaseAssistance = integer('qualifying_purchase_assistance', facts.qualifyingPurchaseAssistance ? 1 : 0);
      const minYears = derived(
        'minimum_owner_occupied_years',
        c.If(purchaseAssistance.eq(1), rules.minOwnerOccupiedYearsWithPurchaseAssistance, rules.minOwnerOccupiedYears),
      );
      const primaryResidence = integer('primary_residence', facts.primaryResidence ? 1 : 0);
      const taxesCurrent = integer('property_taxes_current_or_agreement', facts.propertyTaxesCurrentOrAgreement ? 1 : 0);
      const oneYearIncrease = integer('one_year_assessment_increase_bps', facts.oneYearAssessmentIncreaseBps);
      const fiveYearIncrease = integer('five_year_assessment_increase_bps', facts.fiveYearAssessmentIncreaseBps);
      const oneYearAssessment = integer('prior_year_assessment_dollars', facts.priorYearAssessmentDollars);
      const fiveYearLow = integer('five_year_low_assessment_dollars', facts.fiveYearLowAssessmentDollars);
      const currentAssessment = integer('current_assessment_dollars', facts.currentAssessmentDollars);
      const oneYearTrigger = oneYearIncrease.ge(rules.oneYearAssessmentIncreaseBps);
      const fiveYearTrigger = fiveYearIncrease.ge(rules.fiveYearAssessmentIncreaseBps);
      const trigger = c.Or(oneYearTrigger, fiveYearTrigger);
      const oneYearCap = oneYearAssessment.mul(rules.oneYearAssessmentCapBps).div(10000);
      const fiveYearCap = fiveYearLow.mul(rules.fiveYearAssessmentCapBps).div(10000);
      const assessmentCap = derived(
        'assessment_cap_dollars',
        c.If(c.And(oneYearTrigger, fiveYearTrigger), minExpr(oneYearCap, fiveYearCap),
          c.If(oneYearTrigger, oneYearCap, c.If(fiveYearTrigger, fiveYearCap, 0))),
      );
      const tenureOk = yearsOwned.ge(minYears);
      const incomeOk = annualIncome.le(incomeLimit);
      const categoricalPass = c.And(primaryResidence.eq(1), taxesCurrent.eq(1));
      const status = derived(
        'outcome_code',
        c.If(jurisdictionMatches.eq(0), 6, c.If(c.Or(verified.eq(0), conflicting.eq(1)), 5,
          c.If(c.Not(incomeOk), 2, c.If(c.Not(tenureOk), 3,
            c.If(c.Not(trigger), 4, c.If(categoricalPass, 0, 1)))))),
      );
      derived('assessment_cap_dollars', assessmentCap);
      derived('benefit_amount_dollars', c.If(status.eq(0), c.If(currentAssessment.gt(assessmentCap), currentAssessment.sub(assessmentCap), 0), 0));
      outputs = ['outcome_code', 'jurisdiction_matches', 'annual_income_limit_dollars', 'assessment_cap_dollars', 'benefit_amount_dollars'];
    } else if (['PHL_TAP', 'PHL_SPLASH', 'PHL_WRAP'].includes(programCode)) {
      const monthlyFpl = integer('monthly_fpl_dollars', rules.monthlyFplDollars);
      const accountHolder = integer('pwd_account_holder', facts.pwdAccountHolder ? 1 : 0);
      const annualIncomeLimit = derived('annual_income_limit_dollars', monthlyFpl.mul(12).mul(rules.incomeLimitFplPercent).div(100));
      const annualIncomeCents = integer('annual_income_cents', facts.annualHouseholdIncomeCents);
      const monthlyBillCents = integer('monthly_water_bill_cents', facts.monthlyWaterBillCents);
      const incomePercent = derived('income_as_fpl_percent', annualIncomeCents.div(monthlyFpl.mul(12)));
      const tier = derived(
        'tap_tier',
        c.If(incomePercent.le(rules.tierCutoffsFplPercent[0]), 1,
          c.If(incomePercent.le(rules.tierCutoffsFplPercent[1]), 2,
            c.If(incomePercent.le(rules.tierCutoffsFplPercent[2]), 3,
              c.If(incomePercent.le(rules.tierCutoffsFplPercent[3]), 4,
                c.If(incomePercent.le(rules.tierCutoffsFplPercent[4]), 5, 0))))),
      );
      const status = derived(
        'outcome_code',
        c.If(jurisdictionMatches.eq(0), 4, c.If(c.Or(verified.eq(0), conflicting.eq(1)), 3,
          c.If(accountHolder.eq(0), 1, c.If(annualIncomeCents.gt(annualIncomeLimit.mul(100)), 2, 0)))),
      );
      const minBillShare = annualIncomeCents.mul(rules.billShareMinPercent).div(1200);
      const maxBillShare = annualIncomeCents.mul(rules.billShareMaxPercent).div(1200);
      derived('tap_bill_share_min_cents', c.If(status.eq(0), minExpr(monthlyBillCents, minBillShare), zero));
      derived('tap_bill_share_max_cents', c.If(status.eq(0), minExpr(monthlyBillCents, maxBillShare), zero));
      derived('tap_monthly_benefit_min_cents', c.If(status.eq(0), c.If(monthlyBillCents.gt(maxBillShare), monthlyBillCents.sub(maxBillShare), zero), zero));
      derived('tap_monthly_benefit_max_cents', c.If(status.eq(0), c.If(monthlyBillCents.gt(minBillShare), monthlyBillCents.sub(minBillShare), zero), zero));
      outputs = [
        'outcome_code', 'jurisdiction_matches', 'annual_income_limit_dollars', 'tap_tier',
        'tap_bill_share_min_cents', 'tap_bill_share_max_cents',
        'tap_monthly_benefit_min_cents', 'tap_monthly_benefit_max_cents',
      ];
    } else if (programCode === 'PHL_UESF') {
      const utility = integer('utility_code', facts.utilityCode);
      const isPeco = utility.eq(1);
      const isPwd = utility.eq(2);
      const incomeLimitFplPercent = derived('income_limit_fpl_percent', c.If(isPeco, rules.pecoIncomeLimitFplPercent, rules.pwdIncomeLimitFplPercent));
      const monthlyFpl = integer('monthly_fpl_dollars', rules.monthlyFplDollars);
      const incomeLimit = derived('monthly_income_limit_dollars', monthlyFpl.mul(incomeLimitFplPercent).div(100));
      const shutoffNotice = integer('has_termination_notice', facts.hasTerminationNotice ? 1 : 0);
      const serviceTerminated = integer('service_terminated', facts.serviceTerminated ? 1 : 0);
      const arrears = integer('utility_arrears_dollars', facts.utilityArrearsDollars);
      const grantInLast12 = integer('peco_grant_in_last_12_months', facts.grantInLast12Months ? 1 : 0);
      const grantInLast24 = integer('pwd_grant_in_last_24_months', facts.grantInLast24Months ? 1 : 0);
      const approvedGrantLimit = integer('approved_grant_limit_dollars', facts.approvedGrantLimitDollars);
      const utilityKnown = c.Or(isPeco, isPwd);
      const emergency = c.Or(
        c.And(isPeco, c.Or(shutoffNotice.eq(1), serviceTerminated.eq(1))),
        c.And(isPwd, c.Or(shutoffNotice.eq(1), arrears.ge(rules.pwdArrearsMinimumDollars))),
      );
      const repeatOk = c.Or(c.And(isPeco, grantInLast12.eq(0)), c.And(isPwd, grantInLast24.eq(0)));
      const status = derived(
        'outcome_code',
        c.If(jurisdictionMatches.eq(0), 5, c.If(c.Or(verified.eq(0), conflicting.eq(1), c.Not(utilityKnown)), 4,
          c.If(monthlyIncome.gt(incomeLimit), 2, c.If(c.Not(repeatOk), 3,
            c.If(c.Not(emergency), 1, 0))))),
      );
      derived('benefit_amount_dollars', c.If(status.eq(0), minExpr(arrears, approvedGrantLimit), zero));
      outputs = ['outcome_code', 'jurisdiction_matches', 'income_limit_fpl_percent', 'monthly_income_limit_dollars', 'benefit_amount_dollars'];
    } else if (programCode === 'PHL_TAX_FREEZE' || programCode === 'PHL_SENIOR_FREEZE') {
      const seniorProgram = programCode === 'PHL_SENIOR_FREEZE';
      const incomeLimit = integer('annual_income_limit_dollars', married.eq(1) ? rules.marriedIncomeLimitDollars : rules.singleIncomeLimitDollars);
      const primaryResidence = integer('primary_residence', facts.primaryResidence ? 1 : 0);
      const ownerOccupied = integer('owner_occupied', facts.ownerOccupied ? 1 : 0);
      const delinquentTaxes = integer('delinquent_property_taxes', facts.delinquentPropertyTaxes ? 1 : 0);
      const yearsOwned = integer('owner_occupied_years', facts.ownerOccupiedYears);
      const survivingSpouse = integer('qualifying_surviving_spouse', facts.qualifyingSurvivingSpouse ? 1 : 0);
      const priorEnrollment = integer('previously_enrolled', facts.previouslyEnrolled ? 1 : 0);
      const currentTaxBill = integer('current_annual_property_tax_dollars', facts.currentAnnualPropertyTaxDollars);
      const frozenTaxBill = integer('frozen_annual_property_tax_dollars', facts.frozenAnnualPropertyTaxDollars);
      const ageOk = seniorProgram
        ? c.Or(age.ge(rules.minimumAge), c.And(survivingSpouse.eq(1), age.ge(rules.survivingSpouseMinimumAge), priorEnrollment.eq(1)))
        : c.Bool.val(true);
      const tenureOk = seniorProgram ? yearsOwned.ge(rules.minOwnerOccupiedYears) : c.Bool.val(true);
      const categoricalPass = c.And(primaryResidence.eq(1), ownerOccupied.eq(1), delinquentTaxes.eq(0));
      const status = derived(
        'outcome_code',
        c.If(jurisdictionMatches.eq(0), 5, c.If(c.Or(verified.eq(0), conflicting.eq(1)), 4,
          c.If(annualIncome.gt(incomeLimit), 2,
            seniorProgram
              ? c.If(c.Not(ageOk), 1, c.If(c.Not(tenureOk), 3, c.If(categoricalPass, 0, 1)))
              : c.If(categoricalPass, 0, 1)))),
      );
      derived('benefit_amount_dollars', c.If(status.eq(0), c.If(currentTaxBill.gt(frozenTaxBill), currentTaxBill.sub(frozenTaxBill), 0), zero));
      outputs = ['outcome_code', 'jurisdiction_matches', 'annual_income_limit_dollars', 'benefit_amount_dollars'];
    } else if (programCode === 'PHL_WAGE_TAX_REFUND') {
      const monthlyFpl = integer('monthly_fpl_dollars', rules.monthlyFplDollars);
      const incomeLimit = derived('annual_income_limit_dollars', monthlyFpl.mul(12).mul(rules.incomeLimitFplPercent).div(100));
      const resident = integer('philadelphia_resident', facts.isPhiladelphiaResident ? 1 : 0);
      const wageTaxPaid = integer('wage_tax_paid_cents', facts.wageTaxPaidCents);
      const refundableTax = integer('approved_refundable_tax_cents', facts.approvedRefundableTaxCents);
      const status = derived(
        'outcome_code',
        c.If(jurisdictionMatches.eq(0), 5, c.If(c.Or(verified.eq(0), conflicting.eq(1)), 4,
          c.If(resident.eq(0), 1, c.If(wageTaxPaid.le(0), 2,
            c.If(annualIncome.gt(incomeLimit), 3, 0))))),
      );
      derived('benefit_amount_cents', c.If(status.eq(0), minExpr(wageTaxPaid, minExpr(refundableTax, wageTaxPaid)), zero));
      outputs = ['outcome_code', 'jurisdiction_matches', 'annual_income_limit_dollars', 'benefit_amount_cents'];
    } else if (programCode === 'PA_PACE') {
      const pennsylvaniaResident = integer('pennsylvania_resident', facts.isPennsylvaniaResident ? 1 : 0);
      const partD = integer('medicare_part_d_enrolled', facts.medicarePartDEnrolled ? 1 : 0);
      const disabled = integer('disabled_or_ssd', facts.hasDisabilityOrSsd ? 1 : 0);
      const marriedLimit = integer('married_household', facts.married ? 1 : 0);
      const paceLimit = derived('pace_income_limit_dollars', c.If(marriedLimit.eq(1), rules.paceMarriedIncomeLimitDollars, rules.paceSingleIncomeLimitDollars));
      const pacenetLimit = derived('pacenet_income_limit_dollars', c.If(marriedLimit.eq(1), rules.pacenetMarriedIncomeLimitDollars, rules.pacenetSingleIncomeLimitDollars));
      const ageCategory = c.Or(age.ge(rules.minimumAge), c.And(age.ge(rules.disabledMinimumAge), disabled.eq(1)));
      const programTier = derived('pace_tier', c.If(annualIncome.le(paceLimit), 1, c.If(annualIncome.le(pacenetLimit), 2, 0)));
      const drugCost = integer('prescription_retail_cost_cents', facts.prescriptionRetailCostCents);
      const isBrand = integer('brand_drug', facts.isBrandDrug ? 1 : 0);
      const paceCopay = c.If(isBrand.eq(1), rules.paceBrandCopayDollars, rules.paceGenericCopayDollars);
      const pacenetCopay = c.If(isBrand.eq(1), rules.pacenetBrandCopayDollars, rules.pacenetGenericCopayDollars);
      const copay = derived('prescription_copay_dollars', c.If(programTier.eq(1), paceCopay, c.If(programTier.eq(2), pacenetCopay, 0)));
      const status = derived(
        'outcome_code',
        c.If(jurisdictionMatches.eq(0), 6, c.If(c.Or(verified.eq(0), conflicting.eq(1)), 5,
          c.If(c.Not(ageCategory), 3, c.If(c.Or(pennsylvaniaResident.eq(0), partD.eq(0)), 4, c.If(programTier.eq(0), 2, programTier.sub(1)))))),
      );
      derived('benefit_amount_cents', c.If(status.le(1), c.If(drugCost.gt(copay.mul(100)), drugCost.sub(copay.mul(100)), 0), 0));
      outputs = ['outcome_code', 'jurisdiction_matches', 'pace_income_limit_dollars', 'pacenet_income_limit_dollars', 'pace_tier', 'prescription_copay_dollars', 'benefit_amount_cents'];
    } else {
      throw new Error(`Unsupported Philadelphia/Pennsylvania program: ${programCode}`);
    }
  } else if (kind === 'phl_city_id') {
    // Philadelphia Municipal ID (PHL City ID): jurisdiction scope, residency, minimum age 13
    // (Regs. Sec. E), and guardian consent under age 14 (Phila. Code Sec. 9-3201(3)-(4); Ch. 21-2700).
    // No income test and no citizenship/immigration documentation requirement.
    const jurisdictionMatches = integer('jurisdiction_matches_phl', facts.jurisdictionMatches ? 1 : 0);
    const isResident = integer('is_phl_resident', facts.isPhiladelphiaResident ? 1 : 0);
    const residencyVerified = integer('residency_verified', facts.residencyVerified ? 1 : 0);
    const age = integer('applicant_age', facts.age);
    const minAge = integer('min_age_required', rules.minAge);
    const guardianConsentUnderAge = integer('guardian_consent_under_age', rules.guardianConsentUnderAge);
    const guardianConsentPresent = integer('guardian_consent_present', facts.guardianConsentPresent ? 1 : 0);
    const verified = integer('agency_facts_verified', facts.agencyFactsVerified ? 1 : 0);
    const conflictingOrStale = integer('conflicting_or_stale', facts.conflictingOrStale ? 1 : 0);

    const ageMeetsMinimum = age.ge(minAge);
    const guardianConsentSatisfied = c.Or(age.ge(guardianConsentUnderAge), guardianConsentPresent.eq(1));

    // outcome_code: 0 = eligible, 1 = not_philadelphia_resident, 2 = below_minimum_age,
    // 3 = guardian_consent_required, 4 = additional_info_needed, 5 = out_of_jurisdiction
    derived(
      'outcome_code',
      c.If(
        jurisdictionMatches.eq(0),
        5,
        c.If(
          c.Or(conflictingOrStale.eq(1), verified.eq(0), residencyVerified.eq(0)),
          4,
          c.If(
            isResident.eq(0),
            1,
            c.If(
              c.Not(ageMeetsMinimum),
              2,
              c.If(c.Not(guardianConsentSatisfied), 3, 0),
            ),
          ),
        ),
      ),
    );
    outputs = ['outcome_code'];
  } else if (kind === 'phl_homestead') {
    // Philadelphia Homestead Exemption (Phila. Code 19-1301.1(2)(a); 19-1301.2(2.4)):
    // Owner-occupied primary residence in Philadelphia yields $100,000 assessed value reduction. No income test.
    const jurisdictionMatches = integer('jurisdiction_matches_phl', facts.jurisdictionMatches ? 1 : 0);
    const isOwnerOccupied = integer('is_owner_occupied', facts.isOwnerOccupied ? 1 : 0);
    const ownerOccupancyVerified = integer('owner_occupancy_verified', facts.ownerOccupancyVerified ? 1 : 0);
    const exemptionDollars = integer('exemption_amount_dollars', rules.exemptionAmountDollars);
    const exemptionCents = integer('exemption_amount_cents', rules.exemptionAmountCents);
    const verified = integer('agency_facts_verified', facts.agencyFactsVerified ? 1 : 0);
    const conflictingOrStale = integer('conflicting_or_stale', facts.conflictingOrStale ? 1 : 0);

    // outcome_code: 0 = eligible, 1 = not_owner_occupied, 2 = additional_info_needed, 3 = out_of_jurisdiction
    const outcome = derived(
      'outcome_code',
      c.If(
        jurisdictionMatches.eq(0),
        3,
        c.If(
          c.Or(conflictingOrStale.eq(1), verified.eq(0), ownerOccupancyVerified.eq(0)),
          2,
          c.If(isOwnerOccupied.eq(1), 0, 1),
        ),
      ),
    );
    derived('applied_exemption_dollars', c.If(outcome.eq(0), exemptionDollars, 0));
    derived('applied_exemption_cents', c.If(outcome.eq(0), exemptionCents, 0));
    outputs = ['outcome_code', 'applied_exemption_dollars', 'applied_exemption_cents'];
  } else if (kind === 'phl_birt_exempt') {
    // Philadelphia BIRT Small Business Exemption (Phila. Code 19-2601; 19-2604):
    // First $100,000 of annual Philadelphia gross receipts is exempt from BIRT.
    const jurisdictionMatches = integer('jurisdiction_matches_phl', facts.jurisdictionMatches ? 1 : 0);
    const grossReceipts = integer('annual_gross_receipts_dollars', facts.annualGrossReceiptsDollars);
    const threshold = integer('gross_receipts_threshold_dollars', rules.grossReceiptsThresholdDollars);
    const isPhlBusiness = integer('is_phl_business', facts.isPhiladelphiaBusiness ? 1 : 0);
    const businessVerified = integer('business_verified', facts.businessVerified ? 1 : 0);
    const receiptsVerified = integer('gross_receipts_verified', facts.grossReceiptsVerified ? 1 : 0);
    const verified = integer('agency_facts_verified', facts.agencyFactsVerified ? 1 : 0);
    const conflictingOrStale = integer('conflicting_or_stale', facts.conflictingOrStale ? 1 : 0);

    const withinThreshold = grossReceipts.le(threshold);

    // outcome_code: 0 = eligible (fully exempt), 1 = over_gross_receipts_threshold,
    // 2 = not_philadelphia_business, 3 = additional_info_needed, 4 = out_of_jurisdiction
    const outcome = derived(
      'outcome_code',
      c.If(
        jurisdictionMatches.eq(0),
        4,
        c.If(
          c.Or(conflictingOrStale.eq(1), verified.eq(0), businessVerified.eq(0), receiptsVerified.eq(0)),
          3,
          c.If(
            isPhlBusiness.eq(0),
            2,
            c.If(withinThreshold, 0, 1),
          ),
        ),
      ),
    );
    derived(
      'exempt_receipts_dollars',
      c.If(outcome.eq(0), grossReceipts, c.If(outcome.eq(1), threshold, 0)),
    );
    derived(
      'taxable_receipts_dollars',
      c.If(outcome.eq(1), grossReceipts.sub(threshold), 0),
    );
    outputs = ['outcome_code', 'exempt_receipts_dollars', 'taxable_receipts_dollars'];
  } else {
    throw new Error(`Unsupported Z3 solver job kind: ${kind}`);
  }

  const smtlib = solver.toString();
  const status = await solver.check();
  if (status !== 'sat') {
    parentPort.postMessage({ status, solver: solverVersion, smtlib, model: null });
    return;
  }

  const model = solver.model();
  const decoded = Object.fromEntries(
    Object.entries(values).map(([name, expr]) => [name, Number(model.eval(expr).toString())]),
  );
  const alternate = c.Or(...outputs.map((name) => values[name].neq(decoded[name])));
  solver.add(alternate);
  const uniqueness = await solver.check();
  const proof = uniqueness === 'unsat' ? solver.proof()?.toString() ?? null : null;
  if (proof && Buffer.byteLength(proof) > 1024 * 1024) {
    throw new Error('Proof exceeds the supported evidence limit.');
  }

  parentPort.postMessage({
    status,
    solver: solverVersion,
    smtlib,
    uniqueness,
    uniquenessAssertion: alternate.toString(),
    proof,
    model: decoded,
  });
}
