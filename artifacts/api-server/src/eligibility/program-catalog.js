import {
  PHL_LOCAL_RULES_2026,
  PHL_PROGRAM_RULES,
} from './figures-missing-from-shared-rules.js';
import {SHARED_RULES_RELEASE} from './shared-rule-figures.js';

// Program catalog, first aligned with jawn_iee's 41 programs, jurisdiction rule packages,
// agency-held administrative exclusions, and FTI log redaction utilities.

// The portal's own rule logic, then the release of the shared rules its figures come from.
export const RULE_PACKAGE_VERSION = `us-jawn-2026.5-z3+shared-rules-${SHARED_RULES_RELEASE.version}-${SHARED_RULES_RELEASE.commit.slice(0, 12)}`;

// Jurisdiction codes represent geographic / government units (states, cities, counties, districts,
// territories, or tribal nations), never assumed to be states only.
export const JURISDICTION_PACKAGES = {
  US: {
    code: 'US',
    name: 'United States (Federal Baseline)',
    unitType: 'federal',
    parentCode: null,
  },
  'US-MD': {
    code: 'US-MD',
    name: 'Maryland',
    unitType: 'state',
    parentCode: 'US',
  },
  'US-PA': {
    code: 'US-PA',
    name: 'Pennsylvania',
    unitType: 'state',
    parentCode: 'US',
  },
  'US-PA-PHL': {
    code: 'US-PA-PHL',
    name: 'City of Philadelphia',
    unitType: 'municipality',
    parentCode: 'US-PA',
  },
  'US-DC': {
    code: 'US-DC',
    name: 'District of Columbia',
    unitType: 'district',
    parentCode: 'US',
  },
  'US-NY': {
    code: 'US-NY',
    name: 'New York',
    unitType: 'state',
    parentCode: 'US',
  },
  'US-NY-NYC': {
    code: 'US-NY-NYC',
    name: 'New York City',
    unitType: 'municipality',
    parentCode: 'US-NY',
  },
  'US-CA': {
    code: 'US-CA',
    name: 'California',
    unitType: 'state',
    parentCode: 'US',
  },
  'US-VA': {
    code: 'US-VA',
    name: 'Virginia',
    unitType: 'state',
    parentCode: 'US',
  },
  'US-IN': {
    code: 'US-IN',
    name: 'Indiana',
    unitType: 'state',
    parentCode: 'US',
  },
  'US-MI': {
    code: 'US-MI',
    name: 'Michigan',
    unitType: 'state',
    parentCode: 'US',
  },
  'US-NM': {
    code: 'US-NM',
    name: 'New Mexico',
    unitType: 'state',
    parentCode: 'US',
  },
  'US-AK': {
    code: 'US-AK',
    name: 'Alaska',
    unitType: 'state',
    parentCode: 'US',
  },
  'US-HI': {
    code: 'US-HI',
    name: 'Hawaii',
    unitType: 'state',
    parentCode: 'US',
  },
  'US-GU': {
    code: 'US-GU',
    name: 'Guam',
    unitType: 'territory',
    parentCode: 'US',
  },
  'US-VI': {
    code: 'US-VI',
    name: 'U.S. Virgin Islands',
    unitType: 'territory',
    parentCode: 'US',
  },
};

const JURISDICTION_ALIASES = {
  'US-PA-PHILADELPHIA': 'US-PA-PHL',
  'PA-PHILADELPHIA': 'US-PA-PHL',
  PHILADELPHIA: 'US-PA-PHL',
};

export function normalizeJurisdictionCode(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return 'US';
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[_\s/]+/g, '-')
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (!cleaned) return 'US';
  if (JURISDICTION_ALIASES[cleaned]) return JURISDICTION_ALIASES[cleaned];
  if (JURISDICTION_PACKAGES[cleaned]) return cleaned;
  if (JURISDICTION_PACKAGES['US-' + cleaned]) return 'US-' + cleaned;
  return cleaned;
}

export function resolveJurisdictionPackage(raw) {
  const code = normalizeJurisdictionCode(raw);
  return (
    JURISDICTION_PACKAGES[code] || {
      ...JURISDICTION_PACKAGES.US,
      code,
      name: code,
      fallbackToFederal: true,
    }
  );
}

// Agency-held administrative exclusions (never accepted from community partner forms).
export const AGENCY_ADMIN_EXCLUSIONS = [
  {
    code: 'age_under_19',
    label: 'Under age 19',
    citation: '42 CFR 435.553(a)(1)',
    pathway: 'both',
  },
  {
    code: 'age_65_or_older',
    label: 'Age 65 or older',
    citation: '42 CFR 435.553(a)(1)',
    pathway: 'non_magi',
  },
  {
    code: 'medicare_enrolled',
    label: 'Entitled to or enrolled in Medicare Part A or B',
    citation: '42 CFR 435.553(a)(2)',
    pathway: 'non_magi',
  },
  {
    code: 'mandatory_eligibility_group',
    label:
      'Eligible under a mandatory Medicaid group other than adult expansion',
    citation: '42 CFR 435.553(a)(3)',
    pathway: 'both',
  },
  {
    code: 'ssi_recipient',
    label: 'Supplemental Security Income (SSI) recipient',
    citation: '42 CFR 435.120; 435.553(a)(3)',
    pathway: 'non_magi',
  },
  {
    code: 'non_magi_abd',
    label: 'Non-MAGI Aged, Blind, or Disabled eligibility category',
    citation: '42 CFR 435.121; 435.230',
    pathway: 'non_magi',
  },
  {
    code: 'incarcerated_exclusion',
    label: 'Incarcerated individual',
    citation: '42 CFR 435.553(b)',
    pathway: 'both',
  },
  {
    code: 'snap_work_compliant',
    label: 'Complying with SNAP work requirements',
    citation: '42 CFR 435.554(c)(7)',
    pathway: 'both',
  },
];

