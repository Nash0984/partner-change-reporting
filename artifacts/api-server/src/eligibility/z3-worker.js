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

  const { kind, facts, rules } = job;
  let outputs = ['outcome_code'];

  if (kind === 'medicaid_magi') {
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
