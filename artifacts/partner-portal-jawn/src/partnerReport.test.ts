import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {PartnerReportChoices} from './api';
import {
  EMPTY_ANSWERS,
  refusalWords,
  reportProblems,
  reportRecord,
  type ReportAnswers,
} from './partnerReport';
import {usernameFrom} from './pages/PartnersPage';

const choices: PartnerReportChoices = {
  snap: {
    activities: [{code: 'WEX', label: 'Work experience'}],
    reasons: [{id: 'unfit', label: 'Unfit', needsStatement: true}],
  },
  medicaid: {
    activities: [{code: 'community_service', label: 'Community service'}],
    reasons: [],
  },
};
const hours: ReportAnswers = {
  ...EMPTY_ANSWERS,
  caseId: ' C-1 ',
  program: 'snap',
  activity: 'WEX',
  hours: '32.5',
  from: '2026-12-01',
  to: '2026-12-31',
  jobTitle: 'Manager',
};
const fields = (answers: ReportAnswers) =>
  reportProblems(answers, choices).map(({field}) => field);

void test('an empty form names every missing answer, in the order of the form', () => {
  assert.deepEqual(fields(EMPTY_ANSWERS), [
    'report-case',
    'report-program-snap',
    'report-hours',
    'report-from',
    'report-to',
    'report-job',
  ]);
});

void test('a full report has no problems and becomes the record the agency takes', () => {
  assert.deepEqual(fields(hours), []);
  assert.deepEqual(reportRecord(hours), {
    clientCaseId: 'C-1',
    program: 'snap',
    certifyingOfficialTitle: 'Manager',
    activityTypeCode: 'WEX',
    hoursCertified: 32.5,
    activityStartDate: '2026-12-01',
    activityEndDate: '2026-12-31',
  });
});

void test('days in two months, too many hours and a Social Security number are caught before sending', () => {
  assert.deepEqual(fields({...hours, to: '2027-01-02'}), ['report-to']);
  assert.deepEqual(fields({...hours, to: '2026-11-30'}), ['report-to']);
  assert.deepEqual(fields({...hours, hours: '745'}), ['report-hours']);
  assert.deepEqual(fields({...hours, hours: 'ten'}), ['report-hours']);
  assert.deepEqual(fields({...hours, proof: 'SSN 123-45-6789'}), [
    'report-proof',
  ]);
});

void test('Medicaid community service needs a person who can confirm it', () => {
  const service: ReportAnswers = {
    ...hours,
    program: 'medicaid',
    activity: 'community_service',
  };
  assert.deepEqual(fields(service), ['report-contact']);
  assert.deepEqual(fields({...service, contact: 'B. Lee, 555-0100'}), []);
});

void test('a reason that needs a provider statement is sent only with one', () => {
  const reason: ReportAnswers = {
    ...hours,
    kind: 'exemption',
    activity: '',
    hours: '',
    reason: 'unfit',
    to: '',
  };
  assert.deepEqual(fields(reason), ['report-statement']);
  assert.deepEqual(reportRecord({...reason, statement: true}), {
    clientCaseId: 'C-1',
    program: 'snap',
    certifyingOfficialTitle: 'Manager',
    exemptionBasis: 'unfit',
    appliesFrom: '2026-12-01',
    providerStatementAttached: true,
  });
});

void test('a refusal the form knows is told in its own words', () => {
  assert.match(refusalWords('CONSENT_REQUIRED', 'x'), /has not said yes/);
  assert.equal(refusalWords(undefined, 'Try again.'), 'Try again.');
});

void test('a partner account gets a username the server takes', () => {
  for (const email of [
    'Ana.Ruiz@example.org',
    'a@example.org',
    "pat+o'neil@example.org",
    '_x@example.org',
    `${'long'.repeat(12)}@example.org`,
  ])
    assert.match(usernameFrom(email), /^[a-z0-9][a-z0-9._-]{2,31}$/);
  assert.equal(usernameFrom('Ana.Ruiz@example.org'), 'ana.ruiz');
});
