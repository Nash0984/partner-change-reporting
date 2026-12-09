export type Program = "snap" | "medicaid";
export type StaffUser = {
  username: string; displayName: string; role: "admin" | "caseworker";
  programs: Program[]; mustChangePassword: boolean; isOwner?: boolean;
};
export type ApiError = Error & { status?: number; code?: string };
type JsonRecord = Record<string, unknown>;

export async function request<T = JsonRecord>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const contentType = response.headers.get("content-type") || "";
  let payload: unknown = null;
  if (contentType.includes("application/json")) payload = await response.json().catch(() => null);
  else payload = await response.text().catch(() => "");
  if (!response.ok) {
    const data = payload && typeof payload === "object" ? payload as JsonRecord : {};
    const error = new Error(typeof data.error === "string" ? data.error : "The request could not be completed. Try again.") as ApiError;
    error.status = response.status;
    error.code = typeof data.code === "string" ? data.code : undefined;
    const establishesOrEndsSession = ["/v1/staff/sign-in", "/v1/staff/session", "/v1/staff/sign-out"].includes(path);
    const expiredDuringPasswordChange = path === "/v1/staff/password" && data.error === "Sign in to continue.";
    if (response.status === 401 && path.startsWith("/v1/staff/") && (!establishesOrEndsSession || expiredDuringPasswordChange)) {
      window.dispatchEvent(new CustomEvent("agency-session-expired"));
    }
    throw error;
  }
  return payload as T;
}

export const api = {
  health: () => request<{ success: boolean; database?: string }>("/v1/health"),
  staffSession: () => request<{ success: true; user: StaffUser }>("/v1/staff/session"),
  signIn: (username: string, password: string) => request<{ success: true; user: StaffUser }>("/v1/staff/sign-in", "POST", { username, password }),
  changePassword: (currentPassword: string, newPassword: string) => request("/v1/staff/password", "POST", { currentPassword, newPassword }),
  signOut: () => request("/v1/staff/sign-out", "POST"),
  queue: () => request<{ success: true; items: QueueItem[] }>("/v1/staff/queue"),
  decision: (id: string, decision: "approve" | "return", notes?: string) =>
    request(`/v1/staff/submissions/${encodeURIComponent(id)}/decision`, "POST", { decision, ...(notes?.trim() ? { notes: notes.trim() } : {}) }),
  ledger: (caseId: string) => request<JsonRecord>(`/v1/staff/ledger/${encodeURIComponent(caseId)}`),
  months: (caseId: string) => request<JsonRecord>(`/v1/staff/cases/${encodeURIComponent(caseId)}/months`),
  agencyRecords: (caseId: string) => request<JsonRecord>(`/v1/staff/cases/${encodeURIComponent(caseId)}/agency-records`),
  addAgencyRecord: (caseId: string, body: JsonRecord) => request(`/v1/staff/cases/${encodeURIComponent(caseId)}/agency-records`, "POST", body),
  caseRecord: (caseId: string, month: string) => request<JsonRecord>(`/v1/staff/cases/${encodeURIComponent(caseId)}/months/${encodeURIComponent(month)}/record`),
  consents: (caseId: string) => request<JsonRecord>(`/v1/staff/cases/${encodeURIComponent(caseId)}/consents`),
  revokeConsent: (caseId: string, partnerId: number) => request(`/v1/staff/cases/${encodeURIComponent(caseId)}/consents/revoke`, "POST", { partnerId }),
  accessCode: (caseId: string) => request<JsonRecord>(`/v1/staff/people/${encodeURIComponent(caseId)}/access-code`, "POST"),
  audit: () => request<JsonRecord>("/v1/staff/audit"),
  partners: () => request<JsonRecord>("/v1/staff/partners"),
  addPartner: (body: JsonRecord) => request("/v1/staff/partners", "POST", body),
  addKey: (partnerId: number, publicKeyPem: string) => request(`/v1/staff/partners/${partnerId}/keys`, "POST", { publicKeyPem }),
  revokeKey: (partnerId: number, keyId: number) => request(`/v1/staff/partners/${partnerId}/keys/${keyId}/revoke`, "POST"),
  users: () => request<JsonRecord>("/v1/staff/users"),
  addUser: (body: JsonRecord) => request<JsonRecord>("/v1/staff/users", "POST", body),
  userStatus: (username: string, active: boolean) => request<JsonRecord>(`/v1/staff/users/${encodeURIComponent(username)}/status`, "POST", { active }),
  userPrograms: (username: string, programs: Program[]) => request(`/v1/staff/users/${encodeURIComponent(username)}/program-access`, "POST", { programs }),
  reference: () => request<JsonRecord>("/v1/reference-data"),
  openapi: () => request<JsonRecord>("/openapi.json"),
  personSession: () => request<JsonRecord>("/v1/person/session"),
  personSignIn: (caseId: string, code: string) => request<JsonRecord>("/v1/person/sign-in", "POST", { caseId, code }),
  personConsents: () => request<JsonRecord>("/v1/person/consents"),
  giveConsent: (partnerId: number, endsOn: string) => request<JsonRecord>("/v1/person/consents", "POST", { partnerId, endsOn }),
  personRevoke: (partnerId: number) => request("/v1/person/consents/revoke", "POST", { partnerId }),
  personSignOut: () => request("/v1/person/sign-out", "POST"),
};

export type QueueItem = {
  id: string; organization: string; kind: string; program: Program; clientCaseId: string;
  status: string; citation?: string; receivedAt?: string; reviewedAt?: string | null;
  reviewNotes?: string | null; report?: Record<string, unknown>; responseDue: string | null;
};
