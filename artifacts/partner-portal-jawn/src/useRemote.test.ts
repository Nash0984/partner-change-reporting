/* eslint-disable @typescript-eslint/no-floating-promises -- Node's test runner returns promises for test registration. */
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {api} from './api.ts';
import {
  caseIdValid,
  formatDate,
  formatDateTime,
  RemoteRequestRunner,
  responseError,
  safeText,
} from './useRemote.ts';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

async function flushPromises() {
  await new Promise(resolve => setImmediate(resolve));
}

describe('RemoteRequestRunner', () => {
  it('keeps an earlier delayed result from replacing the latest result', async () => {
    const runner = new RemoteRequestRunner();
    const first = deferred<string[]>();
    const latest = deferred<string[]>();
    const state = {data: null as string[] | null, error: '', loading: false};
    const handlers = {
      onStart: () => {
        state.loading = true;
        state.error = '';
      },
      onSuccess: (result: string[]) => {
        state.data = result;
      },
      onFailure: (cause: unknown) => {
        state.error =
          cause instanceof Error ? cause.message : 'Could not load records.';
      },
      onSettled: () => {
        state.loading = false;
      },
    };

    let firstRequestCount = 0;
    let latestRequestCount = 0;
    let firstSignal: AbortSignal | undefined;
    const cancelFirst = runner.start(signal => {
      firstSignal = signal;
      firstRequestCount += 1;
      return first.promise;
    }, handlers);
    await flushPromises();
    assert.equal(firstRequestCount, 1);

    cancelFirst();
    assert.equal(firstSignal?.aborted, true);
    runner.start(() => {
      latestRequestCount += 1;
      return latest.promise;
    }, handlers);
    await flushPromises();
    assert.equal(latestRequestCount, 1);
    assert.equal(state.loading, true);

    latest.resolve(['new staff record']);
    await flushPromises();
    assert.deepEqual(state.data, ['new staff record']);
    assert.equal(state.loading, false);

    first.resolve(['older staff record']);
    await flushPromises();
    assert.deepEqual(state.data, ['new staff record']);
    assert.equal(state.loading, false);
  });

  it('aborts the API fetch on invalidation without exposing its rejection', async () => {
    const originalFetch = globalThis.fetch;
    const runner = new RemoteRequestRunner();
    const state = {data: null as unknown, error: '', loading: false};
    let fetchSignal: AbortSignal | null | undefined;
    globalThis.fetch = (_input, init) => {
      fetchSignal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () =>
            reject(new DOMException('The request was aborted.', 'AbortError')),
          {once: true},
        );
      });
    };

    try {
      runner.start(signal => api.queue(signal), {
        onStart: () => {
          state.loading = true;
          state.error = '';
        },
        onSuccess: result => {
          state.data = result;
        },
        onFailure: error => {
          state.error =
            error instanceof Error ? error.message : 'Could not load records.';
        },
        onSettled: () => {
          state.loading = false;
        },
      });
      await flushPromises();
      assert.ok(fetchSignal);
      assert.equal(fetchSignal.aborted, false);

      runner.invalidate();
      assert.equal(fetchSignal.aborted, true);
      await flushPromises();

      assert.equal(state.data, null);
      assert.equal(state.error, '');
      assert.equal(state.loading, true);
    } finally {
      runner.invalidate();
      globalThis.fetch = originalFetch;
    }
  });

  it('starts another load after reload invalidation and clears prior errors', async () => {
    const runner = new RemoteRequestRunner();
    const requests = [deferred<string[]>(), deferred<string[]>()];
    const state = {data: null as string[] | null, error: '', loading: false};
    const handlers = {
      onStart: () => {
        state.loading = true;
        state.error = '';
      },
      onSuccess: (result: string[]) => {
        state.data = result;
      },
      onFailure: (cause: unknown) => {
        state.error =
          cause instanceof Error ? cause.message : 'Could not load records.';
      },
      onSettled: () => {
        state.loading = false;
      },
    };
    let requestCount = 0;
    const load = () => requests[requestCount++].promise;

    runner.start(load, handlers);
    await flushPromises();
    requests[0].reject(new Error('First request failed'));
    await flushPromises();
    assert.equal(state.error, 'First request failed');
    assert.equal(state.loading, false);

    runner.invalidate();
    runner.start(load, handlers);
    await flushPromises();
    assert.equal(requestCount, 2);
    assert.equal(state.error, '');
    assert.equal(state.loading, true);

    requests[1].reject(new Error('Latest request failed'));
    await flushPromises();
    assert.equal(state.error, 'Latest request failed');
    assert.equal(state.loading, false);
  });
});

