/* eslint-disable @typescript-eslint/no-floating-promises -- Node's test runner returns promises for test registration. */
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  DEFAULT_MINIMUM_PASSWORD_LENGTH,
  normalizeMinimumLength,
  passwordHint,
  passwordTooShortMessage,
} from './passwordPolicy.ts';

describe('mobile password policy', () => {
  it('defaults to 8 when the service value is missing or unusable', () => {
    assert.equal(DEFAULT_MINIMUM_PASSWORD_LENGTH, 8);
    for (const bad of [undefined, null, 'x', '12', 9.5, NaN, {}]) {
      assert.equal(normalizeMinimumLength(bad), 8);
    }
  });

  it('uses the service value and holds it between 6 and 64', () => {
    assert.equal(normalizeMinimumLength(12), 12);
    assert.equal(normalizeMinimumLength(6), 6);
    assert.equal(normalizeMinimumLength(64), 64);
    assert.equal(normalizeMinimumLength(2), 6);
    assert.equal(normalizeMinimumLength(500), 64);
  });

  it('puts the live number in the hint and the message', () => {
    assert.match(passwordHint(12), /^Use at least 12 characters;/);
    assert.equal(
      passwordTooShortMessage(12),
      'Use at least 12 characters for the new password.',
    );
  });
});
