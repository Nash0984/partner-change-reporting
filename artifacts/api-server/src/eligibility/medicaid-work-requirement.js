// When the Medicaid work requirement starts in each jurisdiction, and where ending coverage for it is paused. Both come
// from the shared rules.
import {
  JURISDICTION_PACKAGES,
  normalizeJurisdictionCode,
} from './program-catalog.js';
import {
  activeVersions,
  citationsOf,
  latestSharedVersion,
} from './shared-rule-figures.js';

// 42 CFR 435.550 sets the requirement for the 50 jurisdictions with statehood and the District of Columbia.
const NOT_COVERED = new Set(['AS', 'GU', 'MP', 'PR', 'VI']);

// Every postal code, because a case can be in a place whose benefit limits this portal does not carry.
const PLACES = new Set(
  (
    'AK AL AR AS AZ CA CO CT DC DE FL GA GU HI IA ID IL IN KS KY LA MA MD ME MI MN MO MP MS MT NC ND NE NH NJ NM NV ' +
    'NY OH OK OR PA PR RI SC SD TN TX UT VA VI VT WA WI WV WY'
  ).split(' '),
);
const NAMES_IN_A_SENTENCE = {
  AS: 'American Samoa',
  AZ: 'Arizona',
  DC: 'the District of Columbia',
  MP: 'the Northern Mariana Islands',
  MT: 'Montana',
  NE: 'Nebraska',
  PR: 'Puerto Rico',
  VI: 'the U.S. Virgin Islands',
};
const nameOf = place =>
  NAMES_IN_A_SENTENCE[place] ??
  JURISDICTION_PACKAGES[`US-${place}`]?.name ??
  null;

const PARAMETER = 'drive.parameters-json.medicaid-community-engagement-';

/** The jurisdiction code of a real place, or null for a county name, "US" or nothing. */
export function knownJurisdiction(raw) {
  const code = normalizeJurisdictionCode(raw);
  if (code === 'US') return null;
  if (JURISDICTION_PACKAGES[code]) return code;
  const place = code.replace(/^US-/, '');
  return PLACES.has(place) ? `US-${place}` : null;
}

/**
 * The requirement in one jurisdiction. `startsOn` is null where it does not apply. `pausedThrough` is the last day an
 * application or renewal can be started and still not be denied or ended only for this requirement. Where the shared rules
 * don't say whether a jurisdiction chose that pause, `pauseOptionThrough` is the last day CMS lets one run.
 */
export function medicaidWorkRequirement(jurisdictionCode) {
  const code = knownJurisdiction(jurisdictionCode);
  const place = code ? code.split('-')[1] : '';
  const name = nameOf(place);
  if (NOT_COVERED.has(place))
    return {
      jurisdictionName: name,
      startsOn: null,
      citation: '42 CFR 435.550',
      pausedThrough: null,
      pauseCitation: null,
      pauseOptionThrough: null,
    };

  const key = place.toLowerCase();
  const start = latestSharedVersion(
    `medicaid.community-engagement.start-date.${key}`,
    `${PARAMETER}start-date.${key}`,
    `${PARAMETER}start-date.us`,
  );
  const startsOn =
    typeof start.value === 'string'
      ? start.value
      : (start.value.requirement_starts ?? start.value.start_no_later_than);
  const pause = activeVersions(
    `ontology.${key}-medicaid-work-req-adverse-action-4001`,
  ).find(version => version.value === false);
  return {
    jurisdictionName: name,
    startsOn,
    citation: citationsOf(start),
    pausedThrough: pause?.effective.to ?? null,
    pauseCitation: pause ? citationsOf(pause) : null,
    pauseOptionThrough: pause
      ? null
      : latestSharedVersion(`${PARAMETER}hold-harmless.us`).value
          .optional_through,
  };
}

/** Each case's jurisdiction: the tracked case first, then its eligibility profile, then the agency's own. */
export async function jurisdictionsOfCases(q, caseIds) {
  const rows = caseIds.length
    ? await q(
        `select c.case_id, t.jurisdiction as tracked, p.jurisdiction_code as profile,
                (select a.jurisdiction_code from agency_tenants a
                  where a.agency_key = current_setting('app.agency_key', true)) as agency
         from unnest($1::text[]) as c(case_id)
         left join tracked_cases t on t.case_id = c.case_id
         left join case_eligibility_profiles p on p.case_id = c.case_id`,
        [caseIds],
      )
    : [];
  return new Map(
    rows.map(row => [
      row.case_id,
      knownJurisdiction(row.tracked) ??
        knownJurisdiction(row.profile) ??
        knownJurisdiction(row.agency) ??
        'US',
    ]),
  );
}
