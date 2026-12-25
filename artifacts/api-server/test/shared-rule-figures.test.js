// The release of the shared rules this portal carries, and how figures are read from it.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  MissingSharedFigure,
  SHARED_RULES_RELEASE,
  sharedFiguresOn,
} from '../src/eligibility/shared-rule-figures.js';
import {
  PHL_PROGRAM_RULES,
  SSI_INCOME_EXCLUSIONS,
} from '../src/eligibility/figures-missing-from-shared-rules.js';
import {PROGRAM_CATALOG} from '../src/eligibility/program-catalog.js';

const folder = new URL('../src/eligibility/shared-rules/', import.meta.url);
const today = sharedFiguresOn('2026-12-25');

test('the copied rules engine is the one the release was published with', () => {
  const engine = readFileSync(new URL('rule-book.js', folder), 'utf8');
  assert.equal(
    createHash('sha256').update(engine, 'utf8').digest('hex'),
    SHARED_RULES_RELEASE.engineSha256,
  );
  assert.match(SHARED_RULES_RELEASE.commit, /^[0-9a-f]{40}$/);
});

test('every copied rule still has the fingerprint the release gave it', () => {
  const {rules} = JSON.parse(
    readFileSync(new URL('release.json', folder), 'utf8'),
  );
  assert.ok(rules.length > 200);
  for (const {sha256, record} of rules) {
    assert.equal(
      createHash('sha256').update(JSON.stringify(record), 'utf8').digest('hex'),
      sha256,
      record.id,
    );
  }
});

test('a figure is read for the day of the case', () => {
  assert.equal(sharedFiguresOn('2026-12-31').ssi().individualRate, 994);
  assert.equal(sharedFiguresOn('2027-01-01').ssi().individualRate, 1029);
  assert.equal(sharedFiguresOn('2025-12-31').stateEitc('dc').ratePercent, 100);
  assert.equal(sharedFiguresOn('2026-12-31').stateEitc('dc').ratePercent, 85);
});

test('a date the release does not cover has no figure, never an old one', () => {
  for (const [day, read] of [
    ['2027-10-01', figures => figures.snap('US-PA')],
    ['2026-09-30', figures => figures.snap('US-PA')],
    ['2028-01-01', figures => figures.ssi()],
    // Open-ended in the shared rules, but replaced every year.
    ['2027-04-01', figures => figures.poverty(1, 'US-PA')],
    ['2027-07-01', figures => figures.wicMonthlyLimit(1, 'US-PA')],
    ['2026-12-25', figures => figures.medicaid('US-VI')],
  ]) {
    assert.throws(() => read(sharedFiguresOn(day)), MissingSharedFigure, day);
  }
  assert.equal(sharedFiguresOn('2027-03-31').poverty(1, 'US-PA'), 15_960);
});

test('an answer can name the shared rules behind it', () => {
  const figures = sharedFiguresOn('2026-12-25');
  figures.poverty(2, 'US-HI');
  assert.deepEqual([...figures.rulesRead].sort(), [
    'fpl.annual.each-additional-person.hawaii',
    'fpl.annual.first-person.hawaii',
  ]);
});

test('no program carries an income limit of its own', () => {
  for (const program of PROGRAM_CATALOG) {
    assert.ok(
      !Object.values(program).some(value => typeof value === 'number'),
      program.code,
    );
  }
});

test('figures still typed here agree with their official sources', () => {
  assert.deepEqual(
    [SSI_INCOME_EXCLUSIONS.general, SSI_INCOME_EXCLUSIONS.earned],
    [20, 65],
  );
  assert.equal(PHL_PROGRAM_RULES.pace.pacenetSingleIncomeLimitDollars, 33_500);
  assert.equal(today.medicaid('US-CA').chip, 317);
});
