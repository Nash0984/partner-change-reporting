import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {Platform} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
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

const PERSON_STORAGE_KEY = 'benefits_companion_person_session';
const STAFF_STORAGE_KEY = 'benefits_companion_staff_session';
const PARTNER_STORAGE_KEY = 'benefits_companion_partner_session';
const PERSON_SECURE_STORAGE_KEY = 'person_session';
const STAFF_SECURE_STORAGE_KEY = 'staff_session';
const PARTNER_SECURE_STORAGE_KEY = 'partner_session';
const webSessionTokens = new Map<string, string>();

function tokenFromLegacy(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {token?: unknown};
    return typeof parsed?.token === 'string' ? parsed.token : null;
  } catch {
    return null;
  }
}

async function readSessionToken(
  secureKey: string,
  legacyKey: string,
): Promise<{token: string | null; needsMigration: boolean}> {
  if (Platform.OS === 'web') {
    const token = webSessionTokens.get(secureKey) ?? null;
    await AsyncStorage.removeItem(legacyKey);
    return {token, needsMigration: false};
  }
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
    throw new Error(`Secure session storage is unsupported on ${Platform.OS}.`);
  }
  const secureToken = await SecureStore.getItemAsync(secureKey).catch(
    () => null,
  );
  if (secureToken) {
    await AsyncStorage.removeItem(legacyKey);
    return {token: secureToken, needsMigration: false};
  }
  const legacyRaw = await AsyncStorage.getItem(legacyKey);
  const token = tokenFromLegacy(legacyRaw);
  if (!token) {
    if (legacyRaw !== null) await AsyncStorage.removeItem(legacyKey);
    return {token: null, needsMigration: false};
  }
  return {token, needsMigration: true};
}

async function storeSessionToken(
  secureKey: string,
  legacyKey: string,
  token: string,
): Promise<void> {
  if (Platform.OS === 'web') {
    webSessionTokens.set(secureKey, token);
    await AsyncStorage.removeItem(legacyKey);
    return;
  }
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    await SecureStore.setItemAsync(secureKey, token, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    await AsyncStorage.removeItem(legacyKey);
    return;
  }
  throw new Error(`Secure session storage is unsupported on ${Platform.OS}.`);
}

async function removeSessionToken(
  secureKey: string,
  legacyKey: string,
): Promise<void> {
  if (Platform.OS === 'web') {
    webSessionTokens.delete(secureKey);
    await AsyncStorage.removeItem(legacyKey).catch(() => {});
    return;
  }
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    await SecureStore.deleteItemAsync(secureKey).catch(() => {});
    await AsyncStorage.removeItem(legacyKey).catch(() => {});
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
        const [personSaved, staffSaved, partnerSaved] = await Promise.all([
          readSessionToken(PERSON_SECURE_STORAGE_KEY, PERSON_STORAGE_KEY),
          readSessionToken(STAFF_SECURE_STORAGE_KEY, STAFF_STORAGE_KEY),
          readSessionToken(PARTNER_SECURE_STORAGE_KEY, PARTNER_STORAGE_KEY),
        ]);
        const restorePerson = async () => {
          if (!personSaved.token) return;
          try {
            const verified = await fetchPersonSession(personSaved.token);
            if (!verified.success) {
              await Promise.all([
                removeSessionToken(
                  PERSON_SECURE_STORAGE_KEY,
                  PERSON_STORAGE_KEY,
                ),
                clearAllPersonCaches(),
              ]);
              return;
            }
            if (personSaved.needsMigration)
              await storeSessionToken(
                PERSON_SECURE_STORAGE_KEY,
                PERSON_STORAGE_KEY,
                personSaved.token,
              );
            if (active)
              setPersonSession({
                caseId: verified.caseId,
                token: personSaved.token,
                notice: verified.notice,
              });
          } catch {
            await Promise.all([
              removeSessionToken(PERSON_SECURE_STORAGE_KEY, PERSON_STORAGE_KEY),
              clearAllPersonCaches(),
            ]);
          }
        };
        const restoreStaff = async () => {
          if (!staffSaved.token) return;
          try {
            const verified = await fetchStaffSession(staffSaved.token);
            if (!verified.success) {
              await Promise.all([
                removeSessionToken(STAFF_SECURE_STORAGE_KEY, STAFF_STORAGE_KEY),
                clearAllStaffCaches(),
              ]);
              return;
            }
            if (staffSaved.needsMigration)
              await storeSessionToken(
                STAFF_SECURE_STORAGE_KEY,
                STAFF_STORAGE_KEY,
                staffSaved.token,
              );
            if (active)
              setStaffSession({
                user: verified.user,
                token: staffSaved.token,
              });
          } catch {
            await Promise.all([
              removeSessionToken(STAFF_SECURE_STORAGE_KEY, STAFF_STORAGE_KEY),
              clearAllStaffCaches(),
            ]);
          }
        };
        const restorePartner = async () => {
          if (!partnerSaved.token) return;
          try {
            const verified = await fetchPartnerMobileSession(
              partnerSaved.token,
            );
            if (!verified.success) {
              await Promise.all([
                removeSessionToken(
                  PARTNER_SECURE_STORAGE_KEY,
                  PARTNER_STORAGE_KEY,
                ),
                clearAllPartnerCaches(),
              ]);
              return;
            }
            if (partnerSaved.needsMigration)
              await storeSessionToken(
                PARTNER_SECURE_STORAGE_KEY,
                PARTNER_STORAGE_KEY,
                partnerSaved.token,
              );
            if (active)
              setPartnerSession({
                user: verified.user,
                token: partnerSaved.token,
              });
          } catch {
            await Promise.all([
              removeSessionToken(
                PARTNER_SECURE_STORAGE_KEY,
                PARTNER_STORAGE_KEY,
              ),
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
        await storeSessionToken(
          PERSON_SECURE_STORAGE_KEY,
          PERSON_STORAGE_KEY,
          next.token,
        );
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
    const tokenCleanup = removeSessionToken(
      PERSON_SECURE_STORAGE_KEY,
      PERSON_STORAGE_KEY,
    );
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
        await storeSessionToken(
          STAFF_SECURE_STORAGE_KEY,
          STAFF_STORAGE_KEY,
          next.token,
        );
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
    const tokenCleanup = removeSessionToken(
      STAFF_SECURE_STORAGE_KEY,
      STAFF_STORAGE_KEY,
    );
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
        await storeSessionToken(
          PARTNER_SECURE_STORAGE_KEY,
          PARTNER_STORAGE_KEY,
          next.token,
        );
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
    await removeSessionToken(PARTNER_SECURE_STORAGE_KEY, PARTNER_STORAGE_KEY);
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