export const AGENCY_ADMIN_EXCLUSION_CODES = new Set(
  AGENCY_ADMIN_EXCLUSIONS.map(e => e.code),
);

// The 41 jawn_iee program codes and PECO's MEAF, with explicit rule-engine routing and authority.
export const PROGRAM_CATALOG = [
  {
    code: 'SNAP',
    key: 'snap',
    label: 'SNAP',
    fullName: 'Supplemental Nutrition Assistance Program',
    agency: 'USDA FNS',
    category: 'benefit',
    ruleEngine: 'z3_snap',
    authority: '7 U.S.C. 2014; 7 CFR 273.9-273.10',
  },
  {
    code: 'MEDICAID',
    key: 'medicaid',
    label: 'Medicaid',
    fullName: 'Medicaid (MAGI and Non-MAGI)',
    agency: 'CMS',
    category: 'benefit',
    ruleEngine: 'z3_medicaid',
    authority: '42 CFR 435.603; 435.121; 435.916',
  },
  {
    code: 'CHIP',
    key: 'chip',
    label: 'CHIP',
    fullName: "Children's Health Insurance Program",
    agency: 'CMS',
    category: 'benefit',
    ruleEngine: 'z3_fpl_benefit',
    authority: '42 U.S.C. 1397aa; 42 CFR 457.310',
  },
  {
    code: 'TANF',
    key: 'tanf',
    label: 'TANF',
    fullName: 'Temporary Assistance for Needy Families',
    agency: 'ACF',
    category: 'benefit',
    ruleEngine: 'z3_fpl_benefit',
    authority: '42 U.S.C. 601; 45 CFR 260',
  },
  {
    code: 'LIHEAP',
    key: 'liheap',
    label: 'LIHEAP',
    fullName: 'Low Income Home Energy Assistance Program',
    agency: 'DHHS',
    category: 'benefit',
    ruleEngine: 'z3_fpl_benefit',
    authority: '42 U.S.C. 8624(b)(2)',
  },
  {
    code: 'WIC',
    key: 'wic',
    label: 'WIC',
    fullName: 'Women, Infants, and Children',
    agency: 'USDA FNS',
    category: 'benefit',
    ruleEngine: 'z3_fpl_benefit',
    authority: '42 U.S.C. 1786; 7 CFR 246.7(d)',
  },
  {
    code: 'CCDF',
    key: 'ccdf',
    label: 'Child Care',
    fullName: 'Child Care and Development Fund',
    agency: 'ACF',
    category: 'benefit',
    ruleEngine: 'z3_fpl_benefit',
    authority: '42 U.S.C. 9858; 45 CFR 98.20',
  },
  {
    code: 'VITA',
    key: 'vita',
    label: 'VITA',
    fullName: 'Volunteer Income Tax Assistance (Free Tax Filing)',
    agency: 'IRS',
    category: 'tax_filing',
    ruleEngine: 'vita_tax_return',
    authority: 'IRS Pub 1084; Pub 5101; IRC 6695',
  },
  {
    code: 'SEBT',
    key: 'sebt',
    label: 'Summer EBT',
    fullName: 'Summer EBT (SUN Bucks)',
    agency: 'USDA FNS',
    category: 'benefit',
    ruleEngine: 'z3_fpl_benefit',
    authority: '42 U.S.C. 1762; 7 CFR 292',
  },
  {
    code: 'SSI',
    key: 'ssi',
    label: 'SSI',
    fullName: 'Supplemental Security Income',
    agency: 'SSA',
    category: 'benefit',
    ruleEngine: 'z3_ssi',
    authority: '42 U.S.C. 1382; 20 CFR 416.1100; 416.1205',
  },
  {
    code: 'SECTION8',
    key: 'section8',
    label: 'Section 8',
    fullName: 'Housing Choice Voucher Program (Section 8)',
    agency: 'HUD',
    category: 'benefit',
    ruleEngine: 'z3_fpl_benefit',
    authority: '42 U.S.C. 1437f; 24 CFR 982.201',
  },
  {
    code: 'EITC',
    key: 'eitc',
    label: 'EITC',
    fullName: 'Earned Income Tax Credit',
    agency: 'IRS',
    category: 'tax_credit',
    ruleEngine: 'z3_tax_credit',
    creditType: 'eitc',
    authority: '26 U.S.C. 32',
  },
  {
    code: 'CTC',
    key: 'ctc',
    label: 'CTC',
    fullName: 'Child Tax Credit',
    agency: 'IRS',
    category: 'tax_credit',
    ruleEngine: 'z3_tax_credit',
    creditType: 'ctc',
    authority: '26 U.S.C. 24',
  },
  {
    code: 'NSLP',
    key: 'nslp',
    label: 'NSLP',
    fullName: 'National School Lunch Program (Free/Reduced Meals)',
    agency: 'USDA FNS',
    category: 'benefit',
    ruleEngine: 'z3_fpl_benefit',
    authority: '42 U.S.C. 1758(b); 7 CFR 245.3',
  },
  {
    code: 'LIFELINE',
    key: 'lifeline',
    label: 'Lifeline',
    fullName: 'FCC Lifeline Broadband & Phone Subsidy',
    agency: 'FCC',
    category: 'benefit',
    ruleEngine: 'z3_fpl_benefit',
    authority: '47 CFR 54.409',
  },
  {
    code: 'CDCC',
    key: 'cdcc',
    label: 'CDCC',
    fullName: 'Child and Dependent Care Credit',
    agency: 'IRS',
    category: 'tax_credit',
    ruleEngine: 'z3_tax_credit',
    creditType: 'cdcc',
    authority: '26 U.S.C. 21',
  },
  {
    code: 'AOTC',
    key: 'aotc',
    label: 'AOTC',
    fullName: 'American Opportunity Tax Credit',
    agency: 'IRS',
    category: 'tax_credit',
    ruleEngine: 'z3_tax_credit',
    creditType: 'aotc',
    authority: '26 U.S.C. 25A(i)',
  },
  {
    code: 'TAX_AOC',
    key: 'tax_aoc',
    label: 'AOC (Tax)',
    fullName: 'American Opportunity Credit — Tax Filing Path',
    agency: 'IRS / VITA',
    category: 'tax_credit',
    ruleEngine: 'z3_tax_credit',
    creditType: 'aotc',
    authority: '26 U.S.C. 25A(i); IRS Pub 970',
  },
  {
    code: 'TAX_LLC',
    key: 'tax_llc',
    label: 'LLC (Tax)',
    fullName: 'Lifetime Learning Credit — Tax Filing Path',
    agency: 'IRS / VITA',
    category: 'tax_credit',
    ruleEngine: 'z3_tax_credit',
    creditType: 'llc',
    authority: '26 U.S.C. 25A(c); IRS Pub 970',
  },
  {
    code: 'TAX_SAVERS_CREDIT',
    key: 'tax_savers_credit',
    label: "Saver's Credit",
    fullName: "Retirement Savings Contributions Credit (Saver's Credit)",
    agency: 'IRS',
    category: 'tax_credit',
    ruleEngine: 'z3_tax_credit',
    creditType: 'savers',
    authority: '26 U.S.C. 25B',
  },
  {
    code: 'TAX_DEPENDENT_CARE',
    key: 'tax_dependent_care',
    label: 'Dependent Care (Tax)',
    fullName: 'Child and Dependent Care Credit — Tax Filing Path',
    agency: 'IRS / VITA',
    category: 'tax_credit',
    ruleEngine: 'z3_tax_credit',
    creditType: 'cdcc',
    authority: '26 U.S.C. 21; IRS Pub 503',
  },
  {
    code: 'CA_CALEITC',
    key: 'ca_caleitc',
    label: 'CalEITC',
    fullName: 'California Earned Income Tax Credit (CalEITC)',
    agency: 'CA FTB',
    category: 'tax_credit',
    ruleEngine: 'z3_state_eitc',
    creditType: 'state_eitc',
    jurisdictionScope: 'US-CA',
    authority: 'Cal. Rev. & Tax. Code § 17052; FTB Form 3514 instructions',
  },
  {
    code: 'DC_EITC',
    key: 'dc_eitc',
    label: 'DC EITC',
    fullName: 'District of Columbia Earned Income Tax Credit',
    agency: 'DC OTR',
    category: 'tax_credit',
    ruleEngine: 'z3_state_eitc',
    creditType: 'state_eitc',
    jurisdictionScope: 'US-DC',
    authority: 'D.C. Code § 47-1806.04(f)',
  },
  {
    code: 'VA_EITC',
    key: 'va_eitc',
    label: 'VA EITC',
    fullName: 'Virginia Earned Income Tax Credit',
    agency: 'VA Tax',
    category: 'tax_credit',
    ruleEngine: 'z3_state_eitc',
    creditType: 'state_eitc',
    jurisdictionScope: 'US-VA',
    authority: 'Va. Code § 58.1-339.8',
  },
  {
    code: 'IN_EITC',
    key: 'in_eitc',
    label: 'IN EITC',
    fullName: 'Indiana Earned Income Tax Credit',
    agency: 'INDOR',
    category: 'tax_credit',
    ruleEngine: 'z3_state_eitc',
    creditType: 'state_eitc',
    jurisdictionScope: 'US-IN',
    authority: 'Ind. Code § 6-3.1-21-6',
  },
  {
    code: 'MI_EITC',
    key: 'mi_eitc',
    label: 'MI EITC',
    fullName: 'Michigan Earned Income Tax Credit',
    agency: 'MI Treasury',
    category: 'tax_credit',
    ruleEngine: 'z3_state_eitc',
    creditType: 'state_eitc',
    jurisdictionScope: 'US-MI',
    authority: 'Mich. Comp. Laws § 206.272',
  },
  {
    code: 'NM_EITC',
    key: 'nm_eitc',
    label: 'NM EITC',
    fullName: 'New Mexico Earned Income Tax Credit',
    agency: 'NM TRD',
    category: 'tax_credit',
    ruleEngine: 'z3_state_eitc',
    creditType: 'state_eitc',
    jurisdictionScope: 'US-NM',
    authority: 'N.M. Stat. § 7-2-18.15',
  },
  {
    code: 'PA_EITC',
    key: 'pa_eitc',
    label: 'PA EITC',
    fullName: 'Pennsylvania EITC',
    agency: 'PA DOR',
    category: 'tax_credit',
    ruleEngine: 'z3_state_eitc',
    creditType: 'state_eitc',
    jurisdictionScope: 'US-PA',
    authority: 'Act 45 of 2025, Fiscal Code §§ 1603-W.2, 1604-W.2',
  },
  {
    code: 'PHL_BSRP',
    key: 'phl_bsrp',
    label: 'PHL BSRP',
    fullName: 'Philadelphia Basic Systems Repair Program',
    agency: 'PHLa / PHDC',
    category: 'local_benefit',
    ruleEngine: 'z3_phl_program',
    jurisdictionScope: 'US-PA-PHL',
    authority: PHL_PROGRAM_RULES.bsrp.citation,
  },
  {
    code: 'PHL_CITY_ID',
    key: 'phl_city_id',
    label: 'PHL City ID',
    fullName: 'Philadelphia City ID Program',
    agency: 'PHLa',
    category: 'local_benefit',
    ruleEngine: 'z3_phl_city_id',
    jurisdictionScope: 'US-PA-PHL',
    authority: PHL_LOCAL_RULES_2026.cityId.citation,
  },
  {
    code: 'PHL_SPLASH',
    key: 'phl_splash',
    label: 'PHL SPLASH',
    fullName: 'Philadelphia Water Bill Assistance (TAP rules)',
    agency: 'PWD',
    category: 'local_benefit',
    ruleEngine: 'z3_phl_program',
    jurisdictionScope: 'US-PA-PHL',
    authority: PHL_PROGRAM_RULES.tap.citation,
  },
  {
    code: 'PHL_UESF',
    key: 'phl_uesf',
    label: 'PHL UESF',
    fullName: 'Philadelphia Utility Emergency Services Fund',
    agency: 'UESF',
    category: 'local_benefit',
    ruleEngine: 'z3_phl_program',
    jurisdictionScope: 'US-PA-PHL',
    authority: PHL_PROGRAM_RULES.uesf.citation,
  },
  {
    code: 'PHL_TAX_FREEZE',
    key: 'phl_tax_freeze',
    label: 'PHL Low-Income Tax Freeze',
    fullName: 'Philadelphia Low-Income Real Estate Tax Freeze (LITX)',
    agency: 'Philadelphia Department of Revenue',
    category: 'local_benefit',
    ruleEngine: 'z3_phl_program',
    jurisdictionScope: 'US-PA-PHL',
    authority: PHL_PROGRAM_RULES.taxFreeze.citation,
  },
  {
    code: 'PHL_HOMESTEAD',
    key: 'phl_homestead',
    label: 'PHL Homestead',
    fullName: 'Philadelphia Homestead Exemption',
    agency: 'PHLa / OPA',
    category: 'local_benefit',
    ruleEngine: 'z3_phl_homestead',
    jurisdictionScope: 'US-PA-PHL',
    authority: PHL_LOCAL_RULES_2026.homestead.citation,
  },
  {
    code: 'PHL_LOOP',
    key: 'phl_loop',
    label: 'PHL LOOP',
    fullName: 'Philadelphia Longtime Owner Occupants Program (LOOP)',
    agency: 'PHLa / Revenue',
    category: 'local_benefit',
    ruleEngine: 'z3_phl_program',
    jurisdictionScope: 'US-PA-PHL',
    authority: PHL_PROGRAM_RULES.loop.citation,
  },
  {
    code: 'PHL_SENIOR_FREEZE',
    key: 'phl_senior_freeze',
    label: 'PHL Senior Freeze',
    fullName: 'Philadelphia Senior Property Tax Freeze',
    agency: 'PHLa / OPA',
    category: 'local_benefit',
    ruleEngine: 'z3_phl_program',
    jurisdictionScope: 'US-PA-PHL',
    authority: PHL_PROGRAM_RULES.seniorFreeze.citation,
  },
  {
    code: 'PHL_TAP',
    key: 'phl_tap',
    label: 'PHL TAP',
    fullName: 'Philadelphia Tiered Assistance Program (TAP)',
    agency: 'PWD',
    category: 'local_benefit',
    ruleEngine: 'z3_phl_program',
    jurisdictionScope: 'US-PA-PHL',
    authority: PHL_PROGRAM_RULES.tap.citation,
  },
  {
    code: 'PHL_WRAP',
    key: 'phl_wrap',
    label: 'PHL WRAP',
    fullName: 'Philadelphia Water Bill Assistance (TAP rules)',
    agency: 'PWD',
    category: 'local_benefit',
    ruleEngine: 'z3_phl_program',
    jurisdictionScope: 'US-PA-PHL',
    authority: PHL_PROGRAM_RULES.tap.citation,
  },
  {
    code: 'PHL_WAGE_TAX_REFUND',
    key: 'phl_wage_tax_refund',
    label: 'PHL Wage Tax Refund',
    fullName: 'Philadelphia Wage Tax Refund',
    agency: 'PHLa / Revenue',
    category: 'local_benefit',
    ruleEngine: 'z3_phl_program',
    jurisdictionScope: 'US-PA-PHL',
    authority: PHL_PROGRAM_RULES.wageTaxRefund.citation,
  },
  {
    code: 'PHL_BIRT_EXEMPT',
    key: 'phl_birt_exempt',
    label: 'PHL BIRT Exempt',
    fullName: 'Philadelphia Business Income & Receipts Tax Exemption',
    agency: 'PHLa / Revenue',
    category: 'local_benefit',
    ruleEngine: 'z3_phl_birt_exempt',
    jurisdictionScope: 'US-PA-PHL',
    authority: PHL_LOCAL_RULES_2026.birtExempt.citation,
  },
  {
    code: 'PA_PACE',
    key: 'pa_pace',
    label: 'PA PACE/PACENET',
    fullName: 'Pennsylvania PACE/PACENET (Senior Drug Cost Reduction)',
    agency: 'PA DHS / PACE',
    category: 'local_benefit',
    ruleEngine: 'z3_phl_program',
    jurisdictionScope: 'US-PA',
    authority: PHL_PROGRAM_RULES.pace.citation,
  },
  {
    code: 'PA_MEAF',
    key: 'pa_meaf',
    label: 'PECO MEAF',
    fullName: 'PECO Matching Energy Assistance Fund (MEAF)',
    agency: 'PECO',
    category: 'local_benefit',
    ruleEngine: 'z3_phl_program',
    jurisdictionScope: 'US-PA',
    authority: PHL_PROGRAM_RULES.meaf.citation,
  },
];

