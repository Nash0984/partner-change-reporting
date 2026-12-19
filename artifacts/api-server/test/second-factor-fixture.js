// Helpers that give a test's staff session a verified second factor through Better Auth's own routes: enable an
// authenticator, compute the 6 digit code the app would show, and verify it. Staff and platform routes refuse a
// session that has not passed a second factor, so a test that signs in with a password needs one of these.
import crypto from 'node:crypto';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Decode(text) {
  let bits = '';
  for (const char of text.replace(/=+$/, '').toUpperCase()) {
    const value = BASE32.indexOf(char);
    if (value < 0) throw new Error(`Not a base32 character: ${char}`);
    bits += value.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8)
    bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

// RFC 6238 with SHA-1, 6 digits and a 30 second step, which is what authenticator apps use.
export function totpCode(base32Secret, now = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 1000 / 30)));
  const hmac = crypto
    .createHmac('sha1', base32Decode(base32Secret))
    .update(counter)
    .digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    (hmac[offset + 1] << 16) |
    (hmac[offset + 2] << 8) |
    hmac[offset + 3];
  return String(binary % 1_000_000).padStart(6, '0');
}

export const secretFromUri = totpUri =>
  new URL(totpUri).searchParams.get('secret');

// The first name=value pair of every Set-Cookie header, joined into one Cookie header value.
export function cookieHeaderFrom(response) {
  const setCookies =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);
  return setCookies
    .map(line => line.split(';')[0])
    .filter(pair => !pair.endsWith('='))
    .join('; ');
}

// Enrolls an authenticator for the session in `cookie` and verifies it. `call(path, {cookie, body})` sends a
// POST to the Better Auth route and returns a fetch Response. Returns the cookie of the verified session (the
// first verification replaces the session), the secret and the backup codes.
export async function enrollSecondFactor(call, {cookie, password}) {
  const enabled = await call('/api/auth/two-factor/enable', {
    cookie,
    body: {password},
  });
  if (enabled.status !== 200)
    throw new Error(`Could not enable two-factor: ${await enabled.text()}`);
  const {totpURI, backupCodes} = await enabled.json();
  const secret = secretFromUri(totpURI);
  const verified = await call('/api/auth/two-factor/verify-totp', {
    cookie,
    body: {code: totpCode(secret)},
  });
  if (verified.status !== 200)
    throw new Error(`Could not verify the code: ${await verified.text()}`);
  return {
    cookie: cookieHeaderFrom(verified) || cookie,
    secret,
    backupCodes,
  };
}

// The same for a Better Auth instance called directly with auth.api.
export async function enrollSecondFactorWithApi(auth, {cookie, password}) {
  const enabled = await auth.api.enableTwoFactor({
    body: {password},
    headers: new Headers({cookie}),
  });
  const secret = secretFromUri(enabled.totpURI);
  const verified = await auth.api.verifyTOTP({
    body: {code: totpCode(secret)},
    headers: new Headers({cookie}),
    asResponse: true,
  });
  if (verified.status !== 200)
    throw new Error(`Could not verify the code: ${await verified.text()}`);
  return {
    cookie: cookieHeaderFrom(verified) || cookie,
    secret,
    backupCodes: enabled.backupCodes,
  };
}

// Password sign-in for a person who already has an authenticator: the password step answers with a challenge
// cookie, the code step turns it into a session. Returns the session cookie.
export async function signInWithAuthenticator(call, {email, password, secret}) {
  const first = await call('/api/auth/sign-in/email', {
    body: {email, password},
  });
  if (first.status !== 200)
    throw new Error(`Password step failed: ${await first.text()}`);
  const challenge = cookieHeaderFrom(first);
  const second = await call('/api/auth/two-factor/verify-totp', {
    cookie: challenge,
    body: {code: totpCode(secret)},
  });
  if (second.status !== 200)
    throw new Error(`Code step failed: ${await second.text()}`);
  return cookieHeaderFrom(second);
}
