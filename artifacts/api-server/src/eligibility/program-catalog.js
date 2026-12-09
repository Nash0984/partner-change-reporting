// Authoritative 41-program catalog aligned with jawn_iee, jurisdiction rule packages,
// agency-held administrative exclusions, and FTI log redaction utilities.

export const RULE_PACKAGE_VERSION = 'us-jawn-2026.2-z3';

// 2026 HHS Federal Poverty Guidelines (monthly whole dollars, 48 contiguous states + DC).
// Annual baseline: $15,650 + $5,500 per additional person (90 FR 5917 / HHS 2025-2026 schedule).
export const FPL_MONTHLY_2026 = {
  base1: 1304,
  perAdditional: 458,
  akBase1: 1630,
  akPerAdditional: 573,
  hiBase1: 1500,
  hiPerAdditional: 527,
};

export function monthlyFplDollars(householdSize, jurisdictionCode = 'US') {
  const size = Math.max(1, Math.min(20, Math.trunc(Number(householdSize) || 1)));
  const j = normalizeJurisdictionCode(jurisdictionCode);
  if (j === 'US-AK' || j === 'AK') return FPL_MONTHLY_2026.akBase1 + (size - 1) * FPL_MONTHLY_2026.akPerAdditional;
  if (j === 'US-HI' || j === 'HI') return FPL_MONTHLY_2026.hiBase1 + (size - 1) * FPL_MONTHLY_2026.hiPerAdditional;
  return FPL_MONTHLY_2026.base1 + (size - 1) * FPL_MONTHLY_2026.perAdditional;
}

// 2026 SNAP Federal Parameters (7 CFR 273.9, FY2026 FNS COLA).
export const SNAP_RULES_2026 = {
  id: 'snap-us-2026-z3',
  citation: '7 U.S.C. 2014; 7 CFR 273.9; 7 CFR 273.10',
  earnedIncomeDeductionPercent: 20,
  excessMedicalThreshold: 35,
  excessShelterHalfIncomePercent: 50,
  maximumExcessShelterDeduction: 712,
  householdSharePercent: 30,
  initialMonthMinimumAllotment: 10,
  minimumBenefitHouseholdSize: 2,
  minimumBenefit: 23,
  standardDeduction: { 1: 204, 2: 204, 3: 204, 4: 217, 5: 254, 6: 291 },
  maximumAllotment: { 1: 292, 2: 536, 3: 768, 4: 975, 5: 1158, 6: 1390, 7: 1536, 8: 1756, perAdditional: 220 },
  grossMonthlyIncomeLimit: { 1: 1632, 2: 2215, 3: 2798, 4: 3380, 5: 3963, 6: 4546, 7: 5129, 8: 5712, perAdditional: 583 },
  netMonthlyIncomeLimit: { 1: 1255, 2: 1704, 3: 2152, 4: 2600, 5: 3049, 6: 3497, 7: 3945, 8: 4394, perAdditional: 449 },
  resourceLimitStandard: 3000,
  resourceLimitElderlyDisabled: 4500,
};

// Verified local Philadelphia program rule packages (imported from benefit-and-tax-rules,
// jawn_the_younger, and JAWNmono1 statutory registers).
export const PHL_LOCAL_RULES_2026 = {
  cityId: {
    id: 'phl-city-id-2026-z3',
    citation: 'Phila. Code Ch. 21-2700 (Bill No. 160151); Phila. Municipal ID Regs. Sec. E; Phila. Code Sec. 9-3201(3)-(4)',
    minAge: 13,
    guardianConsentUnderAge: 14,
    noIncomeTest: true,
    noCitizenshipTest: true,
  },
  homestead: {
    id: 'phl-homestead-2026-z3',
    citation: 'Phila. Code 19-1301.1(2)(a); Phila. Code 19-1301.2(2.4) (Bill No. 240492); PA Act 72 of 2004',
    exemptionAmountDollars: 100000,
    exemptionAmountCents: 10000000,
    noIncomeTest: true,
    noCitizenshipTest: true,
  },
  birtExempt: {
    id: 'phl-birt-exempt-2026-z3',
    citation: 'Phila. Code 19-2601; Phila. Code 19-2604; Phila. Rev. Reg. 301-15',
    grossReceiptsThresholdDollars: 100000,
    grossReceiptsThresholdCents: 10000000,
  },
};

