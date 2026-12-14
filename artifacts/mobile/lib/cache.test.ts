/* eslint-disable @typescript-eslint/no-floating-promises -- Node's test runner returns promises for test registration. */
import assert from 'node:assert/strict';
import {beforeEach, describe, it, mock} from 'node:test';

const storage = new Map<string, string>();
let getItemError: Error | null = null;
let setItemError: Error | null = null;
let multiRemoveError: Error | null = null;
const multiRemoveCalls: string[][] = [];

const asyncStorageMock = {
  async getItem(key: string): Promise<string | null> {
    if (getItemError) throw getItemError;
    return storage.has(key) ? (storage.get(key) ?? null) : null;
  },
  async setItem(key: string, value: string): Promise<void> {
    if (setItemError) throw setItemError;
    storage.set(key, value);
  },
  async multiRemove(keys: readonly string[]): Promise<void> {
    multiRemoveCalls.push([...keys]);
    if (multiRemoveError) throw multiRemoveError;
    for (const key of keys) {
      storage.delete(key);
    }
  },
};

mock.module('@react-native-async-storage/async-storage', {
  exports: {default: asyncStorageMock},
});

const {
  clearCacheKeys,
  personConsentsCacheKey,
  personStatusCacheKey,
  readCache,
  staffQueueCacheKey,
  writeCache,
} = await import('./cache.ts');

beforeEach(() => {
  storage.clear();
  getItemError = null;
  setItemError = null;
  multiRemoveError = null;
  multiRemoveCalls.length = 0;
});

describe('mobile cache key builders', () => {
  it('normalizes case IDs to trimmed uppercase for person status and consents keys', () => {
    assert.equal(
      personStatusCacheKey('  case-1001  '),
      'person_status:CASE-1001',
    );
    assert.equal(
      personConsentsCacheKey('\tcase-1001\n'),
      'person_consents:CASE-1001',
    );
  });

  it('normalizes staff usernames to trimmed lowercase for queue keys', () => {
    assert.equal(
      staffQueueCacheKey('  CaseWorker.One  '),
      'staff_queue:caseworker.one',
    );
  });
});

describe('writeCache and readCache', () => {
  it('stores prefixed payloads with an ISO timestamp and reads them back', async () => {
    const written = await writeCache('person_status:CASE-1', {
      status: 'active',
      verified: true,
    });

    assert.deepEqual(written.data, {status: 'active', verified: true});
    assert.equal(Number.isNaN(Date.parse(written.savedAt)), false);
    assert.equal(
      storage.has('benefits_companion_cache:person_status:CASE-1'),
      true,
    );

    const loaded = await readCache<{status: string; verified: boolean}>(
      'person_status:CASE-1',
    );
    assert.deepEqual(loaded, written);
  });

  it('preserves falsy but defined data values on round-trip', async () => {
    for (const value of [null, false, 0, '', []] as const) {
      await writeCache('falsy_key', value);
      const loaded = await readCache<unknown>('falsy_key');
      assert.ok(loaded);
      assert.deepEqual(loaded.data, value);
    }
  });

  it('returns null when the key is missing', async () => {
    assert.equal(await readCache('missing_key'), null);
  });

  it('returns null when stored content is malformed JSON or missing required fields', async () => {
    const key = 'benefits_companion_cache:bad_entry';

    storage.set(key, '{not-valid-json');
    assert.equal(await readCache('bad_entry'), null);

    storage.set(key, 'null');
    assert.equal(await readCache('bad_entry'), null);

    storage.set(key, JSON.stringify({data: {ok: true}, savedAt: 12345}));
    assert.equal(await readCache('bad_entry'), null);

    storage.set(key, JSON.stringify({savedAt: '2026-03-15T12:00:00.000Z'}));
    assert.equal(await readCache('bad_entry'), null);
  });

  it('returns null without throwing when AsyncStorage.getItem rejects', async () => {
    getItemError = new Error('storage unavailable');
    assert.equal(await readCache('any_key'), null);
  });

  it('still returns the payload without throwing when AsyncStorage.setItem rejects', async () => {
    setItemError = new Error('disk full');
    const payload = await writeCache('any_key', {count: 1});
    assert.deepEqual(payload.data, {count: 1});
    assert.equal(Number.isNaN(Date.parse(payload.savedAt)), false);
  });
});

describe('clearCacheKeys', () => {
  it('skips AsyncStorage.multiRemove when given an empty key list', async () => {
    await clearCacheKeys([]);
    assert.equal(multiRemoveCalls.length, 0);
  });

  it('removes only the specified prefixed keys and leaves other entries intact', async () => {
    await writeCache('k1', 1);
    await writeCache('k2', 2);
    await writeCache('keep', 3);

    await clearCacheKeys(['k1', 'k2']);

    assert.deepEqual(multiRemoveCalls, [
      ['benefits_companion_cache:k1', 'benefits_companion_cache:k2'],
    ]);
    assert.equal(await readCache('k1'), null);
    assert.equal(await readCache('k2'), null);
    assert.equal((await readCache<number>('keep'))?.data, 3);
  });

  it('resolves without throwing when AsyncStorage.multiRemove rejects', async () => {
    multiRemoveError = new Error('remove failed');
    await assert.doesNotReject(() => clearCacheKeys(['k1']));
  });
});
