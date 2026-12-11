import {useCallback, useEffect, useState} from 'react';
import {AppState, Platform} from 'react-native';
import {API_BASE_URL} from '@/lib/api';

interface OfflineState {
  isOffline: boolean;
  lastCheckedAt: string | null;
  recheck: () => Promise<boolean>;
}

/**
 * Tracks network/API reachability across web and native without requiring an
 * extra native binary rebuild. On web, listens to browser online/offline
 * events; on native, performs lightweight reachability checks on mount and
 * whenever the app returns to the foreground.
 */
export function useOffline(): OfflineState {
  const [isOffline, setIsOffline] = useState<boolean>(() => {
    if (
      Platform.OS === 'web' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.onLine === 'boolean'
    ) {
      return !navigator.onLine;
    }
    return false;
  });
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);

  const recheck = useCallback(async (): Promise<boolean> => {
    if (
      Platform.OS === 'web' &&
      typeof navigator !== 'undefined' &&
      navigator.onLine === false
    ) {
      setIsOffline(true);
      setLastCheckedAt(new Date().toISOString());
      return true;
    }

    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeout = controller
      ? setTimeout(() => controller.abort(), 4500)
      : null;
    try {
      const response = await fetch(`${API_BASE_URL}/v1/reference-data`, {
        method: 'GET',
        headers: {Accept: 'application/json'},
        signal: controller?.signal,
      });
      const offline = !response.ok && response.status >= 500;
      setIsOffline(offline);
      setLastCheckedAt(new Date().toISOString());
      return offline;
    } catch {
      setIsOffline(true);
      setLastCheckedAt(new Date().toISOString());
      return true;
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }, []);

  useEffect(() => {
    void recheck();

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const handleOnline = () => {
        setIsOffline(false);
        void recheck();
      };
      const handleOffline = () => {
        setIsOffline(true);
        setLastCheckedAt(new Date().toISOString());
      };
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
      return () => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      };
    }

    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void recheck();
      }
    });
    return () => {
      sub.remove();
    };
  }, [recheck]);

  return {isOffline, lastCheckedAt, recheck};
}
