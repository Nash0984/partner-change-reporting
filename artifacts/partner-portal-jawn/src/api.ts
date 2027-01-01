import type {DesignThemeId, DesignThemeOption} from '@workspace/design-tokens';
import {sameOriginPath} from './same-origin-path.ts';

export type Program = 'snap' | 'medicaid';
export type ProgramKey = string;
export type ProgramStatusValue =
  'unknown' | 'active' | 'closed' | 'not_enrolled';
export type EditableProgramStatus = Exclude<ProgramStatusValue, 'unknown'>;
export type CaseProgramStatus = {
  program: Program;
  status: ProgramStatusValue;
  closedAt: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
};
export type CaseCorrespondence = {
  id: number;
  caseId: string;
  senderEmail: string;
  receivedAt: string;
  subject: string;
  textBody: string;
  programs: Program[];
  reviewStatus: 'unreviewed' | 'reviewed';
  reviewedAt: string | null;
  reviewedBy: string | null;
  retentionReviewAfter: string | null;
};
export type StaffRole =
  | 'admin'
  | 'platform_operator'
  | 'platform_admin'
  | 'caseworker'
  | 'eligibility_supervisor'
  | 'vita_preparer'
  | 'vita_quality_reviewer'
  | 'vita_site_coordinator';
export type VitaCertificationTier =
  | 'basic'
  | 'advanced'
  | 'military'
  | 'international'
  | 'hsa'
  | 'puerto_rico'
  | 'foreign_student';
export type VitaFilingStatus =
  'single' | 'married_joint' | 'married_separate' | 'head_of_household';
export type VitaReturnData = {
  wages?: number;
  selfEmploymentIncome?: number;
  businessExpenses?: number;
  investmentIncome?: number;
  federalWithholding?: number;
  qualifyingChildren?: number;
  qualifiedEducationExpenses?: number;
  marylandCounty?: string;
  ssnVerified?: boolean;
};
export type VitaCertification = {
  id: string;
  username: string;
  certificationTier: VitaCertificationTier;
  jurisdictionCode: string;
  expiresOn: string;
  verifiedBy: string;
  createdAt: string;
};
export type VitaTaxCalculation = {
  taxYear: number;
  filingStatus: VitaFilingStatus;
  jurisdictionCode?: string;
  effectiveOn?: string;
  rulePackage?: {
    id: string;
    packageKey: string;
    version: string;
    contentDigest: string;
    jurisdictionCode: string;
    effectiveFrom: string;
    effectiveTo: string | null;
  };
  outputs?: Record<string, string | number | boolean | null>;
  citations: string[];
};
export type VitaCreditVerification = {
  packageId?: string;
  packageVersion?: string;
  contentDigest?: string;
  proofDigest?: string;
  credit?: string;
  citation?: string;
  solverVersion: string | null;
  status: string;
  uniqueness: string | null;
  proofVerified: boolean;
  eligibleByZ3: boolean | null;
};

export type VitaTaxReturn = {
  id: string;
  caseId: string;
  jurisdictionCode: string;
  taxYear: number;
  filingStatus: VitaFilingStatus;
  returnData: VitaReturnData;
  calculation: VitaTaxCalculation | null;
  z3CreditVerification: VitaCreditVerification | null;
  rulePackageId?: string | null;
  rulePackageDigest?: string | null;
  status: VitaReturnStatus;
  preparedBy: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  consentRecordedAt: string | null;
  taxpayerSignatureHash: string | null;
  retentionTag: string;
  legalHold: boolean;
  createdAt: string;
  updatedAt: string;
};
export type VitaRetentionCounts = {
  returnCount: number;
  mefPayloadCount: number;
  transmissionCount: number;
  legalHoldCount: number;
};
export type VitaRetentionSource = {
  title: string;
  url: string;
};
export type VitaRetentionPreview = {
  success: true;
  taxYear: number;
  closedAt: string | null;
  counts: VitaRetentionCounts;
  deletedCounts: VitaRetentionCounts | null;
  retentionPolicy: {
    id: string;
    description: string;
    sources: VitaRetentionSource[];
    notes: string[];
  };
};
export type VitaRetentionCloseResult = {
  success: true;
  taxYear: number;
  closedAt: string;
  deletedCounts: VitaRetentionCounts;
};
export type SecondFactorMethod = 'passkey' | 'totp' | 'backup_code';
export type SecondFactorState = {
  required: boolean;
  satisfied: boolean;
  method: SecondFactorMethod | null;
  authenticatorEnrolled: boolean;
  passkeys: number;
};
export type StaffUser = {
  username: string;
  displayName: string;
  email?: string | null;
  role: StaffRole;
  programs: ProgramKey[];
  mustChangePassword: boolean;
  isOwner?: boolean;
  agencyKey?: string | null;
  // Set by the session route. A session with no second factor yet reaches only sign-out and enrollment.
  secondFactor?: SecondFactorState;
};

export type EligibilityProgram = {
  code: string;
  key: string;
  label: string;
  fullName: string;
  agency: string;
  category: string;
  ruleEngine: string;
  jurisdictionScope: string;
  authority: string;
  agencyFactSchemas: AgencyFactSchema[];
};

export type AgencyFactFieldSchema = {
  name: string;
  label: string;
  type: 'number' | 'boolean' | 'string';
  unit?: 'dollars' | 'cents' | 'basis_points';
  options?: string[];
  min?: number;
  max?: number;
};

export type AgencyFactSchema = {
  id: string;
  factCode: string;
  factKind: AgencyFactKind;
  label: string;
  citation: string;
  fields: AgencyFactFieldSchema[];
};

export type JurisdictionOption = {
  code: string;
  name: string;
  unitType: string;
  parentCode: string | null;
};

export type AgencyAdminExclusionOption = {
  code: string;
  label: string;
  citation: string;
  pathway: string;
};

export type InstanceScope = {
  /** A made-up agency for trying the Apply page. Nothing is saved. */
  demonstration?: boolean;
  agencyKey?: string;
  jurisdictionCode: string | null;
  jurisdictionName: string | null;
  agencyName: string | null;
  themeId?: DesignThemeId;
  enabledPrograms: string[] | null;
  locked: boolean;
  lockedByEnv: boolean;
};

export type AgencyDomain = {
  hostname: string;
  verifiedAt: string | null;
  txtName: string;
  verificationToken: string | null;
};

export type AgencyTenant = {
  agencyKey: string;
  displayName: string;
  jurisdictionCode: string;
  enabledPrograms: string[];
  themeId: DesignThemeId;
  status: 'active' | 'paused';
  createdAt: string;
  updatedAt: string;
  domains: AgencyDomain[];
};

export type AgencyScopeOptions = {
  releaseTag: string;
  jurisdictions: JurisdictionOption[];
  programs: Array<{code: string; fullName: string; category: string}>;
  programsByJurisdiction: Record<string, string[]>;
  themes: DesignThemeOption[];
};

/** Bills an applicant can check, and help with energy bills, which can count like a heating bill. */
export type UtilityBill =
  | 'heating'
  | 'cooling'
  | 'electricity'
  | 'gas'
  | 'water'
  | 'sewer'
  | 'trash'
  | 'phone'
  | 'energy_assistance';

export type FarmWork = 'no' | 'pay_ended_or_not_started' | 'other_income';

