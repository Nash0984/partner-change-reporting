import AsyncStorage from '@react-native-async-storage/async-storage';

const CACHE_PREFIX = 'benefits_companion_cache:';
export const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const cacheRevisions = new Map<string, number>();
let cacheOperationQueue: Promise<void> = Promise.resolve();

function serializeCacheOperation<T>(operation: () => Promise<T>): Promise<T> {
  const result = cacheOperationQueue.then(operation, operation);
  cacheOperationQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function cacheStorageKey(key: string): string {
  return `${CACHE_PREFIX}${key}`;
}

export interface CachedPayload<T> {
  data: T;
  savedAt: string;
}

export function beginCacheRequest(key: string): number {
  return cacheRevisions.get(key) ?? 0;
}

export function isCacheRequestCurrent(key: string, revision: number): boolean {
  return beginCacheRequest(key) === revision;
}

async function readCacheStorage<T>(
  key: string,
): Promise<CachedPayload<T> | null> {
  try {
    const raw = await AsyncStorage.getItem(cacheStorageKey(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedPayload<T>;
    if (
      !parsed ||
      typeof parsed.savedAt !== 'string' ||
      parsed.data === undefined
    ) {
      await AsyncStorage.multiRemove([cacheStorageKey(key)]).catch(() => {});
      return null;
    }
    const savedAt = Date.parse(parsed.savedAt);
    const age = Date.now() - savedAt;
    if (!Number.isFinite(savedAt) || age < 0 || age > CACHE_MAX_AGE_MS) {
      await AsyncStorage.multiRemove([cacheStorageKey(key)]).catch(() => {});
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function readCache<T>(key: string): Promise<CachedPayload<T> | null> {
  return serializeCacheOperation(() => readCacheStorage<T>(key));
}

export async function clearExpiredCaches(now = Date.now()): Promise<void> {
  await serializeCacheOperation(async () => {
    const allKeys = await AsyncStorage.getAllKeys().catch(() => []);
    const cacheKeys = allKeys.filter(key => key.startsWith(CACHE_PREFIX));
    const expiredKeys: string[] = [];

    for (const storageKey of cacheKeys) {
      try {
        const raw = await AsyncStorage.getItem(storageKey);
        const parsed = raw ? (JSON.parse(raw) as CachedPayload<unknown>) : null;
        const savedAt =
          parsed && typeof parsed.savedAt === 'string'
            ? Date.parse(parsed.savedAt)
            : Number.NaN;
        const age = now - savedAt;
        if (
          !parsed ||
          parsed.data === undefined ||
          !Number.isFinite(savedAt) ||
          age < 0 ||
          age > CACHE_MAX_AGE_MS
        ) {
          expiredKeys.push(storageKey);
        }
      } catch {
        expiredKeys.push(storageKey);
      }
    }

    if (expiredKeys.length > 0) {
      await AsyncStorage.multiRemove(expiredKeys).catch(() => {});
      for (const storageKey of expiredKeys) {
        const logicalKey = storageKey.slice(CACHE_PREFIX.length);
        cacheRevisions.set(logicalKey, beginCacheRequest(logicalKey) + 1);
      }
    }
  });
}

export async function readCacheForRequest<T>(
  key: string,
  revision: number,
): Promise<CachedPayload<T> | null> {
  return serializeCacheOperation(async () => {
    if (!isCacheRequestCurrent(key, revision)) return null;
    const cached = await readCacheStorage<T>(key);
    return isCacheRequestCurrent(key, revision) ? cached : null;
  });
}

export async function writeCache<T>(
  key: string,
  data: T,
): Promise<CachedPayload<T>> {
  const payload: CachedPayload<T> = {
    data,
    savedAt: new Date().toISOString(),
  };
  await serializeCacheOperation(async () => {
    await AsyncStorage.setItem(
      cacheStorageKey(key),
      JSON.stringify(payload),
    ).catch(() => {});
  });
  return payload;
}

export async function writeCacheForRequest<T>(
  key: string,
  data: T,
  revision: number,
): Promise<CachedPayload<T> | null> {
  return serializeCacheOperation(async () => {
    if (!isCacheRequestCurrent(key, revision)) return null;
    const payload: CachedPayload<T> = {
      data,
      savedAt: new Date().toISOString(),
    };
    await AsyncStorage.setItem(
      cacheStorageKey(key),
      JSON.stringify(payload),
    ).catch(() => {});
    return isCacheRequestCurrent(key, revision) ? payload : null;
  });
}

export async function clearCacheKeys(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  for (const key of keys) {
    cacheRevisions.set(key, beginCacheRequest(key) + 1);
  }
  await serializeCacheOperation(() =>
    AsyncStorage.multiRemove(keys.map(cacheStorageKey)),
  );
}

export async function clearCachedPrefixes(prefixes: string[]): Promise<void> {
  if (prefixes.length === 0) return;
  const storagePrefixes = prefixes.map(cacheStorageKey);
  await serializeCacheOperation(async () => {
    const allKeys = await AsyncStorage.getAllKeys().catch(() => []);
    const matchedStorageKeys = allKeys.filter(storageKey =>
      storagePrefixes.some(prefix => storageKey.startsWith(prefix)),
    );
    for (const storageKey of matchedStorageKeys) {
      const logicalKey = storageKey.slice(CACHE_PREFIX.length);
      cacheRevisions.set(logicalKey, beginCacheRequest(logicalKey) + 1);
    }
    if (matchedStorageKeys.length > 0) {
      await AsyncStorage.multiRemove(matchedStorageKeys).catch(() => {});
    }
  });
}

export function clearAllPersonCaches(): Promise<void> {
  return clearCachedPrefixes(['person_status:', 'person_consents:']);
}

export function clearAllStaffCaches(): Promise<void> {
  return clearCachedPrefixes(['staff_queue:']);
}

export function clearAllPartnerCaches(): Promise<void> {
  return clearCachedPrefixes(['partner-submissions:']);
}

export function clearPersonAccountCache(caseId: string): Promise<void> {
  return clearCacheKeys([
    personStatusCacheKey(caseId),
    personConsentsCacheKey(caseId),
  ]);
}

export function clearStaffAccountCache(username: string): Promise<void> {
  return clearCacheKeys([staffQueueCacheKey(username)]);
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
