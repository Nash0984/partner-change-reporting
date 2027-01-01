import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {AppState, Platform} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import {
  DEFAULT_THEME_ID,
  THEME_OPTIONS,
  getDesignTheme,
  isValidThemeId,
  type DesignTheme,
  type DesignThemeId,
  type DesignThemeOption,
} from '@workspace/design-tokens';
import {fetchDesignTheme, updateDesignTheme} from '@/lib/api';

const STORAGE_KEY = 'benefits_companion_design_theme';
const WORDMARK_STORAGE_KEY = 'benefits_companion_jawn_wordmark';

interface ThemeContextValue {
  themeId: DesignThemeId;
  theme: DesignTheme;
  themes: DesignThemeOption[];
  syncing: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
  jawnWordmarkEnabled: boolean | null;
  setThemeId: (nextId: DesignThemeId) => Promise<void>;
  refreshTheme: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({children}: {children: React.ReactNode}) {
  const [themeId, setThemeIdState] = useState<DesignThemeId>(DEFAULT_THEME_ID);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [jawnWordmarkEnabled, setJawnWordmarkEnabled] = useState<
    boolean | null
  >(null);

  const refreshTheme = useCallback(async () => {
    setSyncing(true);
    try {
      const data = await fetchDesignTheme();
      if (data.success) {
        if (isValidThemeId(data.themeId)) {
          setThemeIdState(data.themeId);
          await AsyncStorage.setItem(STORAGE_KEY, data.themeId);
        }
        if (typeof data.jawnWordmarkEnabled === 'boolean') {
          setJawnWordmarkEnabled(data.jawnWordmarkEnabled);
          await AsyncStorage.setItem(
            WORDMARK_STORAGE_KEY,
            String(data.jawnWordmarkEnabled),
          );
        }
        setLastSyncedAt(data.updatedAt ?? new Date().toISOString());
        setSyncError(null);
      }
    } catch (err) {
      setSyncError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the server for theme sync.',
      );
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      AsyncStorage.getItem(STORAGE_KEY),
      AsyncStorage.getItem(WORDMARK_STORAGE_KEY),
    ])
      .then(([cachedTheme, cachedWordmark]) => {
        if (active && isValidThemeId(cachedTheme)) {
          setThemeIdState(cachedTheme);
        }
        if (
          active &&
          (cachedWordmark === 'true' || cachedWordmark === 'false')
        ) {
          setJawnWordmarkEnabled(cachedWordmark === 'true');
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) {
          void refreshTheme();
        }
      });

    const sub = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        void refreshTheme();
      }
    });

    return () => {
      active = false;
      sub.remove();
    };
  }, [refreshTheme]);

  const setThemeId = useCallback(async (nextId: DesignThemeId) => {
    if (!isValidThemeId(nextId)) return;
    if (Platform.OS !== 'web') {
      Haptics.selectionAsync().catch(() => {});
    }
    setThemeIdState(nextId);
    await AsyncStorage.setItem(STORAGE_KEY, nextId).catch(() => {});
    setSyncing(true);
    try {
      const data = await updateDesignTheme(nextId);
      setLastSyncedAt(data.updatedAt ?? new Date().toISOString());
      setSyncError(null);
    } catch (err) {
      setSyncError(
        err instanceof Error
          ? err.message
          : 'Theme applied locally; server sync failed.',
      );
    } finally {
      setSyncing(false);
    }
  }, []);

  const theme = useMemo(() => getDesignTheme(themeId), [themeId]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeId,
      theme,
      themes: THEME_OPTIONS,
      syncing,
      lastSyncedAt,
      syncError,
      jawnWordmarkEnabled,
      setThemeId,
      refreshTheme,
    }),
    [
      themeId,
      theme,
      syncing,
      lastSyncedAt,
      syncError,
      jawnWordmarkEnabled,
      setThemeId,
      refreshTheme,
    ],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      themeId: DEFAULT_THEME_ID,
      theme: getDesignTheme(DEFAULT_THEME_ID),
      themes: THEME_OPTIONS,
      syncing: false,
      lastSyncedAt: null,
      syncError: null,
      jawnWordmarkEnabled: null,
      setThemeId: async () => {},
      refreshTheme: async () => {},
    };
  }
  return ctx;
}
