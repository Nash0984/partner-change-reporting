export interface PersistedSession<T> {
  token: string;
  snapshot: T | null;
}

export function serializeSession<T extends {token: string}>(
  session: T,
): string {
  const {token, ...snapshot} = session;
  return JSON.stringify({version: 1, token, snapshot});
}

export function parsePersistedSession<T extends {token: string}>(
  value: string | null,
): PersistedSession<T> | null {
  if (!value) return null;

  try {
    const parsed: unknown = JSON.parse(value);
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      'token' in parsed &&
      typeof parsed.token === 'string' &&
      parsed.token.length > 0
    ) {
      const snapshot =
        'snapshot' in parsed &&
        parsed.snapshot !== null &&
        typeof parsed.snapshot === 'object' &&
        !Array.isArray(parsed.snapshot)
          ? ({...parsed.snapshot, token: parsed.token} as T)
          : null;
      return {token: parsed.token, snapshot};
    }
  } catch {
    // Older versions stored the token as a plain string.
  }

  return {token: value, snapshot: null};
}

export function isDefinitiveSessionRejection(status: number): boolean {
  return status === 401 || status === 403;
}

export function shouldRestoreSnapshotAfterError(
  status: number | null,
  hasValidSnapshot: boolean,
): boolean {
  return (
    hasValidSnapshot &&
    (status === null || !isDefinitiveSessionRejection(status))
  );
}