/** The amounts in the farm work question, from the shared rules. */
export type FarmWorkQuestion = {
  newJobPay: number;
  daysBefore: number;
  daysAfter: number;
};

/** An application's household answers: the case profile and the answers only the 7 day SNAP check uses. */
export type ApplicationProfile = Partial<EligibilityProfile> & {
  /** The part of shelterCosts that pays for utilities. */
  utilityCosts?: number;
  utilityBills?: UtilityBill[] | null;
  farmWork?: FarmWork | null;
};

/** How long a person has to ask for a hearing. An agency's own notice may give another day. */
export type HearingRight = {
  program: Program;
  days: number;
  jurisdictionMaySetFewer: boolean;
  citation: string;
};

export type EligibilityCatalogResponse = {
  success: true;
  rulePackageVersion: string;
  instanceScope?: InstanceScope;
  farmWorkQuestion: FarmWorkQuestion | null;
  hearingRights: HearingRight[];
  programCount: number;
  programs: EligibilityProgram[];
  agencyWideFactSchemas: AgencyFactSchema[];
  jurisdictions: JurisdictionOption[];
  agencyAdminExclusions: AgencyAdminExclusionOption[];
  vitaCertificationTiers: Array<Record<string, unknown>>;
};

export type EligibilityPathway = 'magi' | 'non_magi';
export type MedicaidCategory =
  | 'adult_expansion'
  | 'pregnant'
  | 'child'
  | 'parent_caretaker'
  | 'aged'
  | 'blind'
  | 'disabled'
  | 'ssi_linked'
  | 'mandatory_other';

export type EligibilityProfile = {
  caseId: string;
  jurisdictionCode: string;
  pathway: EligibilityPathway;
  medicaidCategory: MedicaidCategory;
  householdSize: number;
  applicantAge: number;
  monthlyEarnedIncome: number;
  monthlyUnearnedIncome: number;
  countableResources: number;
  dependentCareExpenses: number;
  medicalExpenses: number;
  shelterCosts: number;
  hasMinorChild: boolean;
  isPregnant: boolean;
  hasDisability: boolean;
  medicareEnrolled: boolean;
  ssiRecipient: boolean;
  mandatoryGroup: boolean;
  categoricallyEligible: boolean;
  ssnVerified: boolean;
  investmentIncomeAnnual: number;
  qualifyingChildren: number;
  isPhiladelphiaResident: boolean | null;
  guardianConsentPresent: boolean;
  isOwnerOccupied: boolean | null;
  isPhiladelphiaBusiness: boolean | null;
  businessGrossReceiptsAnnual: number | null;
  updatedAt?: string;
  updatedBy?: string;
  /** The applicant's own answers, which no one at the agency has checked. */
  selfReported?: boolean;
};

export type AgencyFactKind =
  | 'admin_exclusion'
  | 'income_verification'
  | 'resource_verification'
  | 'residency_verification'
  | 'household_verification';

export type FactVerificationStatus =
  | 'verified'
  | 'unverified'
  | 'conflicting'
  | 'stale'
  | 'missing'
  | 'superseded';

export type AgencyEligibilityFact = {
  id: string;
  caseId: string;
  programCode: string | null;
  factKind: AgencyFactKind;
  factCode: string;
  factValue: Record<string, unknown>;
  sourceName: string;
  verificationStatus: FactVerificationStatus;
  reliable: boolean;
  observedOn: string;
  citation: string;
  recordedBy: string;
  recordedAt: string;
  supersededBy?: string | null;
  supersededAt?: string | null;
  supersededReason?: string | null;
};

export type EligibilityProfileVersion = {
  id: string;
  caseId: string;
  status: 'active' | 'pending_review' | 'superseded';
  profileData: Record<string, unknown>;
  recordedBy: string;
  recordedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewReason: string | null;
};

export type CaseMonthlyAgencyRecord = {
  id: string;
  caseId: string;
  month: string;
  program: string | null;
  kind: 'hours' | 'income' | 'exemption';
  hours: number | null;
  monthlyIncome: number | null;
  exemptionCode: string | null;
  source: string;
  addedAt: string;
  addedBy: string;
  supersededBy: string | null;
  supersededAt: string | null;
  supersededReason: string | null;
};

export type CasePartnerReportRecord = {
  id: string;
  caseId: string;
  organization: string;
  kind: 'activity' | 'exemption';
  program: string;
  status: string;
  hours: number;
  report: Record<string, unknown>;
  receivedAt: string;
  reviewedAt: string | null;
  reviewNotes: string | null;
  staffSupersededBy: string | null;
  staffSupersededAt: string | null;
  staffSupersededReason: string | null;
};

export type CaseEligibilitySources = {
  success: true;
  caseId: string;
  profileVersions: EligibilityProfileVersion[];
  agencyFacts: AgencyEligibilityFact[];
  agencyRecords: CaseMonthlyAgencyRecord[];
  partnerReports: CasePartnerReportRecord[];
};

export type SourceCheckEntry = {
  order: number;
  source: string;
  found: number;
  ids?: string[];
  citation?: string;
};

export type MissingInformationItem = {
  item: string;
  reason: string;
  detail: string;
};

export type Z3ProofSummary = {
  solverVersion: string | null;
  status: string;
  uniqueness: string | null;
  proofVerified: boolean;
  model: Record<string, unknown> | null;
  smtlibPreview: string | null;
};

export type EligibilityDetermination = {
  id: string;
  caseId: string;
  programCode: string;
  jurisdictionCode: string;
  pathway: string;
  outcome: string;
  controllingAuthority: string;
  rulePackageVersion: string;
  sourcesChecked: SourceCheckEntry[];
  z3Proof: Z3ProofSummary | null;
  missingInformation: MissingInformationItem[];
  summary: string;
  determinedBy: string;
  determinedAt: string;
};

export type ExpeditedServiceCheck =
  | 'no_rule'
  | 'farm_work'
  | 'utility_bills'
  | 'utility_allowance'
  | 'utility_area';

export type PublicScreenResult = {
  programCode: string;
  programKey: string;
  label: string;
  fullName: string;
  agency: string;
  category: string;
  authority: string;
  pathway: string;
  outcome: string;
  summary: string;
  z3Verified: boolean;
  estimatedMonthlyAllotment?: number;
  /** On the SNAP result when the answers show the household is entitled to expedited service. */
  expeditedService?: {days: number; authority: string};
  /** On the SNAP result when staff have to find something out before they can rule expedited service out. */
  expeditedServiceCheck?: ExpeditedServiceCheck[];
};

export type PublicScreenResponse = {
  success: true;
  rulePackageVersion: string;
  jurisdictionCode: string;
  evaluatedCount: number;
  eligibleCount: number;
  actionNeededCount: number;
  results: PublicScreenResult[];
};

export type SubmittedBenefitApplication = {
  id: string;
  caseId: string;
  applicationKind: 'multi_benefit' | 'single_program';
  selectedPrograms: string[];
  jurisdictionCode: string;
  applicantName?: string;
  preferredContactMethod: 'email' | 'phone' | 'mail' | 'none';
  status: string;
  screeningResults: PublicScreenResult[];
  submittedAt: string;
};

