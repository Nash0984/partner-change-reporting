// The minimum password length from the public policy route. The server enforces the real value; this only
// feeds the hint and an early length check on the account screen.
export const DEFAULT_MINIMUM_PASSWORD_LENGTH = 8;
const FLOOR = 6;
const CEILING = 64;

// A minimum from the service, held between 6 and 64. Anything that is not a whole number gives the default.
export function normalizeMinimumLength(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return DEFAULT_MINIMUM_PASSWORD_LENGTH;
  }
  return Math.min(CEILING, Math.max(FLOOR, value));
}

export const passwordTooShortMessage = (minimumLength: number) =>
  `Use at least ${minimumLength} characters for the new password.`;

export const passwordHint = (minimumLength: number) =>
  `Use at least ${minimumLength} characters; a longer passphrase is stronger. Passwords are checked against known breached lists following NIST SP 800-63B-4.`;
