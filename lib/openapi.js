// OpenAPI 3.1 description of the live API. Served at /openapi.json.
import { ACTIVITY_COMPONENTS, EXEMPTION_BASES, MEDICAID_ACTIVITIES, MEDICAID_EXEMPTION_BASES, PROGRAMS } from './rules.js';

const program = { type: 'string', enum: PROGRAMS, default: 'snap',
  description: 'Leave out for SNAP. "medicaid" uses the Medicaid community engagement codes (42 CFR 435.552, 435.554(c)).' };

const check = { type: 'object', properties: { check: { type: 'string' }, result: { type: 'string', enum: ['pass', 'flag', 'fail'] }, detail: { type: 'string' } } };
const err = (d) => ({ description: d, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } });

export function openApiSpec(origin) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Partner Change Reporting API',
      version: '0.4.0',
      description: 'Community organizations report certified work activity and time-limit exemption claims to a benefits agency, for SNAP or for Medicaid community engagement. Every report waits for staff review. Every change is recorded in an audit log that cannot be quietly changed (RFC 9162 hashing, C2SP signed checkpoints).',
    },
    servers: [{ url: origin || '/' }],
    paths: {
      '/v1/activity-certifications': {
        post: {
          summary: 'Certify hours a client spent in an employment and training activity',
          security: [{ partnerKey: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ActivityCertification' } } } },
          responses: {
            201: { description: 'Accepted for staff review', content: { 'application/json': { schema: { $ref: '#/components/schemas/Accepted' } } } },
            401: err('Key missing or not valid'), 403: err('No active data sharing agreement'),
            422: err('Fields missing or activity code not approved'), 429: err('More than 100 requests this minute for this key'),
          },
        },
      },
      '/v1/exemption-claims': {
        post: {
          summary: 'Claim that a client is exempt from the SNAP time limit, or is a specified excluded individual or enrolled at least half time for Medicaid',
          security: [{ partnerKey: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ExemptionClaim' } } } },
          responses: {
            201: { description: 'Accepted for staff review', content: { 'application/json': { schema: { $ref: '#/components/schemas/Accepted' } } } },
            401: err('Key missing or not valid'), 403: err('No active data sharing agreement'),
            422: err('Basis no longer available, provider statement missing, or fields missing'), 429: err('Rate limit reached'),
          },
        },
      },
      '/v1/cases/{clientCaseId}/compliance': {
        get: {
          summary: "Read your organization's reports for one case",
          security: [{ partnerKey: [] }],
          parameters: [{ name: 'clientCaseId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Reports your organization sent for the case, and approved hours' }, 401: err('Key not valid') },
        },
      },
      '/v1/staff/queue': { get: { summary: 'Review queue: reports facing a noncompliance deadline first, nearest deadline first, then oldest first', security: [{ staffToken: [] }], responses: { 200: { description: 'Pending and recently decided reports' } } } },
      '/v1/staff/submissions/{id}/decision': {
        post: {
          summary: 'Approve or return a report',
          security: [{ staffToken: [] }],
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', example: 'S-31' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['decision'], properties: { decision: { type: 'string', enum: ['approve', 'return'] }, notes: { type: 'string' } } } } } },
          responses: { 200: { description: 'Decision recorded' }, 409: err('Already decided') },
        },
      },
      '/v1/staff/ledger/{clientCaseId}': {
        get: { summary: 'Case ledger: every benefit change checked against a documented cause', security: [{ staffToken: [] }],
          parameters: [{ name: 'clientCaseId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Ledger rows with results' } } },
      },
      '/v1/staff/audit': { get: { summary: 'Last 40 audit log entries, with a check of every entry hash and of the latest signed checkpoint', security: [{ staffToken: [] }], responses: { 200: { description: 'Audit entries' } } } },
      '/v1/staff/reset': { post: { summary: 'Restore the demo scenario', security: [{ staffToken: [] }], responses: { 200: { description: 'Demo data restored' } } } },
      '/v1/audit-log/checkpoint': {
        get: { summary: 'Latest signed audit log checkpoint, as a C2SP signed note. Public, so anyone can keep copies and compare later.',
          responses: { 200: { description: 'Signed checkpoint', content: { 'text/plain': { schema: { type: 'string' } } } }, 404: err('No checkpoint yet') } },
      },
      '/v1/health': { get: { summary: 'Database connection check', responses: { 200: { description: 'Connected' } } } },
    },
    components: {
      securitySchemes: {
        partnerKey: { type: 'apiKey', in: 'header', name: 'X-Partner-API-Key' },
        staffToken: { type: 'apiKey', in: 'header', name: 'X-Staff-Token' },
      },
      schemas: {
        ActivityCertification: {
          type: 'object',
          required: ['clientCaseId', 'activityTypeCode', 'hoursCertified', 'activityStartDate', 'activityEndDate', 'certifyingOfficialName', 'certifyingOfficialTitle'],
          properties: {
            clientCaseId: { type: 'string', example: 'C-1001' },
            program,
            activityTypeCode: { type: 'string', enum: [...ACTIVITY_COMPONENTS, ...MEDICAID_ACTIVITIES].map((c) => c.code),
              description: 'SNAP: the E&T components. Medicaid: work, community_service, work_program, educational_program.' },
            hoursCertified: { type: 'number', exclusiveMinimum: 0, maximum: 744, example: 40 },
            activityStartDate: { type: 'string', format: 'date', example: '2026-11-01' },
            activityEndDate: { type: 'string', format: 'date', example: '2026-11-30' },
            certifyingOfficialName: { type: 'string' }, certifyingOfficialTitle: { type: 'string' },
            supportingEvidence: { type: 'string' },
          },
        },
        ExemptionClaim: {
          type: 'object',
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