// Jurisdiction codes represent geographic / government units (states, cities, counties, districts,
// territories, or tribal nations), never assumed to be states only.
export const JURISDICTION_PACKAGES = {
  US: {
    code: 'US',
    name: 'United States (Federal Baseline)',
    unitType: 'federal',
    parentCode: null,
    medicaidExpansion: true,
    medicaidAdultFplPct: 138,
    medicaidPregnantFplPct: 185,
    medicaidChildFplPct: 138,
    medicaidNonMagiFplPct: 100,
    medicaidNonMagiResourceIndividual: 2000,
    medicaidNonMagiResourceCouple: 3000,
    snapBbceGrossFplPct: 130,
    chipFplPct: 200,
  },
  'US-MD': {
    code: 'US-MD',
    name: 'Maryland',
    unitType: 'state',
    parentCode: 'US',
    medicaidExpansion: true,
    medicaidAdultFplPct: 138,
    medicaidPregnantFplPct: 264,
    medicaidChildFplPct: 322,
    medicaidNonMagiFplPct: 100,
    medicaidNonMagiResourceIndividual: 2500,
    medicaidNonMagiResourceCouple: 3000,
    snapBbceGrossFplPct: 200,
    chipFplPct: 322,
  },
  'US-PA': {
    code: 'US-PA',
    name: 'Pennsylvania',
    unitType: 'state',
    parentCode: 'US',
    medicaidExpansion: true,
    medicaidAdultFplPct: 138,
    medicaidPregnantFplPct: 220,
    medicaidChildFplPct: 215,
    medicaidNonMagiFplPct: 100,
    medicaidNonMagiResourceIndividual: 2000,
    medicaidNonMagiResourceCouple: 3000,
    snapBbceGrossFplPct: 200,
    chipFplPct: 314,
  },
  'US-PA-PHL': {
    code: 'US-PA-PHL',
    name: 'City of Philadelphia',
    unitType: 'municipality',
    parentCode: 'US-PA',
    medicaidExpansion: true,
    medicaidAdultFplPct: 138,
    medicaidPregnantFplPct: 220,
    medicaidChildFplPct: 215,
    medicaidNonMagiFplPct: 100,
    medicaidNonMagiResourceIndividual: 2000,
    medicaidNonMagiResourceCouple: 3000,
    snapBbceGrossFplPct: 200,
    chipFplPct: 314,
  },
  'US-DC': {
    code: 'US-DC',
    name: 'District of Columbia',
    unitType: 'district',
    parentCode: 'US',
    medicaidExpansion: true,
    medicaidAdultFplPct: 215,
    medicaidPregnantFplPct: 324,
    medicaidChildFplPct: 324,
    medicaidNonMagiFplPct: 100,
    medicaidNonMagiResourceIndividual: 4000,
    medicaidNonMagiResourceCouple: 6000,
    snapBbceGrossFplPct: 200,
    chipFplPct: 324,
  },
  'US-NY': {
    code: 'US-NY',
    name: 'New York',
    unitType: 'state',
    parentCode: 'US',
    medicaidExpansion: true,
    medicaidAdultFplPct: 138,
    medicaidPregnantFplPct: 223,
    medicaidChildFplPct: 154,
    medicaidNonMagiFplPct: 138,
    medicaidNonMagiResourceIndividual: 31175,
    medicaidNonMagiResourceCouple: 42312,
    snapBbceGrossFplPct: 200,
    chipFplPct: 405,
  },
  'US-NY-NYC': {
    code: 'US-NY-NYC',
    name: 'New York City',
    unitType: 'municipality',
    parentCode: 'US-NY',
    medicaidExpansion: true,
    medicaidAdultFplPct: 138,
    medicaidPregnantFplPct: 223,
    medicaidChildFplPct: 154,
    medicaidNonMagiFplPct: 138,
    medicaidNonMagiResourceIndividual: 31175,
    medicaidNonMagiResourceCouple: 42312,
    snapBbceGrossFplPct: 200,
    chipFplPct: 405,
  },
  'US-CA': {
    code: 'US-CA',
    name: 'California',
    unitType: 'state',
    parentCode: 'US',
    medicaidExpansion: true,
    medicaidAdultFplPct: 138,
    medicaidPregnantFplPct: 213,
    medicaidChildFplPct: 266,
    medicaidNonMagiFplPct: 138,
    medicaidNonMagiResourceIndividual: 0, // Asset test eliminated in CA Medi-Cal
    medicaidNonMagiResourceCouple: 0,
    snapBbceGrossFplPct: 200,
    chipFplPct: 266,
  },
  'US-VA': {
    code: 'US-VA',
    name: 'Virginia',
    unitType: 'state',
    parentCode: 'US',
    medicaidExpansion: true,
    medicaidAdultFplPct: 138,
    medicaidPregnantFplPct: 148,
    medicaidChildFplPct: 148,
    medicaidNonMagiFplPct: 80,
    medicaidNonMagiResourceIndividual: 2000,
    medicaidNonMagiResourceCouple: 3000,
    snapBbceGrossFplPct: 200,
    chipFplPct: 205,
  },
  'US-IN': {
    code: 'US-IN',
    name: 'Indiana',
    unitType: 'state',
    parentCode: 'US',
    medicaidExpansion: true,
    medicaidAdultFplPct: 138,
    medicaidPregnantFplPct: 213,
    medicaidChildFplPct: 163,
    medicaidNonMagiFplPct: 100,
    medicaidNonMagiResourceIndividual: 2000,
    medicaidNonMagiResourceCouple: 3000,
    snapBbceGrossFplPct: 130,
    chipFplPct: 255,
  },
  'US-MI': {
    code: 'US-MI',
    name: 'Michigan',
    unitType: 'state',
    parentCode: 'US',
    medicaidExpansion: true,
    medicaidAdultFplPct: 138,
    medicaidPregnantFplPct: 200,
    medicaidChildFplPct: 165,
    medicaidNonMagiFplPct: 100,
    medicaidNonMagiResourceIndividual: 2000,
    medicaidNonMagiResourceCouple: 3000,
    snapBbceGrossFplPct: 200,
    chipFplPct: 217,
  },
  'US-NM': {
    code: 'US-NM',
    name: 'New Mexico',
    unitType: 'state',
    parentCode: 'US',
    medicaidExpansion: true,
    medicaidAdultFplPct: 138,
    medicaidPregnantFplPct: 255,
    medicaidChildFplPct: 245,
    medicaidNonMagiFplPct: 100,
    medicaidNonMagiResourceIndividual: 2000,
    medicaidNonMagiResourceCouple: 3000,
    snapBbceGrossFplPct: 200,
    chipFplPct: 305,
  },
};

