// OpenAPI 3.1 description of the live API. Served at /openapi.json.
import { ACTIVITY_COMPONENTS, EXEMPTION_BASES, MEDICAID_ACTIVITIES, MEDICAID_EXEMPTION_BASES, PROGRAMS } from './rules.js';

const program = { type: 'string', enum: PROGRAMS, default: 'snap',
  description: 'Leave out for SNAP. "medicaid" uses the Medicaid community engagement codes (42 CFR 435.552, 435.554(c)).' };

const check = { type: 'object', properties: { check: { type: 'string' }, result: { type: 'string', enum: ['pass', 'flag', 'fail'] }, detail: { type: 'string' } } };
// A report travels as { record, signature }: Ed25519 over the RFC 8785 form of record, made with the same key as the request signature.
const signed = (schema) => ({
  type: 'object', required: ['record', 'signature'], additionalProperties: false,
  properties: { record: { $ref: `#/components/schemas/${schema}` }, signature: { type: 'string', description: 'Base64 Ed25519 signature over the RFC 8785 JSON Canonicalization Scheme form of record.' } },
});
const pem = { type: 'string', description: 'Ed25519 public key, PEM (SubjectPublicKeyInfo).' };
const err = (d) => ({ description: d, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } });

export function openApiSpec(origin) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Community Partner Verification Reporting Portal API',
      version: '0.8.0',
      description: 'Community organizations report certified work activity and time-limit exemption claims to a benefits agency, for SNAP or for Medicaid community engagement. Every report waits for staff review. Every change is recorded in an audit log that cannot be quietly changed (RFC 9162 hashing, C2SP signed checkpoints).',
    },
    servers: [{ url: origin || '/' }],
    paths: {
      '/v1/activity-certifications': {
        post: {
          summary: 'Certify hours a client spent in an employment and training activity',
          security: [{ partnerSignature: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: signed('ActivityCertification') } } },
          responses: {
            201: { description: 'Accepted for staff review', content: { 'application/json': { schema: { $ref: '#/components/schemas/Accepted' } } } },
            401: err('Request signature missing, not valid, expired or already used'), 403: err('No active data sharing agreement, or the person on the case has not said yes to your organization (code CONSENT_REQUIRED)'),
            422: err('Record signature, fields or activity code not acceptable'), 429: err('More than 100 requests this minute for this partner'),
          },
        },
      },
      '/v1/exemption-claims': {
        post: {
          summary: 'Claim that a client is exempt from the SNAP time limit, or is a specified excluded individual or enrolled at least half time for Medicaid',
          security: [{ partnerSignature: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: signed('ExemptionClaim') } } },
          responses: {
            201: { description: 'Accepted for staff review', content: { 'application/json': { schema: { $ref: '#/components/schemas/Accepted' } } } },
            401: err('Request signature missing, not valid, expired or already used'), 403: err('No active data sharing agreement, or the person on the case has not said yes to your organization (code CONSENT_REQUIRED)'),
            422: err('Record signature not valid, basis no longer available, provider statement missing, or fields missing'), 429: err('Rate limit reached'),
          },
        },
      },
      '/v1/cases/{clientCaseId}/compliance': {
        get: {
          summary: "Read your organization's reports for one case",
          security: [{ partnerSignature: [] }],
          parameters: [{ name: 'clientCaseId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Reports your organization sent for the case, and approved hours' }, 401: err('Request signature not valid') },
        },
      },
      '/v1/staff/queue': { get: { summary: 'Review queue: Medicaid reports with a case notice deadline first, then other reports', security: [{ staffSession: [] }], responses: {
        200: { description: 'Pending and recently decided reports. responseDue is the last day of the 30-calendar-day response period for a Medicaid notice on that case; it is null for other reports.',
          content: { 'application/json': { schema: { $ref: '#/components/schemas/StaffQueue' } } } },
      } } },
      '/v1/staff/submissions/{id}/decision': {
        post: {
          summary: 'Approve or return a report',
          security: [{ staffSession: [] }],
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', example: 'S-31' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['decision'], properties: { decision: { type: 'string', enum: ['approve', 'return'] }, notes: { type: 'string' } } } } } },
          responses: { 200: { description: 'Decision recorded' }, 409: err('Already decided') },
        },
      },
      '/v1/staff/ledger/{clientCaseId}': {
        get: { summary: 'Case ledger: every benefit change checked against a documented cause', security: [{ staffSession: [] }],
          parameters: [{ name: 'clientCaseId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Ledger rows with results' } } },
      },
      '/v1/staff/audit': { get: { summary: 'Admin: last 40 audit log entries, with a check of every entry hash and of the latest signed checkpoint', security: [{ staffSession: [] }], responses: { 200: { description: 'Audit entries' } } } },
      '/v1/staff/partners': {
        get: { summary: 'Admin: partners and their keys', security: [{ staffSession: [] }], responses: { 200: { description: 'Partners' }, 403: err('Admin role needed') } },
        post: { summary: 'Admin: add a partner with its first signing key', security: [{ staffSession: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name', 'dataSharingAgreement', 'publicKeyPem'],
            properties: { name: { type: 'string' }, dataSharingAgreement: { type: 'boolean' }, publicKeyPem: pem } } } } },
          responses: { 201: { description: 'Added' }, 422: err('Fields or key not acceptable') } },
      },
      '/v1/staff/partners/{partnerId}/keys': {
        post: { summary: 'Admin: add a signing key. A partner can hold 5 active keys. A revoked key cannot be added back.', security: [{ staffSession: [] }],
          parameters: [{ name: 'partnerId', in: 'path', required: true, schema: { type: 'integer' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['publicKeyPem'], properties: { publicKeyPem: pem } } } } },
          responses: { 201: { description: 'Added' }, 409: err('5 active keys already, or key already on file'), 422: err('Not an Ed25519 key') } },
      },
      '/v1/staff/partners/{partnerId}/keys/{keyId}/revoke': {
        post: { summary: 'Admin: revoke a signing key. It is refused from the next request on.', security: [{ staffSession: [] }],
          parameters: [{ name: 'partnerId', in: 'path', required: true, schema: { type: 'integer' } }, { name: 'keyId', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: { 200: { description: 'Revoked' }, 404: err('No active key with that id') } },
      },
      '/v1/staff/cases/{caseId}/months': {
        get: { summary: 'Each month\'s result for each program the staff member reviews: met, short, exempt (SNAP), excluded (Medicaid) or unknown. Agency records are checked first, then approved partner records (42 CFR 435.557; 7 CFR 273.24(l)). Shows the current month and any month in the last 24 with records.', security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Results with the sources checked, in order' } } },
      },
      '/v1/staff/cases/{caseId}/months/{month}/record': {
        get: { summary: 'Case record for one month: results, agency records, partner records with their signatures, consents and audit entries (42 CFR 431.17(b)(1)(iii)).', security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }, { name: 'month', in: 'path', required: true, schema: { type: 'string', example: '2027-03' } }],
          responses: { 200: { description: 'Case record' }, 422: err('Month not written like 2027-03') } },
      },
      '/v1/staff/cases/{caseId}/agency-records': {
        get: { summary: 'The agency\'s own records for the case, for the programs the staff member reviews', security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Agency records' } } },
        post: { summary: 'Add an agency record: hours, Medicaid income, or an exemption, from the agency\'s own data such as wage records', security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['month', 'kind', 'source'], additionalProperties: false,
            properties: { month: { type: 'string', example: '2027-03' }, program: { type: 'string', enum: ['snap', 'medicaid'], description: 'Leave out for both.' },
              kind: { type: 'string', enum: ['hours', 'income', 'exemption'] }, hours: { type: 'number' }, monthlyIncome: { type: 'number', description: 'Dollars; Medicaid only (42 CFR 435.552(a)(6)).' },
              exemptionCode: { type: 'string' }, source: { type: 'string', example: 'State wage records (SWICA)' } } } } } },
          responses: { 201: { description: 'Added' }, 403: err('No access to that program'), 422: err('Fields not acceptable') } },
      },
      '/v1/staff/reporting': {
        get: {
          summary: 'Program-scoped monthly verification rates, reason breakdowns, backlog impact, and upcoming Medicaid deadlines',
          security: [{ staffSession: [] }],
          parameters: [{ name: 'month', in: 'query', required: false, schema: { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$', example: '2027-03' } }],
          responses: { 200: { description: 'Operations and verification summary for assigned programs' }, 422: err('Month not written like 2027-03') },
        },
      },
      '/v1/staff/cases/{caseId}/contact-preferences': {
        get: {
          summary: 'Staff: read per-case client contact and delivery preferences (SMS, email, physical mail). Never exposed to partners.',
          security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Contact preferences and provider readiness' }, 422: err('Case number not valid') },
        },
        post: {
          summary: 'Staff: update per-case client contact and delivery preferences (SMS via Telnyx, email via Resend, mail via Lob).',
          security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ContactPreferencesInput' } } } },
          responses: { 200: { description: 'Preferences saved' }, 422: err('Contact fields not valid') },
        },
      },
      '/v1/staff/cases/{caseId}/months/{month}/notice-preview': {
        get: {
          summary: 'Staff: preview a plain-language client verification notice and privacy-safe SMS for one case-month',
          security: [{ staffSession: [] }],
          parameters: [
            { name: 'caseId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'month', in: 'path', required: true, schema: { type: 'string', example: '2027-03' } },
            { name: 'program', in: 'query', required: false, schema: { type: 'string', enum: PROGRAMS } },
          ],
          responses: { 200: { description: 'Notice preview' }, 403: err('No access to that program'), 422: err('Fields not valid') },
        },
      },
      '/v1/staff/cases/{caseId}/months/{month}/notices': {
        post: {
          summary: 'Staff: generate and dispatch a plain-language client verification notice across configured channels',
          security: [{ staffSession: [] }],
          parameters: [
            { name: 'caseId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'month', in: 'path', required: true, schema: { type: 'string', example: '2027-03' } },
          ],
          requestBody: { required: false, content: { 'application/json': { schema: { type: 'object', properties: { program: { type: 'string', enum: PROGRAMS }, channels: { type: 'array', items: { type: 'string', enum: ['sms', 'email', 'mail'] } } } } } } },
          responses: { 201: { description: 'Notice created and delivery attempts recorded' }, 403: err('No access to that program'), 422: err('Fields not valid') },
        },
      },
      '/v1/staff/cases/{caseId}/notices': {
        get: {
          summary: 'Staff: list plain-language notices and delivery attempts for a case within assigned programs',
          security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Notice history' }, 422: err('Case number not valid') },
        },
      },
      '/v1/staff/people/{caseId}/access-code': {
        post: { summary: 'Staff: after checking who the person is, issue a one-time code so they can sign in and manage consent. Works once, for 24 hours; an earlier unused code stops working.', security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 201: { description: 'Code, shown once' }, 422: err('Case number not valid') } },
      },
      '/v1/staff/cases/{caseId}/consents': {
        get: { summary: 'Staff: every yes and stop on the case, newest first, with whether each is in effect today', security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Consents' }, 422: err('Case number not valid') } },
      },
      '/v1/staff/cases/{caseId}/consents/revoke': {
        post: { summary: 'Staff: stop the yes to one organization when the person asks by phone or in the office. The audit log names the staff member.', security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['partnerId'], properties: { partnerId: { type: 'integer' } } } } } },
          responses: { 200: { description: 'Stopped' }, 404: err('No active yes for that organization on this case') } },
      },
      '/v1/person/sign-in': {
        post: { summary: 'The person signs in with their case number and one-time code. Sets the person_session cookie. Ends after 15 minutes idle or 60 minutes. Five wrong codes lock the case for 15 minutes.',
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['caseId', 'code'], properties: { caseId: { type: 'string' }, code: { type: 'string', example: 'ABCD-EFGH-JKMN' } } } } } },
          responses: { 200: { description: 'Signed in, with the notice the person reads before giving consent' }, 401: err('Same answer for every failure') } },
      },
      '/v1/person/sign-out': { post: { summary: 'The person signs out', security: [{ personSession: [] }], responses: { 200: { description: 'Signed out' } } } },
      '/v1/person/session': { get: { summary: 'The signed-in person\'s case and the consent notice', security: [{ personSession: [] }], responses: { 200: { description: 'Signed in' }, 401: err('Not signed in') } } },
      '/v1/person/consents': {
        get: { summary: 'Organizations the person can say yes to, their consents, and the notice (42 CFR 435.945(f))', security: [{ personSession: [] }], responses: { 200: { description: 'Consents' } } },
        post: { summary: 'Say yes to one organization until endsOn, at most 365 days. Replaces an earlier yes to the same organization.', security: [{ personSession: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['partnerId', 'endsOn'], properties: { partnerId: { type: 'integer' }, endsOn: { type: 'string', format: 'date' } } } } } },
          responses: { 201: { description: 'Consent recorded' }, 422: err('Organization or date not acceptable') } },
      },
      '/v1/person/consents/revoke': {
        post: { summary: 'Stop the yes to one organization, at once', security: [{ personSession: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['partnerId'], properties: { partnerId: { type: 'integer' } } } } } },
          responses: { 200: { description: 'Stopped' }, 404: err('No active yes for that organization') } },
      },
      '/v1/person/verification-status': {
        get: { summary: 'The signed-in person\'s plain-language monthly verification status and sources checked', security: [{ personSession: [] }],
          responses: { 200: { description: 'Monthly verification status' }, 401: err('Not signed in') } },
      },
      '/v1/person/notices': {
        get: { summary: 'The signed-in person\'s plain-language verification notice history', security: [{ personSession: [] }],
          responses: { 200: { description: 'Notice history' }, 401: err('Not signed in') } },
      },
      '/v1/staff/owner-setup': {
        post: { summary: 'Create the first administrator, once, with the OWNER_SETUP_CODE setting. Signs that person in.',
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['code', 'username', 'displayName', 'password'],
            properties: { code: { type: 'string' }, username: { type: 'string' }, displayName: { type: 'string' }, password: { type: 'string', minLength: 15 } } } } } },
          responses: { 201: { description: 'Owner created and signed in; sets the staff_session cookie' }, 401: err('Setup code not right'), 409: err('An owner already exists'), 422: err('Fields or password not acceptable') } },
      },
      '/v1/staff/sign-in': {
        post: { summary: 'Sign in. Sets the staff_session cookie (HttpOnly, Secure, SameSite=Strict). Ends after 1 hour idle or 24 hours.',
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['username', 'password'], properties: { username: { type: 'string' }, password: { type: 'string' } } } } } },
          responses: { 200: { description: 'Signed in' }, 401: err('Same answer for every failure'), 429: err('More than 20 tries from this address in a minute') } },
      },
      '/v1/staff/sign-out': { post: { summary: 'Sign out and end this session', security: [{ staffSession: [] }], responses: { 200: { description: 'Signed out' } } } },
      '/v1/staff/session': { get: { summary: 'The signed-in staff member, their role and programs', security: [{ staffSession: [] }], responses: { 200: { description: 'Signed in' }, 401: err('Not signed in') } } },
      '/v1/staff/password': {
        post: { summary: 'Change your password. At least 15 characters, no other composition rules (NIST SP 800-63B-4). Ends your other sessions.', security: [{ staffSession: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['currentPassword', 'newPassword'], properties: { currentPassword: { type: 'string' }, newPassword: { type: 'string', minLength: 15 } } } } } },
          responses: { 200: { description: 'Changed' }, 401: err('Current password not right'), 422: err('New password not acceptable') } },
      },
      '/v1/staff/users': {
        get: { summary: 'Admin: list staff accounts', security: [{ staffSession: [] }], responses: { 200: { description: 'Accounts' }, 403: err('Admin role needed') } },
        post: { summary: 'Admin: create a staff account. Returns a temporary password once; it lasts 24 hours and must be changed at first sign-in.', security: [{ staffSession: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['username', 'displayName', 'role'],
            properties: { username: { type: 'string' }, displayName: { type: 'string' }, role: { type: 'string', enum: ['caseworker', 'admin'] }, programs: { type: 'array', items: { type: 'string', enum: ['snap', 'medicaid'] } } } } } } },
          responses: { 201: { description: 'Created' }, 409: err('Username taken'), 422: err('Fields not acceptable') } },
      },
      '/v1/staff/users/{username}/status': {
        post: { summary: 'Admin: turn an account off (ends its sessions) or back on (gives a new temporary password and clears a lock)', security: [{ staffSession: [] }],
          parameters: [{ name: 'username', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['active'], properties: { active: { type: 'boolean' } } } } } },
          responses: { 200: { description: 'Changed' }, 404: err('No such account'), 409: err('Cannot turn off yourself or the owner') } },
      },
      '/v1/staff/users/{username}/program-access': {
        post: { summary: 'Admin: set which programs an account can review', security: [{ staffSession: [] }],
          parameters: [{ name: 'username', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['programs'], properties: { programs: { type: 'array', items: { type: 'string', enum: ['snap', 'medicaid'] } } } } } } },
          responses: { 200: { description: 'Changed' }, 404: err('No such account') } },
      },
      '/v1/audit-log/checkpoint': {
        get: { summary: 'Latest signed audit log checkpoint, as a C2SP signed note. Public, so anyone can keep copies and compare later.',
          responses: { 200: { description: 'Signed checkpoint', content: { 'text/plain': { schema: { type: 'string' } } } }, 404: err('No checkpoint yet') } },
      },
      '/v1/reference-data': {
        get: {
          summary: 'Public exemption codes and labels for SNAP and Medicaid',
          responses: {
            200: {
              description: 'Exemption reference data; contains no partner credentials or case records',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ReferenceData' } } },
            },
          },
        },
      },
      '/v1/eligibility/programs': {
        get: {
          summary: 'Public catalog of all 41 integrated eligibility and tax program codes, jurisdiction packages, agency administrative exclusions, and VITA certification tiers',
          responses: { 200: { description: 'Program catalog and rule-package metadata' } },
        },
      },
      '/v1/staff/cases/{caseId}/eligibility-profile': {
        get: {
          summary: 'Read a case eligibility profile (jurisdiction code, MAGI/Non-MAGI pathway, household income, resources, and agency flags)',
          security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Case eligibility profile' } },
        },
        put: {
          summary: 'Create or update a case eligibility profile',
          security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { jurisdictionCode: { type: 'string' }, pathway: { type: 'string', enum: ['magi', 'non_magi'] }, medicaidCategory: { type: 'string' }, householdSize: { type: 'integer' }, applicantAge: { type: 'integer' }, monthlyEarnedIncome: { type: 'number' }, monthlyUnearnedIncome: { type: 'number' }, countableResources: { type: 'number' }, medicareEnrolled: { type: 'boolean' }, ssiRecipient: { type: 'boolean' }, mandatoryGroup: { type: 'boolean' } } } } } },
          responses: { 200: { description: 'Profile saved' }, 422: err('Invalid profile fields') },
        },
      },
      '/v1/staff/cases/{caseId}/agency-facts': {
        get: {
          summary: 'List agency-held administrative exclusions and verification facts for a case',
          security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Agency-held facts' } },
        },
        post: {
          summary: 'Record an agency-held administrative exclusion or verified fact (checked before partner records)',
          security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['factKind', 'factCode', 'sourceName'], properties: { programCode: { type: 'string' }, factKind: { type: 'string', enum: ['admin_exclusion', 'income_verification', 'resource_verification', 'residency_verification', 'household_verification'] }, factCode: { type: 'string' }, sourceName: { type: 'string' }, verificationStatus: { type: 'string', enum: ['verified', 'unverified', 'conflicting', 'stale', 'missing'] }, reliable: { type: 'boolean' }, observedOn: { type: 'string', format: 'date' } } } } } },
          responses: { 201: { description: 'Agency fact recorded' }, 403: err('No access to that program'), 422: err('Invalid fact fields') },
        },
      },
      '/v1/staff/cases/{caseId}/ex-parte-renewal': {
        post: {
          summary: 'Run a deterministic Z3 neurosymbolic ex parte renewal or eligibility determination across MAGI Medicaid, Non-MAGI Medicaid, SNAP, or any of the 41 program codes',
          security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { programCode: { type: 'string', example: 'MEDICAID' }, pathway: { type: 'string', enum: ['magi', 'non_magi'] }, jurisdictionCode: { type: 'string', example: 'US-MD' }, effectiveOn: { type: 'string', format: 'date' } } } } } },
          responses: { 200: { description: 'Determination persisted with controlling authority, rule package version, ordered sources checked, and Z3 proof metadata' }, 403: err('No access to that program'), 422: err('Unknown programCode') },
        },
      },
      '/v1/staff/cases/{caseId}/determinations': {
        get: {
          summary: 'List persisted ex parte eligibility determinations for a case, filtered by the staff member\'s assigned programs',
          security: [{ staffSession: [] }],
          parameters: [{ name: 'caseId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Determinations' } },
        },
      },
      '/v1/staff/vita/certifications': {
        get: { summary: 'List IRS Link & Learn preparer and quality-reviewer certifications', security: [{ staffSession: [] }], responses: { 200: { description: 'Certifications' } } },
        post: {
          summary: 'Admin or VITA site coordinator: record an IRS Link & Learn certification (IRS Pub 1084)',
          security: [{ staffSession: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['username', 'certificationTier', 'expiresOn'], properties: { username: { type: 'string' }, certificationTier: { type: 'string' }, jurisdictionCode: { type: 'string' }, expiresOn: { type: 'string', format: 'date' } } } } } },
          responses: { 201: { description: 'Certification recorded' }, 403: err('Admin or site coordinator required') },
        },
      },
      '/v1/staff/vita/returns': {
        get: { summary: 'List VITA tax returns (tagged tax_7yr per IRS Pub 4600)', security: [{ staffSession: [] }], responses: { 200: { description: 'Tax returns' } } },
        post: {
          summary: 'Create a VITA tax return (requires active basic+ IRS Link & Learn certification)',
          security: [{ staffSession: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['caseId', 'filingStatus'], properties: { caseId: { type: 'string' }, jurisdictionCode: { type: 'string' }, taxYear: { type: 'integer' }, filingStatus: { type: 'string' }, returnData: { type: 'object' } } } } } },
          responses: { 201: { description: 'Return created' }, 403: err('IRS certification required') },
        },
      },
      '/v1/staff/vita/returns/{id}/calculate': {
        post: {
          summary: 'Calculate federal and state tax totals and verify EITC bounds via the live Z3 solver',
          security: [{ staffSession: [] }],
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', example: 'TR-1' } }],
          responses: { 200: { description: 'Calculated return with Z3 verification metadata' } },
        },
      },
      '/v1/staff/vita/returns/{id}/quality-review': {
        post: {
          summary: 'Independent quality review (requires advanced+ IRS certification and separation of duties from preparer per IRS Pub 5101)',
          security: [{ staffSession: [] }],
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', example: 'TR-1' } }],
          responses: { 200: { description: 'Quality review approved' }, 403: err('Advanced IRS certification required'), 422: err('Separation of duties violation') },
        },
      },
      '/v1/staff/vita/returns/{id}/queue-efile': {
        post: {
          summary: 'Record taxpayer IRS consent and e-signature hash and queue a quality-reviewed return for e-file',
          security: [{ staffSession: [] }],
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', example: 'TR-1' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['consentAccepted', 'signerName'], properties: { consentAccepted: { type: 'boolean' }, signerName: { type: 'string' } } } } } },
          responses: { 200: { description: 'Queued for e-file' }, 409: err('Quality review required first') },
        },
      },
      '/v1/health': { get: { summary: 'Database connection check', responses: { 200: { description: 'Connected' } } } },
    },
    components: {
      securitySchemes: {
        partnerSignature: { type: 'apiKey', in: 'header', name: 'Signature',
          description: 'RFC 9421 HTTP Message Signature with alg "ed25519", sent with Signature-Input. Must cover "@method", "@target-uri" and, with a body, "content-digest" (RFC 9530, sha-256 over the exact body). Must carry created, expires (at most 300 seconds later), a nonce of 16 to 128 characters used once, and keyid: the hex SHA-256 of the partner key\'s SubjectPublicKeyInfo DER.' },
        staffSession: { type: 'apiKey', in: 'cookie', name: 'staff_session' },
        personSession: { type: 'apiKey', in: 'cookie', name: 'person_session' },
      },
      schemas: {
        StaffQueue: {
          type: 'object', required: ['success', 'items'],
          properties: {
            success: { const: true },
            items: { type: 'array', items: {
              type: 'object', required: ['id', 'program', 'clientCaseId', 'status', 'responseDue'],
              properties: {
                id: { type: 'string' },
                program: { type: 'string', enum: PROGRAMS },
                clientCaseId: { type: 'string' },
                status: { type: 'string' },
                responseDue: {
                  anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }],
                  description: 'Last day of the Medicaid noncompliance notice response period for this case; null when no such deadline applies to this report.',
                },
              },
            } },
          },
        },
        ExemptionBasis: {
          type: 'object',
          required: ['id', 'label', 'claimable', 'citation'],
          properties: {
            id: { type: 'string' },
            label: { type: 'string' },
            claimable: { type: 'boolean' },
            needsStatement: { type: 'boolean' },
            citation: { type: 'string' },
          },
        },
        ReferenceData: {
          type: 'object',
          required: ['success', 'exemptionBases', 'medicaidExemptionBases'],
          properties: {
            success: { const: true },
            exemptionBases: { type: 'array', items: { $ref: '#/components/schemas/ExemptionBasis' } },
            medicaidExemptionBases: { type: 'array', items: { $ref: '#/components/schemas/ExemptionBasis' } },
          },
        },
        ActivityCertification: {
          type: 'object', additionalProperties: false,
          required: ['clientCaseId', 'activityTypeCode', 'hoursCertified', 'activityStartDate', 'activityEndDate', 'certifyingOfficialName', 'certifyingOfficialTitle'],
          properties: {
            clientCaseId: { type: 'string', example: 'C-1001' },
            program,
            activityTypeCode: { type: 'string', enum: [...ACTIVITY_COMPONENTS, ...MEDICAID_ACTIVITIES].map((c) => c.code),
              description: 'SNAP: the E&T components. Medicaid: work, community_service, work_program, educational_program.' },
            hoursCertified: { type: 'number', exclusiveMinimum: 0, maximum: 744, example: 40 },
            activityStartDate: { type: 'string', format: 'date', example: '2026-11-01', description: 'Start and end fall in the same calendar month. Send one report for each month.' },
            activityEndDate: { type: 'string', format: 'date', example: '2026-11-30' },
            certifyingOfficialName: { type: 'string' }, certifyingOfficialTitle: { type: 'string' },
            supportingEvidence: { type: 'string' },
            confirmingContact: { type: 'string', description: 'Who can confirm the hours. Required for Medicaid community_service (42 CFR 435.552(b)).' },
          },
        },
        ExemptionClaim: {
          type: 'object', additionalProperties: false,
          required: ['clientCaseId', 'exemptionBasis', 'appliesFrom', 'certifyingOfficialName', 'certifyingOfficialTitle'],
          properties: {
            clientCaseId: { type: 'string', example: 'C-1003' },
            program,
            exemptionBasis: { type: 'string', enum: [...new Set([...EXEMPTION_BASES, ...MEDICAID_EXEMPTION_BASES].filter((e) => e.claimable).map((e) => e.id))],
              description: 'Each program accepts only its own bases. A basis carries no diagnosis or category.' },
            providerStatementAttached: { type: 'boolean', description: 'Required true for the SNAP "unfit" basis and the Medicaid "medically_frail" basis.' },
            appliesFrom: { type: 'string', format: 'date' }, appliesThrough: { type: 'string', format: 'date' },
            certifyingOfficialName: { type: 'string' }, certifyingOfficialTitle: { type: 'string' },
          },
        },
        ContactPreferencesInput: {
          type: 'object',
          properties: {
            smsEnabled: { type: 'boolean' },
            smsPhone: { type: ['string', 'null'], example: '+12155550100' },
            emailEnabled: { type: 'boolean' },
            emailAddress: { type: ['string', 'null'], format: 'email' },
            mailEnabled: { type: 'boolean' },
            mailAddress: {
              type: ['object', 'null'],
              properties: {
                name: { type: 'string' },
                addressLine1: { type: 'string' },
                addressLine2: { type: ['string', 'null'] },
                city: { type: 'string' },
                state: { type: 'string', minLength: 2, maxLength: 2 },
                zip: { type: 'string', example: '19107' },
              },
            },
          },
        },
        Accepted: {
          type: 'object',
          properties: {
            success: { type: 'boolean' }, id: { type: 'string', example: 'S-31' }, status: { type: 'string', enum: ['pending_review'] },
            citation: { type: 'string' }, receivedAt: { type: 'string', format: 'date-time' }, checks: { type: 'array', items: check },
          },
        },
        Error: { type: 'object', properties: { success: { type: 'boolean' }, error: { type: 'string' }, code: { type: 'string' }, details: { type: 'array', items: { type: 'string' } }, checks: { type: 'array', items: check } } },
      },
    },
  };
}
