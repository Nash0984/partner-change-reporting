// Figures this portal still types itself, because the shared rules release it carries does not hold them as a figure.
// Every other figure comes from shared-rule-figures.js. Move a figure there, and delete it here, once a release has it.

// Income limit (percent of poverty) and resource limits for the group that covers people who are 65 or older, blind or
// disabled, by jurisdiction. Alaska, Maryland and New Mexico have no such group, and the shared rules and this file have
// no Medicaid figures for Guam and the Virgin Islands. New York's level is its medically needy level.
// MACPAC MACStats Exhibit 37 (December 2026); KFF 50-jurisdiction survey (2026); NYS DOH GIS 26 MA/05; MDHHS BEM 400.
export const MEDICAID_FOR_OLDER_OR_DISABLED = {
  CA: {percent: 138, individualResources: 130_000, coupleResources: 195_000},
  DC: {percent: 100, individualResources: 4000, coupleResources: 6000},
  HI: {percent: 100, individualResources: 2000, coupleResources: 3000},
  IN: {percent: 100, individualResources: 2000, coupleResources: 3000},
  MI: {percent: 100, individualResources: 9950, coupleResources: 14_910},
  NY: {percent: 138, individualResources: 33_038, coupleResources: 44_796},
  PA: {percent: 100, individualResources: 2000, coupleResources: 3000},
  VA: {percent: 80, individualResources: 2000, coupleResources: 3000},
};

// Dollars a month taken off income before it is compared with an SSI or Medicaid limit: $20 of any income, then $65 and
// half of the rest of earnings. The shared rules hold these only inside yes or no tests, and none of them moves the
// unused part of the $20 to earnings (20 CFR 416.1112(c)(4), 416.1124(c)(12)).
export const SSI_INCOME_EXCLUSIONS = {
  citation:
    '42 U.S.C. 1382; 20 CFR 416.202; 416.410; 416.412; 416.1112; 416.1124; 416.1205',
  general: 20,
  earned: 65,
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
    minOwnerOccupiedYears: 10,
    minOwnerOccupiedYearsWithPurchaseAssistance: 5,
    oneYearAssessmentIncreaseBps: 5000,
    fiveYearAssessmentIncreaseBps: 7500,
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
