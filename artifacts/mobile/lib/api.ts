import {Platform} from 'react-native';
import type {
  DesignThemeId,
  DesignThemeOption,
  NoActionConfirmation,
} from '@workspace/design-tokens';

function resolveApiBaseUrl(): string {
  const domain = process.env.EXPO_PUBLIC_DOMAIN;
  if (domain && domain.trim()) {
    const clean = domain
      .trim()
      .replace(/^https?:\/\//, '')
      .replace(/\/+$/, '');
    return `https://${clean}`;
  }
  if (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    window.location?.origin
  ) {
    return window.location.origin;
  }
  return 'http://localhost:8080';
}

export const API_BASE_URL = resolveApiBaseUrl();

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: string[];

  constructor(
    message: string,
    status: number,
    code?: string,
    details?: string[],
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: Record<string, unknown>;
  token?: string | null;
  sessionMode?: 'bearer';
}

async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.sessionMode === 'bearer') {
    headers['X-Session-Mode'] = 'bearer';
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const text = await response.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = {error: text};
    }
  }

  if (!response.ok) {
    const message =
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : `Request failed with status ${response.status}.`;
    throw new ApiError(
      message,
      response.status,
      typeof data.code === 'string' ? data.code : undefined,
      Array.isArray(data.details) ? (data.details as string[]) : undefined,
    );
  }

  return data as T;
}

// --- Shared Design Theme Sync ---

export interface DesignThemeResponse {
  success: boolean;
  themeId: DesignThemeId;
  updatedAt: string | null;
  themes?: DesignThemeOption[];
}

export function fetchDesignTheme(): Promise<DesignThemeResponse> {
  return apiRequest<DesignThemeResponse>('/v1/design-theme');
}

export function updateDesignTheme(
  themeId: DesignThemeId,
): Promise<DesignThemeResponse> {
  return apiRequest<DesignThemeResponse>('/v1/design-theme', {
    method: 'POST',
    body: {themeId},
  });
}

// --- Resident (Person) Flows ---

export interface PersonSignInResponse {
  success: boolean;
  caseId: string;
  notice: string[];
  sessionToken?: string;
}

export interface SourceCheck {
  order: number;
  source: string;
  found: number;
  ids: string[];
  citation: string;
}

export interface ProgramMonthResult {
  month: string;
  program: 'snap' | 'medicaid';
  status: 'met' | 'short' | 'exempt' | 'excluded' | 'unknown';
  hoursRequired?: number;
  hours?: {agency: number; partners: number; total?: number};
  pendingPartnerRecords?: number;
  decidedBy?: string;
  reason?: string;
  citation?: string;
  sourcesChecked: SourceCheck[];
  exemption?: {
    status: string;
    code: string;
    label: string;
    source?: string;
    citation: string;
  };
}

export interface PersonMonthSummary {
  month: string;
  results: ProgramMonthResult[];
}

export interface PersonStatusResponse {
  success: boolean;
  caseId: string;
  activeConsentsCount: number;
  months: PersonMonthSummary[];
  noActionNotice: NoActionConfirmation;
}

export interface PartnerOption {
  id: number;
  name: string;
}

export interface ConsentRecord {
  id: number;
  partnerId: number;
  partner: string;
  status: 'active' | 'inactive';
  startsOn: string;
  endsOn: string;
  grantedAt: string;
  stoppedAt: string | null;
  purpose: string;
}

export interface PersonConsentsResponse {
  success: boolean;
  caseId: string;
  notice: string[];
  partners: PartnerOption[];
  consents: ConsentRecord[];
}

export function personSignIn(
  caseId: string,
  code: string,
): Promise<PersonSignInResponse> {
  return apiRequest<PersonSignInResponse>('/v1/person/sign-in', {
    method: 'POST',
    body: {caseId, code},
    sessionMode: 'bearer',
  });
}

export function fetchPersonSession(
  token: string,
): Promise<{success: boolean; caseId: string; notice: string[]}> {
  return apiRequest('/v1/person/session', {token});
}

export function personSignOut(token: string): Promise<{success: boolean}> {
  return apiRequest('/v1/person/sign-out', {method: 'POST', token});
}

export function fetchPersonStatus(
  token: string,
): Promise<PersonStatusResponse> {
  return apiRequest<PersonStatusResponse>('/v1/person/status', {token});
}

export function fetchPersonConsents(
  token: string,
): Promise<PersonConsentsResponse> {
  return apiRequest<PersonConsentsResponse>('/v1/person/consents', {token});
}

export function grantPersonConsent(
  token: string,
  partnerId: number,
  endsOn: string,
): Promise<{
  success: boolean;
  consentId: number;
  partner: string;
  endsOn: string;
}> {
  return apiRequest('/v1/person/consents', {
    method: 'POST',
    token,
    body: {partnerId, endsOn},
  });
}

export function revokePersonConsent(
  token: string,
  partnerId: number,
): Promise<{success: boolean; stopped: boolean}> {
  return apiRequest('/v1/person/consents/revoke', {
    method: 'POST',
    token,
    body: {partnerId},
  });
}

