const CASE_ID = /^WALKTHROUGH-[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
const REQUIRED_CASE_COUNT = 3;

export class RecordingGuardError extends Error {
  constructor(code, message) {
    super(`RECORDING GUARD BLOCKED [${code}]: ${message}`);
    this.name = 'RecordingGuardError';
    this.code = code;
  }
}

function isLoopback(hostname) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

export function validateRecordingSetup({ baseUrl, environment, caseIds }) {
  if (environment !== 'staging') {
    throw new RecordingGuardError(
      'NON_STAGING_ENVIRONMENT',
      'Walkthrough recording is allowed only when RECORDING_ENVIRONMENT is explicitly set to "staging". Recording refused before opening the browser.',
    );
  }
  if (typeof baseUrl !== 'string' || !baseUrl.trim()) {
    throw new RecordingGuardError(
      'MISSING_BASE_URL',
      'Set BASE_URL to the approved staging site. There is no default hosted-site fallback. Recording refused.',
    );
  }

  let target;
  try {
    target = new URL(baseUrl);
  } catch {
    throw new RecordingGuardError(
      'INVALID_BASE_URL',
      'BASE_URL must be a complete HTTP or HTTPS URL. Recording refused.',
    );
  }
  if (target.username || target.password || target.search || target.hash) {
    throw new RecordingGuardError(
      'UNSAFE_BASE_URL',
      'BASE_URL must not contain credentials, a query string, or a fragment. Recording refused.',
    );
  }
  if (target.protocol !== 'https:' && !(target.protocol === 'http:' && isLoopback(target.hostname))) {
    throw new RecordingGuardError(
      'INSECURE_BASE_URL',
      'Use HTTPS for staging. HTTP is allowed only for localhost. Recording refused.',
    );
  }
  if (!Array.isArray(caseIds) || caseIds.length !== REQUIRED_CASE_COUNT) {
    throw new RecordingGuardError(
      'INVALID_CASE_COUNT',
      `Set exactly ${REQUIRED_CASE_COUNT} dedicated walkthrough case IDs. Recording refused.`,
    );
  }

  const normalizedIds = caseIds.map((id) => (typeof id === 'string' ? id.trim() : ''));
  if (normalizedIds.some((id) => !CASE_ID.test(id))) {
    throw new RecordingGuardError(
      'INVALID_CASE_ID',
      'Walkthrough case IDs must use the WALKTHROUGH- prefix and contain only uppercase letters, digits, and dashes. Recording refused.',
    );
  }
  if (new Set(normalizedIds).size !== REQUIRED_CASE_COUNT) {
    throw new RecordingGuardError(
      'DUPLICATE_CASE_IDS',
      'SNAP, Medicaid, and refused-report walkthroughs must use three different case IDs. Recording refused.',
    );
  }

  return {
    baseUrl: stripTrailingSlashes(target.toString()),
    caseIds: normalizedIds,
  };
}

export function createRecordingCasePolicy(caseIds) {
  const setup = validateRecordingSetup({
    baseUrl: 'https://staging.invalid',
    environment: 'staging',
    caseIds,
  });
  const allowedCases = new Set(setup.caseIds);
  const reportCases = new Map();
  const createdPartnerIds = new Set();
  const createdStaffUsers = new Set();
  let personCaseId = null;

  function assertCase(caseId, action) {
    if (!allowedCases.has(caseId)) {
      throw new RecordingGuardError(
        'UNAPPROVED_CASE',
        `${action} targeted case "${caseId || '(missing)'}", which is outside the dedicated walkthrough cases (${setup.caseIds.join(', ')}). Request aborted so no unrelated case can be changed.`,
      );
    }
  }

  function recordSubmission(reportId, caseId) {
    assertCase(caseId, 'Report submission');
    if (typeof reportId === 'string' && /^S-\d+$/.test(reportId)) {
      reportCases.set(reportId, caseId);
    }
  }

  function observeQueue(items) {
    for (const item of Array.isArray(items) ? items : []) {
      if (item.status === 'pending' && typeof item.id === 'string' && allowedCases.has(item.clientCaseId)) {
        reportCases.set(item.id, item.clientCaseId);
      }
    }
  }

  function assertDecision(reportId) {
    if (!reportCases.has(reportId)) {
      throw new RecordingGuardError(
        'UNAPPROVED_REPORT_DECISION',
        `Staff decision targeted report "${reportId || '(missing)'}", which is not a verified pending report for a dedicated walkthrough case. Request aborted.`,
      );
    }
  }

  function setPersonCase(caseId) {
    assertCase(caseId, 'Person sign-in');
    personCaseId = caseId;
  }

  function assertPersonCase(action) {
    if (!personCaseId) {
      throw new RecordingGuardError(
        'UNVERIFIED_PERSON_SESSION',
        `${action} has no verified walkthrough person session. Request aborted so no unrelated case consent can be changed.`,
      );
    }
    assertCase(personCaseId, action);
  }

  function recordCreatedPartner(partnerId) {
    if (Number.isInteger(partnerId) && partnerId > 0) {
      createdPartnerIds.add(partnerId);
    }
  }

  function assertPartnerKeyMutation(partnerId) {
    if (!createdPartnerIds.has(partnerId)) {
      throw new RecordingGuardError(
        'UNAPPROVED_PARTNER_MUTATION',
        `Partner key change targeted partner #${partnerId}, which was not created during this recording run. Request aborted.`,
      );
    }
  }

  function recordCreatedStaffUser(username) {
    if (typeof username === 'string' && username.trim()) {
      createdStaffUsers.add(username.trim().toLowerCase());
    }
  }

  function assertStaffStatusMutation(username) {
    const normalized = typeof username === 'string' ? username.trim().toLowerCase() : '';
    if (!createdStaffUsers.has(normalized)) {
      throw new RecordingGuardError(
        'UNAPPROVED_STAFF_MUTATION',
        `Staff account status change targeted "${username || '(missing)'}", which was not created during this recording run. Request aborted.`,
      );
    }
  }

  // Evaluates every non-read browser request before it leaves Playwright.
  // Returns { mode: 'continue' | 'fetch', kind? } or throws RecordingGuardError.
  function evaluateWriteRequest({ method, url, appOrigin, postData }) {
    const parsed = new URL(url);
    if (parsed.origin !== appOrigin) {
      throw new RecordingGuardError(
        'CROSS_ORIGIN_WRITE',
        `${method} ${parsed.origin}${parsed.pathname} targeted a different site than the approved staging origin (${appOrigin}). Request aborted.`,
      );
    }

    let body = {};
    if (postData) {
      try {
        body = JSON.parse(postData);
      } catch {
        throw new RecordingGuardError(
          'INVALID_WRITE_BODY',
          `${method} ${parsed.pathname} did not contain valid JSON, so the target case could not be verified. Request aborted.`,
        );
      }
    }

    const pathname = parsed.pathname;

    if (pathname === '/v1/activity-certifications' || pathname === '/v1/exemption-claims') {
      const caseId = body.record && body.record.clientCaseId;
      assertCase(caseId, 'Report submission');
      return { mode: 'fetch', kind: 'submission', caseId };
    }

    if (pathname === '/v1/person/sign-in') {
      assertCase(body.caseId, 'Person sign-in');
      return { mode: 'fetch', kind: 'person_sign_in' };
    }

    if (pathname === '/v1/person/consents' || pathname === '/v1/person/consents/revoke') {
      assertPersonCase('Consent change');
      return { mode: 'continue' };
    }

    if (pathname === '/v1/person/sign-out') {
      assertPersonCase('Person sign-out');
      return { mode: 'continue' };
    }

    const accessCode = pathname.match(/^\/v1\/staff\/people\/([^/]+)\/access-code$/);
    if (accessCode) {
      assertCase(decodeURIComponent(accessCode[1]), 'Person access-code issue');
      return { mode: 'continue' };
    }

    const staffConsentStop = pathname.match(/^\/v1\/staff\/cases\/([^/]+)\/consents\/revoke$/);
    if (staffConsentStop) {
      assertCase(decodeURIComponent(staffConsentStop[1]), 'Staff consent change');
      return { mode: 'continue' };
    }

    const decision = pathname.match(/^\/v1\/staff\/submissions\/([^/]+)\/decision$/);
    if (decision) {
      assertDecision(decodeURIComponent(decision[1]));
      return { mode: 'continue' };
    }

    if (pathname === '/v1/staff/partners') {
      return { mode: 'fetch', kind: 'partner_create' };
    }

    const partnerMutation = pathname.match(/^\/v1\/staff\/partners\/(\d+)\/(?:approve|keys(?:\/\d+\/revoke)?)$/);
    if (partnerMutation) {
      assertPartnerKeyMutation(Number(partnerMutation[1]));
      return { mode: 'continue' };
    }

    if (pathname === '/v1/staff/users') {
      return { mode: 'fetch', kind: 'staff_user_create' };
    }

    const staffStatusMutation = pathname.match(/^\/v1\/staff\/users\/([^/]+)\/status$/);
    if (staffStatusMutation) {
      assertStaffStatusMutation(decodeURIComponent(staffStatusMutation[1]));
      return { mode: 'continue' };
    }

    if (
      pathname === '/v1/staff/sign-in' ||
      pathname === '/v1/staff/sign-out' ||
      pathname === '/v1/staff/password'
    ) {
      return { mode: 'continue' };
    }

    throw new RecordingGuardError(
      'UNAPPROVED_WRITE_ROUTE',
      `${method} ${pathname} is not on the recording guard allow-list. Request aborted.`,
    );
  }

  return {
    assertCase,
    recordSubmission,
    observeQueue,
    assertDecision,
    setPersonCase,
    assertPersonCase,
    recordCreatedPartner,
    assertPartnerKeyMutation,
    recordCreatedStaffUser,
    assertStaffStatusMutation,
    evaluateWriteRequest,
  };
}

// Removes every trailing "/". A /\/+$/ pattern takes quadratic time on a long run of slashes.
function stripTrailingSlashes(value) {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) end -= 1;
  return value.slice(0, end);
}