export type ActiveAdminExclusion = {
  code: string;
  label: string;
  citation: string;
  source: string;
};

export type PolicyRuleSource = {
  id: string;
  issuer: string;
  title: string;
  citation: string;
  sourceUrl: string;
  exactExcerpt?: string;
  publishedOn?: string | null;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  excerptDigest: string;
  status: 'pending' | 'verified' | 'rejected';
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  verificationReason?: string | null;
};

export type PolicyRuleValidationExample = {
  name: string;
  status: string;
  uniqueness: string | null;
  proofVerified: boolean;
  expectedMatches: boolean;
  passed: boolean;
  outputs: Record<string, unknown>;
  expectedOutputs: Record<string, unknown>;
  failure?: string;
};

export type PolicyRuleValidation = {
  contentDigest: string;
  resultCount?: number;
  results?: PolicyRuleValidationExample[];
  allPassed: boolean;
  solverVersion: string | null;
  validatedBy: string;
  validatedAt: string;
};

export type PolicyRulePackage = {
  id: string;
  packageKey: string;
  version: string;
  family: string;
  programCode: string;
  jurisdictionCode: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  precedence: number;
  definition?: Record<string, unknown>;
  contentDigest: string;
  status: 'draft' | 'approved' | 'published' | 'withdrawn';
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  publishedBy: string | null;
  publishedAt: string | null;
  withdrawnBy: string | null;
  withdrawnAt: string | null;
  withdrawalReason: string | null;
  sources: PolicyRuleSource[];
  latestValidation: PolicyRuleValidation | null;
};

export type VitaReturnStatus =
  | 'draft'
  | 'calculated'
  | 'quality_reviewed'
  | 'queued_efile'
  | 'transmitted'
  | 'accepted'
  | 'rejected';

export type VitaMefPayload = {
  id: string;
  returnId: string;
  formType: 'federal_1040' | 'state_md_502';
  jurisdictionCode: string;
  taxYear: number;
  submissionId: string;
  schemaVersion: string | null;
  xmlPayload: string;
  xmlSha256: string;
  validationStatus: 'preview' | 'filing_ready' | 'invalid';
  validationSummary: {
    valid: boolean;
    validationLevel: 'preview' | 'production' | 'invalid';
    formType: string;
    schemaVersion: string | null;
    checksRun: number;
    productionEligible: boolean;
    schemaValidation: 'not_run' | 'passed' | 'failed';
    businessRulesValidation: 'not_run' | 'passed' | 'failed';
    errors: string[];
  };
  businessRulesVersion: string | null;
  schemaSha256: string | null;
  businessRulesSha256: string | null;
  validationSourceUrl: string | null;
  validationReleaseStatus:
    'not_available' | 'testing' | 'production' | 'retired';
  productionEffectiveFrom: string | null;
  generatedBy: string;
  generatedAt: string;
  retentionTag: string;
};

export type VitaEfileAuthority = 'irs' | 'state_md';
export type VitaAckStatus = 'accepted' | 'rejected';

export type VitaEfileTransmission = {
  id: string;
  returnId: string;
  payloadId: string | null;
  authority: VitaEfileAuthority;
  batchId: string;
  submissionId: string;
  transmissionStatus: 'transmitted' | 'accepted' | 'rejected';
  transmittedBy: string;
  transmittedAt: string;
  ackStatus: VitaAckStatus | null;
  ackCode: string | null;
  ackMessage: string | null;
  ackReceivedAt: string | null;
  ackRecordedBy: string | null;
  retentionTag: string;
  createdAt: string;
  updatedAt: string;
};

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  caseworker: 'Caseworker',
  eligibility_supervisor: 'Eligibility supervisor',
  vita_preparer: 'VITA preparer',
  vita_quality_reviewer: 'VITA quality reviewer',
  vita_site_coordinator: 'VITA site coordinator',
  admin: 'Administrator',
  platform_operator: 'Platform operator',
  platform_admin: 'Platform administrator',
};

export function formatStaffRole(role: string): string {
  return STAFF_ROLE_LABELS[role as StaffRole] || role;
}

export function staffHasProgramAccess(
  user: StaffUser,
  programKey: string,
): boolean {
  if (user.role === 'admin') return true;
  return user.programs.includes(programKey.toLowerCase());
}
export function staffHasVitaAccess(user: StaffUser): boolean {
  return (
    user.role === 'admin' ||
    [
      'vita_preparer',
      'vita_quality_reviewer',
      'vita_site_coordinator',
    ].includes(user.role) ||
    staffHasProgramAccess(user, 'vita')
  );
}
export type ApiError = Error & {
  status?: number;
  code?: string;
  details?: string[];
};
type JsonRecord = Record<string, unknown>;

export type SharedRuleCatalogRecord = {
  ruleId: string;
  jurisdiction: string;
  program: string;
  kind: string;
  unit: string;
  record: JsonRecord;
  contentSha256: string;
};
export type HealthWindow = '1h' | '24h' | '7d' | '30d';
export type PlatformDeployment = {
  id: string;
  displayName: string;
  programCodes: string[];
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
};
export type RetentionAuthorityType =
  | 'binding_law'
  | 'agency_guidance'
  | 'agency_safeguard_guidance'
  | 'procurement_or_contract'
  | 'voluntary_standard'
  | 'unverified';
export type RetentionPolicy = {
  programCode: string;
  programName: string;
  status: 'verified' | 'conditional' | 'schedule_unverified';
  authorityType: RetentionAuthorityType;
  authority: string | null;
  sourceUrl: string | null;
  recordScope: string | null;
  conditions: string;
  periods: RetentionPeriod[];
  deploymentSchedules: DeploymentRetentionSchedule[];
};
export type RetentionClockType =
  | 'event_date'
  | 'month_of_origin'
  | 'calendar_year_end'
  | 'period_end'
  | 'manual_anchor';
export type DeploymentRetentionSchedule = {
  deploymentId: string;
  programCode: string;
  recordScope: string;
  authorityType: RetentionAuthorityType;
  authorityReference: string;
  sourceUrl: string | null;
  clockType: RetentionClockType;
  retentionMonths: number;
  updatedAt: string;
};
export type RetentionPeriod = {
  deploymentId: string;
  programCode: string;
  periodKey: string;
  periodStartDate: string;
  periodEndDate: string | null;
  status: 'active' | 'final_reported' | 'closed';
  retentionAnchorDate: string | null;
  scopeConfirmed: boolean;
  holdActive: boolean;
  holdReasonCode:
    'audit' | 'litigation' | 'claim' | 'investigation' | 'other' | null;
  updatedAt: string;
};
export type PlatformHealthOverview = {
  success: true;
  window: HealthWindow;
  windowLabel: string;
  generatedAt: string;
  totals: {
    checks: number;
    errors: number;
    errorRatePercent: number;
    activeDeployments: number;
  };
  deployments: PlatformDeployment[];
  byProgram: Array<{
    deploymentId: string;
    programCode: string;
    checks: number;
    errors: number;
    meanDurationMs: number;
    lastSeen: string | null;
  }>;
  series: Array<{
    at: string;
    checks: number;
    errors: number;
    meanDurationMs: number;
  }>;
  alerts: PlatformHealthAlert[];
};
export type PlatformHealthAlert = {
  id: number;
  severity: 'warning' | 'critical';
  status: 'open' | 'acknowledged' | 'resolved';
  deployment_id: string | null;
  program_code: string | null;
  alert_type: 'error_rate' | 'data_stale' | 'database_unavailable';
  summary: string;
  first_seen: string;
  last_seen: string;
  acknowledged_by?: string | null;
  acknowledged_at?: string | null;
  resolved_at?: string | null;
};
export type PasswordPolicy = {
  minimumLength: number;
  floor: number;
  ceiling: number;
  default: number;
};
export type ProductBranding = {
  jawnWordmarkEnabled: boolean;
  productBrandingReady: boolean;
};
export type PlatformHealthSettings = {
  errorRatePercent: number;
  errorWindowMinutes: number;
  staleAfterMinutes: number;
  updatedAt: string;
};