// --- Staff Triage Flows ---

export interface StaffUser {
  username: string;
  displayName: string;
  role: 'caseworker' | 'admin';
  isOwner: boolean;
  mustChangePassword: boolean;
  programs: ('snap' | 'medicaid')[];
  status: string;
}

export interface StaffSignInResponse {
  success: boolean;
  user: StaffUser;
  sessionToken?: string;
}

export interface StaffQueueItem {
  id: string;
  organization: string;
  kind: 'activity' | 'exemption';
  program: 'snap' | 'medicaid';
  clientCaseId: string;
  status: 'pending' | 'approved' | 'returned';
  citation: string;
  receivedAt: string;
  reviewedAt: string | null;
  reviewNotes: string | null;
  report: Record<string, unknown>;
}

export interface StaffQueueResponse {
  success: boolean;
  items: StaffQueueItem[];
}

export interface IssuedCodeResponse {
  success: boolean;
  caseId: string;
  code: string;
  note: string;
}

export function staffSignIn(
  username: string,
  password: string,
): Promise<StaffSignInResponse> {
  return apiRequest<StaffSignInResponse>('/v1/staff/sign-in', {
    method: 'POST',
    body: {username, password},
    sessionMode: 'bearer',
  });
}

export function fetchStaffSession(
  token: string,
): Promise<{success: boolean; user: StaffUser}> {
  return apiRequest('/v1/staff/session', {token});
}

export function staffSignOut(token: string): Promise<{success: boolean}> {
  return apiRequest('/v1/staff/sign-out', {method: 'POST', token});
}

export function fetchStaffQueue(token: string): Promise<StaffQueueResponse> {
  return apiRequest<StaffQueueResponse>('/v1/staff/queue', {token});
}

export function decideSubmission(
  token: string,
  id: string,
  decision: 'approve' | 'return',
  notes?: string,
): Promise<{success: boolean; id: string; status: 'approved' | 'returned'}> {
  return apiRequest(
    `/v1/staff/submissions/${encodeURIComponent(id)}/decision`,
    {
      method: 'POST',
      token,
      body:
        notes && notes.trim() ? {decision, notes: notes.trim()} : {decision},
    },
  );
}

export function issuePersonAccessCode(
  token: string,
  caseId: string,
): Promise<IssuedCodeResponse> {
  return apiRequest<IssuedCodeResponse>(
    `/v1/staff/people/${encodeURIComponent(caseId)}/access-code`,
    {method: 'POST', token},
  );
}

// --- Public Reference Data ---

export interface ExemptionBasisRef {
  id: string;
  label: string;
  claimable: boolean;
  needsStatement: boolean;
  citation: string;
}

export interface ReferenceDataResponse {
  success: boolean;
  exemptionBases: ExemptionBasisRef[];
  medicaidExemptionBases: ExemptionBasisRef[];
}

export function fetchReferenceData(): Promise<ReferenceDataResponse> {
  return apiRequest<ReferenceDataResponse>('/v1/reference-data');
}

// --- Staff Case Lookup, Agency Records, Consents, Ledger & Password ---

export interface StaffCaseMonthsResponse {
  success: boolean;
  caseId: string;
  months: PersonMonthSummary[];
}

export interface AgencyRecordItem {
  id: number;
  clientCaseId: string;
  program: 'snap' | 'medicaid';
  month: string;
  kind: string;
  hours?: number | null;
  exemptionCode?: string | null;
  source: string;
  recordedBy?: string;
  recordedAt?: string;
  notes?: string | null;
}

export interface StaffAgencyRecordsResponse {
  success: boolean;
  caseId: string;
  records: AgencyRecordItem[];
}

export interface StaffCaseConsentsResponse {
  success: boolean;
  caseId: string;
  consents: ConsentRecord[];
}

export interface LedgerRow {
  id?: number;
  month?: string;
  program?: string;
  expectedDelta?: number;
  actualDelta?: number;
  unexplainedDollars?: number;
  status?: string;
  note?: string;
  [key: string]: unknown;
}

export interface StaffLedgerResponse {
  success: boolean;
  caseId?: string;
  rows?: LedgerRow[];
  dollarsToReview?: number;
  [key: string]: unknown;
}

export function fetchStaffCaseMonths(
  token: string,
  caseId: string,
): Promise<StaffCaseMonthsResponse> {
  return apiRequest<StaffCaseMonthsResponse>(
    `/v1/staff/cases/${encodeURIComponent(caseId)}/months`,
    {token},
  );
}

export function fetchStaffAgencyRecords(
  token: string,
  caseId: string,
): Promise<StaffAgencyRecordsResponse> {
  return apiRequest<StaffAgencyRecordsResponse>(
    `/v1/staff/cases/${encodeURIComponent(caseId)}/agency-records`,
    {token},
  );
}

