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
} from '@/lib/api';
import {
  clearCacheKeys,
  personConsentsCacheKey,
  personStatusCacheKey,
  staffQueueCacheKey,
} from '@/lib/cache';

const PERSON_STORAGE_KEY = 'benefits_companion_person_session';
const STAFF_STORAGE_KEY = 'benefits_companion_staff_session';
const webSessionTokens = new Map<string, string>();

async function readSessionToken(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    const inMemoryToken = webSessionTokens.get(key);
    if (inMemoryToken) return inMemoryToken;
  } else if (Platform.OS === 'ios' || Platform.OS === 'android') {
    const secureToken = await SecureStore.getItemAsync(key);
    if (secureToken) return secureToken;
  } else {
    throw new Error(`Secure session storage is unsupported on ${Platform.OS}.`);
  }

  // Migrate existing sessions once, then remove the old plaintext copy.
  const {default: AsyncStorage} =
    await import('@react-native-async-storage/async-storage');
  const legacySession = await AsyncStorage.getItem(key);
  if (!legacySession) return null;

  let token: unknown;
  try {
    const parsed: unknown = JSON.parse(legacySession);
    token =
      typeof parsed === 'object' && parsed !== null && 'token' in parsed
        ? parsed.token
        : null;
  } catch {
    token = null;
  }

  if (typeof token !== 'string' || !token) {
    await AsyncStorage.removeItem(key);
    return null;
  }

  if (Platform.OS === 'web') {
    webSessionTokens.set(key, token);
  } else {
    await SecureStore.setItemAsync(key, token);
  }
  await AsyncStorage.removeItem(key);
  return token;
}

async function writeSessionToken(key: string, token: string): Promise<void> {
  if (Platform.OS === 'web') {
    webSessionTokens.set(key, token);
    return;
  }
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    await SecureStore.setItemAsync(key, token);
    return;
  }
  throw new Error(`Secure session storage is unsupported on ${Platform.OS}.`);
}

async function removeSessionToken(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    webSessionTokens.delete(key);
  } else if (Platform.OS === 'ios' || Platform.OS === 'android') {
    await SecureStore.deleteItemAsync(key);
  } else {
    throw new Error(`Secure session storage is unsupported on ${Platform.OS}.`);
  }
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

interface AuthContextValue {
  hydrated: boolean;
  personSession: PersonSession | null;
  staffSession: StaffSession | null;
  signInPerson: (caseId: string, code: string) => Promise<PersonSession>;
  signOutPerson: () => Promise<void>;
  signInStaff: (username: string, password: string) => Promise<StaffSession>;
  signOutStaff: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({children}: {children: React.ReactNode}) {
  const [hydrated, setHydrated] = useState<boolean>(false);
  const [personSession, setPersonSession] = useState<PersonSession | null>(
    null,
  );
  const [staffSession, setStaffSession] = useState<StaffSession | null>(null);

  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        const [rawPerson, rawStaff] = await Promise.all([
          readSessionToken(PERSON_STORAGE_KEY),
          readSessionToken(STAFF_STORAGE_KEY),
        ]);

        if (rawPerson) {
          try {
            const verified = await fetchPersonSession(rawPerson);
            if (active && verified.success) {
              setPersonSession({
                caseId: verified.caseId,
                token: rawPerson,
                notice: verified.notice,
              });
            }
          } catch {
            await removeSessionToken(PERSON_STORAGE_KEY);
          }
        }

        if (rawStaff) {
          try {
            const verified = await fetchStaffSession(rawStaff);
            if (active && verified.success) {
              setStaffSession({
                user: verified.user,
                token: rawStaff,
              });
            }
          } catch {
            await removeSessionToken(STAFF_STORAGE_KEY);
          }
        }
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
      await writeSessionToken(PERSON_STORAGE_KEY, next.token);
      setPersonSession(next);
      return next;
    },
    [],
  );

  const signOutPerson = useCallback(async () => {
    const prevCaseId = personSession?.caseId;
    if (personSession?.token) {
      await personSignOut(personSession.token).catch(() => {});
    }
    setPersonSession(null);
    await removeSessionToken(PERSON_STORAGE_KEY);
    if (prevCaseId) {
      await clearCacheKeys([
        personStatusCacheKey(prevCaseId),
        personConsentsCacheKey(prevCaseId),
      ]);
    }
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
      await writeSessionToken(STAFF_STORAGE_KEY, next.token);
      setStaffSession(next);
      return next;
    },
    [],
  );

  const signOutStaff = useCallback(async () => {
    const prevUsername = staffSession?.user?.username;
    if (staffSession?.token) {
      await staffSignOut(staffSession.token).catch(() => {});
    }
    setStaffSession(null);
    await removeSessionToken(STAFF_STORAGE_KEY);
    if (prevUsername) {
      await clearCacheKeys([staffQueueCacheKey(prevUsername)]);
    }
  }, [staffSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      hydrated,
      personSession,
      staffSession,
      signInPerson,
      signOutPerson,
      signInStaff,
      signOutStaff,
    }),
    [
      hydrated,
      personSession,
      staffSession,
      signInPerson,
      signOutPerson,
      signInStaff,
      signOutStaff,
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
