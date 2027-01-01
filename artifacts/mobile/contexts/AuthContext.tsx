import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {Platform} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {
  ApiError,
  fetchPersonSession,
  fetchStaffSession,
  personSignIn,
  personSignOut,
  staffSignIn,
  staffSignOut,
  type StaffUser,
  fetchPartnerMobileSession,
  partnerMobileSignIn,
  partnerMobileSignOut,
  type PartnerMobileUser,
} from '@/lib/api';
import {
  clearAllPartnerCaches,
  clearAllPersonCaches,
  clearAllStaffCaches,
  clearCacheKeys,
  clearPersonAccountCache,
  clearStaffAccountCache,
  clearExpiredCaches,
} from '@/lib/cache';
import {
  isDefinitiveSessionRejection,
  parsePersistedSession,
  serializeSession,
  shouldRestoreSnapshotAfterError,
} from '@/lib/sessionPersistence';

const PERSON_SECURE_STORAGE_KEY = 'person_session';
const STAFF_SECURE_STORAGE_KEY = 'staff_session';
const PARTNER_SECURE_STORAGE_KEY = 'partner_session';
const webSessionTokens = new Map<string, string>();

async function readStoredSession<T extends {token: string}>(
  secureKey: string,
): Promise<{token: string; snapshot: T | null} | null> {
  let storedValue: string | null;
  if (Platform.OS === 'web') {
    storedValue = webSessionTokens.get(secureKey) ?? null;
  } else if (Platform.OS === 'ios' || Platform.OS === 'android') {
    storedValue = await SecureStore.getItemAsync(secureKey).catch(() => null);
  } else {
    throw new Error(`Secure session storage is unsupported on ${Platform.OS}.`);
  }
  return parsePersistedSession<T>(storedValue);
}

async function storeSessionSnapshot<T extends {token: string}>(
  secureKey: string,
  session: T,
): Promise<void> {
  const serialized = serializeSession(session);
  if (Platform.OS === 'web') {
    webSessionTokens.set(secureKey, serialized);
    return;
  }
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    await SecureStore.setItemAsync(secureKey, serialized, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    return;
  }
  throw new Error(`Secure session storage is unsupported on ${Platform.OS}.`);
}

async function removeSessionToken(secureKey: string): Promise<void> {
  if (Platform.OS === 'web') {
    webSessionTokens.delete(secureKey);
    return;
  }
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    await SecureStore.deleteItemAsync(secureKey).catch(() => {});
    return;
  }
  throw new Error(`Secure session storage is unsupported on ${Platform.OS}.`);
}

export interface PersonSession {
  caseId: string;
  token: string;
  notice: string[];
}

export interface StaffSession {
  user: StaffUser;
  token: string;
}

