// Figures this portal still types itself, because the shared rules release it carries does not hold them as a figure.
// Every other figure comes from shared-rule-figures.js. Move a figure there, and delete it here, once a release has it.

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
    // The exemption ended with tax year 2024 (Philadelphia Department of Revenue).
    lastTaxYear: 2024,
    grossReceiptsThresholdDollars: 100000,
    grossReceiptsThresholdCents: 10000000,
  },
};

// Philadelphia and Pennsylvania program rules supported by administrator material and
// the current City/PHDC guidance. Monetary thresholds are whole dollars.
export const PHL_PROGRAM_RULES = {
  bsrp: {
    id: 'phl-bsrp-2026-z3',
    citation:
      'Philadelphia DHCD Income Guidelines (100% AMI); PHDC Basic Systems Repair Program eligibility',
    // PHDC's table stops at 8 people. Sizes 1 to 8 come from the shared rules.
    annualIncomeLimitPerAdditionalPerson: 9800,
  },
  loop: {
    id: 'phl-loop-2027-z3',
    citation:
      'Philadelphia Code §§ 19-3901(4), 19-3902(1), 19-3903(1), 19-3905(1)(c)-(d); City of Philadelphia LOOP guidance',
    minOwnerOccupiedYearsWithPurchaseAssistance: 5,
    oneYearAssessmentCapBps: 15000,
    fiveYearAssessmentCapBps: 17500,
    annualIncomeLimit150Ami: {
      1: 128850,
      2: 147250,
      3: 165650,
      4: 184050,
      5: 198800,
      6: 213500,
      7: 228250,
      8: 242950,
      9: 257700,
      10: 272400,
    },
    legacyEnrollmentBeforeTaxYear: 2023,
  },
  tap: {
    id: 'phl-tap-2026-z3',
    citation:
      'Philadelphia Water Department 2026 TAP-R Formal Notice and 2026 Rates and Charges (Group V); Philadelphia Code § 19-1605',
    incomeLimitFplPercent: 150,
    tierCutoffsFplPercent: [50, 100, 150],
    tierBillShareBasisPoints: [200, 250, 300],
    minimumMonthlyBillCents: 1200,
  },
  uesf: {
    id: 'phl-uesf-2026-z3',
    citation:
      'UESF Utility Grant Program administrator page; reported benefit is the UESF-funded share only per owner direction; 24-month repeat interval for both utilities is owner-directed and differs from the published 12-month PECO interval',
    // The shared rules hold the income limits and the $75 only inside yes or no tests.
    pecoIncomeLimitFplPercent: 150,
    pwdIncomeLimitFplPercent: 300,
    pwdArrearsMinimumDollars: 75,
    pecoGrantLimitDollars: 1250,
    pwdGrantLimitDollars: 3000,
    pecoRepeatGrantMonths: 24,
    pwdRepeatGrantMonths: 24,
  },
  taxFreeze: {
    id: 'phl-low-income-tax-freeze-2026-z3',
    citation:
      'Philadelphia Low-Income Real Estate Tax Freeze (LITX), 2026 application and eligibility page; Philadelphia Code Chapter 19-4600, §§ 19-4602–19-4608 (Bill No. 240059; application and reduced-tax provisions amended by Bill No. 250174)',
    singleIncomeLimitDollars: 33500,
    marriedIncomeLimitDollars: 41500,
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
    // The shared rules have the 1.5 percent rate from 2025 only, and this refund goes back to 2021.
    residentCityRateBps: 0,
    residentPicaRateBps: 150,
    nonresidentRateBps: 150,
    taxRateDenominator: 10000,
    halfCentRoundingOffset: 5000,
  },
  pace: {
    id: 'pa-pace-2026-z3',
    citation:
      'PA Act 169 of 1984; 62 P.S. §§ 2901-2918; PACE/PACENET frequently asked questions',
    minimumAge: 65,
    paceSingleIncomeLimitDollars: 14500,
    paceMarriedIncomeLimitDollars: 17700,
    pacenetSingleIncomeLimitDollars: 33500,
    pacenetMarriedIncomeLimitDollars: 41500,
    paceGenericCopayDollars: 6,
    paceBrandCopayDollars: 9,
    pacenetGenericCopayDollars: 8,
    pacenetBrandCopayDollars: 15,
  },
};
