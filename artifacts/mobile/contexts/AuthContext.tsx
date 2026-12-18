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
  fetchPersonSession,
  fetchStaffSession,
  personSignIn,
  personSignOut,
  staffSignIn,
  staffSignOut,
  type StaffUser,
  changePartnerMobilePassword,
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
} from '@/lib/cache';

const PERSON_SECURE_STORAGE_KEY = 'person_session';
const STAFF_SECURE_STORAGE_KEY = 'staff_session';
const PARTNER_SECURE_STORAGE_KEY = 'partner_session';
const webSessionTokens = new Map<string, string>();

async function readSessionToken(secureKey: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return webSessionTokens.get(secureKey) ?? null;
  }
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
    throw new Error(`Secure session storage is unsupported on ${Platform.OS}.`);
  }
  return SecureStore.getItemAsync(secureKey).catch(() => null);
}

async function storeSessionToken(
  secureKey: string,
  token: string,
): Promise<void> {
  if (Platform.OS === 'web') {
    webSessionTokens.set(secureKey, token);
    return;
  }
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    await SecureStore.setItemAsync(secureKey, token, {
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

interface AuthContextValue {
  hydrated: boolean;
  personSession: PersonSession | null;
  staffSession: StaffSession | null;
  partnerSession: PartnerSession | null;
  signInPerson: (caseId: string, code: string) => Promise<PersonSession>;
  signOutPerson: () => Promise<void>;
  signInStaff: (username: string, password: string) => Promise<StaffSession>;
  signOutStaff: () => Promise<void>;
  signInPartner: (
    username: string,
    password: string,
  ) => Promise<PartnerSession>;
  signOutPartner: () => Promise<void>;
  changePartnerPassword: (
    currentPassword: string,
    newPassword: string,
  ) => Promise<void>;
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
        const [personToken, staffToken, partnerToken] = await Promise.all([
          readSessionToken(PERSON_SECURE_STORAGE_KEY),
          readSessionToken(STAFF_SECURE_STORAGE_KEY),
          readSessionToken(PARTNER_SECURE_STORAGE_KEY),
        ]);
        const restorePerson = async () => {
          if (!personToken) return;
          try {
            const verified = await fetchPersonSession(personToken);
            if (!verified.success) {
              await Promise.all([
                removeSessionToken(PERSON_SECURE_STORAGE_KEY),
                clearAllPersonCaches(),
              ]);
              return;
            }
            if (active)
              setPersonSession({
                caseId: verified.caseId,
                token: personToken,
                notice: verified.notice,
              });
          } catch {
            await Promise.all([
              removeSessionToken(PERSON_SECURE_STORAGE_KEY),
              clearAllPersonCaches(),
            ]);
          }
        };
        const restoreStaff = async () => {
          if (!staffToken) return;
          try {
            const verified = await fetchStaffSession(staffToken);
            if (!verified.success) {
              await Promise.all([
                removeSessionToken(STAFF_SECURE_STORAGE_KEY),
                clearAllStaffCaches(),
              ]);
              return;
            }
            if (active)
              setStaffSession({
                user: verified.user,
                token: staffToken,
              });
          } catch {
            await Promise.all([
              removeSessionToken(STAFF_SECURE_STORAGE_KEY),
              clearAllStaffCaches(),
            ]);
          }
        };
        const restorePartner = async () => {
          if (!partnerToken) return;
          try {
            const verified = await fetchPartnerMobileSession(partnerToken);
            if (!verified.success) {
              await Promise.all([
                removeSessionToken(PARTNER_SECURE_STORAGE_KEY),
                clearAllPartnerCaches(),
              ]);
              return;
            }
            if (active)
              setPartnerSession({
                user: verified.user,
                token: partnerToken,
              });
          } catch {
            await Promise.all([
              removeSessionToken(PARTNER_SECURE_STORAGE_KEY),
              clearAllPartnerCaches(),
            ]);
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
        await storeSessionToken(PERSON_SECURE_STORAGE_KEY, next.token);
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
        await storeSessionToken(STAFF_SECURE_STORAGE_KEY, next.token);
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
    async (username: string, password: string): Promise<PartnerSession> => {
      const res = await partnerMobileSignIn(username.trim(), password);
      if (!res.sessionToken) {
        throw new Error(
          'The server did not return a mobile partner session token.',
        );
      }
      const next: PartnerSession = {user: res.user, token: res.sessionToken};
      try {
        await storeSessionToken(PARTNER_SECURE_STORAGE_KEY, next.token);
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

  const changePartnerPasswordInSession = useCallback(
    async (currentPassword: string, newPassword: string) => {
      if (!partnerSession?.token) {
        throw new Error('Sign in again before changing your password.');
      }
      await changePartnerMobilePassword(
        partnerSession.token,
        currentPassword,
        newPassword,
      );
      const verified = await fetchPartnerMobileSession(partnerSession.token);
      setPartnerSession({...partnerSession, user: verified.user});
    },
    [partnerSession],
  );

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
      changePartnerPassword: changePartnerPasswordInSession,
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
      changePartnerPasswordInSession,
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
