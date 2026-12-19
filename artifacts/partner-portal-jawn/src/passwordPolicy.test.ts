/* eslint-disable @typescript-eslint/no-floating-promises -- Node's test runner returns promises for test registration. */
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  DEFAULT_PASSWORD_POLICY,
  normalizePasswordPolicy,
  passwordHint,
  passwordTooShortMessage,
} from './passwordPolicy.ts';

describe('password policy', () => {
  it('defaults to a minimum of 8 within 6 to 64', () => {
    assert.deepEqual(DEFAULT_PASSWORD_POLICY, {
      minimumLength: 8,
      floor: 6,
      ceiling: 64,
      default: 8,
    });
    assert.deepEqual(
      normalizePasswordPolicy(undefined),
      DEFAULT_PASSWORD_POLICY,
    );
    assert.deepEqual(normalizePasswordPolicy(null), DEFAULT_PASSWORD_POLICY);
  });

  it('uses the number the service returns', () => {
    assert.equal(
      normalizePasswordPolicy({minimumLength: 12}).minimumLength,
      12,
    );
    assert.equal(passwordHint(12), 'Use at least 12 characters.');
    assert.equal(
      passwordTooShortMessage(12),
      'Use at least 12 characters for the owner password.',
    );
  });

  it('holds the minimum between the floor and the ceiling and ignores bad values', () => {
    assert.equal(normalizePasswordPolicy({minimumLength: 2}).minimumLength, 6);
    assert.equal(
      normalizePasswordPolicy({minimumLength: 500}).minimumLength,
      64,
    );
    assert.equal(
      normalizePasswordPolicy({minimumLength: 'x' as unknown as number})
        .minimumLength,
      8,
    );
    assert.equal(
      normalizePasswordPolicy({minimumLength: 9.5}).minimumLength,
      8,
    );
  });
});