export const ALL_PROGRAM_KEYS = PROGRAM_CATALOG.map(p => p.key);
export const ALL_PROGRAM_CODES = PROGRAM_CATALOG.map(p => p.code);

const BY_KEY_OR_CODE = new Map();
for (const p of PROGRAM_CATALOG) {
  BY_KEY_OR_CODE.set(p.key, p);
  BY_KEY_OR_CODE.set(p.code, p);
  BY_KEY_OR_CODE.set(p.code.toLowerCase(), p);
}

export function findProgram(raw) {
  if (typeof raw !== 'string') return null;
  const k = raw.trim();
  if (!k) return null;
  const underscored = k.replace(/[-\s]+/g, '_');
  return (
    BY_KEY_OR_CODE.get(k) ||
    BY_KEY_OR_CODE.get(k.toLowerCase()) ||
    BY_KEY_OR_CODE.get(k.toUpperCase()) ||
    BY_KEY_OR_CODE.get(underscored.toLowerCase()) ||
    BY_KEY_OR_CODE.get(underscored.toUpperCase()) ||
    null
  );
}

// Optional official external government portals for residents who choose to apply outside this site.
const STATE_BENEFIT_PORTALS = {
  'US-PA': {
    benefits: {
      label: 'PA COMPASS',
      url: 'https://www.compass.state.pa.us/',
      agency: 'Pennsylvania DHS',
      note: 'Official Pennsylvania portal for SNAP, Medicaid, LIHEAP, TANF, CHIP, and Child Care.',
    },
    health: {
      label: 'Pennie / PA COMPASS',
      url: 'https://www.compass.state.pa.us/',
      agency: 'Pennsylvania DHS',
      note: 'Official Pennsylvania portal for Medicaid and CHIP applications.',
    },
  },
  'US-PA-PHL': {
    benefits: {
      label: 'PA COMPASS',
      url: 'https://www.compass.state.pa.us/',
      agency: 'Pennsylvania DHS',
      note: 'Official Pennsylvania portal for SNAP, Medicaid, LIHEAP, TANF, CHIP, and Child Care.',
    },
    health: {
      label: 'PA COMPASS',
      url: 'https://www.compass.state.pa.us/',
      agency: 'Pennsylvania DHS',
      note: 'Official Pennsylvania portal for Medicaid and CHIP applications.',
    },
  },
  'US-MD': {
    benefits: {
      label: 'Maryland MyMDTHINK',
      url: 'https://mydhrbenefits.dhr.state.md.us/',
      agency: 'Maryland DHS',
      note: 'Official Maryland portal for SNAP, TCA/TANF, Energy Assistance, and Child Care.',
    },
    health: {
      label: 'Maryland Health Connection',
      url: 'https://www.marylandhealthconnection.gov/',
      agency: 'Maryland Health Benefit Exchange',
      note: 'Official Maryland portal for Medicaid and MCHP (CHIP).',
    },
  },
  'US-DC': {
    benefits: {
      label: 'DC District Direct',
      url: 'https://districtdirect.dc.gov/',
      agency: 'DC DHS',
      note: 'Official District of Columbia portal for SNAP, Medicaid, TANF, and Alliance.',
    },
    health: {
      label: 'DC Health Link / District Direct',
      url: 'https://districtdirect.dc.gov/',
      agency: 'DC DHS',
      note: 'Official District of Columbia portal for Medicaid and CHIP.',
    },
  },
  'US-NY': {
    benefits: {
      label: 'NY myBenefits',
      url: 'https://mybenefits.ny.gov/',
      agency: 'New York OTDA',
      note: 'Official New York State portal for SNAP, HEAP, and Temporary Assistance.',
    },
    health: {
      label: 'NY State of Health',
      url: 'https://nystateofhealth.ny.gov/',
      agency: 'New York DOH',
      note: 'Official New York State portal for Medicaid and Child Health Plus.',
    },
  },
  'US-NY-NYC': {
    benefits: {
      label: 'NYC ACCESS HRA',
      url: 'https://a069-access.nyc.gov/accesshra/',
      agency: 'NYC HRA',
      note: 'Official New York City portal for SNAP, Cash Assistance, and Fair Fares.',
    },
    health: {
      label: 'NY State of Health',
      url: 'https://nystateofhealth.ny.gov/',
      agency: 'New York DOH',
      note: 'Official New York State portal for Medicaid and Child Health Plus.',
    },
  },
  'US-CA': {
    benefits: {
      label: 'BenefitsCal',
      url: 'https://benefitscal.com/',
      agency: 'California CDSS',
      note: 'Official California portal for CalFresh (SNAP), Medi-Cal, and CalWORKs.',
    },
    health: {
      label: 'Covered California / BenefitsCal',
      url: 'https://benefitscal.com/',
      agency: 'California DHCS',
      note: 'Official California portal for Medi-Cal and CHIP.',
    },
  },
  'US-VA': {
    benefits: {
      label: 'Virginia CommonHelp',
      url: 'https://commonhelp.virginia.gov/',
      agency: 'Virginia DSS',
      note: 'Official Virginia portal for SNAP, Medicaid, TANF, Energy Assistance, and Child Care.',
    },
    health: {
      label: 'Cover Virginia / CommonHelp',
      url: 'https://commonhelp.virginia.gov/',
      agency: 'Virginia DMAS',
      note: 'Official Virginia portal for Medicaid and FAMIS (CHIP).',
    },
  },
  'US-IN': {
    benefits: {
      label: 'Indiana FSSA Benefits Portal',
      url: 'https://fssabenefits.in.gov/',
      agency: 'Indiana FSSA',
      note: 'Official Indiana portal for SNAP, Medicaid, and TANF.',
    },
    health: {
      label: 'Indiana FSSA Benefits Portal',
      url: 'https://fssabenefits.in.gov/',
      agency: 'Indiana FSSA',
      note: 'Official Indiana portal for Indiana Medicaid and CHIP.',
    },
  },
  'US-MI': {
    benefits: {
      label: 'Michigan MI Bridges',
      url: 'https://newmibridges.michigan.gov/',
      agency: 'Michigan MDHHS',
      note: 'Official Michigan portal for Food Assistance (SNAP), Medicaid, SER, and Child Care.',
    },
    health: {
      label: 'Michigan MI Bridges',
      url: 'https://newmibridges.michigan.gov/',
      agency: 'Michigan MDHHS',
      note: 'Official Michigan portal for Medicaid and MIChild.',
    },
  },
  'US-NM': {
    benefits: {
      label: 'New Mexico YESNM',
      url: 'https://www.yes.nm.gov/',
      agency: 'New Mexico HCA',
      note: 'Official New Mexico portal for SNAP, Medicaid, LIHEAP, and TANF.',
    },
    health: {
      label: 'New Mexico YESNM',
      url: 'https://www.yes.nm.gov/',
      agency: 'New Mexico HCA',
      note: 'Official New Mexico portal for Turquoise Care Medicaid and CHIP.',
    },
  },
};

