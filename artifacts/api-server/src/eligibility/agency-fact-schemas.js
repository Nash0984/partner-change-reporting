import {PHL_LOCAL_RULES_2026} from './figures-missing-from-shared-rules.js';
import {findProgram} from './program-catalog.js';
import {latestSharedVersion} from './shared-rule-figures.js';

function displayLabel(name) {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/(Dollars|Cents|Bps)$/, '')
    .split(/\s+/)
    .filter(Boolean);
  const acronyms = new Map([
    ['agi', 'AGI'],
    ['birt', 'BIRT'],
    ['eitc', 'EITC'],
    ['fpl', 'FPL'],
    ['phl', 'Philadelphia'],
    ['pwd', 'PWD'],
    ['snap', 'SNAP'],
  ]);
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (acronyms.has(lower)) return acronyms.get(lower);
      return index === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word;
    })
    .join(' ');
}

export function isValidIsoDate(value) {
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
  ];
  return day >= 1 && day <= daysInMonth[month - 1];
}

function field(name, type, options = {}) {
  const unit = name.endsWith('Cents')
    ? 'cents'
    : name.endsWith('Dollars')
      ? 'dollars'
      : name.endsWith('Bps')
        ? 'basis_points'
        : undefined;
  return {
    name,
    label: options.label || displayLabel(name),
    type,
    ...(unit ? {unit} : {}),
    ...(type === 'number' ? {min: 0} : {}),
    ...(options.enum ? {options: options.enum} : {}),
  };
}

function structuredSchema({
  programCode,
  factCode,
  factKind = 'income_verification',
  label,
  fields,
  citation,
}) {
  const program = programCode ? findProgram(programCode) : null;
  return {
    id: `${programCode || 'agency'}:${factCode}`,
    factCode,
    factKind,
    label,
    citation: citation || program?.authority || '',
    fields: fields.map(([name, type, options]) => field(name, type, options)),
  };
}