export function addStaffAgencyRecord(
  token: string,
  caseId: string,
  payload: {
    program: 'snap' | 'medicaid';
    month: string;
    kind: 'hours' | 'exemption';
    hours?: number;
    exemptionCode?: string;
    source: string;
    notes?: string;
  },
): Promise<{success: boolean; record?: AgencyRecordItem}> {
  return apiRequest(
    `/v1/staff/cases/${encodeURIComponent(caseId)}/agency-records`,
    {
      method: 'POST',
      token,
      body: payload,
    },
  );
}

export function fetchStaffCaseConsents(
  token: string,
  caseId: string,
): Promise<StaffCaseConsentsResponse> {
  return apiRequest<StaffCaseConsentsResponse>(
    `/v1/staff/cases/${encodeURIComponent(caseId)}/consents`,
    {token},
  );
}

export function staffRevokeCaseConsent(
  token: string,
  caseId: string,
  partnerId: number,
): Promise<{success: boolean}> {
  return apiRequest(
    `/v1/staff/cases/${encodeURIComponent(caseId)}/consents/revoke`,
    {
      method: 'POST',
      token,
      body: {partnerId},
    },
  );
}

export function fetchStaffLedger(
  token: string,
  caseId: string,
): Promise<StaffLedgerResponse> {
  return apiRequest<StaffLedgerResponse>(
    `/v1/staff/ledger/${encodeURIComponent(caseId)}`,
    {
      token,
    },
  );
}

export function changeStaffPassword(
  token: string,
  currentPassword: string,
  newPassword: string,
): Promise<{success: boolean}> {
  return apiRequest('/v1/staff/password', {
    method: 'POST',
    token,
    body: {currentPassword, newPassword},
  });
}

// --- Admin: Staff Users, Partners & Keys, Audit Log ---

export interface AdminUsersResponse {
  success: boolean;
  users: StaffUser[];
}

export interface PartnerKeyItem {
  id: number;
  fingerprint: string;
  active: boolean;
  createdAt?: string;
  revokedAt?: string | null;
}

export interface PartnerOrgItem {
  id: number;
  name: string;
  dsaActive: boolean;
  keys: PartnerKeyItem[];
}

export interface AdminPartnersResponse {
  success: boolean;
  partners: PartnerOrgItem[];
}

export interface AuditEntryItem {
  seq?: number;
  id?: number;
  createdAt?: string;
  created_at?: string;
  actor: string;
  action: string;
  detail?: Record<string, unknown> | string | null;
  entryHash?: string;
}

export interface AdminAuditResponse {
  success: boolean;
  verified?: boolean;
  entries?: AuditEntryItem[];
  checkpoint?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export function fetchAdminUsers(token: string): Promise<AdminUsersResponse> {
  return apiRequest<AdminUsersResponse>('/v1/staff/users', {token});
}

export function createAdminUser(
  token: string,
  payload: {
    username: string;
    displayName: string;
    role: 'caseworker' | 'admin';
    programs: ('snap' | 'medicaid')[];
  },
): Promise<{success: boolean; temporaryPassword?: string; user?: StaffUser}> {
  return apiRequest('/v1/staff/users', {method: 'POST', token, body: payload});
}

export function updateAdminUserStatus(
  token: string,
  username: string,
  status: 'active' | 'disabled',
): Promise<{success: boolean}> {
  return apiRequest(`/v1/staff/users/${encodeURIComponent(username)}/status`, {
    method: 'POST',
    token,
    body: {status},
  });
}

export function updateAdminUserPrograms(
  token: string,
  username: string,
  programs: ('snap' | 'medicaid')[],
): Promise<{success: boolean}> {
  return apiRequest(
    `/v1/staff/users/${encodeURIComponent(username)}/program-access`,
    {
      method: 'POST',
      token,
      body: {programs},
    },
  );
}

export function fetchAdminPartners(
  token: string,
): Promise<AdminPartnersResponse> {
  return apiRequest<AdminPartnersResponse>('/v1/staff/partners', {token});
}

export function createAdminPartner(
  token: string,
  name: string,
  dsaActive = true,
): Promise<{success: boolean; partner?: PartnerOrgItem}> {
  return apiRequest('/v1/staff/partners', {
    method: 'POST',
    token,
    body: {name, dsaActive},
  });
}

export function revokeAdminPartnerKey(
  token: string,
  partnerId: number,
  keyId: number,
  reason: string,
): Promise<{success: boolean}> {
  return apiRequest(`/v1/staff/partners/${partnerId}/keys/${keyId}/revoke`, {
    method: 'POST',
    token,
    body: {reason},
  });
}

export function fetchAdminAudit(token: string): Promise<AdminAuditResponse> {
  return apiRequest<AdminAuditResponse>('/v1/staff/audit', {token});
}

export function fetchPublicAuditCheckpoint(): Promise<{
  success?: boolean;
  checkpoint?: string;
  [key: string]: unknown;
}> {
  return apiRequest('/v1/audit-log/checkpoint');
}