export async function request<T = JsonRecord>(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  // Outside a browser (the node test runner) there is no origin; any fixed origin works because only the path is used.
  const origin =
    typeof window === 'undefined' ? 'http://localhost' : window.location.origin;
  const target = sameOriginPath(path, origin);
  if (target === null) {
    throw new Error('API request path must be a relative same-origin path.');
  }
  const response = await fetch(target, {
    method,
    credentials: 'same-origin',
    signal,
    headers:
      body === undefined
        ? {Accept: 'application/json'}
        : {Accept: 'application/json', 'Content-Type': 'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const contentType = response.headers.get('content-type') || '';
  let payload: unknown = null;
  if (contentType.includes('application/json'))
    payload = await response.json().catch(() => null);
  else payload = await response.text().catch(() => '');
  if (!response.ok) {
    const data =
      payload && typeof payload === 'object' ? (payload as JsonRecord) : {};
    const error = new Error(
      typeof data.error === 'string'
        ? data.error
        : 'The request could not be completed. Try again.',
    ) as ApiError;
    error.status = response.status;
    error.code = typeof data.code === 'string' ? data.code : undefined;
    error.details = Array.isArray(data.details)
      ? data.details.filter(one => typeof one === 'string')
      : undefined;
    const establishesOrEndsSession = [
      '/v1/staff/session',
      '/v1/staff/sign-out',
    ].includes(path);
    if (
      response.status === 401 &&
      path.startsWith('/v1/staff/') &&
      !establishesOrEndsSession
    ) {
      window.dispatchEvent(new CustomEvent('agency-session-expired'));
    }
    throw error;
  }
  return payload as T;
}

export const api = {
  health: () =>
    request<{
      success: boolean;
      database?: string;
      ownerConfigured?: boolean;
    }>('/v1/health'),
  productBranding: (signal?: AbortSignal) =>
    request<{success: true} & ProductBranding>(
      '/v1/design-theme',
      'GET',
      undefined,
      signal,
    ),
  saveJawnWordmarkEnabled: (jawnWordmarkEnabled: boolean) =>
    request<{success: true} & ProductBranding>(
      '/v1/platform-health/product-branding',
      'PUT',
      {jawnWordmarkEnabled},
    ),
  staffSession: async () => {
    const session = await request<{
      success: true;
      user: StaffUser;
      secondFactor?: SecondFactorState;
    }>('/v1/staff/session');
    return {
      ...session,
      user: {...session.user, secondFactor: session.secondFactor},
    };
  },
  ownerSetupStatus: (signal?: AbortSignal) =>
    request<{success: true; ownerExists: boolean; setupCodeRequired: boolean}>(
      '/v1/staff/owner-setup/status',
      'GET',
      undefined,
      signal,
    ),
  signOut: () => request('/v1/staff/sign-out', 'POST'),
  queue: (signal?: AbortSignal) =>
    request<{success: true; items: QueueItem[]}>(
      '/v1/staff/queue',
      'GET',
      undefined,
      signal,
    ),
  decision: (id: string, decision: 'approve' | 'return', notes?: string) =>
    request(
      `/v1/staff/submissions/${encodeURIComponent(id)}/decision`,
      'POST',
      {decision, ...(notes?.trim() ? {notes: notes.trim()} : {})},
    ),
  ledger: (caseId: string, signal?: AbortSignal) =>
    request<JsonRecord>(
      `/v1/staff/ledger/${encodeURIComponent(caseId)}`,
      'GET',
      undefined,
      signal,
    ),
  months: (caseId: string, signal?: AbortSignal) =>
    request<JsonRecord>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/months`,
      'GET',
      undefined,
      signal,
    ),
  agencyRecords: (caseId: string, signal?: AbortSignal) =>
    request<JsonRecord>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/agency-records`,
      'GET',
      undefined,
      signal,
    ),
  addAgencyRecord: (caseId: string, body: JsonRecord) =>
    request(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/agency-records`,
      'POST',
      body,
    ),
  caseProgramStatus: (caseId: string) =>
    request<{success: true; statuses: CaseProgramStatus[]}>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/program-status`,
    ),
  saveCaseProgramStatus: (
    caseId: string,
    body: {
      program: Program;
      status: EditableProgramStatus;
      closedAt?: string | null;
    },
  ) =>
    request(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/program-status`,
      'POST',
      body,
    ),
  caseCorrespondence: (caseId: string) =>
    request<{success: true; messages: CaseCorrespondence[]}>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/correspondence`,
    ),
  assignCorrespondencePrograms: (
    caseId: string,
    id: number,
    programs: Program[],
  ) =>
    request(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/correspondence/${id}/programs`,
      'POST',
      {programs},
    ),
  reviewCorrespondence: (caseId: string, id: number) =>
    request(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/correspondence/${id}/review`,
      'POST',
      {},
    ),
  deleteCorrespondence: (
    caseId: string,
    id: number,
    retentionScheduleReviewed: true,
  ) =>
    request(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/correspondence/${id}`,
      'DELETE',
      {retentionScheduleReviewed},
    ),
  caseRecord: (caseId: string, month: string) =>
    request<JsonRecord>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/months/${encodeURIComponent(month)}/record`,
    ),
  consents: (caseId: string, signal?: AbortSignal) =>
    request<JsonRecord>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/consents`,
      'GET',
      undefined,
      signal,
    ),
  revokeConsent: (caseId: string, partnerId: number) =>
    request(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/consents/revoke`,
      'POST',
      {partnerId},
    ),
  accessCode: (caseId: string) =>
    request<JsonRecord>(
      `/v1/staff/people/${encodeURIComponent(caseId)}/access-code`,
      'POST',
    ),
  audit: (signal?: AbortSignal) =>
    request<JsonRecord>('/v1/staff/audit', 'GET', undefined, signal),
  partners: (signal?: AbortSignal) =>
    request<JsonRecord>('/v1/staff/partners', 'GET', undefined, signal),
  addPartner: (body: JsonRecord) => request('/v1/staff/partners', 'POST', body),
  addKey: (partnerId: number, publicKeyPem: string) =>
    request(`/v1/staff/partners/${partnerId}/keys`, 'POST', {publicKeyPem}),
  revokeKey: (partnerId: number, keyId: number, reason: string) =>
    request(`/v1/staff/partners/${partnerId}/keys/${keyId}/revoke`, 'POST', {
      reason,
    }),
  partnerStatus: (
    partnerId: number,
    action: 'approve' | 'suspend',
    reason: string,
  ) => request(`/v1/staff/partners/${partnerId}/${action}`, 'POST', {reason}),
  partnerType: (partnerId: number, partnerType: string) =>
    request(`/v1/staff/partners/${partnerId}/type`, 'POST', {partnerType}),
  users: (signal?: AbortSignal) =>
    request<JsonRecord>('/v1/staff/users', 'GET', undefined, signal),
  addUser: (body: JsonRecord) =>
    request<JsonRecord>('/v1/staff/users', 'POST', body),
  resetSecondFactor: (username: string) =>
    request(
      `/v1/staff/users/${encodeURIComponent(username)}/second-factor-reset`,
      'POST',
      {},
    ),
  userStatus: (username: string, active: boolean) =>
    request<JsonRecord>(
      `/v1/staff/users/${encodeURIComponent(username)}/status`,
      'POST',
      {active},
    ),
  userPrograms: (username: string, programs: ProgramKey[]) =>
    request(
      `/v1/staff/users/${encodeURIComponent(username)}/program-access`,
      'POST',
      {programs},
    ),
  platformHealthOverview: (
    window: HealthWindow = '24h',
    signal?: AbortSignal,
  ) =>
    request<PlatformHealthOverview>(
      `/v1/platform-health/overview?window=${encodeURIComponent(window)}`,
      'GET',
      undefined,
      signal,
    ),
  platformHealthRetention: (signal?: AbortSignal) =>
    request<{
      success: true;
      coverage: {
        total: number;
        verified: number;
        conditional: number;
        scheduleUnverified: number;
      };
      programs: RetentionPolicy[];
    }>('/v1/platform-health/retention', 'GET', undefined, signal),
  platformHealthDeployments: (signal?: AbortSignal) =>
    request<{success: true; deployments: PlatformDeployment[]}>(
      '/v1/platform-health/deployments',
      'GET',
      undefined,
      signal,
    ),
  addPlatformHealthDeployment: (body: {
    id: string;
    displayName: string;
    programCodes: string[];
    ingestToken: string;
  }) =>
    request<{success: true; deployment: PlatformDeployment}>(
      '/v1/platform-health/deployments',
      'POST',
      body,
    ),
  setPlatformHealthDeploymentActive: (id: string, active: boolean) =>
    request<{success: true; deployment: PlatformDeployment}>(
      `/v1/platform-health/deployments/${encodeURIComponent(id)}/active`,
      'PUT',
      {active},
    ),
  savePlatformRetentionPeriod: (
    deploymentId: string,
    programCode: string,
    periodKey: string,
    body: {
      periodStartDate: string;
      periodEndDate: string | null;
      status: RetentionPeriod['status'];
      retentionAnchorDate: string | null;
      scopeConfirmed: boolean;
      holdActive: boolean;
      holdReasonCode: RetentionPeriod['holdReasonCode'];
    },
  ) =>
    request<{success: true; period: RetentionPeriod}>(
      `/v1/platform-health/periods/${encodeURIComponent(deploymentId)}/${encodeURIComponent(programCode)}/${encodeURIComponent(periodKey)}`,
      'PUT',
      body,
    ),
  savePlatformRetentionSchedule: (
    deploymentId: string,
    programCode: string,
    body: {
      recordScope: string;
      authorityType: Exclude<RetentionAuthorityType, 'unverified'>;
      authorityReference: string;
      sourceUrl: string | null;
      clockType: RetentionClockType;
      retentionMonths: number;
      applyToExisting: boolean;
    },
  ) =>
    request<{
      success: true;
      schedule: DeploymentRetentionSchedule;
      updatedExistingChecks: number;
      requiresExistingDataConfirmation?: boolean;
      existingCheckCount?: number;
    }>(
      `/v1/platform-health/deployments/${encodeURIComponent(deploymentId)}/programs/${encodeURIComponent(programCode)}/retention`,
      'PUT',
      body,
    ),
  platformHealthAlerts: (signal?: AbortSignal) =>
    request<{success: true; alerts: PlatformHealthAlert[]}>(
      '/v1/platform-health/alerts',
      'GET',
      undefined,
      signal,
    ),
  acknowledgePlatformHealthAlert: (id: number) =>
    request(`/v1/platform-health/alerts/${id}/acknowledge`, 'POST', {}),
  platformHealthSettings: (signal?: AbortSignal) =>
    request<{success: true; settings: PlatformHealthSettings}>(
      '/v1/platform-health/settings',
      'GET',
      undefined,
      signal,
    ),
  savePlatformHealthSettings: (
    body: Omit<PlatformHealthSettings, 'updatedAt'>,
  ) =>
    request<{success: true; settings: PlatformHealthSettings}>(
      '/v1/platform-health/settings',
      'PUT',
      body,
    ),
  passwordPolicy: (signal?: AbortSignal) =>
    request<{success: true; passwordPolicy: PasswordPolicy}>(
      '/v1/platform-health/password-policy',
      'GET',
      undefined,
      signal,
    ),
  savePasswordPolicy: (minimumLength: number) =>
    request<{success: true; passwordPolicy: PasswordPolicy}>(
      '/v1/platform-health/password-policy',
      'PUT',
      {minimumLength},
    ),
  platformHealthAudit: (signal?: AbortSignal) =>
    request<{success: true; entries: JsonRecord[]}>(
      '/v1/platform-health/audit',
      'GET',
      undefined,
      signal,
    ),
  platformAgencyOptions: (signal?: AbortSignal) =>
    request<{success: true} & AgencyScopeOptions>(
      '/v1/platform-health/agencies/options',
      'GET',
      undefined,
      signal,
    ),
  platformAgencies: (signal?: AbortSignal) =>
    request<{success: true; agencies: AgencyTenant[]}>(
      '/v1/platform-health/agencies',
      'GET',
      undefined,
      signal,
    ),
  createPlatformAgency: (body: {
    agencyKey: string;
    displayName: string;
    jurisdictionCode: string;
    enabledPrograms: string[];
    themeId: DesignThemeId;
    initialAdmin: {username: string; displayName: string; email: string};
  }) =>
    request<{
      success: true;
      agency: AgencyTenant;
      initialAdmin: {
        username: string;
        displayName: string;
        email: string;
        inviteSent: boolean;
      };
    }>('/v1/platform-health/agencies', 'POST', body),
  updatePlatformAgency: (
    agencyKey: string,
    body: {
      displayName: string;
      jurisdictionCode: string;
      enabledPrograms: string[];
      themeId: DesignThemeId;
    },
  ) =>
    request<{success: true; agency: AgencyTenant}>(
      `/v1/platform-health/agencies/${encodeURIComponent(agencyKey)}`,
      'PUT',
      body,
    ),
  setPlatformAgencyActive: (agencyKey: string, active: boolean) =>
    request<{success: true; agency: AgencyTenant}>(
      `/v1/platform-health/agencies/${encodeURIComponent(agencyKey)}/active`,
      'PUT',
      {active},
    ),
  addPlatformAgencyDomain: (agencyKey: string, hostname: string) =>
    request<{success: true; domain: AgencyDomain}>(
      `/v1/platform-health/agencies/${encodeURIComponent(agencyKey)}/domains`,
      'POST',
      {hostname},
    ),
  verifyPlatformAgencyDomain: (agencyKey: string, hostname: string) =>
    request<{success: true; hostname: string; verifiedAt: string | null}>(
      `/v1/platform-health/agencies/${encodeURIComponent(agencyKey)}/domains/${encodeURIComponent(hostname)}/verify`,
      'POST',
    ),
  sharedRuleCatalog: (jurisdiction: string) =>
    request<{
      success: true;
      releaseTag: string;
      records: SharedRuleCatalogRecord[];
    }>(
      `/v1/staff/shared-rules/catalog?jurisdiction=${encodeURIComponent(jurisdiction)}`,
    ),
  reference: (signal?: AbortSignal) =>
    request<JsonRecord>('/v1/reference-data', 'GET', undefined, signal),
  eligibilityPrograms: (signal?: AbortSignal) =>
    request<EligibilityCatalogResponse>(
      '/v1/eligibility/programs',
      'GET',
      undefined,
      signal,
    ),
  vitaCertifications: (signal?: AbortSignal) =>
    request<{success: true; certifications: VitaCertification[]}>(
      '/v1/staff/vita/certifications',
      'GET',
      undefined,
      signal,
    ),
  addVitaCertification: (body: {
    username: string;
    certificationTier: VitaCertificationTier;
    jurisdictionCode: string;
    expiresOn: string;
  }) =>
    request<{success: true; certification: VitaCertification}>(
      '/v1/staff/vita/certifications',
      'POST',
      body,
    ),
  vitaReturns: (signal?: AbortSignal) =>
    request<{success: true; returns: VitaTaxReturn[]}>(
      '/v1/staff/vita/returns',
      'GET',
      undefined,
      signal,
    ),
  vitaFilingSeasonRetention: (taxYear: number, signal?: AbortSignal) =>
    request<VitaRetentionPreview>(
      `/v1/staff/vita/retention/seasons/${taxYear}`,
      'GET',
      undefined,
      signal,
    ),
  closeVitaFilingSeason: (
    taxYear: number,
    expectedCounts: VitaRetentionCounts,
  ) =>
    request<VitaRetentionCloseResult>(
      `/v1/staff/vita/retention/seasons/${taxYear}/close`,
      'POST',
      {confirmDeletion: true, expectedCounts},
    ),
  createVitaReturn: (body: {
    caseId: string;
    jurisdictionCode: string;
    taxYear: number;
    filingStatus: VitaFilingStatus;
    returnData: VitaReturnData;
  }) =>
    request<{success: true; taxReturn: VitaTaxReturn}>(
      '/v1/staff/vita/returns',
      'POST',
      body,
    ),
  calculateVitaReturn: (id: string) =>
    request<{success: true; taxReturn: VitaTaxReturn}>(
      `/v1/staff/vita/returns/${encodeURIComponent(id)}/calculate`,
      'POST',
      {},
    ),
  qualityReviewVitaReturn: (id: string, notes: string) =>
    request<{success: true; taxReturn: VitaTaxReturn}>(
      `/v1/staff/vita/returns/${encodeURIComponent(id)}/quality-review`,
      'POST',
      {notes},
    ),
  queueVitaReturnForEfile: (id: string, signerName: string) =>
    request<{success: true; taxReturn: VitaTaxReturn}>(
      `/v1/staff/vita/returns/${encodeURIComponent(id)}/queue-efile`,
      'POST',
      {consentAccepted: true, signerName},
    ),
  instanceScope: (signal?: AbortSignal) =>
    request<{
      success: true;
      instanceScope: InstanceScope;
      allJurisdictions: JurisdictionOption[];
    }>('/v1/staff/instance-scope', 'GET', undefined, signal),
  saveInstanceScope: (body: {
    jurisdictionCode: string | null;
    agencyName: string | null;
    enabledPrograms?: string[] | null;
  }) =>
    request<{success: true; instanceScope: InstanceScope}>(
      '/v1/staff/instance-scope',
      'PUT',
      body,
    ),
  publicEligibilityScreen: (body: {
    profile: ApplicationProfile;
    programCodes?: string[];
  }) =>
    request<PublicScreenResponse>(
      '/v1/public/eligibility-screen',
      'POST',
      body,
    ),
  submitPublicApplication: (body: {
    applicationKind: 'multi_benefit' | 'single_program';
    selectedPrograms: string[];
    profile: ApplicationProfile;
    applicantName: string;
    preferredContactMethod: 'email' | 'phone' | 'mail' | 'none';
    contactValue?: string;
    attestationAccepted: boolean;
    attestationSignedBy: string;
  }) =>
    request<{success: true; application: SubmittedBenefitApplication}>(
      '/v1/public/applications',
      'POST',
      body,
    ),
  staffApplications: (signal?: AbortSignal) =>
    request<{success: true; applications: SubmittedBenefitApplication[]}>(
      '/v1/staff/applications',
      'GET',
      undefined,
      signal,
    ),
  eligibilityProfile: (caseId: string, signal?: AbortSignal) =>
    request<{
      success: true;
      caseId: string;
      profile: EligibilityProfile | null;
      versions?: EligibilityProfileVersion[];
    }>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/eligibility-profile`,
      'GET',
      undefined,
      signal,
    ),
  saveEligibilityProfile: (caseId: string, body: Partial<EligibilityProfile>) =>
    request<{
      success: true;
      profile: EligibilityProfile;
      pendingVersion?: EligibilityProfileVersion;
      profileConflict?: boolean;
    }>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/eligibility-profile`,
      'PUT',
      body,
    ),
  agencyFacts: (caseId: string, signal?: AbortSignal) =>
    request<{success: true; caseId: string; facts: AgencyEligibilityFact[]}>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/agency-facts`,
      'GET',
      undefined,
      signal,
    ),
  eligibilitySources: (caseId: string, signal?: AbortSignal) =>
    request<CaseEligibilitySources>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/eligibility-sources`,
      'GET',
      undefined,
      signal,
    ),
  addAgencyFact: (caseId: string, body: JsonRecord) =>
    request<{success: true; fact: AgencyEligibilityFact}>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/agency-facts`,
      'POST',
      body,
    ),
  supersedeAgencyFact: (caseId: string, factId: string, reason: string) =>
    request<{success: true; fact: AgencyEligibilityFact}>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/agency-facts/${encodeURIComponent(factId)}/supersede`,
      'POST',
      {reason},
    ),
  supersedeProfileVersion: (
    caseId: string,
    versionId: string,
    reason: string,
  ) =>
    request<{
      success: true;
      version: EligibilityProfileVersion;
      promotedVersion?: EligibilityProfileVersion;
      profile?: EligibilityProfile;
    }>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/eligibility-profile/versions/${encodeURIComponent(versionId)}/supersede`,
      'POST',
      {reason},
    ),
  supersedeAgencyMonthlyRecord: (
    caseId: string,
    recordId: string,
    reason: string,
  ) =>
    request<{success: true; record: CaseMonthlyAgencyRecord}>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/agency-records/${encodeURIComponent(recordId)}/supersede`,
      'POST',
      {reason},
    ),
  supersedePartnerReport: (caseId: string, reportId: string, reason: string) =>
    request<{success: true; report: CasePartnerReportRecord}>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/partner-reports/${encodeURIComponent(reportId)}/supersede`,
      'POST',
      {reason},
    ),
  runExParteRenewal: (
    caseId: string,
    body: {
      programCode: string;
      pathway?: EligibilityPathway;
      jurisdictionCode?: string;
      effectiveOn?: string;
    },
  ) =>
    request<{
      success: true;
      determination: EligibilityDetermination;
      adminExclusions: ActiveAdminExclusion[];
    }>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/ex-parte-renewal`,
      'POST',
      body,
    ),
  determinations: (caseId: string, signal?: AbortSignal) =>
    request<{
      success: true;
      caseId: string;
      determinations: EligibilityDetermination[];
    }>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/determinations`,
      'GET',
      undefined,
      signal,
    ),
  policyRulePackages: (signal?: AbortSignal) =>
    request<{
      success: true;
      packages: PolicyRulePackage[];
      decisionsPausedWithoutPublishedRules: boolean;
    }>('/v1/staff/vita/rule-packages', 'GET', undefined, signal),
  policyRulePackage: (id: string) =>
    request<{success: true; package: PolicyRulePackage}>(
      `/v1/staff/vita/rule-packages/${encodeURIComponent(id)}`,
    ),
  createPolicyRulePackage: (definition: Record<string, unknown>) =>
    request<{success: true; package: PolicyRulePackage}>(
      '/v1/staff/vita/rule-packages',
      'POST',
      {definition},
    ),
  updatePolicyRulePackage: (id: string, definition: Record<string, unknown>) =>
    request<{success: true; package: PolicyRulePackage}>(
      `/v1/staff/vita/rule-packages/${encodeURIComponent(id)}`,
      'PUT',
      {definition},
    ),
  addPolicyRuleSource: (
    id: string,
    body: {
      sourceUrl: string;
      issuer: string;
      title: string;
      citation: string;
      exactExcerpt: string;
      publishedOn?: string | null;
      effectiveFrom?: string | null;
      effectiveTo?: string | null;
    },
  ) =>
    request<{success: true; source: PolicyRuleSource}>(
      `/v1/staff/vita/rule-packages/${encodeURIComponent(id)}/sources`,
      'POST',
      body,
    ),
  reviewPolicyRuleSource: (
    id: string,
    sourceId: string,
    body: {status: 'verified' | 'rejected'; reason: string},
  ) =>
    request<{success: true; source: PolicyRuleSource}>(
      `/v1/staff/vita/rule-packages/${encodeURIComponent(id)}/sources/${encodeURIComponent(sourceId)}/review`,
      'POST',
      body,
    ),
  validatePolicyRulePackage: (id: string) =>
    request<{success: true; validation: PolicyRuleValidation}>(
      `/v1/staff/vita/rule-packages/${encodeURIComponent(id)}/validate`,
      'POST',
    ),
  approvePolicyRulePackage: (id: string) =>
    request<{success: true; package: PolicyRulePackage}>(
      `/v1/staff/vita/rule-packages/${encodeURIComponent(id)}/approve`,
      'POST',
    ),
  publishPolicyRulePackage: (id: string) =>
    request<{success: true; package: PolicyRulePackage}>(
      `/v1/staff/vita/rule-packages/${encodeURIComponent(id)}/publish`,
      'POST',
    ),
  vitaMefPayloads: (returnId: string, signal?: AbortSignal) =>
    request<{success: true; payloads: VitaMefPayload[]}>(
      `/v1/staff/vita/returns/${encodeURIComponent(returnId)}/mef-xml`,
      'GET',
      undefined,
      signal,
    ),
  generateVitaMefXml: (
    returnId: string,
    body: {efin?: string; softwareId?: string; filerName?: string},
  ) =>
    request<{
      success: true;
      taxReturn: VitaTaxReturn;
      payloads: VitaMefPayload[];
    }>(
      `/v1/staff/vita/returns/${encodeURIComponent(returnId)}/mef-xml`,
      'POST',
      body,
    ),
  vitaTransmissions: (returnId: string, signal?: AbortSignal) =>
    request<{success: true; transmissions: VitaEfileTransmission[]}>(
      `/v1/staff/vita/returns/${encodeURIComponent(returnId)}/transmissions`,
      'GET',
      undefined,
      signal,
    ),
  recordVitaTransmission: (
    returnId: string,
    body: {
      authority: VitaEfileAuthority;
      batchId: string;
      submissionId?: string;
    },
  ) =>
    request<{
      success: true;
      taxReturn: VitaTaxReturn;
      transmission: VitaEfileTransmission;
    }>(
      `/v1/staff/vita/returns/${encodeURIComponent(returnId)}/transmissions`,
      'POST',
      body,
    ),
  recordVitaAcknowledgement: (
    returnId: string,
    body: {
      transmissionId?: string;
      authority?: VitaEfileAuthority;
      ackStatus: VitaAckStatus;
      ackCode?: string;
      ackMessage?: string;
    },
  ) =>
    request<{
      success: true;
      taxReturn: VitaTaxReturn;
      transmission: VitaEfileTransmission;
    }>(
      `/v1/staff/vita/returns/${encodeURIComponent(returnId)}/acknowledgements`,
      'POST',
      body,
    ),
  withdrawPolicyRulePackage: (id: string, reason: string) =>
    request<{success: true; package: PolicyRulePackage}>(
      `/v1/staff/vita/rule-packages/${encodeURIComponent(id)}/withdraw`,
      'POST',
      {reason},
    ),
  openapi: (signal?: AbortSignal) =>
    request<JsonRecord>('/openapi.json', 'GET', undefined, signal),
  personSession: () =>
    request<{caseId: string; secondsLeft: number}>('/v1/person/session'),
  personSignIn: (caseId: string, code: string) =>
    request<JsonRecord>('/v1/person/sign-in', 'POST', {caseId, code}),
  personConsents: () => request<PersonConsents>('/v1/person/consents'),
  exampleCase: () => request<ExampleCase>('/v1/public/example-case'),
  examplePartner: () => request<ExamplePartner>('/v1/public/example-partner'),
  partnerSession: () =>
    request<{user: {displayName: string; organization: string}}>(
      '/v1/partner/mobile/session',
    ),
  partnerSignOut: () =>
    request<JsonRecord>('/v1/partner/mobile/sign-out', 'POST'),
  partnerReportChoices: () =>
    request<{programs: PartnerReportChoices}>('/v1/partner/report-choices'),
  partnerReports: () =>
    request<{reports: PartnerReport[]}>('/v1/partner/reports'),
  sendPartnerReport: (kind: PartnerReport['kind'], record: JsonRecord) =>
    request<{id: string}>('/v1/partner/reports', 'POST', {kind, record}),
  answerDeadlines: (caseId: string, signal?: AbortSignal) =>
    request<{deadlines: RecordedNotice[]}>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/answer-deadlines`,
      'GET',
      undefined,
      signal,
    ),
  recordAnswerDeadline: (
    caseId: string,
    notice: {
      program: Program;
      months: string[];
      noticeDate: string;
      dateOnNotice?: string;
      hearingBy?: string;
    },
  ) =>
    request<{deadline: RecordedNotice}>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/answer-deadlines`,
      'POST',
      notice,
    ),
  correctReceiptDay: (
    caseId: string,
    id: string,
    change: {receivedOn: string; reason: string},
  ) =>
    request<{deadline: RecordedNotice}>(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/answer-deadlines/${encodeURIComponent(id)}/receipt`,
      'POST',
      change,
    ),
  withdrawAnswerDeadline: (caseId: string, id: string, reason: string) =>
    request(
      `/v1/staff/cases/${encodeURIComponent(caseId)}/answer-deadlines/${encodeURIComponent(id)}/withdraw`,
      'POST',
      {reason},
    ),
  personVerificationStatus: () =>
    request<PersonVerificationStatusResponse>('/v1/person/verification-status'),
  personCreateVitaReferral: (contactNote?: string) =>
    request<{success: true; referral: CaseReferral}>(
      '/v1/person/referrals',
      'POST',
      contactNote ? {contactNote} : {},
    ),
  personCancelReferral: (referralId: number) =>
    request<{success: true; referral: CaseReferral}>(
      `/v1/person/referrals/${encodeURIComponent(String(referralId))}/cancel`,
      'POST',
      {},
    ),
  vitaReferrals: (signal?: AbortSignal) =>
    request<{success: true; referrals: CaseReferral[]}>(
      '/v1/staff/vita/referrals',
      'GET',
      undefined,
      signal,
    ),
  createVitaToBenefitsReferral: (payload: {
    caseId: string;
    targetPrograms: string[];
    sourceVitaReturnId?: number | null;
    includeTaxSummary?: boolean;
    taxConsentRecorded?: boolean;
    taxConsentSignedBy?: string;
    contactNote?: string;
  }) =>
    request<{success: true; referral: CaseReferral}>(
      '/v1/staff/vita/referrals',
      'POST',
      payload,
    ),
  updateVitaReferralStatus: (
    referralId: number,
    status: CaseReferralStatus,
    statusNote?: string,
  ) =>
    request<{success: true; referral: CaseReferral}>(
      `/v1/staff/vita/referrals/${encodeURIComponent(String(referralId))}/status`,
      'POST',
      statusNote ? {status, statusNote} : {status},
    ),
  giveConsent: (partnerId: number, endsOn: string) =>
    request<JsonRecord>('/v1/person/consents', 'POST', {partnerId, endsOn}),
  personRevoke: (partnerId: number) =>
    request('/v1/person/consents/revoke', 'POST', {partnerId}),
  personSignOut: () => request('/v1/person/sign-out', 'POST'),
};

