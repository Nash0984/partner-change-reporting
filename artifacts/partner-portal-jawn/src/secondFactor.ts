// Helpers for the second factor screens: reading the secret from the otpauth link, and cleaning what a person types.
import type {StaffUser} from './api.ts';

// The secret key an authenticator app needs, from the otpauth link Better Auth returns.
export function totpSecretFromUri(uri: string): string {
  try {
    return new URL(uri).searchParams.get('secret') || '';
  } catch {
    return '';
  }
}

const SECRET_GROUP_SIZE = 4;

// Matches any whitespace run. Matches "JBSW Y3DP" (the space), rejects "JBSWY3DP".
// Try it: https://regex101.com/?regex=%5Cs%2B&flags=g&testString=JBSW%20Y3DP
const WHITESPACE = /\s+/g;

// Matches every group of 4 characters that has another character after it, so a space can follow the group.
// Matches "JBSW" in "JBSWY3DP" and "Y3DP" is left alone; rejects an empty or 4 character text.
// Try it: https://regex101.com/?regex=(.%7B4%7D)(%3F%3D.)&flags=g&testString=JBSWY3DP
const GROUP_BEFORE_MORE = new RegExp(`(.{${SECRET_GROUP_SIZE}})(?=.)`, 'g');

// "JBSWY3DPEHPK3PXP" becomes "JBSW Y3DP EHPK 3PXP", which is easier to read and type.
export function groupSecret(secret: string): string {
  return secret.replace(WHITESPACE, '').replace(GROUP_BEFORE_MORE, '$1 ');
}

// Matches spaces and dashes, which people add when they type or paste a code: "123 456" and "123-456".
// Rejects digits and letters.
// Try it: https://regex101.com/?regex=%5B%5Cs-%5D&flags=g&testString=123%20456
const CODE_SEPARATORS = /[\s-]/g;

// Matches exactly 6 digits. Matches "123456", rejects "12345" and "12345a".
// Try it: https://regex101.com/?regex=%5E%5Cd%7B6%7D%24&flags=&testString=123456
const SIX_DIGITS = /^\d{6}$/;

// What a person typed or pasted as a 6 digit code: spaces and dashes dropped.
export const cleanAuthenticatorCode = (text: string) =>
  text.replace(CODE_SEPARATORS, '');
export const isSixDigitCode = (text: string) =>
  SIX_DIGITS.test(cleanAuthenticatorCode(text));

// A backup code as typed: surrounding spaces dropped, case kept as shown (the service compares exactly).
export const cleanBackupCode = (text: string) => text.trim();

export function backupCodesText(codes: string[], account: string): string {
  return [
    `Backup codes for ${account}`,
    '',
    'Each code works once. Keep this file somewhere safe, apart from your phone.',
    '',
    ...codes,
    '',
  ].join('\n');
}

// True while a signed-in person still has to enter or set up a second factor.
export const secondFactorPending = (
  user: Pick<StaffUser, 'secondFactor'> | null,
): boolean =>
  Boolean(user?.secondFactor?.required && !user.secondFactor.satisfied);
