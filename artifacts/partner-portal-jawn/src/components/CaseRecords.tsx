// Every record a renewal check reads for one case, and the way to stop using one that is wrong or a duplicate.
import {useState, type ReactNode} from 'react';
import {
  api,
  type AgencyEligibilityFact,
  type AgencyFactFieldSchema,
  type CaseEligibilitySources,
  type EligibilityCatalogResponse,
  type EligibilityProfileVersion,
} from '../api';
import {DateText, Notice, Panel, tagClass} from '../components';
import {monthInWords, PROGRAM_NAMES} from '../residentWords';
import {
  inDollars,
  personInWords,
  profileValueInWords,
  PROFILE_LABELS,
  type ExemptionLabels,
  type ProfileField,
} from './eligibilityWords';
import {nameInWords} from './RecordDetails';
import {ReplaceRecordDialog, type Replacement} from './ReplaceRecordDialog';

const inUse = ({status}: EligibilityProfileVersion) => status !== 'superseded';

/** Versions of the household facts that wait for someone to choose one. Empty when there is nothing to choose. */
export const versionsToChoose = (sources: CaseEligibilitySources) => {
  const open = sources.profileVersions.filter(inUse);
  return open.length > 1 || open.some(({status}) => status === 'pending_review')
    ? // The API sends the newest first. The version in use now is the one to compare with.
      open.sort(
        (a, b) => Number(b.status === 'active') - Number(a.status === 'active'),
      )
    : [];
};

const signature = ({factValue}: AgencyEligibilityFact) =>
  JSON.stringify(
    Object.entries(factValue ?? {}).sort(([a], [b]) => a.localeCompare(b)),
  );

/** Codes of agency facts with two verified records that say different things. */
function factsThatDisagree(facts: AgencyEligibilityFact[]): Set<string> {
  const said = new Map<string, Set<string>>();
  for (const fact of facts)
    if (fact.verificationStatus === 'verified' && fact.reliable)
      said.set(
        fact.factCode,
        (said.get(fact.factCode) ?? new Set()).add(signature(fact)),
      );
  return new Set(
    [...said].filter(([, values]) => values.size > 1).map(([code]) => code),
  );
}

