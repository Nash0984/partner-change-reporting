// What an applicant typed on the public application is saved as the case's eligibility profile. Until staff check it, it
// is the person's own statement. This says which programs can't be approved on that statement alone.
import {sharedFigureInMonth} from './shared-rule-figures.js';

export const APPLICANT_ACTOR = 'applicant:public';

// Each entry was read at its source on December 26, 2026. A program left out takes the person's own statement: CHIP
// (42 CFR 457.380(a), (d)), school meals (7 CFR 245.6, checked by sample afterwards), Summer EBT, LIHEAP and the tax
// programs, where the filer states the facts on a return. TANF, child care, Section 8 and the Philadelphia programs
// that need agency facts already go to staff.
const PROOF_REQUIRED = {
  SNAP: {
    citation: '7 CFR 273.2(f)(1), (f)(8)',
    check:
      'SNAP has to verify income, residency, identity and Social Security numbers before it approves or renews.',
  },
  MEDICAID: {
    citation: '42 CFR 435.945(b); 435.948; 435.916(b)',
    check:
      'Medicaid has to check income against its own data sources. Add the agency income record for this case, or check the answers another way.',
  },
  WIC: {
    citation: '7 CFR 246.7(c)(2)(i), (d)(2)(v)(B)',
    check: 'WIC has to see proof of income, residency and identity.',
  },
  SSI: {
    citation: '20 CFR 416.200',
    check:
      'The Social Security Administration has to see proof of income, resources and age, blindness or disability.',
  },
  LIFELINE: {
    citation: '47 CFR 54.410(b)(1), (c)(1)',
    check:
      'Lifeline has to confirm income or another program in a database or from documents.',
  },
  PHL_CITY_ID: {
    citation: 'Phila. Code § 21-2704; Municipal ID Regulations §§ 3, 5',
    check:
      'The City has to see documents that prove identity, age and a Philadelphia address.',
  },
  PHL_SENIOR_FREEZE: {
    citation:
      'City of Philadelphia, Senior Citizen Tax Freeze application, sections 3 and 4',
    check: 'The City has to see proof of age and income.',
  },
  PA_PACE: {
    citation: '6 Pa. Code §§ 22.22, 22.23, 22.33(1)(ii)',
    check: 'PACE has to see proof of age and residence.',
  },
};

// An income record older than the time between renewals is from an earlier one. Expansion adults renew every 6 months from
// January 2027 (42 U.S.C. 1396a(e)(14)(L)), and everyone else every 12 (42 CFR 435.916(a)(1)).
function monthsBetweenMedicaidRenewals(profile, month) {
  const months = sharedFigureInMonth(
    'drive.parameters-json.medicaid-renewal-frequency.us',
    month,
  );
  const expansionAdult =
    profile.medicaidCategory === 'adult_expansion' &&
    profile.applicantAge >= 19 &&
    !profile.isPregnant;
  return expansionAdult
    ? months.expansion_adults_months
    : months.other_groups_months;
}

function monthsBefore(day, count) {
  const [year, month] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 - count, 1))
    .toISOString()
    .slice(0, 7);
}

const usesMagi = (profile, pathwayOverride) =>
  (pathwayOverride || profile.pathway) !== 'non_magi' &&
  !profile.ssiRecipient &&
  !profile.medicareEnrolled &&
  !profile.mandatoryGroup &&
  profile.applicantAge < 65 &&
  !['aged', 'blind', 'disabled', 'ssi_linked'].includes(
    profile.medicaidCategory,
  );

/** What staff still have to verify before a renewal can rest on the applicant's answers, or null. */
export function proofStillNeeded({
  programCode,
  profile,
  pathwayOverride,
  agencyMonthlyRows,
  effectiveDate,
}) {
  const rule = PROOF_REQUIRED[programCode];
  if (!profile?.selfReported || !rule) return null;
  // Medicaid can take the person's word for household size, age, residency and pregnancy (42 CFR 435.945(a), 435.956).
  // Once the agency has its own income record, that is the check the MAGI groups need. Groups based on age, disability
  // or SSI also turn on resources and status.
  const earliest = monthsBefore(
    effectiveDate,
    monthsBetweenMedicaidRenewals(profile, effectiveDate.slice(0, 7)),
  );
  if (
    programCode === 'MEDICAID' &&
    usesMagi(profile, pathwayOverride) &&
    agencyMonthlyRows.some(
      row =>
        row.kind === 'income' &&
        row.month >= earliest &&
        row.month <= effectiveDate.slice(0, 7),
    )
  )
    return null;
  return {
    item: 'applicant_answers',
    reason: 'unverified',
    detail: `These are the applicant's own answers and nobody has verified them. ${rule.check} When they are checked, save the eligibility profile to confirm it (${rule.citation}).`,
  };
}
