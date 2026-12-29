/* eslint-disable @typescript-eslint/no-floating-promises -- Node's test runner returns promises for test registration. */
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  isDefinitiveSessionRejection,
  parsePersistedSession,
  serializeSession,
  shouldRestoreSnapshotAfterError,
} from './sessionPersistence.ts';

interface TestSession {
  token: string;
  identity: string;
  roles: string[];
}

describe('mobile session persistence', () => {
  it('round-trips a session snapshot without duplicating its token', () => {
    const session: TestSession = {
      token: 'session-token',
      identity: 'worker.one',
      roles: ['caseworker'],
    };

    assert.deepEqual(
      parsePersistedSession<TestSession>(serializeSession(session)),
      {token: session.token, snapshot: session},
    );
  });

  it('continues to read tokens saved by older app versions', () => {
    assert.deepEqual(parsePersistedSession<TestSession>('legacy-token'), {
      token: 'legacy-token',
      snapshot: null,
    });
  });

  it('rejects malformed envelopes rather than using them as snapshots', () => {
    assert.deepEqual(parsePersistedSession<TestSession>('{not-json'), {
      token: '{not-json',
      snapshot: null,
    });
    assert.equal(parsePersistedSession<TestSession>(null), null);
  });

  it('treats only unauthorized and forbidden responses as a rejection', () => {
    assert.equal(isDefinitiveSessionRejection(401), true);
    assert.equal(isDefinitiveSessionRejection(403), true);
    assert.equal(isDefinitiveSessionRejection(500), false);
    assert.equal(isDefinitiveSessionRejection(0), false);
  });

  it('keeps a valid local session after temporary failures, not rejected credentials', () => {
    assert.equal(shouldRestoreSnapshotAfterError(null, true), true);
    assert.equal(shouldRestoreSnapshotAfterError(500, true), true);
    assert.equal(shouldRestoreSnapshotAfterError(401, true), false);
    assert.equal(shouldRestoreSnapshotAfterError(403, true), false);
    assert.equal(shouldRestoreSnapshotAfterError(null, false), false);
  });
});