const phlProgramFields = {
  PHL_BSRP: [
    ['annualGrossHouseholdIncomeDollars', 'number'],
    ['isHomeowner', 'boolean'],
    ['primaryResidence', 'boolean'],
    ['noOtherResidentialProperty', 'boolean'],
    [
      'propertyTaxesCurrent',
      'boolean',
      {label: 'Property taxes current, or in a payment agreement'},
    ],
    [
      'waterBillCurrent',
      'boolean',
      {label: 'Water bill current, or in a payment agreement'},
    ],
    ['eligibleRepairEmergency', 'boolean'],
    ['approvedRepairEstimateDollars', 'number'],
  ],
  PHL_LOOP: [
    ['annualGrossHouseholdIncomeDollars', 'number'],
    ['ownerOccupiedYears', 'number'],
    ['qualifyingPurchaseAssistance', 'boolean'],
    ['primaryResidence', 'boolean'],
    ['propertyTaxesCurrentOrAgreement', 'boolean'],
    ['alreadyEnrolled', 'boolean', {label: 'Already enrolled in LOOP'}],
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
    ['utilityCode', 'string', {enum: ['PECO', 'PWD']}],
    ['hasTerminationNotice', 'boolean'],
    ['serviceTerminated', 'boolean'],
    ['utilityArrearsDollars', 'number'],
    ['grantInLast12Months', 'boolean'],
    ['grantInLast24Months', 'boolean'],
    ['approvedGrantLimitDollars', 'number'],
    ['liheapSeasonOpen', 'boolean', {optional: true}],
    ['appliedForLiheap', 'boolean', {optional: true}],
  ],
  PHL_TAX_FREEZE: [
    ['annualGrossHouseholdIncomeDollars', 'number'],
    ['married', 'boolean'],
    ['primaryResidence', 'boolean'],
    ['ownerOccupied', 'boolean'],
    ['noOtherPrimaryResidence', 'boolean'],
    ['currentAnnualPropertyTaxDollars', 'number'],
    ['frozenAnnualPropertyTaxDollars', 'number'],
  ],
  PHL_SENIOR_FREEZE: [
    ['annualGrossHouseholdIncomeDollars', 'number'],
    ['married', 'boolean'],
    ['primaryResidence', 'boolean'],
    ['ownerOccupied', 'boolean'],
    [
      'spouseAge65OrOlder',
      'boolean',
      {label: 'Lives with a spouse who is 65 or older'},
    ],
    [
      'qualifyingSurvivingSpouse',
      'boolean',
      {label: 'Surviving spouse of someone who reached 65'},
    ],
    ['currentAnnualPropertyTaxDollars', 'number'],
    ['frozenAnnualPropertyTaxDollars', 'number'],
  ],
  PHL_WAGE_TAX_REFUND: [
    ['taxYear', 'number'],
    ['incomeEligibilityEvidenceTaxYear', 'number'],
    ['taxPaymentDate', 'date'],
    ['taxPaymentDueDate', 'date'],
    ['petitionFiledDate', 'date'],
    ['isPhiladelphiaResident', 'boolean'],
    ['philadelphiaWageTaxableWagesCents', 'number'],
    ['wageTaxPaidCents', 'number'],
    ['incomeEligibilityApproved', 'boolean'],
    ['supportingDocumentsVerified', 'boolean'],
    ['cityTaxCompliance', 'boolean'],
    ['employerRefundFundsAvailable', 'boolean'],
    ['revenueApprovedRefundableTaxCents', 'number'],
  ],
  PA_PACE: [
    ['annualGrossHouseholdIncomeDollars', 'number'],
    ['married', 'boolean'],
    ['isPennsylvaniaResident', 'boolean'],
    ['prescriptionRetailCostCents', 'number'],
    ['isBrandDrug', 'boolean'],
  ],
  PA_MEAF: [
    ['monthlyGrossHouseholdIncomeDollars', 'number'],
    [
      'isPecoResidentialCustomer',
      'boolean',
      {label: 'Has a PECO home electric or gas account'},
    ],
    [
      'countyOfResidence',
      'string',
      {
        enum: Object.keys(
          latestSharedVersion(
            'pa.peco-matching-energy-assistance-fund.agency-by-county',
          ).value,
        ),
        label: 'County where the customer lives',
      },
    ],
    ['hasTerminationNotice', 'boolean'],
    ['serviceTerminated', 'boolean'],
    [
      'hasPaymentArrangementUnder2021Order',
      'boolean',
      {
        label:
          "Long term payment arrangement under the Public Utility Commission's March 2021 order",
      },
    ],
    [
      'terminationAmountDueDollars',
      'number',
      {
        label:
          'Amount due on the termination notice, without debt from before the Customer Assistance Program',
      },
    ],
    [
      'customerPaymentDollars',
      'number',
      {label: "Customer's own payment toward that amount"},
    ],
    [
      'otherGrantsDollars',
      'number',
      {label: 'Other grants toward that amount'},
    ],
    [
      'pecoAgreedToOtherTerms',
      'boolean',
      {
        label:
          'PECO agreed to stop the shutoff or restore service without clearing the whole notice',
      },
    ],
    [
      'meafGrantInLast12Months',
      'boolean',
      {label: 'MEAF grant in the last 12 months'},
    ],
  ],
};

const phlFactCodes = {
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
  PA_MEAF: 'pa_meaf_rule_facts',
};

const phlSchemas = Object.fromEntries(
  Object.entries(phlProgramFields).map(([programCode, fields]) => {
    const factCode = phlFactCodes[programCode];
    const program = findProgram(programCode);
    return [
      programCode,
      [
        structuredSchema({
          programCode,
          factCode,
          label: `${program.fullName} facts`,
          fields,
        }),
      ],
    ];
  }),
);

