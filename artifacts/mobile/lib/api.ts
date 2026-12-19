import {Platform} from 'react-native';
import {
  DEFAULT_MINIMUM_PASSWORD_LENGTH,
  normalizeMinimumLength,
} from './passwordPolicy';
import type {
  DesignThemeId,
  DesignThemeOption,
  NoActionConfirmation,
} from '@workspace/design-tokens';

// Removes every trailing "/". A /\/+$/ pattern takes quadratic time on a long run of slashes.
function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) end -= 1;
  return value.slice(0, end);
}

function resolveApiBaseUrl(): string {
  const domain = process.env.EXPO_PUBLIC_DOMAIN;
  if (domain && domain.trim()) {
    const clean = domain.trim().replace(/^https?:\/\//, '');
    return `https://${stripTrailingSlashes(clean)}`;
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
  token?: string | null,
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

export interface PartnerMobileUser {
  username: string;
  displayName: string;
  email?: string | null;
  partnerId: number;
  organization: string;
  status: string;
}

export interface PartnerMobileSignInResponse {
  success: boolean;
  user: PartnerMobileUser;
  sessionToken?: string;
}

export interface PartnerSubmissionStatus {
  id: string;
  reportId: string | null;
  kind: 'activity' | 'exemption';
  status: 'pending' | 'approved' | 'returned' | 'superseded';
  receivedAt: string;
  reviewedAt: string | null;
}

export interface PartnerSubmissionStatusResponse {
  success: boolean;
  clientCaseId: string;
  organization: string;
  reports: PartnerSubmissionStatus[];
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

export const SECOND_FACTOR_MOBILE_MESSAGE =
  'Staff sign-in now needs a second step (a code from an authenticator app or a passkey). Set it up on the web portal first. The mobile app cannot ask for the code yet.';

export async function staffSignIn(
  email: string,
  password: string,
): Promise<StaffSignInResponse> {
  const response = await fetch(`${API_BASE_URL}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Origin: API_BASE_URL,
    },
    body: JSON.stringify({
      email: email.trim().toLowerCase(),
      password,
    }),
  });
  const text = await response.text();
  type AuthSignInPayload = {
    message?: string;
    error?: string;
    token?: string;
    twoFactorRedirect?: boolean;
  };
  let parsed: AuthSignInPayload | null = null;
  try {
    parsed = text ? (JSON.parse(text) as AuthSignInPayload) : null;
  } catch {
    parsed = null;
  }
  if (!response.ok) {
    throw new Error(
      parsed?.message ||
        parsed?.error ||
        'Sign-in was not successful. Check your email and password.',
    );
  }
  // An account with an authenticator app answers the password with a code challenge, not a session.
  if (parsed?.twoFactorRedirect) {
    throw new Error(SECOND_FACTOR_MOBILE_MESSAGE);
  }
  const sessionToken =
    response.headers.get('set-auth-token') || parsed?.token || '';
  if (!sessionToken) {
    throw new Error('The server did not return a mobile staff session token.');
  }
  const session = await fetchStaffSession(sessionToken);
  // A password alone does not open staff routes. Better to say so here than to fail on the first screen.
  if (session.secondFactor && !session.secondFactor.satisfied) {
    await staffSignOut(sessionToken).catch(() => undefined);
    throw new Error(SECOND_FACTOR_MOBILE_MESSAGE);
  }
  return {
    success: true,
    user: session.user,
    sessionToken,
  };
}

export async function partnerMobileSignIn(
  email: string,
  password: string,
): Promise<PartnerMobileSignInResponse> {
  const response = await fetch(`${API_BASE_URL}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Origin: API_BASE_URL,
    },
    body: JSON.stringify({email: email.trim(), password}),
  });
  let parsed: {message?: string; error?: string; token?: string} | null = null;
  try {
    parsed = (await response.json()) as {
      message?: string;
      error?: string;
      token?: string;
    };
  } catch {
    parsed = null;
  }
  if (!response.ok) {
    throw new Error(
      parsed?.message ||
        parsed?.error ||
        'Sign-in was not successful. Check your email and password.',
    );
  }
  const sessionToken =
    response.headers.get('set-auth-token') || parsed?.token || '';
  if (!sessionToken) {
    throw new Error(
      'The server did not return a mobile partner session token.',
    );
  }
  const session = await fetchPartnerMobileSession(sessionToken);
  return {
    success: true,
    user: session.user,
    sessionToken,
  };
}

export async function requestPartnerMagicLink(
  email: string,
): Promise<{success: boolean}> {
  const response = await fetch(`${API_BASE_URL}/api/auth/sign-in/magic-link`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Origin: API_BASE_URL,
    },
    body: JSON.stringify({email: email.trim(), callbackURL: '/'}),
  });
  if (!response.ok) {
    let parsed: {message?: string; error?: string} | null = null;
    try {
      parsed = (await response.json()) as {message?: string; error?: string};
    } catch {
      parsed = null;
    }
    throw new Error(
      parsed?.message ||
        parsed?.error ||
        'Could not send a one-time sign-in link.',
    );
  }
  return {success: true};
}

export function fetchPartnerMobileSession(
  token?: string | null,
): Promise<{success: boolean; user: PartnerMobileUser}> {
  return apiRequest('/v1/partner/mobile/session', {token});
}

export function partnerMobileSignOut(
  token: string,
): Promise<{success: boolean}> {
  return apiRequest('/v1/partner/mobile/sign-out', {method: 'POST', token});
}

export function fetchPartnerSubmissionStatuses(
  token: string,
  caseId: string,
): Promise<PartnerSubmissionStatusResponse> {
  return apiRequest(
    `/v1/partner/mobile/submissions?caseId=${encodeURIComponent(caseId)}`,
    {token},
  );
}

