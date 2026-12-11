import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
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
          AsyncStorage.getItem(PERSON_STORAGE_KEY),
          AsyncStorage.getItem(STAFF_STORAGE_KEY),
        ]);

        if (rawPerson) {
          try {
            const parsed = JSON.parse(rawPerson) as PersonSession;
            if (parsed?.token) {
              const verified = await fetchPersonSession(parsed.token);
              if (active && verified.success) {
                setPersonSession({
                  caseId: verified.caseId,
                  token: parsed.token,
                  notice: verified.notice,
                });
              }
            }
          } catch {
            await AsyncStorage.removeItem(PERSON_STORAGE_KEY);
          }
        }

        if (rawStaff) {
          try {
            const parsed = JSON.parse(rawStaff) as StaffSession;
            if (parsed?.token) {
              const verified = await fetchStaffSession(parsed.token);
              if (active && verified.success) {
                setStaffSession({
                  user: verified.user,
                  token: parsed.token,
                });
              }
            }
          } catch {
            await AsyncStorage.removeItem(STAFF_STORAGE_KEY);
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
      setPersonSession(next);
      await AsyncStorage.setItem(PERSON_STORAGE_KEY, JSON.stringify(next));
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
    await AsyncStorage.removeItem(PERSON_STORAGE_KEY);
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
      setStaffSession(next);
      await AsyncStorage.setItem(STAFF_STORAGE_KEY, JSON.stringify(next));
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
    await AsyncStorage.removeItem(STAFF_STORAGE_KEY);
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
