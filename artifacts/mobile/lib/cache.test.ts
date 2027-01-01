/* eslint-disable @typescript-eslint/no-floating-promises -- Node's test runner returns promises for test registration. */
import assert from 'node:assert/strict';
import {beforeEach, describe, it, mock} from 'node:test';

const storage = new Map<string, string>();
let getItemError: Error | null = null;
let setItemError: Error | null = null;
let multiRemoveError: Error | null = null;
let setItemGate: Promise<void> | null = null;
let setItemStarted: (() => void) | null = null;
const multiRemoveCalls: string[][] = [];

const asyncStorageMock = {
  async getItem(key: string): Promise<string | null> {
    if (getItemError) throw getItemError;
    return storage.has(key) ? (storage.get(key) ?? null) : null;
  },
  async setItem(key: string, value: string): Promise<void> {
    if (setItemError) throw setItemError;
    if (setItemGate) {
      setItemStarted?.();
      await setItemGate;
    }
    storage.set(key, value);
  },
  async getAllKeys(): Promise<readonly string[]> {
    return [...storage.keys()];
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
  beginCacheRequest,
  clearAllPartnerCaches,
  clearAllPersonCaches,
  clearAllStaffCaches,
  clearExpiredCaches,
  clearPersonAccountCache,
  clearCacheKeys,
  clearStaffAccountCache,
  isCacheRequestCurrent,
  personConsentsCacheKey,
  personStatusCacheKey,
  readCache,
  readCacheForRequest,
  staffQueueCacheKey,
  writeCache,
  writeCacheForRequest,
} = await import('./cache.ts');

beforeEach(() => {
  storage.clear();
  getItemError = null;
  setItemError = null;
  multiRemoveError = null;
  setItemGate = null;
  setItemStarted = null;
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

  it('rejects when AsyncStorage.multiRemove fails', async () => {
    multiRemoveError = new Error('remove failed');
    await assert.rejects(() => clearCacheKeys(['k1']), /remove failed/);
  });
});

describe('account cache sign-out transitions', () => {
  it('removes resident status and consent data and rejects late writes', async () => {
    const residentStatus = personStatusCacheKey('CASE-1001');
    const residentConsents = personConsentsCacheKey('CASE-1001');
    const anotherResidentStatus = personStatusCacheKey('CASE-2002');
    const staffQueue = staffQueueCacheKey('worker.one');
    const consentRevision = beginCacheRequest(residentConsents);

    await writeCache(residentStatus, {status: 'active'});
    await writeCache(residentConsents, {partners: ['Partner A']});
    await writeCache(anotherResidentStatus, {status: 'pending'});
    await writeCache(staffQueue, [{caseId: 'CASE-3003'}]);
    const inFlightRevision = beginCacheRequest(residentStatus);

    await clearPersonAccountCache(' case-1001 ');

    assert.equal(await readCache(residentStatus), null);
    assert.equal(await readCache(residentConsents), null);
    assert.equal(
      (await readCache<{status: string}>(anotherResidentStatus))?.data.status,
      'pending',
    );
    assert.deepEqual((await readCache(staffQueue))?.data, [
      {caseId: 'CASE-3003'},
    ]);
    assert.equal(
      isCacheRequestCurrent(residentStatus, inFlightRevision),
      false,
    );
    assert.equal(
      await writeCacheForRequest(
        residentStatus,
        {status: 'old response'},
        inFlightRevision,
      ),
      null,
    );
    assert.equal(
      await readCacheForRequest(residentStatus, inFlightRevision),
      null,
    );
    assert.equal(
      await writeCacheForRequest(
        residentConsents,
        {partners: ['old response']},
        consentRevision,
      ),
      null,
    );
    assert.equal(await readCache(personStatusCacheKey('CASE-9999')), null);
  });

  it('removes the signed-out staff queue without affecting another username', async () => {
    const signedOutQueue = staffQueueCacheKey('worker.one');
    const otherStaffQueue = staffQueueCacheKey('worker.two');
    await writeCache(signedOutQueue, [{caseId: 'CASE-1001'}]);
    await writeCache(otherStaffQueue, [{caseId: 'CASE-2002'}]);
    const inFlightRevision = beginCacheRequest(signedOutQueue);

    await clearStaffAccountCache(' WORKER.ONE ');

    assert.equal(await readCache(signedOutQueue), null);
    assert.deepEqual((await readCache(otherStaffQueue))?.data, [
      {caseId: 'CASE-2002'},
    ]);
    assert.equal(
      await writeCacheForRequest(
        signedOutQueue,
        [{caseId: 'CASE-3003'}],
        inFlightRevision,
      ),
      null,
    );
    assert.equal(await readCache(signedOutQueue), null);
  });

  it('invalidates pending requests even when persistent removal fails', async () => {
    const key = personStatusCacheKey('CASE-1001');
    const revision = beginCacheRequest(key);
    multiRemoveError = new Error('storage unavailable');

    await assert.rejects(
      () => clearPersonAccountCache('CASE-1001'),
      /storage unavailable/,
    );

    assert.equal(isCacheRequestCurrent(key, revision), false);
  });

  it('serializes sign-out removal after a write already in progress', async () => {
    const key = personStatusCacheKey('CASE-1001');
    const revision = beginCacheRequest(key);
    let releaseWrite: (() => void) | undefined;
    let markWriteStarted: (() => void) | undefined;
    const writeGate = new Promise<void>(resolve => {
      releaseWrite = resolve;
    });
    const writeStarted = new Promise<void>(resolve => {
      markWriteStarted = resolve;
    });
    setItemGate = writeGate;
    setItemStarted = () => markWriteStarted?.();

    const pendingWrite = writeCacheForRequest(
      key,
      {status: 'late write'},
      revision,
    );
    await writeStarted;
    const cleanup = clearPersonAccountCache('CASE-1001');
    releaseWrite?.();

    assert.equal(await pendingWrite, null);
    await cleanup;
    assert.equal(await readCache(key), null);
  });

  it('clears all cached records for a role when saved-session verification fails', async () => {
    const personKey = personStatusCacheKey('CASE-1001');
    const consentKey = personConsentsCacheKey('CASE-1001');
    const staffKey = staffQueueCacheKey('worker.one');
    const partnerKey = 'partner-submissions:east.mobile';

    await writeCache(personKey, {status: 'active'});
    await writeCache(consentKey, {partners: ['Partner A']});
    await writeCache(staffKey, [{caseId: 'CASE-1001'}]);
    await writeCache(partnerKey, [{id: 'sub-1'}]);

    await clearAllPersonCaches();
    assert.equal(await readCache(personKey), null);
    assert.equal(await readCache(consentKey), null);
    assert.notEqual(await readCache(staffKey), null);
    assert.notEqual(await readCache(partnerKey), null);

    await clearAllStaffCaches();
    assert.equal(await readCache(staffKey), null);
    assert.notEqual(await readCache(partnerKey), null);

    await clearAllPartnerCaches();
    assert.equal(await readCache(partnerKey), null);
  });

  it('expires cached records after one day and removes them from storage', async () => {
    const freshKey = personStatusCacheKey('CASE-1001');
    const expiredKey = personConsentsCacheKey('CASE-1001');
    const now = Date.now();
    storage.set(
      `benefits_companion_cache:${freshKey}`,
      JSON.stringify({
        data: {status: 'active'},
        savedAt: new Date(now - 60_000).toISOString(),
      }),
    );
    storage.set(
      `benefits_companion_cache:${expiredKey}`,
      JSON.stringify({
        data: {partners: ['Partner A']},
        savedAt: new Date(now - 25 * 60 * 60 * 1000).toISOString(),
      }),
    );

    await clearExpiredCaches(now);

    assert.notEqual(await readCache(freshKey), null);
    assert.equal(await readCache(expiredKey), null);
    assert.equal(storage.has(`benefits_companion_cache:${expiredKey}`), false);
  });

  it('does not return expired data when the app stays open past its cache lifetime', async () => {
    const key = staffQueueCacheKey('worker.one');
    storage.set(
      `benefits_companion_cache:${key}`,
      JSON.stringify({
        data: [{caseId: 'CASE-1001'}],
        savedAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
      }),
    );

    assert.equal(await readCache(key), null);
    assert.equal(storage.has(`benefits_companion_cache:${key}`), false);
  });
});
