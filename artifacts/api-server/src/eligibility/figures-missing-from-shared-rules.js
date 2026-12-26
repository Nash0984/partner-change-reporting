// Figures this portal still types itself, because the shared rules release it carries does not hold them as a figure.
// Every other figure comes from shared-rule-figures.js. Move a figure there, and delete it here, once a release has it.

// Medicaid and CHIP percentages the shared rules copy from a CMS table of December 2023, changed since then. Each `right`
// is used from its date, and only while the shared rules still hold `wrong`, so a corrected release takes over by itself.
export const MEDICAID_PERCENTAGES_SINCE_CHANGED = {
  // Oregon SPA 24-0006 and CHIP SPA 24-0140, approved December 5, 2025: children in separate CHIP moved to Medicaid.
  or: {
    from: '2024-01-01',
    wrong: {
      medicaid_infants_under_1: 185,
      medicaid_children_1_to_5: 133,
      medicaid_children_6_to_18: 133,
      chip_children: 300,
    },
    right: {
      medicaid_infants_under_1: 300,
      medicaid_children_1_to_5: 300,
      medicaid_children_6_to_18: 300,
      chip_children: null,
    },
  },
};

export const PHL_LOCAL_RULES_2026 = {
  cityId: {
    id: 'phl-city-id-2026-z3',
    citation:
      'Phila. Code Ch. 21-2700 (Bill No. 160151); Phila. Municipal ID Regs. Sec. E; Phila. Code Sec. 9-3201(3)-(4)',
    minAge: 13,
    noIncomeTest: true,
    noCitizenshipTest: true,
  },
  homestead: {
    id: 'phl-homestead-2026-z3',
    citation:
      'Phila. Code 19-1301.1(2)(a); Phila. Code 19-1301.2(2.4) (Bill No. 240492); PA Act 72 of 2004',
    noIncomeTest: true,
    noCitizenshipTest: true,
  },
  birtExempt: {
    id: 'phl-birt-exempt-2026-z3',
    citation:
      'Phila. Code 19-2601; Phila. Code 19-2604; Phila. Rev. Reg. 301-15',
  },
};

// Philadelphia and Pennsylvania program rules supported by administrator material and
// the current City/PHDC guidance. Monetary thresholds are whole dollars.
export const PHL_PROGRAM_RULES = {
  bsrp: {
    id: 'phl-bsrp-2026-z3',
    citation:
      'Philadelphia DHCD Income Guidelines (100% AMI); PHDC Basic Systems Repair Program eligibility',
  },
  loop: {
    id: 'phl-loop-2027-z3',
    citation:
      'Philadelphia Code §§ 19-3901(4), 19-3902(1), 19-3903(1), 19-3905(1)(c)-(d); City of Philadelphia LOOP guidance',
    minOwnerOccupiedYearsWithPurchaseAssistance: 5,
    oneYearAssessmentCapBps: 15000,
    fiveYearAssessmentCapBps: 17500,
    legacyEnrollmentBeforeTaxYear: 2023,
  },
  tap: {
    id: 'phl-tap-2026-z3',
    citation:
      'Philadelphia Water Department 2026 TAP-R Formal Notice and 2026 Rates and Charges (Group V); Philadelphia Code § 19-1605',
  },
  uesf: {
    id: 'phl-uesf-2026-z3',
    citation:
      'UESF Utility Grant Program administrator page; reported benefit is the UESF-funded share only',
    // The shared rules hold the income limits and the $75 only inside yes or no tests.
    pecoIncomeLimitFplPercent: 150,
    pwdIncomeLimitFplPercent: 300,
    pwdArrearsMinimumDollars: 75,
  },
  taxFreeze: {
    id: 'phl-low-income-tax-freeze-2026-z3',
    citation:
      'Philadelphia Low-Income Real Estate Tax Freeze (LITX), 2026 application and eligibility page; Philadelphia Code Chapter 19-4600, §§ 19-4602–19-4608 (Bill No. 240059; application and reduced-tax provisions amended by Bill No. 250174)',
    eligibility:
      'Age-independent; applicant must own and live in the property as their only primary residence.',
    calculation:
      'Freeze at the previous-year bill; the amount owed is reduced when assessment or tax-rate decreases lower the bill. Benefit is max(current annual tax bill - frozen annual tax bill, 0).',
  },
  seniorFreeze: {
    id: 'phl-senior-freeze-2026-z3',
    citation:
      'City of Philadelphia, Low-Income Senior Citizen Real Estate Tax Freeze, eligibility page',
    // The shared rules hold the age and income limits only inside yes or no tests.
    minimumAge: 65,
    survivingSpouseMinimumAge: 50,
    singleIncomeLimitDollars: 33500,
    marriedIncomeLimitDollars: 41500,
  },
  wageTaxRefund: {
    id: 'phl-wage-tax-refund-2026-z3',
    citation:
      'Philadelphia Code §§ 19-1508 (amended by Bill No. 200016, law March 12, 2020), 19-1703(1)(d), 19-2803(1)(a); Philadelphia Income Tax Regulations §§ 408, 601',
    supportedTaxYearFrom: 2021,
    supportedTaxYearThrough: 2026,
    taxRateDenominator: 10000,
    halfCentRoundingOffset: 5000,
  },
  pace: {
    id: 'pa-pace-2026-z3',
    citation:
      'PA Act 169 of 1984; 62 P.S. §§ 2901-2918; PACE/PACENET frequently asked questions',
  },
  meaf: {
    id: 'pa-peco-meaf-2026-z3',
    citation:
      'PECO Universal Service and Energy Conservation Plan 2019 to 2028, section III.3; Pennsylvania Public Utility Commission Docket M-2018-3005795',
  },
};