export type PersonVerificationResult = {
  program: Program;
  status: string;
  hoursCounted: number | null;
  hoursNeeded: number | null;
  note: string | null;
  actionNeeded: boolean;
  headline: string;
  explanation: string;
  sourcesChecked: Array<{order: number; source: string; found: number}>;
};

export type PersonVerificationMonth = {
  month: string;
  results: PersonVerificationResult[];
};

export type CaseReferralDirection = 'benefits_to_vita' | 'vita_to_benefits';
export type CaseReferralStatus =
  'requested' | 'contacted' | 'completed' | 'declined' | 'cancelled';

export type CaseReferral = {
  id: number;
  caseId: string;
  direction: CaseReferralDirection;
  status: CaseReferralStatus;
  targetPrograms: string[];
  sourceVitaReturnId: number | null;
  taxDataShared: boolean;
  taxConsentRecordedAt: string | null;
  taxConsentSignedBy: string | null;
  taxConsentAuthority: string | null;
  contactNote: string | null;
  statusNote: string | null;
  createdBy: string;
  createdAt: string;
  updatedBy: string | null;
  updatedAt: string;
};

export type PersonReceivedItem = {
  id: string;
  category:
    'agency_record' | 'partner_report' | 'application' | 'correspondence';
  title: string;
  programs: string[];
  receivedAt: string;
  status: string;
  source: string;
};