const PROGRAM_SPECIFIC_PORTALS = {
  MEDICAID: {
    label: 'HealthCare.gov (Medicaid)',
    url: 'https://www.healthcare.gov/medicaid-chip/',
    agency: 'CMS',
    note: 'Federal portal connecting to state Medicaid applications.',
  },
  CHIP: {
    label: 'HealthCare.gov (CHIP)',
    url: 'https://www.healthcare.gov/medicaid-chip/childrens-health-insurance-program/',
    agency: 'CMS',
    note: 'Federal portal connecting to state CHIP applications.',
  },
  SNAP: {
    label: 'USDA SNAP State Directory',
    url: 'https://www.fns.usda.gov/snap/state-directory',
    agency: 'USDA FNS',
    note: 'Official USDA directory of state SNAP application portals.',
  },
  TANF: {
    label: 'HHS TANF State Directory',
    url: 'https://www.acf.hhs.gov/ofa/map/about/help-families',
    agency: 'HHS ACF',
    note: 'Official federal directory for state TANF offices and portals.',
  },
  LIHEAP: {
    label: 'HHS LIHEAP Energy Assistance',
    url: 'https://www.acf.hhs.gov/ocs/programs/liheap',
    agency: 'HHS OCS',
    note: 'Official federal LIHEAP program and state office locator.',
  },
  WIC: {
    label: 'USDA WIC Program',
    url: 'https://www.fns.usda.gov/wic/wic-how-apply',
    agency: 'USDA FNS',
    note: 'Official USDA guide to applying at your local WIC clinic.',
  },
  CCDF: {
    label: 'ChildCare.gov',
    url: 'https://www.childcare.gov/',
    agency: 'HHS ACF',
    note: 'Official federal directory for state child care assistance.',
  },
  VITA: {
    label: 'IRS Free Tax Return Preparation (VITA)',
    url: 'https://www.irs.gov/individuals/free-tax-return-preparation-for-qualifying-taxpayers',
    agency: 'IRS',
    note: 'Official IRS VITA site locator and free filing options.',
  },
  SEBT: {
    label: 'USDA SUN Bucks (Summer EBT)',
    url: 'https://www.fns.usda.gov/summer/sunbucks',
    agency: 'USDA FNS',
    note: 'Official USDA Summer EBT program page.',
  },
  SSI: {
    label: 'Social Security Administration (SSI)',
    url: 'https://www.ssa.gov/ssi',
    agency: 'SSA',
    note: 'Official Social Security Administration SSI application portal.',
  },
  SECTION8: {
    label: 'HUD Public Housing Agencies',
    url: 'https://www.hud.gov/program_offices/public_indian_housing/pha/contacts',
    agency: 'HUD',
    note: 'Official HUD directory of local Public Housing Authorities.',
  },
  NSLP: {
    label: 'USDA National School Lunch Program',
    url: 'https://www.fns.usda.gov/nslp',
    agency: 'USDA FNS',
    note: 'Official USDA school meals information; apply via your local school district.',
  },
  LIFELINE: {
    label: 'USAC Lifeline National Verifier',
    url: 'https://www.lifelinesupport.org/',
    agency: 'FCC / USAC',
    note: 'Official FCC Lifeline eligibility and application portal.',
  },
  CA_CALEITC: {
    label: 'California Franchise Tax Board (CalEITC)',
    url: 'https://www.ftb.ca.gov/file/personal/credits/california-earned-income-tax-credit.html',
    agency: 'CA FTB',
    note: 'Official California FTB CalEITC filing guidance.',
  },
  DC_EITC: {
    label: 'DC Office of Tax and Revenue (MyTax.DC.gov)',
    url: 'https://mytax.dc.gov/',
    agency: 'DC OTR',
    note: 'Official DC tax filing portal for DC EITC.',
  },
  VA_EITC: {
    label: 'Virginia Tax',
    url: 'https://www.tax.virginia.gov/',
    agency: 'VA Tax',
    note: 'Official Virginia Department of Taxation portal.',
  },
  IN_EITC: {
    label: 'Indiana INTIME',
    url: 'https://intime.dor.in.gov/',
    agency: 'Indiana DOR',
    note: 'Official Indiana Department of Revenue filing portal.',
  },
  MI_EITC: {
    label: 'Michigan Department of Treasury',
    url: 'https://www.michigan.gov/taxes/iit/credits/eitc',
    agency: 'MI Treasury',
    note: 'Official Michigan EITC filing information.',
  },
  NM_EITC: {
    label: 'New Mexico Taxpayer Access Point',
    url: 'https://tap.state.nm.us/',
    agency: 'NM TRD',
    note: 'Official New Mexico tax filing portal.',
  },
  PA_EITC: {
    label: 'Pennsylvania myPATH',
    url: 'https://mypath.pa.gov/',
    agency: 'PA DOR',
    note: 'Official Pennsylvania Department of Revenue filing portal for Tax Forgiveness (Schedule SP).',
  },
  PHL_CITY_ID: {
    label: 'City of Philadelphia PHL City ID',
    url: 'https://www.phila.gov/programs/phl-cityid/',
    agency: 'City of Philadelphia',
    note: 'Official City of Philadelphia PHL City ID application information.',
  },
  PHL_HOMESTEAD: {
    label: 'City of Philadelphia Homestead Exemption',
    url: 'https://www.phila.gov/services/payments-assistance-taxes/taxes/property-and-real-estate-taxes/get-real-estate-tax-relief/get-the-homestead-exemption/',
    agency: 'City of Philadelphia OPA',
    note: 'Official City of Philadelphia Homestead Exemption portal.',
  },
  PHL_BIRT_EXEMPT: {
    label: 'Philadelphia Tax Center (BIRT)',
    url: 'https://tax-services.phila.gov/',
    agency: 'City of Philadelphia Revenue',
    note: 'Official Philadelphia Tax Center for BIRT exemption filings.',
  },
  PHL_BSRP: {
    label: 'PHDC Basic Systems Repair Program',
    url: 'https://phdcphila.org/residents-and-landlords/home-repair-and-preservation/basic-systems-repair-program/',
    agency: 'Philadelphia PHDC',
    note: 'Official PHDC BSRP home repair application page.',
  },
  PHL_LOOP: {
    label: 'City of Philadelphia LOOP',
    url: 'https://www.phila.gov/services/payments-assistance-taxes/taxes/property-and-real-estate-taxes/get-real-estate-tax-relief/apply-for-the-longtime-owner-occupants-program-loop/',
    agency: 'City of Philadelphia Revenue',
    note: 'Official City of Philadelphia Longtime Owner Occupants Program page.',
  },
  PHL_TAP: {
    label: 'City of Philadelphia Water Bill Assistance (TAP)',
    url: 'https://www.phila.gov/services/water-gas-utilities/pay-or-get-help-with-a-water-bill/get-help-paying-your-water-bill/',
    agency: 'Philadelphia Water Department',
    note: 'Official PWD Tiered Assistance Program portal.',
  },
  PHL_WRAP: {
    label: 'Philadelphia Water Revenue Assistance (WRAP)',
    url: 'https://www.phila.gov/services/water-gas-utilities/pay-or-get-help-with-a-water-bill/get-help-paying-your-water-bill/',
    agency: 'Philadelphia Water Department',
    note: 'Official PWD water assistance portal.',
  },
  PHL_SPLASH: {
    label: 'Philadelphia Water Assistance (SPLASH)',
    url: 'https://www.phila.gov/services/water-gas-utilities/pay-or-get-help-with-a-water-bill/get-help-paying-your-water-bill/',
    agency: 'Philadelphia Water Department',
    note: 'Official PWD water assistance portal.',
  },
  PHL_UESF: {
    label: 'UESF Utility Grant Program',
    url: 'https://uesfacts.org/our-programs/utility-grant-program',
    agency: 'Utility Emergency Services Fund',
    note: 'Current program eligibility and grant information from the administrator.',
  },
  PHL_TAX_FREEZE: {
    label: 'Philadelphia Low-Income Real Estate Tax Freeze (LITX)',
    url: 'https://www.phila.gov/services/payments-assistance-taxes/taxes/property-and-real-estate-taxes/get-real-estate-tax-relief/tax-freeze/apply-for-the-low-income-real-estate-tax-freeze',
    agency: 'City of Philadelphia Revenue',
    note: 'Age-independent program. Official City eligibility, income limits, primary-residence requirements, and tax-freeze guidance.',
  },
  PHL_SENIOR_FREEZE: {
    label: 'Philadelphia Senior Citizen Tax Freeze',
    url: 'https://www.phila.gov/services/payments-assistance-taxes/taxes/property-and-real-estate-taxes/get-real-estate-tax-relief/apply-for-the-low-income-senior-citizen-real-estate-tax-freeze/',
    agency: 'City of Philadelphia Revenue',
    note: 'Official City of Philadelphia Senior Property Tax Freeze page.',
  },
  PHL_WAGE_TAX_REFUND: {
    label: 'Philadelphia Wage Tax Refund',
    url: 'https://www.phila.gov/services/payments-assistance-taxes/taxes/income-taxes/wage-tax-refund/',
    agency: 'City of Philadelphia Revenue',
    note: 'Official City of Philadelphia Wage Tax Refund portal.',
  },
  PA_PACE: {
    label: 'PA PACE / PACENET',
    url: 'https://pacecares.magellanhealth.com/',
    agency: 'Pennsylvania Dept. of Aging',
    note: 'Official Pennsylvania PACE/PACENET prescription assistance application.',
  },
  PA_MEAF: {
    label: 'PECO Matching Energy Assistance Fund',
    url: 'https://www.peco.com/meaf',
    agency: 'PECO',
    note: 'Apply through the MEAF agency for the county where the customer lives.',
  },
};