function factValueInWords(
  field: AgencyFactFieldSchema | undefined,
  value: unknown,
): string {
  if (typeof value === 'number' && field?.unit) {
    if (field.unit === 'basis_points')
      return `${(value / 100).toLocaleString('en-US', {maximumFractionDigits: 2})}%`;
    return inDollars(field.unit === 'cents' ? value / 100 : value);
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (value === null || value === undefined) return 'Not recorded';
  return typeof value === 'number'
    ? value.toLocaleString('en-US')
    : String(value);
}

export function ChooseVersion({
  caseId,
  versions,
  jurisdictions,
  onSaved,
  onFailed,
}: {
  caseId: string;
  versions: EligibilityProfileVersion[];
  jurisdictions: EligibilityCatalogResponse['jurisdictions'];
  onSaved: (message: string) => void;
  onFailed: () => void;
}) {
  const [chosen, setChosen] = useState<Replacement | null>(null);
  const differing = (Object.keys(PROFILE_LABELS) as ProfileField[]).filter(
    name =>
      new Set(versions.map(({profileData}) => profileData?.[name] ?? null))
        .size > 1,
  );
  const nameOf = ({status}: EligibilityProfileVersion) =>
    status === 'active' ? 'In use now' : 'Waiting for a choice';
  return (
    <Panel
      title="Choose which household facts to use"
      subtitle="No program can be settled until one version is left. These are the answers that differ."
      testId="panel-profile-versions"
    >
      <div
        className="usa-table-container--scrollable"
        tabIndex={0}
        role="region"
        aria-label="Versions of the household facts"
      >
        <table
          className="usa-table usa-table--borderless staff-table"
          data-testid="table-profile-versions"
        >
          <thead>
            <tr>
              <th scope="col">Answer</th>
              {versions.map(version => (
                <th
                  scope="col"
                  key={version.id}
                  data-testid={`row-profile-version-${version.id}`}
                >
                  {nameOf(version)}
                  <span className="staff-table__under">
                    {personInWords(version.recordedBy)},{' '}
                    <DateText value={version.recordedAt} />
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {differing.map(name => (
              <tr key={name}>
                <th scope="row">{PROFILE_LABELS[name]}</th>
                {versions.map(({id, profileData}) => (
                  <td key={id}>
                    {profileValueInWords(
                      name,
                      profileData?.[name],
                      jurisdictions,
                    )}
                  </td>
                ))}
              </tr>
            ))}
            {versions.length > 1 && (
              <tr>
                <th scope="row">Your choice</th>
                {versions.map(version => (
                  <td key={version.id}>
                    <button
                      type="button"
                      className="usa-button usa-button--outline"
                      onClick={() =>
                        setChosen({
                          title: 'Use this version of the household facts?',
                          description: `Case ${caseId} will use the facts saved by ${personInWords(version.recordedBy)}. The other ${versions.length === 2 ? 'version stays' : 'versions stay'} in the case history.`,
                          confirmLabel: 'Use this version',
                          done: 'The household facts are settled. You can check the renewal now.',
                          save: async reason => {
                            for (const other of versions)
                              if (other.id !== version.id)
                                await api.supersedeProfileVersion(
                                  caseId,
                                  other.id,
                                  reason,
                                );
                          },
                        })
                      }
                      data-testid={`button-use-version-${version.id}`}
                    >
                      Use this version
                      <span className="usa-sr-only">
                        , {nameOf(version).toLowerCase()}, saved by{' '}
                        {personInWords(version.recordedBy)}
                      </span>
                    </button>
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {chosen && (
        <ReplaceRecordDialog
          replacement={chosen}
          onSaved={message => {
            setChosen(null);
            onSaved(message);
          }}
          onFailed={onFailed}
          onClose={() => setChosen(null)}
        />
      )}
    </Panel>
  );
}

type CaseRecord = {
  id: string;
  testId: string;
  name: string;
  program: string;
  /** What the record says. */
  says?: ReactNode;
  source: string;
  by?: string;
  date: string;
  state: {label: string; tone: string};
  stopped?: {by?: string | null; at: string; reason?: string | null};
  /** Null when this record already does not count. */
  stop: ((reason: string) => Promise<unknown>) | null;
};

const USED = {label: 'In use', tone: 'approved'};
const NOT_USED = {label: 'Not used', tone: ''};
const FACT_STATES: Record<string, CaseRecord['state']> = {
  verified: USED,
  unverified: {label: 'Not verified', tone: 'pending'},
  conflicting: {label: 'Does not match', tone: 'returned'},
  stale: {label: 'Out of date', tone: 'pending'},
  missing: {label: 'Missing', tone: 'pending'},
  superseded: NOT_USED,
};

function recordsOf(
  sources: CaseEligibilitySources,
  catalog: EligibilityCatalogResponse,
  labels: ExemptionLabels,
  disagree: Set<string>,
): Array<{title: string; testId: string; rows: CaseRecord[]}> {
  const {caseId} = sources;
  const programLabel = (key: string | null, none: string) =>
    key
      ? (catalog.programs.find(
          ({key: one, code}) => one === key || code === key,
        )?.label ?? key)
      : none;
  const stopped = (
    at: string | null | undefined,
    by?: string | null,
    reason?: string | null,
  ) => (at ? {at, by, reason} : undefined);

  const facts = sources.agencyFacts.map((fact): CaseRecord => {
    const schemas = fact.programCode
      ? (catalog.programs.find(
          ({key, code}) =>
            key === fact.programCode || code === fact.programCode,
        )?.agencyFactSchemas ?? [])
      : catalog.agencyWideFactSchemas;
    const schema = schemas.find(({factCode}) => factCode === fact.factCode);
    const values = Object.entries(fact.factValue ?? {});
    const ended = fact.verificationStatus === 'superseded';
    return {
      id: fact.id,
      testId: `row-agency-fact-${fact.id}`,
      name:
        schema?.label ??
        catalog.agencyAdminExclusions.find(({code}) => code === fact.factCode)
          ?.label ??
        nameInWords(fact.factCode),
      program: programLabel(fact.programCode, 'All programs'),
      says: values.map(([name, value]) => {
        const field = schema?.fields.find(one => one.name === name);
        return (
          <span className="staff-table__under" key={name}>
            {field?.label ?? nameInWords(name)}:{' '}
            {factValueInWords(field, value)}
          </span>
        );
      }),
      source: fact.sourceName,
      by: fact.recordedBy,
      date: fact.observedOn,
      state:
        !ended && disagree.has(fact.factCode)
          ? FACT_STATES.conflicting
          : !ended && !fact.reliable
            ? {label: 'Source not reliable', tone: 'pending'}
            : (FACT_STATES[fact.verificationStatus] ?? USED),
      stopped: stopped(
        fact.supersededAt,
        fact.supersededBy,
        fact.supersededReason,
      ),
      stop: ended
        ? null
        : reason => api.supersedeAgencyFact(caseId, fact.id, reason),
    };
  });

  const months = sources.agencyRecords.map((record): CaseRecord => ({
    id: record.id,
    testId: `row-agency-record-${record.id}`,
    name: `${monthInWords(record.month)}: ${
      record.kind === 'hours'
        ? `${record.hours ?? 0} hours`
        : record.kind === 'income'
          ? `${inDollars(record.monthlyIncome ?? 0)} income`
          : (labels[`medicaid ${record.exemptionCode}`] ??
            labels[`snap ${record.exemptionCode}`] ??
            nameInWords(record.exemptionCode ?? 'hours do not apply'))
    }`,
    program: programLabel(record.program, 'SNAP and Medicaid'),
    source: record.source,
    by: record.addedBy,
    date: record.addedAt,
    state: record.supersededAt ? NOT_USED : USED,
    stopped: stopped(
      record.supersededAt,
      record.supersededBy,
      record.supersededReason,
    ),
    stop: record.supersededAt
      ? null
      : reason => api.supersedeAgencyMonthlyRecord(caseId, record.id, reason),
  }));

  const reports = sources.partnerReports.map((report): CaseRecord => {
    const counts = report.status === 'approved' && !report.staffSupersededAt;
    const basis = String(report.report.exemptionBasis ?? '');
    return {
      id: report.id,
      testId: `row-partner-report-${report.id}`,
      name:
        report.kind === 'activity'
          ? `${report.hours} hours`
          : (labels[`${report.program} ${basis}`] ?? nameInWords(basis)),
      program:
        PROGRAM_NAMES[report.program as keyof typeof PROGRAM_NAMES] ??
        report.program,
      source: report.organization,
      date: report.receivedAt,
      state: counts ? USED : NOT_USED,
      stopped: stopped(
        report.staffSupersededAt,
        report.staffSupersededBy,
        report.staffSupersededReason,
      ),
      stop: counts
        ? reason => api.supersedePartnerReport(caseId, report.id, reason)
        : null,
    };
  });

  return [
    {title: 'Agency facts', testId: 'table-agency-facts', rows: facts},
    {
      title: 'Agency records for a month',
      testId: 'table-monthly-agency-sources',
      rows: months,
    },
    {
      title: 'Approved partner reports',
      testId: 'table-partner-report-sources',
      rows: reports,
    },
  ].filter(({rows}) => rows.length > 0);
}

export function CaseRecords({
  sources,
  catalog,
  labels,
  onSaved,
}: {
  sources: CaseEligibilitySources;
  catalog: EligibilityCatalogResponse;
  labels: ExemptionLabels;
  onSaved: (message: string) => void;
}) {
  const [stopping, setStopping] = useState<Replacement | null>(null);
  const disagree = factsThatDisagree(sources.agencyFacts);
  const groups = recordsOf(sources, catalog, labels, disagree);
  return (
    <Panel
      title="Records on this case"
      subtitle="A check reads these first, before anyone is asked for proof. Stop using a record that is wrong or a duplicate. It stays in the case history."
      testId="panel-case-records"
    >
      {disagree.size > 0 && (
        <Notice tone="warning" silent testId="status-fact-conflict-banner">
          <strong>Two verified records say different things.</strong> Find the
          ones marked “Does not match”, and stop using the one that is wrong.
        </Notice>
      )}
      {groups.length === 0 && (
        <p data-testid="text-no-records">
          There are no agency facts, monthly records or approved partner reports
          on this case.
        </p>
      )}
      {groups.map(({title, testId, rows}) => (
        <div key={testId}>
          <h3>{title}</h3>
          <div
            className="usa-table-container--scrollable"
            tabIndex={0}
            role="region"
            aria-label={title}
          >
            <table
              className="usa-table usa-table--borderless staff-table"
              data-testid={testId}
            >
              <thead>
                <tr>
                  <th scope="col">Record</th>
                  <th scope="col">Source</th>
                  <th scope="col">Date</th>
                  <th scope="col">Used in checks</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.id} data-testid={row.testId}>
                    <th scope="row">
                      <strong>{row.name}</strong>
                      <span className="staff-table__under">
                        {row.program}, {row.id}
                      </span>
                      {row.says}
                    </th>
                    <td>
                      {row.source}
                      {row.by && (
                        <span className="staff-table__under">
                          Added by {personInWords(row.by)}
                        </span>
                      )}
                    </td>
                    <td>
                      <DateText value={row.date} />
                    </td>
                    <td>
                      <span className={tagClass(row.state.tone)}>
                        {row.state.label}
                      </span>
                      {row.stopped && (
                        <span
                          className="staff-table__under"
                          data-testid={`superseded-info-${row.id}`}
                        >
                          Stopped by {personInWords(row.stopped.by)},{' '}
                          <DateText value={row.stopped.at} />.
                          {row.stopped.reason && ` ${row.stopped.reason}`}
                        </span>
                      )}
                      {row.stop && (
                        <button
                          type="button"
                          className="usa-button usa-button--unstyled record-stop"
                          onClick={() => {
                            const {stop, name, id} = row;
                            setStopping({
                              title: 'Stop using this record?',
                              description: `${name}, ${id}, will no longer count when this case is checked. It stays in the case history with your reason.`,
                              confirmLabel: 'Stop using it',
                              done: `${name}, ${id}, is no longer used in checks.`,
                              save: async reason => void (await stop?.(reason)),
                            });
                          }}
                          data-testid={`button-supersede-${row.id}`}
                        >
                          Stop using
                          <span className="usa-sr-only">
                            {' '}
                            {row.name}, {row.id}
                          </span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {stopping && (
        <ReplaceRecordDialog
          replacement={stopping}
          onSaved={message => {
            setStopping(null);
            onSaved(message);
          }}
          onFailed={() => undefined}
          onClose={() => setStopping(null)}
        />
      )}
    </Panel>
  );
}
