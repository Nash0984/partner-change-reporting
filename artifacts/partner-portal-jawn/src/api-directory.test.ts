import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {parseApiSpecification} from './api-directory.ts';

void describe('parseApiSpecification', () => {
  void it('reports an unreadable error when the specification is malformed or missing paths', () => {
    const missingObject = parseApiSpecification('<html>not json</html>');
    assert.equal(missingObject.ok, false);

    const missingPaths = parseApiSpecification({
      openapi: '3.1.0',
      info: {title: 'Partner API'},
    });
    assert.equal(missingPaths.ok, false);
  });

  void it('extracts security, parameters, request-body fields, and response headers per operation', () => {
    const parsed = parseApiSpecification({
      openapi: '3.1.0',
      info: {title: 'Partner API', version: '1.0.0'},
      components: {
        schemas: {
          ActivitySubmission: {
            type: 'object',
            required: ['record', 'signature'],
            properties: {
              record: {type: 'object'},
              signature: {type: 'string'},
              note: {type: 'string'},
            },
          },
        },
      },
      paths: {
        '/v1/activity-certifications': {
          post: {
            summary: 'Submit certified activity hours',
            security: [{PartnerSignature: []}],
            parameters: [
              {
                name: 'Content-Digest',
                in: 'header',
                required: true,
                schema: {type: 'string'},
              },
            ],
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {$ref: '#/components/schemas/ActivitySubmission'},
                },
              },
            },
            responses: {
              '201': {description: 'Accepted for staff review'},
              '429': {
                description: 'Rate limited',
                headers: {'Retry-After': {schema: {type: 'integer'}}},
              },
            },
          },
        },
      },
    });

    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.operations.length, 1);
    const op = parsed.operations[0];
    assert.deepEqual(op.securitySchemes, ['PartnerSignature']);
    assert.equal(op.parameters[0]?.name, 'Content-Digest');
    assert.equal(op.parameters[0]?.required, true);
    assert.equal(op.requestBody?.required, true);
    assert.deepEqual(
      op.requestBody?.fields.map(f => `${f.name}:${f.required}`),
      ['record:true', 'signature:true', 'note:false'],
    );
    assert.deepEqual(op.responses.find(r => r.status === '429')?.headers, [
      'Retry-After',
    ]);
  });
});