export type PersonMissingItem = {
  id: string;
  programs: string[];
  title: string;
  detail: string;
  nextStep: string;
};

/** Something the person still has to answer. With no recorded notice, every date is null. */
export type AnswerDeadline = {
  program: Program;
  months: string[];
  noticeDate: string | null;
  countedAsReceivedOn: string | null;
  lastDay: string | null;
  daysLeft: number | null;
  hearingBy: string | null;
};

export type PersonRules = {
  hoursNeeded: Record<Program, number>;
  medicaidMonthlyPay: number;
  hearingRights: HearingRight[];
};

export type PersonConsent = {
  id: number;
  partnerId: number;
  partner: string;
  status: string;
  startsOn: string;
  endsOn: string;
  stoppedAt?: string | null;
};

export type PersonConsents = {
  caseId: string;
  notice: string[];
  partners: Array<{id: number; name: string}>;
  consents: PersonConsent[];
};

export type ExampleCase = {
  today: string;
  consents: PersonConsents;
  status: PersonVerificationStatusResponse;
};

/** A notice staff recorded on a case, with the last day the person has to answer it. */
export type RecordedNotice = {
  id: string;
  program: Program;
  months: string[];
  noticeDate: string;
  dateOnNotice: string | null;
  receivedOn: string | null;
  receivedOnReason: string | null;
  lastDay: string;
  daysLeft: number;
  hearingBy: string | null;
  recordedAt: string;
  recordedBy: string;
  withdrawnAt: string | null;
  withdrawnBy: string | null;
  withdrawnReason: string | null;
};