const localFactSchemas = {
  SNAP: [
    structuredSchema({
      programCode: 'SNAP',
      factCode: 'alaska_snap_area',
      factKind: 'residency_verification',
      label: 'Alaska SNAP area (Alaska cases only)',
      fields: [
        ['alaskaSnapArea', 'string', {enum: ['Urban', 'Rural 1', 'Rural 2']}],
      ],
      citation: '7 CFR 272.7',
    }),
  ],
  CHIP: [
    structuredSchema({
      programCode: 'CHIP',
      factCode: 'california_chip_coverage',
      factKind: 'residency_verification',
      label: 'California CHIP coverage (California cases only)',
      fields: [
        [
          'californiaCounty',
          'string',
          {
            enum: [
              'San Francisco',
              'San Mateo',
              'Santa Clara',
              'Another county',
            ],
          },
        ],
        [
          'motherHadMediCalAccessProgram',
          'boolean',
          {label: 'Mother had the Medi-Cal Access Program at the birth'},
        ],
      ],
      citation: 'California CHIP State Plan, SPA CA-24-0012',
    }),
  ],
  PHL_CITY_ID: [
    structuredSchema({
      programCode: 'PHL_CITY_ID',
      factCode: 'philadelphia_residency',
      factKind: 'residency_verification',
      label: 'Philadelphia residency',
      fields: [['isPhiladelphiaResident', 'boolean']],
      citation: PHL_LOCAL_RULES_2026.cityId.citation,
    }),
  ],
  PHL_HOMESTEAD: [
    structuredSchema({
      programCode: 'PHL_HOMESTEAD',
      factCode: 'owner_occupied',
      factKind: 'residency_verification',
      label: 'Owner-occupied primary residence',
      fields: [['isOwnerOccupied', 'boolean']],
      citation: PHL_LOCAL_RULES_2026.homestead.citation,
    }),
    structuredSchema({
      programCode: 'PHL_HOMESTEAD',
      factCode: 'homestead_other_relief',
      factKind: 'residency_verification',
      label: 'Other property tax relief on this home',
      fields: [
        [
          'hasTaxAbatementOrLoop',
          'boolean',
          {label: 'Home has a residential tax abatement or is in LOOP'},
        ],
      ],
      citation: PHL_LOCAL_RULES_2026.homestead.citation,
    }),
  ],
  PHL_BIRT_EXEMPT: [
    structuredSchema({
      programCode: 'PHL_BIRT_EXEMPT',
      factCode: 'birt_business',
      factKind: 'income_verification',
      label: 'Philadelphia business activity and receipts',
      fields: [
        ['isPhiladelphiaBusiness', 'boolean'],
        ['annualGrossReceiptsDollars', 'number'],
      ],
      citation: PHL_LOCAL_RULES_2026.birtExempt.citation,
    }),
  ],
};

const agencyWideFactSchemas = [
  structuredSchema({
    factCode: 'philadelphia_residency',
    factKind: 'residency_verification',
    label: 'Philadelphia residency',
    fields: [['isPhiladelphiaResident', 'boolean']],
    citation: PHL_LOCAL_RULES_2026.cityId.citation,
  }),
  structuredSchema({
    factCode: 'owner_occupied',
    factKind: 'residency_verification',
    label: 'Owner-occupied primary residence',
    fields: [['isOwnerOccupied', 'boolean']],
    citation: PHL_LOCAL_RULES_2026.homestead.citation,
  }),
  structuredSchema({
    factCode: 'philadelphia_business',
    factKind: 'residency_verification',
    label: 'Philadelphia business activity',
    fields: [['isPhiladelphiaBusiness', 'boolean']],
    citation: PHL_LOCAL_RULES_2026.birtExempt.citation,
  }),
  structuredSchema({
    factCode: 'birt_gross_receipts',
    factKind: 'income_verification',
    label: 'Annual Philadelphia business receipts',
    fields: [['annualGrossReceiptsDollars', 'number']],
    citation: PHL_LOCAL_RULES_2026.birtExempt.citation,
  }),
];