describe('formatDate', () => {
  it('returns fallback text for missing or empty values', () => {
    assert.equal(formatDate(), 'Not recorded');
    assert.equal(formatDate(undefined), 'Not recorded');
    assert.equal(formatDate(null), 'Not recorded');
    assert.equal(formatDate(''), 'Not recorded');
  });

  it('formats valid YYYY-MM-DD calendar dates without timezone drift', t => {
    // West of UTC, a date read as UTC midnight shows the day before.
    const zone = process.env.TZ;
    process.env.TZ = 'America/New_York';
    t.after(() => {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    });
    assert.match(formatDate('2026-03-15'), /15/);
    const expected = new Date(2026, 2, 15, 12).toLocaleDateString(undefined, {
      dateStyle: 'medium',
    });
    assert.equal(formatDate('2026-03-15'), expected);

    const leapExpected = new Date(2024, 1, 29, 12).toLocaleDateString(
      undefined,
      {dateStyle: 'medium'},
    );
    assert.equal(formatDate('2024-02-29'), leapExpected);
  });

  it('returns the raw string when a YYYY-MM-DD date does not exist on the calendar', () => {
    assert.equal(formatDate('2026-02-30'), '2026-02-30');
    assert.equal(formatDate('2025-02-29'), '2025-02-29');
    assert.equal(formatDate('2026-13-01'), '2026-13-01');
    assert.equal(formatDate('2026-00-10'), '2026-00-10');
  });

  it('formats valid ISO timestamps', () => {
    const iso = '2026-03-15T14:30:00Z';
    const expected = new Date(iso).toLocaleDateString(undefined, {
      dateStyle: 'medium',
    });
    assert.equal(formatDate(iso), expected);
  });

  it('returns the raw string for unparseable inputs', () => {
    assert.equal(formatDate('not-a-date'), 'not-a-date');
  });
});

describe('formatDateTime', () => {
  it('returns fallback text for missing or empty values', () => {
    assert.equal(formatDateTime(), 'Not recorded');
    assert.equal(formatDateTime(null), 'Not recorded');
    assert.equal(formatDateTime(''), 'Not recorded');
  });

  it('formats valid ISO timestamps with date and time', () => {
    const iso = '2026-03-15T14:30:00Z';
    const expected = new Date(iso).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    assert.equal(formatDateTime(iso), expected);
  });

  it('returns the raw string for unparseable inputs', () => {
    assert.equal(formatDateTime('invalid-timestamp'), 'invalid-timestamp');
  });
});

describe('safeText', () => {
  it('returns string values verbatim, including empty strings', () => {
    assert.equal(safeText('Active'), 'Active');
    assert.equal(safeText(''), '');
  });

  it('converts numbers to strings, including zero and negatives', () => {
    assert.equal(safeText(0), '0');
    assert.equal(safeText(42), '42');
    assert.equal(safeText(-7.5), '-7.5');
  });

  it('returns the default fallback for non-string, non-number values', () => {
    assert.equal(safeText(null), 'Not provided');
    assert.equal(safeText(undefined), 'Not provided');
    assert.equal(safeText(true), 'Not provided');
    assert.equal(safeText(false), 'Not provided');
    assert.equal(safeText({}), 'Not provided');
    assert.equal(safeText([]), 'Not provided');
  });

  it('uses a custom fallback when supplied', () => {
    assert.equal(safeText(null, 'Pending'), 'Pending');
    assert.equal(safeText(undefined, 'N/A'), 'N/A');
  });
});

describe('caseIdValid', () => {
  it('accepts alphanumeric and hyphen case IDs between 3 and 64 characters', () => {
    assert.equal(caseIdValid('ABC'), true);
    assert.equal(caseIdValid('CASE-1001'), true);
    assert.equal(caseIdValid('  CASE-1001  '), true);
    assert.equal(caseIdValid('a'.repeat(64)), true);
  });

  it('rejects IDs that are too short, too long, blank, or contain invalid characters', () => {
    assert.equal(caseIdValid(''), false);
    assert.equal(caseIdValid('   '), false);
    assert.equal(caseIdValid('AB'), false);
    assert.equal(caseIdValid('a'.repeat(65)), false);
    assert.equal(caseIdValid('CASE_1001'), false);
    assert.equal(caseIdValid('CASE 1001'), false);
    assert.equal(caseIdValid('CASE/1001'), false);
    assert.equal(caseIdValid('CASE@1001'), false);
  });
});

describe('responseError', () => {
  it('returns the message for Error instances and subclasses', () => {
    assert.equal(
      responseError(new Error('Server unavailable')),
      'Server unavailable',
    );
    assert.equal(
      responseError(new TypeError('Failed to fetch')),
      'Failed to fetch',
    );
  });

  it('returns a generic message for non-Error values', () => {
    const fallback = 'The request could not be completed.';
    assert.equal(responseError('plain error string'), fallback);
    assert.equal(responseError({message: 'not an Error'}), fallback);
    assert.equal(responseError(null), fallback);
    assert.equal(responseError(undefined), fallback);
    assert.equal(responseError(500), fallback);
  });
});