export function normalizeJurisdictionCode(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return 'US';
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (JURISDICTION_PACKAGES[cleaned]) return cleaned;
  if (JURISDICTION_PACKAGES['US-' + cleaned]) return 'US-' + cleaned;
  return cleaned || 'US';
}

export function resolveJurisdictionPackage(raw) {
  const code = normalizeJurisdictionCode(raw);
  return JURISDICTION_PACKAGES[code] || { ...JURISDICTION_PACKAGES.US, code, name: code, fallbackToFederal: true };
}

// Agency-held administrative exclusions (never accepted from community partner forms).
export const AGENCY_ADMIN_EXCLUSIONS = [
  { code: 'age_under_19', label: 'Under age 19', citation: '42 CFR 435.553(a)(1)', pathway: 'both' },
  { code: 'age_65_or_older', label: 'Age 65 or older', citation: '42 CFR 435.553(a)(1)', pathway: 'non_magi' },
  { code: 'medicare_enrolled', label: 'Entitled to or enrolled in Medicare Part A or B', citation: '42 CFR 435.553(a)(2)', pathway: 'non_magi' },
  { code: 'mandatory_eligibility_group', label: 'Eligible under a mandatory Medicaid group other than adult expansion', citation: '42 CFR 435.553(a)(3)', pathway: 'both' },
  { code: 'ssi_recipient', label: 'Supplemental Security Income (SSI) recipient', citation: '42 CFR 435.120; 435.553(a)(3)', pathway: 'non_magi' },
  { code: 'non_magi_abd', label: 'Non-MAGI Aged, Blind, or Disabled eligibility category', citation: '42 CFR 435.121; 435.230', pathway: 'non_magi' },
  { code: 'incarcerated_exclusion', label: 'Incarcerated individual', citation: '42 CFR 435.553(b)', pathway: 'both' },
  { code: 'snap_work_compliant', label: 'Complying with SNAP work requirements', citation: '42 CFR 435.554(c)(7)', pathway: 'both' },
];