function stateEitcSchema(program) {
  const fields = [
    ['taxYear', 'number'],
    ['annualEarnedIncomeCents', 'number'],
    ['annualAgiCents', 'number'],
    ['qualifyingChildren', 'number'],
  ];
  if (program.code !== 'CA_CALEITC') {
    fields.push(
      ['federalEitcEligible', 'boolean'],
      ['federalEitcCents', 'number'],
      ['marriedFilingJointly', 'boolean'],
    );
  }
  return [
    structuredSchema({
      programCode: program.code,
      factCode: 'state_eitc_tax_return',
      factKind: 'income_verification',
      label: `${program.fullName} tax return`,
      fields,
    }),
  ];
}

export function getAgencyFactSchemas(rawProgramCode) {
  if (!rawProgramCode) return agencyWideFactSchemas;
  const program = findProgram(rawProgramCode);
  const programCode = program?.code;
  if (phlSchemas[programCode]) return phlSchemas[programCode];
  if (localFactSchemas[programCode]) return localFactSchemas[programCode];
  return program?.ruleEngine === 'z3_state_eitc'
    ? stateEitcSchema(program)
    : [];
}

export function findAgencyFactSchema(programCode, factCode, factKind) {
  return getAgencyFactSchemas(programCode).find(
    schema =>
      schema.factCode === factCode &&
      (!factKind || schema.factKind === factKind),
  );
}

export function validateStructuredFactValue(schema, value, requireComplete) {
  const problems = [];
  const fields = new Map(schema.fields.map(item => [item.name, item]));
  for (const name of Object.keys(value)) {
    if (!fields.has(name)) {
      problems.push(`${name} is not a field for ${schema.label}.`);
    }
  }
  for (const item of schema.fields) {
    const raw = value[item.name];
    if (raw === undefined || raw === null || raw === '') {
      if (requireComplete && !item.optional)
        problems.push(`${item.label} is required.`);
      continue;
    }
    if (item.type === 'number') {
      if (
        typeof raw !== 'number' ||
        !Number.isSafeInteger(raw) ||
        raw < (item.min ?? 0)
      ) {
        problems.push(
          `${item.label} must be a valid nonnegative whole number.`,
        );
      }
    } else if (item.type === 'boolean') {
      if (typeof raw !== 'boolean') {
        problems.push(`${item.label} must be yes or no.`);
      }
    } else if (item.type === 'date') {
      if (!isValidIsoDate(raw)) {
        problems.push(`${item.label} must be a valid date.`);
      }
    } else if (
      typeof raw !== 'string' ||
      (item.options && !item.options.includes(raw))
    ) {
      problems.push(`${item.label} must use an available option.`);
    }
  }
  return problems;
}

// Two records of one fact that agree on every field have the same signature.
export function canonicalValueSignature(factValue, requiredFields) {
  if (requiredFields && requiredFields.length > 0) {
    return JSON.stringify(requiredFields.map(field => factValue?.[field.name]));
  }
  const obj =
    factValue && typeof factValue === 'object' && !Array.isArray(factValue)
      ? factValue
      : {};
  return JSON.stringify(
    Object.keys(obj)
      .sort((a, b) => a.localeCompare(b))
      .map(key => [key, obj[key]]),
  );
}

export function findVerifiedStructuredFact(
  relevantAgencyFacts,
  factCode,
  requiredFields,
  {detectConflicts = true} = {},
) {
  const rows = relevantAgencyFacts.filter(
    fact =>
      fact.factCode === factCode &&
      fact.verificationStatus === 'verified' &&
      fact.reliable &&
      fact.factValue &&
      typeof fact.factValue === 'object' &&
      !Array.isArray(fact.factValue),
  );
  const row = rows[0];
  const value = row?.factValue ?? {};
  const hasRequiredFields = candidate =>
    requiredFields.every(field => {
      const v = candidate[field.name];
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
  const complete = hasRequiredFields(value);
  const conflicting =
    detectConflicts &&
    new Set(
      rows
        .filter(fact => hasRequiredFields(fact.factValue))
        .map(fact => canonicalValueSignature(fact.factValue, requiredFields)),
    ).size > 1;
  return {found: Boolean(row), complete, conflicting, value};
}
