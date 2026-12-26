/* eslint-disable @typescript-eslint/no-floating-promises -- Node's test runner returns promises for test registration. */
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {expeditedSnapDueDate} from './expeditedSnap.ts';

const SNAP = {expeditedService: {days: 7, authority: '7 CFR 273.2(i)'}};

describe('expedited SNAP deadline', () => {
  it('falls on the seventh calendar day after filing, whatever the hour', () => {
    for (const [filed, due] of [
      [new Date(2026, 11, 25, 0, 5), '2027-01-01'],
      [new Date(2026, 11, 25, 23, 55), '2027-01-01'],
      // Over the end of daylight saving time.
      [new Date(2026, 9, 30, 23, 30), '2026-11-06'],
    ] as const) {
      assert.equal(
        expeditedSnapDueDate({
          submittedAt: filed.toISOString(),
          screeningResults: [{}, SNAP],
        }),
        due,
      );
    }
  });

  it('is absent when no result carries it', () => {
    const submittedAt = new Date(2026, 11, 25).toISOString();
    for (const screeningResults of [[], [{}]]) {
      assert.equal(expeditedSnapDueDate({submittedAt, screeningResults}), null);
    }
  });
});