export type PersonVerificationOverview = {
  answerDeadlines: AnswerDeadline[];
  rules: PersonRules;
  receivedItems: PersonReceivedItem[];
  missingItems: PersonMissingItem[];
  access: {
    activePartners: Array<{partnerId: number; partner: string; endsOn: string}>;
    agencyAccess: string;
    taxPrivacyProtection: string;
  };
  nextSteps: string[];
  referrals: CaseReferral[];
};

export type PersonVerificationStatusResponse = {
  success: true;
  caseId: string;
  scope: string;
  note: string;
  months: PersonVerificationMonth[];
  overview?: PersonVerificationOverview;
};

/** What one organization may report, by program. */
export type PartnerReportChoices = Record<
  Program,
  {
    activities: {code: string; label: string}[];
    reasons: {id: string; label: string; needsStatement: boolean}[];
  }
>;
/** One report that a community partner sent, as the partner sees it. */
export type PartnerReport = {
  id: string;
  kind: 'activity' | 'exemption';
  program: Program;
  clientCaseId: string;
  hours: number | null;
  from: string | null;
  status: string;
  /** Who typed it, or null when the partner's own computer system sent it. */
  typedBy: string | null;
  receivedAt: string;
  reviewedAt: string | null;
};
export type ExamplePartner = {
  today: string;
  person: string;
  organization: string;
  programs: PartnerReportChoices;
  reports: PartnerReport[];
};
export type QueueItem = {
  id: string;
  organization: string;
  /** The partner account that typed the report. Null when a computer system signed and sent it. */
  typedBy?: string | null;
  kind: string;
  program: Program;
  clientCaseId: string;
  status: string;
  citation?: string;
  receivedAt?: string;
  reviewedAt?: string | null;
  reviewNotes?: string | null;
  report?: Record<string, unknown>;
  responseDue: string | null;
  /** What the month looks like now, and what approving this report would do to it. */
  monthlyVerification?: {
    month: string;
    status: string;
    statusIfApproved: string;
    approvalEffect: string;
  };
};
