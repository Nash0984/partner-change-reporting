import type {Definition} from './ruleDefinition';

export function ruleFixture(): Definition {
  return {
    name: 'Income limit',
    packageKey: 'snap.income',
    family: 'benefit_eligibility',
    programCode: 'SNAP',
    jurisdictionCode: 'US-PA',
    version: '2026.1',
    effectiveFrom: '2026-10-01',
    effectiveTo: null,
    precedence: 10,
    facts: [
      {
        name: 'monthly_income',
        type: 'integer',
        unit: 'USD_CENTS',
        description: 'Monthly income',
      },
      {
        name: 'elderly',
        type: 'boolean',
        unit: 'BOOLEAN',
        description: 'Elderly member',
      },
    ],
    outputs: [
      {
        name: 'eligible',
        type: 'boolean',
        unit: 'BOOLEAN',
        description: 'Eligible',
      },
    ],
    expressions: {
      eligible: {
        op: 'or',
        values: [
          {op: 'fact', name: 'elderly'},
          {
            op: 'lte',
            left: {op: 'fact', name: 'monthly_income'},
            right: {
              op: 'const',
              type: 'integer',
              unit: 'USD_CENTS',
              value: 251000,
            },
          },
        ],
      },
    },
    examples: [
      {
        name: 'At the limit',
        facts: {monthly_income: 251000, elderly: false},
        expectedOutputs: {eligible: true},
      },
    ],
  };
}
