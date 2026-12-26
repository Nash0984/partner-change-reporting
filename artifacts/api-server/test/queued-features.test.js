import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {closeZ3Pool, runZ3} from '../src/eligibility/z3-engine.js';
import {philadelphiaRules} from '../src/eligibility/program-evaluators.js';
import {sharedFiguresOn} from '../src/eligibility/shared-rule-figures.js';
import {detectRuleSourceConflict} from '../src/eligibility/shared-rule-store.js';
import {
  buildMaryland502MefXml,
  validateMaryland502MefXml,
} from '../src/eligibility/mef-xml.js';
import {
  DEFAULT_MAINTENANCE_INTERVAL_MS,
  resolveMaintenanceIntervalMs,
} from '../src/platform-health/routes.js';

after(async () => {
  await closeZ3Pool();
});

test('PHL_UESF requires a LIHEAP application when LIHEAP season is open for PECO', async () => {
  const baseFacts = {
    jurisdictionCode: 'US-PA-PHL',
    agencyFactsVerified: true,
    conflictingOrStale: false,
    monthlyHouseholdIncomeDollars: 1200,
    utilityCode: 1, // PECO
    hasTerminationNotice: true,
    serviceTerminated: false,
    utilityArrearsDollars: 900,
    grantInLast24Months: false,
  };
  const rules = {
    ...philadelphiaRules('PHL_UESF', sharedFiguresOn('2026-12-25')),
    programCode: 'PHL_UESF',
    jurisdictionScope: 'US-PA-PHL',
    annualFplDollars: 15_600,
  };

  const blocked = await runZ3({
    kind: 'phl_program',
    facts: {...baseFacts, liheapSeasonOpen: true, appliedForLiheap: false},
    rules,
  });
  assert.equal(blocked.status, 'sat');
  assert.equal(blocked.uniqueness, 'unsat');
  assert.equal(blocked.model.outcome_code, 6);
  assert.equal(blocked.model.benefit_amount_dollars, 0);

  const eligible = await runZ3({
    kind: 'phl_program',
    facts: {...baseFacts, liheapSeasonOpen: true, appliedForLiheap: true},
    rules,
  });
  assert.equal(eligible.status, 'sat');
  assert.equal(eligible.uniqueness, 'unsat');
  assert.equal(eligible.model.outcome_code, 0);
  assert.equal(eligible.model.benefit_amount_dollars, 900);

  // Off-season PECO does not require a LIHEAP application.
  const offSeason = await runZ3({
    kind: 'phl_program',
    facts: {...baseFacts, liheapSeasonOpen: false, appliedForLiheap: false},
    rules,
  });
  assert.equal(offSeason.model.outcome_code, 0);
});

test('detectRuleSourceConflict flags disagreeing active rule sources and accepts identical ones', () => {
  assert.equal(
    detectRuleSourceConflict([
      {jurisdiction: 'US-PA', content_sha256: 'aaa'},
      {jurisdiction: 'US-PA', content_sha256: 'aaa'},
    ]),
    null,
  );

  const conflict = detectRuleSourceConflict([
    {jurisdiction: 'US-PA', content_sha256: 'aaa'},
    {jurisdiction: 'US-PA', content_sha256: 'bbb'},
  ]);
  assert.ok(conflict);
  assert.equal(conflict.conflictingCount, 2);
  assert.deepEqual(conflict.hashes, ['aaa', 'bbb']);
});

test('validateMaryland502MefXml passes valid MD502 XML and flags schema and business-rule errors', () => {
  const sampleReturn = {
    caseId: 'C-502',
    taxYear: 2025,
    filingStatus: 'single',
    returnData: {
      taxpayerName: 'Test Resident',
      marylandCounty: 'baltimore_city',
    },
    calculation: {
      adjustedGrossIncome: 30000,
      stateTax: {
        jurisdictionCode: 'US-MD',
        standardDeduction: 2800,
        taxableIncome: 27200,
        stateTax: 1200,
        countyRate: 0.032,
        countyTax: 870,
        marylandEitc: 500,
        netStateTax: 1570,
      },
    },
  };
  const built = buildMaryland502MefXml(sampleReturn, {
    efin: '520123',
    softwareId: '12345678',
    now: new Date('2026-04-01T12:00:00Z'),
  });
  const ok = validateMaryland502MefXml(built.xmlPayload, sampleReturn);
  assert.equal(ok.schemaValidation, 'passed');
  assert.equal(ok.businessRulesValidation, 'passed');
  assert.equal(ok.productionEligible, false);
  assert.ok(ok.checksRun > 20);

  const badCounty = built.xmlPayload.replace(
    '<MarylandCountyCd>04</MarylandCountyCd>',
    '<MarylandCountyCd>99</MarylandCountyCd>',
  );
  const countyRes = validateMaryland502MefXml(badCounty);
  assert.equal(countyRes.schemaValidation, 'failed');

  const badMath = built.xmlPayload.replace(
    '<MarylandRefundAmt>0</MarylandRefundAmt>',
    '<MarylandRefundAmt>200</MarylandRefundAmt>',
  );
  const mathRes = validateMaryland502MefXml(badMath);
  assert.equal(mathRes.businessRulesValidation, 'failed');
});

test('resolveMaintenanceIntervalMs defaults to once a day so Neon can auto-suspend and supports 0 to disable', () => {
  assert.equal(resolveMaintenanceIntervalMs({}), 24 * 60 * 60_000);
  assert.equal(
    resolveMaintenanceIntervalMs({}),
    DEFAULT_MAINTENANCE_INTERVAL_MS,
  );
  assert.equal(
    resolveMaintenanceIntervalMs({
      PLATFORM_HEALTH_MAINTENANCE_INTERVAL_MS: '0',
    }),
    0,
  );
  assert.equal(
    resolveMaintenanceIntervalMs({
      PLATFORM_HEALTH_MAINTENANCE_INTERVAL_MS: '1000',
    }),
    60_000,
  );
  assert.equal(
    resolveMaintenanceIntervalMs({
      PLATFORM_HEALTH_MAINTENANCE_INTERVAL_MS: '1800000',
    }),
    1_800_000,
  );
});