const STATE_BENEFIT_PROGRAM_CODES = new Set([
  'SNAP',
  'TANF',
  'LIHEAP',
  'CCDF',
  'SEBT',
]);
const STATE_HEALTH_PROGRAM_CODES = new Set(['MEDICAID', 'CHIP']);

export function resolveOfficialPortal(programCode, jurisdictionCode = 'US') {
  const prog = findProgram(programCode);
  if (!prog) return null;
  const jCode = normalizeJurisdictionCode(
    jurisdictionCode || prog.jurisdictionScope || 'US',
  );
  const statePortal = STATE_BENEFIT_PORTALS[jCode];
  if (statePortal && STATE_HEALTH_PROGRAM_CODES.has(prog.code)) {
    return {
      ...statePortal.health,
      programCode: prog.code,
      jurisdictionCode: jCode,
    };
  }
  if (statePortal && STATE_BENEFIT_PROGRAM_CODES.has(prog.code)) {
    return {
      ...statePortal.benefits,
      programCode: prog.code,
      jurisdictionCode: jCode,
    };
  }
  if (PROGRAM_SPECIFIC_PORTALS[prog.code]) {
    return {
      ...PROGRAM_SPECIFIC_PORTALS[prog.code],
      programCode: prog.code,
      jurisdictionCode: jCode,
    };
  }
  if (prog.category === 'tax_credit') {
    return {
      label: 'IRS Free File',
      url: 'https://www.irs.gov/filing/irs-free-file-do-your-taxes-for-free',
      agency: 'IRS',
      note: 'Official IRS portal to claim federal tax credits electronically.',
      programCode: prog.code,
      jurisdictionCode: jCode,
    };
  }
  return {
    label: `${prog.agency} (${prog.label})`,
    url: 'https://www.benefits.gov/',
    agency: prog.agency,
    note: 'Official federal benefits finder for external portal links.',
    programCode: prog.code,
    jurisdictionCode: jCode,
  };
}

// Redact Federal Tax Information (FTI) and taxpayer identifiers before writing audit metadata (IRS Pub 1075).
const SENSITIVE_KEYS =
  /ssn|tin|itin|ein|password|secret|token|wages|income|agi|refund|taxable|account|routing|receipts/i;
const SSN_PATTERN = /\b\d{3}-?\d{2}-?\d{4}\b/g;

export function redactAuditDetail(detail) {
  if (detail === null || detail === undefined) return {};
  if (typeof detail !== 'object' || Array.isArray(detail))
    return {redacted: true};
  const out = {};
  for (const [k, v] of Object.entries(detail)) {
    if (SENSITIVE_KEYS.test(k)) {
      out[k] = '[REDACTED_FTI]';
    } else if (typeof v === 'string') {
      out[k] = v.replace(SSN_PATTERN, '[REDACTED_TIN]');
    } else if (Array.isArray(v)) {
      out[k] = v.map(item =>
        typeof item === 'string'
          ? item.replace(SSN_PATTERN, '[REDACTED_TIN]')
          : item,
      );
    } else if (v && typeof v === 'object') {
      out[k] = redactAuditDetail(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}
