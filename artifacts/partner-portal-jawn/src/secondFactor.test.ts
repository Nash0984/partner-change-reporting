/* eslint-disable @typescript-eslint/no-floating-promises -- Node's test runner returns promises for test registration. */
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  backupCodesText,
  cleanAuthenticatorCode,
  groupSecret,
  isSixDigitCode,
  secondFactorPending,
  totpSecretFromUri,
} from './secondFactor.ts';
import {qrPath} from './qrPath.ts';

const URI =
  'otpauth://totp/Partner%20Portal%20JAWN:owner%40example.gov?secret=JBSWY3DPEHPK3PXP&issuer=Partner%20Portal%20JAWN&digits=6&period=30';

describe('second factor helpers', () => {
  it('reads the secret key from the otpauth link', () => {
    assert.equal(totpSecretFromUri(URI), 'JBSWY3DPEHPK3PXP');
    assert.equal(totpSecretFromUri('not a link'), '');
    assert.equal(totpSecretFromUri('otpauth://totp/x'), '');
  });

  it('groups the key in fours so it is easy to type', () => {
    assert.equal(groupSecret('JBSWY3DPEHPK3PXP'), 'JBSW Y3DP EHPK 3PXP');
    assert.equal(groupSecret('JBSWY3'), 'JBSW Y3');
    assert.equal(groupSecret('ABCD'), 'ABCD');
    assert.equal(groupSecret(''), '');
  });

  it('accepts a 6 digit code with spaces or a dash and nothing else', () => {
    assert.equal(cleanAuthenticatorCode('123 456'), '123456');
    assert.equal(isSixDigitCode('123 456'), true);
    assert.equal(isSixDigitCode('123-456'), true);
    assert.equal(isSixDigitCode('12345'), false);
    assert.equal(isSixDigitCode('1234567'), false);
    assert.equal(isSixDigitCode('12345a'), false);
  });

  it('draws the QR code in the browser as one path with a quiet zone', () => {
    const {size, path} = qrPath(URI);
    // A version 6 or smaller QR code at level M holds this text; every version is 17 + 4 x version modules wide.
    assert.ok(size > 8 && (size - 8 - 17) % 4 === 0, `size ${size}`);
    assert.match(path, /^M\d+ \d+h1v1h-1z/);
    // The top left finder pattern: a dark module in the corner, and none inside the quiet zone.
    assert.ok(path.includes('M4 4h1v1h-1z'));
    assert.ok(!path.includes('M0 0h1v1h-1z'));
    // The text is encoded here: a second code for a different secret differs.
    assert.notEqual(qrPath(URI.replace('JBSWY3DP', 'AAAAAAAA')).path, path);
  });

  it('writes the backup codes as a plain text file', () => {
    const text = backupCodesText(
      ['aaaaa-bbbbb', 'ccccc-ddddd'],
      'owner@example.gov',
    );
    assert.ok(text.startsWith('Backup codes for owner@example.gov'));
    assert.ok(text.includes('aaaaa-bbbbb\nccccc-ddddd'));
    assert.ok(text.includes('works once'));
  });

  it('holds the portal until the session has passed a second factor', () => {
    assert.equal(secondFactorPending(null), false);
    assert.equal(secondFactorPending({}), false);
    const base = {
      required: true,
      method: null,
      authenticatorEnrolled: false,
      passkeys: 0,
    } as const;
    assert.equal(
      secondFactorPending({secondFactor: {...base, satisfied: false}}),
      true,
    );
    assert.equal(
      secondFactorPending({
        secondFactor: {...base, satisfied: true, method: 'passkey'},
      }),
      false,
    );
  });
});
