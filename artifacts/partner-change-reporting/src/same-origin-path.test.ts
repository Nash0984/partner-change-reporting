/* eslint-disable @typescript-eslint/no-floating-promises -- Node's test runner returns promises for test registration. */
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {sameOriginPath} from './same-origin-path.ts';

const ORIGIN = 'https://app.example';

describe('sameOriginPath', () => {
  it('keeps ordinary paths and queries', () => {
    assert.equal(sameOriginPath('/v1/staff/cases', ORIGIN), '/v1/staff/cases');
    assert.equal(
      sameOriginPath('/v1/staff/cases?status=open&page=2', ORIGIN),
      '/v1/staff/cases?status=open&page=2',
    );
  });

  it('rejects paths that do not start with a slash', () => {
    assert.equal(sameOriginPath('v1/staff', ORIGIN), null);
    assert.equal(sameOriginPath('https://evil.example/x', ORIGIN), null);
    assert.equal(sameOriginPath('', ORIGIN), null);
  });

  it('rejects protocol-relative and browser-normalized cross-origin forms', () => {
    assert.equal(sameOriginPath('//evil.example/x', ORIGIN), null);
    assert.equal(sameOriginPath('/\\evil.example/x', ORIGIN), null);
    assert.equal(sameOriginPath('/\t/evil.example/x', ORIGIN), null);
    assert.equal(sameOriginPath('/\n/evil.example/x', ORIGIN), null);
    assert.equal(sameOriginPath('/\\/evil.example/x', ORIGIN), null);
  });

  it('rejects dot-segment paths that normalize to a protocol-relative URL', () => {
    assert.equal(sameOriginPath('/.//evil.example/x', ORIGIN), null);
    assert.equal(sameOriginPath('/%2e//evil.example/x', ORIGIN), null);
    assert.equal(sameOriginPath('/a/..//evil.example/x', ORIGIN), null);
    assert.equal(sameOriginPath('/./\\evil.example/x', ORIGIN), null);
  });
});
