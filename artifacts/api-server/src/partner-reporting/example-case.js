// A made-up case for the demonstration agency, so visitors can see the resident pages without a case or a code. The case
// is set on one fixed day. Its results, last days and limits come from the same functions that serve real cases.
import {answersNeeded, medicaidLastDay} from './answer-deadlines.js';
import {monthResult} from './monthly-results.js';
import {reportChoicesFor} from './rules.js';
import {consentNotice, personMonth, personRules} from './person-consent.js';

const TODAY = '2027-08-14';
const CASE_ID = 'EXAMPLE';
const PARTNERS = [
  {id: 1, name: 'Alder Valley Workforce Center'},
  {id: 2, name: 'Alder Community College'},
  {id: 3, name: 'Riverside Food Pantry'},
];
const agencyHours = (id, month, hours) => ({
  id,
  month,
  hours,
  program: null,
  kind: 'hours',
  source: 'Agency wage records',
  superseded_at: null,
});
const partnerHours = (id, program, activityTypeCode, hours) => ({
  id,
  hours,
  kind: 'activity',
  status: 'approved',
  partner_name: PARTNERS[0].name,
  body: {program, activityTypeCode, activityStartDate: '2027-07-06'},
});
const RECORDS = {
  agency: [agencyHours(1, '2027-06', 84), agencyHours(2, '2027-07', 20)],
  partner: [partnerHours(3, 'snap', 'EDU', 25)],
};
const NOTICES = [
  {
    program: 'snap',
    months: ['2027-07'],
    notice_date: '2027-08-09',
    received_on: null,
    last_day: '2027-08-24',
    hearing_by: '2027-11-07',
  },
  {
    program: 'medicaid',
    months: ['2027-07'],
    notice_date: '2027-08-02',
    received_on: null,
    last_day: medicaidLastDay({noticeDate: '2027-08-02'}),
    hearing_by: null,
  },
];

export function exampleCase() {
  const months = ['2027-07', '2027-06'].map(month =>
    personMonth(CASE_ID, {
      month,
      results: ['snap', 'medicaid'].map(program =>
        monthResult(program, month, RECORDS),
      ),
    }),
  );
  const received = (id, title, programs, receivedAt, status, source) => ({
    id,
    category: 'agency_record',
    title,
    programs,
    receivedAt,
    status,
    source,
  });
  return {
    success: true,
    today: TODAY,
    consents: {
      caseId: CASE_ID,
      notice: consentNotice(),
      partners: PARTNERS,
      consents: [
        {
          id: 1,
          partnerId: 1,
          partner: PARTNERS[0].name,
          status: 'active',
          startsOn: '2027-07-01',
          endsOn: '2027-12-31',
        },
      ],
    },
    status: {
      success: true,
      caseId: CASE_ID,
      months,
      overview: {
        answerDeadlines: answersNeeded(NOTICES, months, TODAY),
        rules: personRules('2027-07'),
        receivedItems: [
          received(
            'example-3',
            `Hours report from ${PARTNERS[0].name}`,
            ['SNAP'],
            '2027-08-05',
            'Accepted by staff',
            PARTNERS[0].name,
          ),
          received(
            'example-2',
            'Work or activity hours, July 2027',
            ['SNAP', 'Medicaid'],
            '2027-08-01',
            'On file with the agency',
            'Agency wage records',
          ),
          received(
            'example-1',
            'Work or activity hours, June 2027',
            ['SNAP', 'Medicaid'],
            '2027-07-01',
            'On file with the agency',
            'Agency wage records',
          ),
        ],
        missingItems: [],
        referrals: [],
      },
    },
  };
}

// A made-up school's partner account, set on the same day, so visitors can try the form that community partners use.
export const examplePartner = () => ({
  success: true,
  today: TODAY,
  person: 'Jordan Lee',
  organization: PARTNERS[1].name,
  programs: reportChoicesFor({partner_type: 'training_provider'}),
  reports: [
    {
      id: 'S-12',
      kind: 'activity',
      program: 'snap',
      clientCaseId: CASE_ID,
      hours: 25,
      from: '2027-07-06',
      status: 'approved',
      typedBy: 'Jordan Lee',
      receivedAt: '2027-08-02T14:00:00.000Z',
      reviewedAt: '2027-08-04T14:00:00.000Z',
    },
  ],
});
