import AsyncStorage from '@react-native-async-storage/async-storage';

const CACHE_PREFIX = 'benefits_companion_cache:';

export interface CachedPayload<T> {
  data: T;
  savedAt: string;
}

export async function readCache<T>(
  key: string,
): Promise<CachedPayload<T> | null> {
  try {
    const raw = await AsyncStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedPayload<T>;
    if (
      !parsed ||
      typeof parsed.savedAt !== 'string' ||
      parsed.data === undefined
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function writeCache<T>(
  key: string,
  data: T,
): Promise<CachedPayload<T>> {
  const payload: CachedPayload<T> = {
    data,
    savedAt: new Date().toISOString(),
  };
  await AsyncStorage.setItem(
    `${CACHE_PREFIX}${key}`,
    JSON.stringify(payload),
  ).catch(() => {});
  return payload;
}

export async function clearCacheKeys(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  await AsyncStorage.multiRemove(keys.map(k => `${CACHE_PREFIX}${k}`)).catch(
    () => {},
  );
}

export function personStatusCacheKey(caseId: string): string {
  return `person_status:${caseId.trim().toUpperCase()}`;
}

export function personConsentsCacheKey(caseId: string): string {
  return `person_consents:${caseId.trim().toUpperCase()}`;
}

export function staffQueueCacheKey(username: string): string {
  return `staff_queue:${username.trim().toLowerCase()}`;
}