export interface PartnerSession {
  user: PartnerMobileUser;
  token: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPersonSnapshot(
  value: unknown,
  token: string,
): value is PersonSession {
  return (
    isRecord(value) &&
    value.token === token &&
    typeof value.caseId === 'string' &&
    Array.isArray(value.notice) &&
    value.notice.every(item => typeof item === 'string')
  );
}

function isStaffSnapshot(value: unknown, token: string): value is StaffSession {
  if (!isRecord(value) || value.token !== token || !isRecord(value.user)) {
    return false;
  }
  const user = value.user;
  return (
    typeof user.username === 'string' &&
    typeof user.displayName === 'string' &&
    (user.role === 'caseworker' || user.role === 'admin') &&
    typeof user.isOwner === 'boolean' &&
    typeof user.mustChangePassword === 'boolean' &&
    Array.isArray(user.programs) &&
    typeof user.status === 'string'
  );
}

function isPartnerSnapshot(
  value: unknown,
  token: string,
): value is PartnerSession {
  if (!isRecord(value) || value.token !== token || !isRecord(value.user)) {
    return false;
  }
  const user = value.user;
  return (
    typeof user.username === 'string' &&
    typeof user.displayName === 'string' &&
    typeof user.partnerId === 'number' &&
    typeof user.organization === 'string' &&
    typeof user.status === 'string' &&
    (user.email === undefined ||
      user.email === null ||
      typeof user.email === 'string')
  );
}

interface AuthContextValue {
  hydrated: boolean;
  personSession: PersonSession | null;
  staffSession: StaffSession | null;
  partnerSession: PartnerSession | null;
  signInPerson: (caseId: string, code: string) => Promise<PersonSession>;
  signOutPerson: () => Promise<void>;
  signInStaff: (username: string, password: string) => Promise<StaffSession>;
  signOutStaff: () => Promise<void>;
  signInPartner: (email: string, password: string) => Promise<PartnerSession>;
  signOutPartner: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({children}: {children: React.ReactNode}) {
  const [hydrated, setHydrated] = useState<boolean>(false);
  const [personSession, setPersonSession] = useState<PersonSession | null>(
    null,
  );
  const [staffSession, setStaffSession] = useState<StaffSession | null>(null);
  const [partnerSession, setPartnerSession] = useState<PartnerSession | null>(
    null,
  );

  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        await clearExpiredCaches();
        const [personStored, staffStored, partnerStored] = await Promise.all([
          readStoredSession<PersonSession>(PERSON_SECURE_STORAGE_KEY),
          readStoredSession<StaffSession>(STAFF_SECURE_STORAGE_KEY),
          readStoredSession<PartnerSession>(PARTNER_SECURE_STORAGE_KEY),
        ]);
        const restorePerson = async () => {
          if (!personStored) return;
          try {
            const verified = await fetchPersonSession(personStored.token);
            if (!verified.success) {
              await Promise.all([
                removeSessionToken(PERSON_SECURE_STORAGE_KEY),
                clearAllPersonCaches(),
              ]);
              return;
            }
            const session: PersonSession = {
              caseId: verified.caseId,
              token: personStored.token,
              notice: verified.notice,
            };
            await storeSessionSnapshot(
              PERSON_SECURE_STORAGE_KEY,
              session,
            ).catch(() => {});
            if (active) setPersonSession(session);
          } catch (error) {
            if (
              error instanceof ApiError &&
              isDefinitiveSessionRejection(error.status)
            ) {
              await Promise.all([
                removeSessionToken(PERSON_SECURE_STORAGE_KEY),
                clearAllPersonCaches(),
              ]);
            } else if (
              active &&
              shouldRestoreSnapshotAfterError(
                error instanceof ApiError ? error.status : null,
                isPersonSnapshot(personStored.snapshot, personStored.token),
              )
            ) {
              setPersonSession(personStored.snapshot);
            }
          }
        };
        const restoreStaff = async () => {
          if (!staffStored) return;
          try {
            const verified = await fetchStaffSession(staffStored.token);
            if (!verified.success) {
              await Promise.all([
                removeSessionToken(STAFF_SECURE_STORAGE_KEY),
                clearAllStaffCaches(),
              ]);
              return;
            }
            const session: StaffSession = {
              user: verified.user,
              token: staffStored.token,
            };
            await storeSessionSnapshot(STAFF_SECURE_STORAGE_KEY, session).catch(
              () => {},
            );
            if (active) setStaffSession(session);
          } catch (error) {
            if (
              error instanceof ApiError &&
              isDefinitiveSessionRejection(error.status)
            ) {
              await Promise.all([
                removeSessionToken(STAFF_SECURE_STORAGE_KEY),
                clearAllStaffCaches(),
              ]);
            } else if (
              active &&
              shouldRestoreSnapshotAfterError(
                error instanceof ApiError ? error.status : null,
                isStaffSnapshot(staffStored.snapshot, staffStored.token),
              )
            ) {
              setStaffSession(staffStored.snapshot);
            }
          }
        };
        const restorePartner = async () => {
          if (!partnerStored) return;
          try {
            const verified = await fetchPartnerMobileSession(
              partnerStored.token,
            );
            if (!verified.success) {
              await Promise.all([
                removeSessionToken(PARTNER_SECURE_STORAGE_KEY),
                clearAllPartnerCaches(),
              ]);
              return;
            }
            const session: PartnerSession = {
              user: verified.user,
              token: partnerStored.token,
            };
            await storeSessionSnapshot(
              PARTNER_SECURE_STORAGE_KEY,
              session,
            ).catch(() => {});
            if (active) setPartnerSession(session);
          } catch (error) {
            if (
              error instanceof ApiError &&
              isDefinitiveSessionRejection(error.status)
            ) {
              await Promise.all([
                removeSessionToken(PARTNER_SECURE_STORAGE_KEY),
                clearAllPartnerCaches(),
              ]);
            } else if (
              active &&
              shouldRestoreSnapshotAfterError(
                error instanceof ApiError ? error.status : null,
                isPartnerSnapshot(partnerStored.snapshot, partnerStored.token),
              )
            ) {
              setPartnerSession(partnerStored.snapshot);
            }
          }
        };
        await Promise.all([restorePerson(), restoreStaff(), restorePartner()]);
      } finally {
        if (active) setHydrated(true);
      }
    }
    void restore();
    return () => {
      active = false;
    };
  }, []);

  const signInPerson = useCallback(
    async (caseId: string, code: string): Promise<PersonSession> => {
      const res = await personSignIn(caseId.trim(), code.trim());
      if (!res.sessionToken) {
        throw new Error('The server did not return a mobile session token.');
      }
      const next: PersonSession = {
        caseId: res.caseId,
        token: res.sessionToken,
        notice: res.notice,
      };
      try {
        await storeSessionSnapshot(PERSON_SECURE_STORAGE_KEY, next);
        setPersonSession(next);
      } catch {
        await personSignOut(next.token).catch(() => {});
        setPersonSession(null);
        throw new Error(
          'The sign-in could not be saved securely on this device.',
        );
      }
      return next;
    },
    [],
  );

  const signOutPerson = useCallback(async () => {
    const previousSession = personSession;
    const cacheCleanup = previousSession?.caseId
      ? clearPersonAccountCache(previousSession.caseId)
      : Promise.resolve();
    setPersonSession(null);
    const tokenCleanup = removeSessionToken(PERSON_SECURE_STORAGE_KEY);
    if (previousSession?.token) {
      void personSignOut(previousSession.token).catch(() => {});
    }
    await Promise.all([cacheCleanup, tokenCleanup]);
  }, [personSession]);

  const signInStaff = useCallback(
    async (username: string, password: string): Promise<StaffSession> => {
      const res = await staffSignIn(username.trim(), password);
      if (!res.sessionToken) {
        throw new Error(
          'The server did not return a mobile staff session token.',
        );
      }
      const next: StaffSession = {
        user: res.user,
        token: res.sessionToken,
      };
      try {
        await storeSessionSnapshot(STAFF_SECURE_STORAGE_KEY, next);
        setStaffSession(next);
      } catch {
        await staffSignOut(next.token).catch(() => {});
        setStaffSession(null);
        throw new Error(
          'The sign-in could not be saved securely on this device.',
        );
      }
      return next;
    },
    [],
  );

  const signOutStaff = useCallback(async () => {
    const previousSession = staffSession;
    const cacheCleanup = previousSession?.user?.username
      ? clearStaffAccountCache(previousSession.user.username)
      : Promise.resolve();
    setStaffSession(null);
    const tokenCleanup = removeSessionToken(STAFF_SECURE_STORAGE_KEY);
    if (previousSession?.token) {
      void staffSignOut(previousSession.token).catch(() => {});
    }
    await Promise.all([cacheCleanup, tokenCleanup]);
  }, [staffSession]);

  const signInPartner = useCallback(
    async (email: string, password: string): Promise<PartnerSession> => {
      const res = await partnerMobileSignIn(email.trim(), password);
      if (!res.sessionToken) {
        throw new Error(
          'The server did not return a mobile partner session token.',
        );
      }
      const next: PartnerSession = {user: res.user, token: res.sessionToken};
      try {
        await storeSessionSnapshot(PARTNER_SECURE_STORAGE_KEY, next);
        setPartnerSession(next);
      } catch {
        await partnerMobileSignOut(next.token).catch(() => {});
        setPartnerSession(null);
        throw new Error(
          'The sign-in could not be saved securely on this device.',
        );
      }
      return next;
    },
    [],
  );

  const signOutPartner = useCallback(async () => {
    const prevUsername = partnerSession?.user?.username;
    if (partnerSession?.token) {
      await partnerMobileSignOut(partnerSession.token).catch(() => {});
    }
    setPartnerSession(null);
    await removeSessionToken(PARTNER_SECURE_STORAGE_KEY);
    if (prevUsername) {
      await clearCacheKeys([`partner-submissions:${prevUsername}`]);
    }
  }, [partnerSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      hydrated,
      personSession,
      staffSession,
      partnerSession,
      signInPerson,
      signOutPerson,
      signInStaff,
      signOutStaff,
      signInPartner,
      signOutPartner,
    }),
    [
      hydrated,
      personSession,
      staffSession,
      partnerSession,
      signInPerson,
      signOutPerson,
      signInStaff,
      signOutStaff,
      signInPartner,
      signOutPartner,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
