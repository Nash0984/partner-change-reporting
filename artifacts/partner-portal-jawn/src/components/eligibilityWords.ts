// The words staff read for the facts on a case. The keys are the field names in the API.
import type {
  EligibilityPathway,
  EligibilityProfile,
  JurisdictionOption,
  MedicaidCategory,
} from '../api';

export const PATHWAYS: Record<EligibilityPathway, string> = {
  magi: 'MAGI',
  non_magi: 'Non-MAGI (65 or older, blind or disabled)',
};

export const MEDICAID_GROUPS: Record<MedicaidCategory, string> = {
  adult_expansion: 'Adult expansion',
  pregnant: 'Pregnant',
  child: 'Child under 19',
  parent_caretaker: 'Parent or caretaker relative',
  aged: '65 or older',
  blind: 'Blind',
  disabled: 'Disabled',
  ssi_linked: 'Medicaid through SSI',
  mandatory_other: 'Another mandatory group',
};

export type ProfileField = Exclude<
  keyof EligibilityProfile,
  'caseId' | 'updatedAt' | 'updatedBy' | 'selfReported'
>;

export const PROFILE_LABELS: Record<ProfileField, string> = {
  jurisdictionCode: 'Jurisdiction',
  householdSize: 'People in the household',
  applicantAge: 'Applicant’s age',
  qualifyingChildren: 'Qualifying children',
  hasMinorChild: 'A child under 18 lives in the household',
  monthlyEarnedIncome: 'Pay each month',
  monthlyUnearnedIncome: 'Other income each month',
  investmentIncomeAnnual: 'Investment income each year',
  countableResources: 'Resources that count',
  shelterCosts: 'Housing and utilities each month',
  dependentCareExpenses: 'Care for a child or adult each month',
  medicalExpenses: 'Medical costs each month',
  pathway: 'Medicaid income rules',
  medicaidCategory: 'Medicaid group',
  isPregnant: 'Pregnant',
  hasDisability: 'Has a disability',
  medicareEnrolled: 'Has Medicare Part A or B',
  ssiRecipient: 'Gets SSI',
  mandatoryGroup: 'In a mandatory Medicaid group',
  categoricallyEligible: 'Categorically eligible for SNAP',
  ssnVerified: 'Social Security number verified',
  guardianConsentPresent: 'Guardian’s consent on file',
  isPhiladelphiaResident: 'Lives in Philadelphia',
  isOwnerOccupied: 'Owns the home and lives in it',
  isPhiladelphiaBusiness: 'Has a business in Philadelphia',
  businessGrossReceiptsAnnual: 'Business receipts each year',
};

export const PROFILE_GROUPS: ReadonlyArray<{
  title: string;
  fields: readonly ProfileField[];
}> = [
  {
    title: 'Household',
    fields: [
      'jurisdictionCode',
      'householdSize',
      'applicantAge',
      'qualifyingChildren',
      'hasMinorChild',
    ],
  },
  {
    title: 'Money',
    fields: [
      'monthlyEarnedIncome',
      'monthlyUnearnedIncome',
      'investmentIncomeAnnual',
      'countableResources',
    ],
  },
  {
    title: 'Home and other costs',
    fields: ['shelterCosts', 'dependentCareExpenses', 'medicalExpenses'],
  },
  {
    title: 'Health and special groups',
    fields: [
      'pathway',
      'medicaidCategory',
      'isPregnant',
      'hasDisability',
      'medicareEnrolled',
      'ssiRecipient',
      'mandatoryGroup',
      'categoricallyEligible',
    ],
  },
  {title: 'Verified items', fields: ['ssnVerified', 'guardianConsentPresent']},
];

/** Read only by the City of Philadelphia's own programs, so they show only when someone recorded one. */
export const PHILADELPHIA_FIELDS: readonly ProfileField[] = [
  'isPhiladelphiaResident',
  'isOwnerOccupied',
  'isPhiladelphiaBusiness',
  'businessGrossReceiptsAnnual',
];

const COUNTS = new Set(['householdSize', 'applicantAge', 'qualifyingChildren']);

export const inDollars = (amount: number) =>
  amount.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  });

export function jurisdictionName(
  code: string,
  jurisdictions: JurisdictionOption[],
): string {
  return jurisdictions.find(item => item.code === code)?.name ?? code;
}

export function profileValueInWords(
  name: string,
  value: unknown,
  jurisdictions: JurisdictionOption[],
): string {
  if (value === null || value === undefined) return 'Not recorded';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number')
    return COUNTS.has(name) ? String(value) : inDollars(value);
  const text = String(value);
  if (name === 'jurisdictionCode') return jurisdictionName(text, jurisdictions);
  if (name === 'pathway') return PATHWAYS[text as EligibilityPathway] ?? text;
  if (name === 'medicaidCategory')
    return MEDICAID_GROUPS[text as MedicaidCategory] ?? text;
  return text;
}

/** "factCode_likeThis" as "Fact code like this", for a name the API sends with no label. */
export function nameInWords(name: string): string {
  const words = name
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Who made a record. The API stores "staff:olive", "applicant:public" or "system". */
export function personInWords(actor: string | null | undefined): string {
  if (!actor) return 'someone not recorded';
  if (actor.startsWith('staff:')) return actor.slice('staff:'.length);
  if (actor.startsWith('applicant:')) return 'the applicant';
  return actor === 'system' ? 'the portal' : actor;
}

/** The reasons the hours do not apply, keyed "snap unfit", from the API's reference lists. */
export type ExemptionLabels = Record<string, string>;
export function exemptionLabels(data: unknown): ExemptionLabels {
  const record = (data ?? {}) as Record<
    string,
    Array<{id: string; label: string}>
  >;
  return Object.fromEntries([
    ...(record.exemptionBases ?? []).map(({id, label}) => [
      `snap ${id}`,
      label,
    ]),
    ...(record.medicaidExemptionBases ?? []).map(({id, label}) => [
      `medicaid ${id}`,
      label,
    ]),
  ]) as ExemptionLabels;
}