export function fetchStaffSession(token?: string | null): Promise<{
  success: boolean;
  user: StaffUser;
  secondFactor?: {required: boolean; satisfied: boolean};
}> {
  return apiRequest('/v1/staff/session', {token});
}

export async function staffSignOut(token: string): Promise<{success: boolean}> {
  await fetch(`${API_BASE_URL}/api/auth/sign-out`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Origin: API_BASE_URL,
    },
    body: JSON.stringify({}),
  });
  return {success: true};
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

// The current minimum password length from the public route. Falls back to 8 when the service cannot be read.
export async function fetchMinimumPasswordLength(): Promise<number> {
  try {
    const data = await apiRequest<{
      passwordPolicy?: {minimumLength?: unknown};
    }>('/v1/platform-health/password-policy');
    return normalizeMinimumLength(data.passwordPolicy?.minimumLength);
  } catch {
    return DEFAULT_MINIMUM_PASSWORD_LENGTH;
  }
}

export async function changeStaffPassword(
  token: string,
  currentPassword: string,
  newPassword: string,
): Promise<{success: boolean}> {
  const response = await fetch(`${API_BASE_URL}/api/auth/change-password`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Origin: API_BASE_URL,
    },
    body: JSON.stringify({
      currentPassword,
      newPassword,
      revokeOtherSessions: true,
    }),
  });
  if (!response.ok) {
    const text = await response.text();
    type AuthErrorPayload = {message?: string; error?: string};
    let parsed: AuthErrorPayload | null = null;
    try {
      parsed = text ? (JSON.parse(text) as AuthErrorPayload) : null;
    } catch {
      parsed = null;
    }
    throw new Error(
      parsed?.message || parsed?.error || 'Could not change password.',
    );
  }
  return {success: true};
}

// --- Admin: Staff Users, Partners & Keys, Audit Log ---

export interface AdminUsersResponse {
  success: boolean;
  users: StaffUser[];
}

export interface PartnerKeyItem {
  id: number;
  fingerprint: string;
  status: 'active' | 'revoked';
  createdAt?: string;
  revokedAt?: string | null;
}

export interface PartnerOrgItem {
  id: number;
  name: string;
  dataSharingAgreement: boolean;
  partnerType: string | null;
  status: 'pending' | 'approved' | 'suspended';
  keys: PartnerKeyItem[];
  users?: PartnerAccountUser[];
}

export interface PartnerAccountUser {
  username: string;
  displayName: string;
  email?: string | null;
  status: string;
  createdAt?: string;
}

export interface AdminPartnersResponse {
  success: boolean;
  partners: PartnerOrgItem[];
  partnerTypes?: {id: string; label: string}[];
}

export interface AuditEntryItem {
  seq?: number;
  id?: number;
  at?: string;
  createdAt?: string;
  created_at?: string;
  actor: string;
  action: string;
  detail?: Record<string, unknown> | string | null;
  entryHash?: string;
}

export interface AdminAuditResponse {
  success: boolean;
  entries?: AuditEntryItem[];
  check?: {
    entriesChecked: number;
    changedEntryIds: number[];
    checkpoint?: {
      madeAt?: string;
      treeSize?: number;
      rootHash?: string;
      signedNote?: string;
    } | null;
    checkpointMatches: boolean | null;
  };
}

export function fetchAdminUsers(token: string): Promise<AdminUsersResponse> {
  return apiRequest<AdminUsersResponse>('/v1/staff/users', {token});
}

export function createAdminUser(
  token: string,
  payload: {
    username: string;
    displayName: string;
    email: string;
    role: 'caseworker' | 'admin';
    programs: ('snap' | 'medicaid')[];
  },
): Promise<{
  success: boolean;
  inviteSent?: boolean;
  note?: string;
  user?: StaffUser;
}> {
  return apiRequest('/v1/staff/users', {method: 'POST', token, body: payload});
}

export function updateAdminUserStatus(
  token: string,
  username: string,
  status: 'active' | 'disabled',
): Promise<{success: boolean; note?: string; user?: StaffUser}> {
  return apiRequest(`/v1/staff/users/${encodeURIComponent(username)}/status`, {
    method: 'POST',
    token,
    body: {active: status === 'active'},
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
  payload: {
    name: string;
    dataSharingAgreement: boolean;
    partnerType: string;
    publicKeyPem: string;
  },
): Promise<{success: boolean; partner?: PartnerOrgItem}> {
  return apiRequest('/v1/staff/partners', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function fetchAdminPartnerUsers(
  token: string,
  partnerId: number,
): Promise<{success: boolean; users: PartnerAccountUser[]}> {
  return apiRequest(`/v1/staff/partners/${partnerId}/users`, {token});
}

export function createAdminPartnerUser(
  token: string,
  partnerId: number,
  payload: {username: string; displayName: string; email: string},
): Promise<{
  success: boolean;
  user?: PartnerAccountUser;
  inviteSent?: boolean;
  note?: string;
}> {
  return apiRequest(`/v1/staff/partners/${partnerId}/users`, {
    method: 'POST',
    token,
    body: payload,
  });
}

export function updateAdminPartnerUserStatus(
  token: string,
  partnerId: number,
  username: string,
  active: boolean,
): Promise<{
  success: boolean;
  user?: PartnerAccountUser;
  note?: string;
}> {
  return apiRequest(
    `/v1/staff/partners/${partnerId}/users/${encodeURIComponent(username)}/status`,
    {method: 'POST', token, body: {active}},
  );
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
