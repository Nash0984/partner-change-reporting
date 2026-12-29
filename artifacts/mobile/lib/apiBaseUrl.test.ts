/* eslint-disable @typescript-eslint/no-floating-promises -- Node's test runner returns promises for test registration. */
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {resolveApiBaseUrl} from './apiBaseUrl.ts';

describe('mobile API base URL', () => {
  it('accepts an explicit HTTP URL for local or LAN development', () => {
    assert.equal(
      resolveApiBaseUrl('http://192.168.1.25:8080/api/', undefined, false),
      'http://192.168.1.25:8080',
    );
  });

  it('adds HTTPS when configured with a hostname only', () => {
    assert.equal(
      resolveApiBaseUrl('api.example.org', undefined, false),
      'https://api.example.org',
    );
  });

  it('uses the browser origin when web has no configured API URL', () => {
    assert.equal(
      resolveApiBaseUrl(undefined, 'https://portal.example.org', true),
      'https://portal.example.org',
    );
  });

  it('keeps localhost as the native simulator default', () => {
    assert.equal(
      resolveApiBaseUrl(undefined, undefined, false),
      'http://localhost:8080',
    );
  });

  it('rejects unsupported schemes and embedded credentials', () => {
    assert.throws(
      () => resolveApiBaseUrl('ftp://api.example.org', undefined, false),
      /HTTP or HTTPS origin/,
    );
    assert.throws(
      () =>
        resolveApiBaseUrl(
          'https://user:password@api.example.org',
          undefined,
          false,
        ),
      /without credentials/,
    );
  });
});
