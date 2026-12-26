// How long a person has to answer a Medicaid work requirement notice, and to ask for a hearing. The counts come from the
// shared rules, so no page or query types them.
import {knownJurisdiction} from './medicaid-work-requirement.js';
import {citationsOf, latestSharedVersion} from './shared-rule-figures.js';

const RESPONSE_DAYS =
  'drive.parameters-json.medicaid-community-engagement-response-days.';

/**
 * The days to answer a Medicaid notice of noncompliance. The person is taken to receive it `receivedAfterDays` after its
 * date unless they show otherwise. They then have `answerWithinDays`, and the day of receipt is the first of them, so the
 * last day is `lastDayAfterNotice` days after the date on the notice (42 CFR 435.558(a)(2), (c)(4)).
 */
export function medicaidNoticeResponse(jurisdictionCode) {
  const place = knownJurisdiction(jurisdictionCode)?.split('-')[1] ?? 'us';
  const version = latestSharedVersion(
    `${RESPONSE_DAYS}${place.toLowerCase()}`,
    `${RESPONSE_DAYS}us`,
  );
  const {
    presumed_received_after_days: receivedAfterDays,
    calendar_days: answerWithinDays,
  } = version.value;
  return {
    receivedAfterDays,
    answerWithinDays,
    lastDayAfterNotice: receivedAfterDays + answerWithinDays - 1,
    citation: citationsOf(version),
  };
}

const HEARING_RULES = {
  snap: {
    id: 'snap.hearing.request-window-days',
    // 7 CFR 273.15(g) gives the household this long, counted back from the request to the action.
    jurisdictionMaySetFewer: false,
  },
  medicaid: {
    id: 'workbook.hearing-program-config.medicaid.hearing-request-window-days.us',
    // 42 CFR 431.221(d) makes this the most a jurisdiction may set, counted from the day the notice is mailed.
    jurisdictionMaySetFewer: true,
  },
};

/** The federal days to ask for a hearing. Where a jurisdiction may set fewer, the agency's own notice decides. */
export function hearingRequest(program) {
  const {id, jurisdictionMaySetFewer} = HEARING_RULES[program];
  const version = latestSharedVersion(id);
  return {
    days: version.value,
    jurisdictionMaySetFewer,
    citation: citationsOf(version),
  };
}

/** How long a person has to ask for a hearing, by program, for the resident pages. */
export function hearingRights() {
  return ['snap', 'medicaid'].map(program => ({
    program,
    ...hearingRequest(program),
  }));
}