export const AGENCY_ADMIN_EXCLUSION_CODES = new Set(AGENCY_ADMIN_EXCLUSIONS.map((e) => e.code));

// Complete 41 jawn_iee program codes with explicit rule-engine routing and statutory authority.
export const PROGRAM_CATALOG = [
  { code: 'SNAP', key: 'snap', label: 'SNAP', fullName: 'Supplemental Nutrition Assistance Program', agency: 'USDA FNS', category: 'benefit', ruleEngine: 'z3_snap', authority: '7 U.S.C. 2014; 7 CFR 273.9-273.10' },
  { code: 'MEDICAID', key: 'medicaid', label: 'Medicaid', fullName: 'Medicaid (MAGI and Non-MAGI)', agency: 'CMS', category: 'benefit', ruleEngine: 'z3_medicaid', authority: '42 CFR 435.603; 435.121; 435.916' },
  { code: 'CHIP', key: 'chip', label: 'CHIP', fullName: "Children's Health Insurance Program", agency: 'CMS', category: 'benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 200, authority: '42 U.S.C. 1397aa; 42 CFR 457.310' },
  { code: 'TANF', key: 'tanf', label: 'TANF', fullName: 'Temporary Assistance for Needy Families', agency: 'ACF', category: 'benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 100, requiresMinorChild: true, authority: '42 U.S.C. 601; 45 CFR 260' },
  { code: 'LIHEAP', key: 'liheap', label: 'LIHEAP', fullName: 'Low Income Home Energy Assistance Program', agency: 'DHHS', category: 'benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 150, authority: '42 U.S.C. 8624(b)(2)' },
  { code: 'WIC', key: 'wic', label: 'WIC', fullName: 'Women, Infants, and Children', agency: 'USDA FNS', category: 'benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 185, authority: '42 U.S.C. 1786; 7 CFR 246.7(d)' },
  { code: 'CCDF', key: 'ccdf', label: 'Child Care', fullName: 'Child Care and Development Fund', agency: 'ACF', category: 'benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 250, requiresMinorChild: true, authority: '42 U.S.C. 9858; 45 CFR 98.20' },
  { code: 'VITA', key: 'vita', label: 'VITA', fullName: 'Volunteer Income Tax Assistance (Free Tax Filing)', agency: 'IRS', category: 'tax_filing', ruleEngine: 'vita_tax_return', fplPct: 400, annualIncomeCapDollars: 67000, authority: 'IRS Pub 1084; Pub 5101; IRC 6695' },
  { code: 'SEBT', key: 'sebt', label: 'Summer EBT', fullName: 'Summer EBT (SUN Bucks)', agency: 'USDA FNS', category: 'benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 185, requiresMinorChild: true, authority: '42 U.S.C. 1762; 7 CFR 292' },
  { code: 'SSI', key: 'ssi', label: 'SSI', fullName: 'Supplemental Security Income', agency: 'SSA', category: 'benefit', ruleEngine: 'z3_medicaid_non_magi', authority: '42 U.S.C. 1382; 20 CFR 416.1100; 416.1205' },
  { code: 'SECTION8', key: 'section8', label: 'Section 8', fullName: 'Housing Choice Voucher Program (Section 8)', agency: 'HUD', category: 'benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 150, authority: '42 U.S.C. 1437f; 24 CFR 982.201' },
  { code: 'EITC', key: 'eitc', label: 'EITC', fullName: 'Earned Income Tax Credit', agency: 'IRS', category: 'tax_credit', ruleEngine: 'z3_tax_credit', creditType: 'eitc', authority: '26 U.S.C. 32' },
  { code: 'CTC', key: 'ctc', label: 'CTC', fullName: 'Child Tax Credit', agency: 'IRS', category: 'tax_credit', ruleEngine: 'z3_tax_credit', creditType: 'ctc', authority: '26 U.S.C. 24' },
  { code: 'NSLP', key: 'nslp', label: 'NSLP', fullName: 'National School Lunch Program (Free/Reduced Meals)', agency: 'USDA FNS', category: 'benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 185, requiresMinorChild: true, authority: '42 U.S.C. 1758(b); 7 CFR 245.3' },
  { code: 'LIFELINE', key: 'lifeline', label: 'Lifeline', fullName: 'FCC Lifeline Broadband & Phone Subsidy', agency: 'FCC', category: 'benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 135, authority: '47 CFR 54.409' },
  { code: 'CDCC', key: 'cdcc', label: 'CDCC', fullName: 'Child and Dependent Care Credit', agency: 'IRS', category: 'tax_credit', ruleEngine: 'z3_tax_credit', creditType: 'cdcc', authority: '26 U.S.C. 21' },
  { code: 'AOTC', key: 'aotc', label: 'AOTC', fullName: 'American Opportunity Tax Credit', agency: 'IRS', category: 'tax_credit', ruleEngine: 'z3_tax_credit', creditType: 'aotc', authority: '26 U.S.C. 25A(i)' },
  { code: 'TAX_AOC', key: 'tax_aoc', label: 'AOC (Tax)', fullName: 'American Opportunity Credit — Tax Filing Path', agency: 'IRS / VITA', category: 'tax_credit', ruleEngine: 'z3_tax_credit', creditType: 'aotc', authority: '26 U.S.C. 25A(i); IRS Pub 970' },
  { code: 'TAX_LLC', key: 'tax_llc', label: 'LLC (Tax)', fullName: 'Lifetime Learning Credit — Tax Filing Path', agency: 'IRS / VITA', category: 'tax_credit', ruleEngine: 'z3_tax_credit', creditType: 'llc', authority: '26 U.S.C. 25A(c); IRS Pub 970' },
  { code: 'TAX_SAVERS_CREDIT', key: 'tax_savers_credit', label: "Saver's Credit", fullName: "Retirement Savings Contributions Credit (Saver's Credit)", agency: 'IRS', category: 'tax_credit', ruleEngine: 'z3_tax_credit', creditType: 'savers', authority: '26 U.S.C. 25B' },
  { code: 'TAX_DEPENDENT_CARE', key: 'tax_dependent_care', label: 'Dependent Care (Tax)', fullName: 'Child and Dependent Care Credit — Tax Filing Path', agency: 'IRS / VITA', category: 'tax_credit', ruleEngine: 'z3_tax_credit', creditType: 'cdcc', authority: '26 U.S.C. 21; IRS Pub 503' },
  { code: 'CA_CALEITC', key: 'ca_caleitc', label: 'CalEITC', fullName: 'California Earned Income Tax Credit (CalEITC)', agency: 'CA FTB', category: 'tax_credit', ruleEngine: 'z3_tax_credit', creditType: 'state_eitc', jurisdictionScope: 'US-CA', annualIncomeCapDollars: 31950, authority: 'Cal. Rev. & Tax. Code 17052' },
  { code: 'DC_EITC', key: 'dc_eitc', label: 'DC EITC', fullName: 'District of Columbia Earned Income Tax Credit', agency: 'DC OTR', category: 'tax_credit', ruleEngine: 'z3_tax_credit', creditType: 'state_eitc', jurisdictionScope: 'US-DC', authority: 'D.C. Code 47-1806.04(f)' },
  { code: 'VA_EITC', key: 'va_eitc', label: 'VA EITC', fullName: 'Virginia Earned Income Tax Credit', agency: 'VA Tax', category: 'tax_credit', ruleEngine: 'z3_tax_credit', creditType: 'state_eitc', jurisdictionScope: 'US-VA', authority: 'Va. Code 58.1-339.8' },
  { code: 'IN_EITC', key: 'in_eitc', label: 'IN EITC', fullName: 'Indiana Earned Income Tax Credit', agency: 'INDOR', category: 'tax_credit', ruleEngine: 'z3_tax_credit', creditType: 'state_eitc', jurisdictionScope: 'US-IN', authority: 'Ind. Code 6-3.1-21-6' },
  { code: 'MI_EITC', key: 'mi_eitc', label: 'MI EITC', fullName: 'Michigan Earned Income Tax Credit', agency: 'MI Treasury', category: 'tax_credit', ruleEngine: 'z3_tax_credit', creditType: 'state_eitc', jurisdictionScope: 'US-MI', authority: 'Mich. Comp. Laws 206.272' },
  { code: 'NM_EITC', key: 'nm_eitc', label: 'NM EITC', fullName: 'New Mexico Earned Income Tax Credit', agency: 'NM TRD', category: 'tax_credit', ruleEngine: 'z3_tax_credit', creditType: 'state_eitc', jurisdictionScope: 'US-NM', authority: 'N.M. Stat. 7-2-18.15' },
  { code: 'PA_EITC', key: 'pa_eitc', label: 'PA EITC', fullName: 'Pennsylvania EITC / Tax Forgiveness Path', agency: 'PA DOR', category: 'tax_credit', ruleEngine: 'z3_tax_credit', creditType: 'state_eitc', jurisdictionScope: 'US-PA', authority: '72 P.S. 7304 (PA Schedule SP)' },
  { code: 'PHL_BSRP', key: 'phl_bsrp', label: 'PHL BSRP', fullName: 'Philadelphia Basic Systems Repair Program', agency: 'PHLa / PHDC', category: 'local_benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 200, jurisdictionScope: 'US-PA-PHL', authority: 'Philadelphia PHDC BSRP Guidelines' },
  { code: 'PHL_CITY_ID', key: 'phl_city_id', label: 'PHL City ID', fullName: 'Philadelphia City ID Program', agency: 'PHLa', category: 'local_benefit', ruleEngine: 'z3_phl_city_id', jurisdictionScope: 'US-PA-PHL', authority: PHL_LOCAL_RULES_2026.cityId.citation },
  { code: 'PHL_SPLASH', key: 'phl_splash', label: 'PHL SPLASH', fullName: 'Philadelphia SPLASH Water Assistance Program', agency: 'PWD', category: 'local_benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 200, jurisdictionScope: 'US-PA-PHL', authority: 'PWD SPLASH Assistance Guidelines' },
  { code: 'PHL_UESF', key: 'phl_uesf', label: 'PHL UESF', fullName: 'Philadelphia Utility Emergency Services Fund', agency: 'PHLa', category: 'local_benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 175, jurisdictionScope: 'US-PA-PHL', authority: 'UESF Utility Grant Standards' },
  { code: 'PHL_TAX_FREEZE', key: 'phl_tax_freeze', label: 'PHL Tax Freeze', fullName: 'Philadelphia Property Tax Freeze (Low-Income Senior)', agency: 'PHLa', category: 'local_benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 225, minAge: 65, jurisdictionScope: 'US-PA-PHL', authority: 'Phila. Code 19-1301.2' },
  { code: 'PHL_HOMESTEAD', key: 'phl_homestead', label: 'PHL Homestead', fullName: 'Philadelphia Homestead Exemption', agency: 'PHLa / OPA', category: 'local_benefit', ruleEngine: 'z3_phl_homestead', jurisdictionScope: 'US-PA-PHL', authority: PHL_LOCAL_RULES_2026.homestead.citation },
  { code: 'PHL_LOOP', key: 'phl_loop', label: 'PHL LOOP', fullName: 'Philadelphia Low-Income Owner-Occupant Program (LOOP)', agency: 'PHLa / PHDC', category: 'local_benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 250, jurisdictionScope: 'US-PA-PHL', authority: 'Phila. Code 19-1305' },
  { code: 'PHL_SENIOR_FREEZE', key: 'phl_senior_freeze', label: 'PHL Senior Freeze', fullName: 'Philadelphia Senior Property Tax Freeze', agency: 'PHLa / OPA', category: 'local_benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 225, minAge: 65, jurisdictionScope: 'US-PA-PHL', authority: 'Phila. Code 19-1301.2' },
  { code: 'PHL_TAP', key: 'phl_tap', label: 'PHL TAP', fullName: 'Philadelphia Tiered Assistance Program (TAP)', agency: 'PWD', category: 'local_benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 150, jurisdictionScope: 'US-PA-PHL', authority: 'Phila. Code 19-1605' },
  { code: 'PHL_WRAP', key: 'phl_wrap', label: 'PHL WRAP', fullName: 'Philadelphia Water Revenue Assistance Program (WRAP)', agency: 'PWD', category: 'local_benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 250, jurisdictionScope: 'US-PA-PHL', authority: 'PWD WRAP Regulations' },
  { code: 'PHL_WAGE_TAX_REFUND', key: 'phl_wage_tax_refund', label: 'PHL Wage Tax Refund', fullName: 'Philadelphia Wage Tax Refund', agency: 'PHLa / Revenue', category: 'local_benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 150, jurisdictionScope: 'US-PA-PHL', authority: 'Phila. Code 19-1508' },
  { code: 'PHL_BIRT_EXEMPT', key: 'phl_birt_exempt', label: 'PHL BIRT Exempt', fullName: 'Philadelphia Business Income & Receipts Tax Exemption', agency: 'PHLa / Revenue', category: 'local_benefit', ruleEngine: 'z3_phl_birt_exempt', jurisdictionScope: 'US-PA-PHL', authority: PHL_LOCAL_RULES_2026.birtExempt.citation },
  { code: 'PA_PACE', key: 'pa_pace', label: 'PA PACE/PACENET', fullName: 'Pennsylvania PACE/PACENET (Senior Drug Cost Reduction)', agency: 'PA DHS / PACE', category: 'local_benefit', ruleEngine: 'z3_fpl_benefit', fplPct: 250, minAge: 65, jurisdictionScope: 'US-PA', authority: '62 P.S. 2901-2918' },
];

export const ALL_PROGRAM_KEYS = PROGRAM_CATALOG.map((p) => p.key);
export const ALL_PROGRAM_CODES = PROGRAM_CATALOG.map((p) => p.code);

const BY_KEY_OR_CODE = new Map();
for (const p of PROGRAM_CATALOG) {
  BY_KEY_OR_CODE.set(p.key, p);
  BY_KEY_OR_CODE.set(p.code, p);
  BY_KEY_OR_CODE.set(p.code.toLowerCase(), p);
}

export function findProgram(raw) {
  if (typeof raw !== 'string') return null;
  const k = raw.trim();
  return BY_KEY_OR_CODE.get(k) || BY_KEY_OR_CODE.get(k.toLowerCase()) || BY_KEY_OR_CODE.get(k.toUpperCase()) || null;
}

// Redact Federal Tax Information (FTI) and taxpayer identifiers before writing audit metadata (IRS Pub 1075).
const SENSITIVE_KEYS = /ssn|tin|itin|ein|password|secret|token|wages|income|agi|refund|taxable|account|routing|receipts/i;
const SSN_PATTERN = /\b\d{3}-?\d{2}-?\d{4}\b/g;

export function redactAuditDetail(detail) {
  if (detail === null || detail === undefined) return {};
  if (typeof detail !== 'object' || Array.isArray(detail)) return { redacted: true };
  const out = {};
  for (const [k, v] of Object.entries(detail)) {
    if (SENSITIVE_KEYS.test(k)) {
      out[k] = '[REDACTED_FTI]';
    } else if (typeof v === 'string') {
      out[k] = v.replace(SSN_PATTERN, '[REDACTED_TIN]');
    } else if (Array.isArray(v)) {
      out[k] = v.map((item) => (typeof item === 'string' ? item.replace(SSN_PATTERN, '[REDACTED_TIN]') : item));
    } else if (v && typeof v === 'object') {
      out[k] = redactAuditDetail(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}
