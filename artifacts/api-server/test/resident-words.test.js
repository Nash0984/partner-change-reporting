// The resident pages explain the hours rule in plain words. Every code in the rules has words, and none is left over.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVITY_COMPONENTS,
  EXEMPTION_BASES,
  MEDICAID_ACTIVITIES,
  MEDICAID_EXEMPTION_BASES,
} from '../src/partner-reporting/rules.js';
import {REASON_WORDS} from '../../partner-portal-jawn/src/partnerReport.ts';
import {
  HOURS_THAT_COUNT,
  REASONS_HOURS_MAY_NOT_APPLY,
  daysLeftInWords,
  monthsInWords,
} from '../../partner-portal-jawn/src/residentWords.ts';

const claimable = bases =>
  bases.filter(basis => basis.claimable).map(({id}) => id);
const sameCodes = (words, codes) =>
  assert.deepEqual(Object.keys(words).sort(), [...codes].sort());

test('every activity and reason in the rules has plain words', () => {
  sameCodes(
    HOURS_THAT_COUNT.snap,
    ACTIVITY_COMPONENTS.map(({code}) => code),
  );
  sameCodes(
    HOURS_THAT_COUNT.medicaid,
    MEDICAID_ACTIVITIES.map(({code}) => code),
  );
  sameCodes(REASONS_HOURS_MAY_NOT_APPLY.snap, claimable(EXEMPTION_BASES));
  sameCodes(
    REASONS_HOURS_MAY_NOT_APPLY.medicaid,
    claimable(MEDICAID_EXEMPTION_BASES),
  );
});

test('every reason in the rules has plain words on the partner form', () => {
  sameCodes(
    REASON_WORDS,
    new Set([
      ...claimable(EXEMPTION_BASES),
      ...claimable(MEDICAID_EXEMPTION_BASES),
    ]),
  );
});

test('the words residents read leave out the terms in the regulations', () => {
  const words = [HOURS_THAT_COUNT, REASONS_HOURS_MAY_NOT_APPLY]
    .flatMap(byProgram => Object.values(byProgram))
    .flatMap(Object.values)
    .join(' ');
  assert.doesNotMatch(
    words,
    /exempt|qualifying|good cause|community engagement|medically frail|CFR/i,
  );
});

test('days left and lists of months read as sentences', () => {
  assert.equal(daysLeftInWords(12), '12 days left');
  assert.equal(daysLeftInWords(1), 'Tomorrow is the last day');
  assert.equal(daysLeftInWords(0), 'Today is the last day');
  assert.equal(daysLeftInWords(-1), 'This day has passed');
  assert.equal(monthsInWords(['2027-07']), 'July 2027');
  assert.equal(
    monthsInWords(['2027-07', '2027-08']),
    'July 2027 and August 2027',
  );
  assert.equal(
    monthsInWords(['2027-07', '2027-08', '2027-09']),
    'July 2027, August 2027, and September 2027',
  );
});
