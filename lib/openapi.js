// OpenAPI 3.1 description of the live API. Served at /openapi.json.
import { ACTIVITY_COMPONENTS, EXEMPTION_BASES } from './rules.js';

const check = { type: 'object', properties: { check: { type: 'string' }, result: { type: 'string', enum: ['pass', 'flag', 'fail'] }, detail: { type: 'string' } } };
const err = (d) => ({ description: d, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } });

export function openApiSpec(origin) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Partner Change Reporting API',
      version: '0.2.0',
      description: 'Community organizations report certified work activity and time-limit exemption claims to a benefits agency. Every report waits for staff review. Synthetic demo data only.',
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
          summary: 'Claim that a client is exempt from the time limit for able-bodied adults without dependents',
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
      '/v1/staff/queue': { get: { summary: 'Review queue, highest risk first', security: [{ staffToken: [] }], responses: { 200: { description: 'Pending and recently decided reports' } } } },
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
      '/v1/staff/audit': { get: { summary: 'Last 40 audit log entries', security: [{ staffToken: [] }], responses: { 200: { description: 'Audit entries' } } } },
      '/v1/staff/reset': { post: { summary: 'Restore the demo scenario', security: [{ staffToken: [] }], responses: { 200: { description: 'Demo data restored' } } } },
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
            activityTypeCode: { type: 'string', enum: ACTIVITY_COMPONENTS.map((c) => c.code) },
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
            exemptionBasis: { type: 'string', enum: EXEMPTION_BASES.filter((e) => e.claimable).map((e) => e.id) },
            providerStatementAttached: { type: 'boolean', description: 'Required true for the "unfit" basis.' },
            appliesFrom: { type: 'string', format: 'date' }, appliesThrough: { type: 'string', format: 'date' },
            certifyingOfficialName: { type: 'string' }, certifyingOfficialTitle: { type: 'string' },
          },
        },
        Accepted: {
          type: 'object',
          properties: {
            success: { type: 'boolean' }, id: { type: 'string', example: 'S-31' }, status: { type: 'string', enum: ['pending_review'] },
            riskScore: { type: 'integer', minimum: 0, maximum: 100 }, reviewBand: { type: 'string', enum: ['Standard', 'Priority review', 'Supervisor hold'] },
            riskReasons: { type: 'array', items: { type: 'string' } }, citation: { type: 'string' }, checks: { type: 'array', items: check },
          },
        },
        Error: { type: 'object', properties: { success: { type: 'boolean' }, error: { type: 'string' }, code: { type: 'string' }, details: { type: 'array', items: { type: 'string' } }, checks: { type: 'array', items: check } } },
      },
    },
  };
}
