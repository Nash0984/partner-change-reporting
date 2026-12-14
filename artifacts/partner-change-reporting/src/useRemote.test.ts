/* eslint-disable @typescript-eslint/no-floating-promises -- Node's test runner returns promises for test registration. */
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  caseIdValid,
  formatDate,
  formatDateTime,
  responseError,
  safeText,
} from './useRemote.ts';

describe('formatDate', () => {
  it('returns fallback text for missing or empty values', () => {
    assert.equal(formatDate(), 'Not recorded');
    assert.equal(formatDate(undefined), 'Not recorded');
    assert.equal(formatDate(null), 'Not recorded');
    assert.equal(formatDate(''), 'Not recorded');
  });

  it('formats valid YYYY-MM-DD calendar dates without timezone drift', () => {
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
