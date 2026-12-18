import {useMemo, useState} from 'react';
import {
  api,
  type AgencyEligibilityFact,
  type AgencyFactFieldSchema,
  type AgencyFactSchema,
  type CaseEligibilitySources,
  type EligibilityProgram,
} from '../api';
import {
  DateText,
  Empty,
  ErrorState,
  Field,
  Loading,
  Notice,
  Panel,
  tagClass,
} from '../components';
import {responseError} from '../useRemote';

function humanizeFactField(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/^./, letter => letter.toUpperCase());
}

function displayFactValue(
  field: AgencyFactFieldSchema | undefined,
  value: unknown,
) {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') {
    if (field?.unit === 'cents' || field?.unit === 'dollars') {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
      }).format(field.unit === 'cents' ? value / 100 : value);
    }
    if (field?.unit === 'basis_points') {
      return `${(value / 100).toLocaleString('en-US', {maximumFractionDigits: 2})}%`;
    }
    return value.toLocaleString('en-US');
  }
  if (value === null || value === undefined) return 'Not set';
  return typeof value === 'string' ? value : 'Recorded';
}

function factSignature(fact: AgencyEligibilityFact): string {
  const obj = fact.factValue || {};
  return JSON.stringify(
    Object.keys(obj)
      .sort((a, b) => a.localeCompare(b))
      .map(key => [key, obj[key]]),
  );
}

type Props = {
  caseId: string;
  programs: EligibilityProgram[];
  agencyWideFactSchemas: AgencyFactSchema[];
  loading: boolean;
  error: string | null;
  sources: CaseEligibilitySources | null;
  onReload: () => void;
  onResolved: (summaryMessage: string) => void;
  onError: (message: string) => void;
};

export function EligibilityConflictReviewPanel({
  caseId,
  programs,
  agencyWideFactSchemas,
  loading,
  error,
  sources,
  onReload,
  onResolved,
  onError,
}: Props) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const facts = useMemo(
    () => sources?.agencyFacts || [],
    [sources?.agencyFacts],
  );
  const profileVersions = useMemo(
    () => sources?.profileVersions || [],
    [sources?.profileVersions],
  );
  const agencyRecords = useMemo(
    () => sources?.agencyRecords || [],
    [sources?.agencyRecords],
  );
  const partnerReports = useMemo(
    () => sources?.partnerReports || [],
    [sources?.partnerReports],
  );

  // Identify agency fact codes with multiple active verified records that disagree.
  const conflictingFactCodes = useMemo(() => {
    const byCode = new Map<string, AgencyEligibilityFact[]>();
    for (const fact of facts) {
      if (fact.verificationStatus === 'verified' && fact.reliable) {
        const list = byCode.get(fact.factCode) || [];
        list.push(fact);
        byCode.set(fact.factCode, list);
      }
    }
    const conflicting = new Set<string>();
    for (const [code, list] of byCode.entries()) {
      if (list.length > 1 && new Set(list.map(factSignature)).size > 1) {
        conflicting.add(code);
      }
    }
    return conflicting;
  }, [facts]);

  const activeOrPendingProfiles = useMemo(
    () => profileVersions.filter(v => v.status !== 'superseded'),
    [profileVersions],
  );
  const hasProfileConflict =
    activeOrPendingProfiles.some(v => v.status === 'pending_review') ||
    activeOrPendingProfiles.length > 1;

  const differingProfileFields = useMemo(() => {
    if (activeOrPendingProfiles.length < 2) return [];
    const base = activeOrPendingProfiles[0].profileData || {};
    const keys = new Set<string>();
    for (const version of activeOrPendingProfiles.slice(1)) {
      const data = version.profileData || {};
      for (const key of new Set([...Object.keys(base), ...Object.keys(data)])) {
        if ((base[key] ?? null) !== (data[key] ?? null)) keys.add(key);
      }
    }
    return [...keys];
  }, [activeOrPendingProfiles]);

  async function submitSupersede(
    key: string,
    action: () => Promise<void>,
    successText: string,
  ) {
    const trimmed = reason.trim();
    if (!trimmed) {
      onError('Enter a brief reason explaining why this record is superseded.');
      return;
    }
    setBusyKey(key);
    onError('');
    try {
      await action();
      setOpenKey(null);
      setReason('');
      onResolved(successText);
      onReload();
    } catch (err) {
      onError(responseError(err));
    } finally {
      setBusyKey(null);
    }
  }

  function renderActionCell(
    key: string,
    id: string,
    superseded: {
      by: string | null;
      at: string | null;
      reason: string | null;
    } | null,
    canSupersede: boolean,
    onConfirm: (trimmedReason: string) => Promise<void>,
    successText: string,
  ) {
    if (superseded && superseded.at) {
      return (
        <div
          className="font-sans-3xs text-base-dark"
          data-testid={`superseded-info-${id}`}
        >
          <strong>Superseded</strong> by {superseded.by} on{' '}
          <DateText value={superseded.at} />
          {superseded.reason ? <div>Reason: {superseded.reason}</div> : null}
        </div>
      );
    }
    if (!canSupersede) {
      return <span className="text-base-dark font-sans-3xs">Controlling</span>;
    }
    if (openKey === key) {
      return (
        <form
          onSubmit={e => {
            e.preventDefault();
            void submitSupersede(
              key,
              () => onConfirm(reason.trim()),
              successText,
            );
          }}
          data-testid={`form-supersede-${id}`}
        >
          <Field label="Resolution reason">
            <textarea
              value={reason}
              onChange={e => setReason(e.target.value)}
              maxLength={500}
              required
              rows={2}
              data-testid={`input-supersede-reason-${id}`}
            />
          </Field>
          <div style={{display: 'flex', gap: 8, marginTop: 6}}>
            <button
              type="submit"
              className="usa-button"
              disabled={busyKey === key}
              data-testid={`button-confirm-supersede-${id}`}
            >
              {busyKey === key ? 'Saving…' : 'Confirm supersede'}
            </button>
            <button
              type="button"
              className="usa-button usa-button--outline"
              onClick={() => {
                setOpenKey(null);
                setReason('');
              }}
              data-testid={`button-cancel-supersede-${id}`}
            >
              Cancel
            </button>
          </div>
        </form>
      );
    }
    return (
      <button
        type="button"
        className="usa-button usa-button--outline"
        onClick={() => {
          setOpenKey(key);
          setReason('');
        }}
        data-testid={`button-supersede-${id}`}
      >
        Mark superseded
      </button>
    );
  }

  return (
    <div className="stack">
      <Panel
        title={`Agency-held eligibility facts · ${caseId}`}
        subtitle="Compare values across recorded agency facts. Marking a record superseded preserves it in history while excluding it from determinations."
        action={
          <button
            type="button"
            className="usa-button usa-button--outline"
            onClick={onReload}
            data-testid="button-refresh-facts"
          >
            Refresh
          </button>
        }
        testId="panel-agency-facts"
      >
        {loading ? (
          <Loading label="Loading agency facts" />
        ) : error ? (
          <ErrorState message={error} retry={onReload} />
        ) : facts.length === 0 ? (
          <Empty title="No agency eligibility facts recorded">
            Record an authoritative agency fact or administrative exclusion
            below when verified in agency systems.
          </Empty>
        ) : (
          <>
            {conflictingFactCodes.size > 0 && (
              <Notice tone="warning" testId="status-fact-conflict-banner">
                Conflicting verified values exist for{' '}
                {[...conflictingFactCodes].join(', ')}. Compare the rows below
                and mark each superseded or incorrect record before re-running
                the determination.
              </Notice>
            )}
            <div className="usa-table-container--scrollable" tabIndex={0}>
              <table
                className="usa-table usa-table--borderless"
                data-testid="table-agency-facts"
              >
                <caption>
                  Agency-held eligibility facts for {caseId}, newest first
                </caption>
                <thead>
                  <tr>
                    <th>Fact</th>
                    <th>Program</th>
                    <th>Kind</th>
                    <th>Code</th>
                    <th>Values</th>
                    <th>Status</th>
                    <th>Source</th>
                    <th>Observed</th>
                    <th>Review</th>
                  </tr>
                </thead>
                <tbody>
                  {facts.map(fact => {
                    const factSchemas = fact.programCode
                      ? (programs.find(
                          program =>
                            program.key === fact.programCode ||
                            program.code === fact.programCode,
                        )?.agencyFactSchemas ?? [])
                      : agencyWideFactSchemas;
                    const schema = factSchemas.find(
                      item => item.factCode === fact.factCode,
                    );
                    const inConflict =
                      fact.verificationStatus !== 'superseded' &&
                      (fact.verificationStatus === 'conflicting' ||
                        conflictingFactCodes.has(fact.factCode));
                    return (
                      <tr
                        key={fact.id}
                        data-testid={`row-agency-fact-${fact.id}`}
                      >
                        <td className="mono">{fact.id}</td>
                        <td>
                          {fact.programCode
                            ? fact.programCode.toUpperCase()
                            : 'Agency-wide'}
                        </td>
                        <td>{fact.factKind.replace(/_/g, ' ')}</td>
                        <td className="mono">{fact.factCode}</td>
                        <td>
                          {Object.entries(fact.factValue || {}).length > 0 ? (
                            Object.entries(fact.factValue || {}).map(
                              ([name, value]) => (
                                <div key={name}>
                                  <strong>
                                    {schema?.fields.find(
                                      field => field.name === name,
                                    )?.label || humanizeFactField(name)}
                                    :
                                  </strong>{' '}
                                  {displayFactValue(
                                    schema?.fields.find(
                                      field => field.name === name,
                                    ),
                                    value,
                                  )}
                                </div>
                              ),
                            )
                          ) : (
                            <span className="text-base-dark">
                              No values recorded
                            </span>
                          )}
                        </td>
                        <td>
                          <span
                            className={tagClass(
                              fact.verificationStatus === 'superseded'
                                ? 'pending'
                                : inConflict
                                  ? 'returned'
                                  : fact.verificationStatus === 'verified' &&
                                      fact.reliable
                                    ? 'approved'
                                    : 'pending',
                            )}
                          >
                            {fact.verificationStatus}
                            {inConflict &&
                            fact.verificationStatus === 'verified'
                              ? ' · conflict'
                              : ''}
                            {!fact.reliable ? ' · unreliable' : ''}
                          </span>
                        </td>
                        <td>
                          {fact.sourceName}
                          <div className="text-base-dark font-sans-3xs">
                            {fact.recordedBy}
                          </div>
                        </td>
                        <td>
                          <DateText value={fact.observedOn} />
                        </td>
                        <td>
                          {renderActionCell(
                            `fact:${fact.id}`,
                            fact.id,
                            fact.verificationStatus === 'superseded'
                              ? {
                                  by: fact.supersededBy ?? null,
                                  at: fact.supersededAt ?? null,
                                  reason: fact.supersededReason ?? null,
                                }
                              : null,
                            fact.verificationStatus !== 'superseded',
                            async trimmed => {
                              await api.supersedeAgencyFact(
                                caseId,
                                fact.id,
                                trimmed,
                              );
                            },
                            `Agency fact ${fact.id} marked as superseded.`,
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Panel>

      {profileVersions.length > 0 && (
        <Panel
          title={`Eligibility profile versions · ${caseId}`}
          subtitle="Edited profiles wait for staff review. Supersede an older or rejected version so one controlling profile remains."
          testId="panel-profile-versions"
        >
          {hasProfileConflict && (
            <Notice tone="warning" testId="status-profile-conflict-banner">
              Multiple eligibility profile versions exist. Differing fields:{' '}
              {differingProfileFields.map(humanizeFactField).join(', ') ||
                'review values below'}
              . Mark the non-controlling version as superseded to unblock
              determinations.
            </Notice>
          )}
          <div className="usa-table-container--scrollable" tabIndex={0}>
            <table
              className="usa-table usa-table--borderless"
              data-testid="table-profile-versions"
            >
              <caption>Eligibility profile versions for {caseId}</caption>
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Status</th>
                  <th>Key values</th>
                  <th>Recorded</th>
                  <th>Review</th>
                </tr>
              </thead>
              <tbody>
                {profileVersions.map(version => {
                  const fieldsToShow =
                    differingProfileFields.length > 0
                      ? differingProfileFields
                      : [
                          'jurisdictionCode',
                          'pathway',
                          'householdSize',
                          'monthlyEarnedIncome',
                          'monthlyUnearnedIncome',
                        ];
                  return (
                    <tr
                      key={version.id}
                      data-testid={`row-profile-version-${version.id}`}
                    >
                      <td className="mono">{version.id}</td>
                      <td>
                        <span
                          className={tagClass(
                            version.status === 'active'
                              ? 'approved'
                              : version.status === 'pending_review'
                                ? 'returned'
                                : 'pending',
                          )}
                        >
                          {version.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td>
                        {fieldsToShow.map(name => (
                          <div key={name}>
                            <strong>{humanizeFactField(name)}:</strong>{' '}
                            {displayFactValue(
                              undefined,
                              version.profileData?.[name],
                            )}
                          </div>
                        ))}
                      </td>
                      <td>
                        {version.recordedBy}
                        <div className="text-base-dark font-sans-3xs">
                          <DateText value={version.recordedAt} />
                        </div>
                      </td>
                      <td>
                        {renderActionCell(
                          `profile:${version.id}`,
                          version.id,
                          version.status === 'superseded'
                            ? {
                                by: version.reviewedBy,
                                at: version.reviewedAt,
                                reason: version.reviewReason,
                              }
                            : null,
                          version.status !== 'superseded' &&
                            activeOrPendingProfiles.length > 1,
                          async trimmed => {
                            await api.supersedeProfileVersion(
                              caseId,
                              version.id,
                              trimmed,
                            );
                          },
                          `Profile version ${version.id} marked as superseded.`,
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {(agencyRecords.length > 0 || partnerReports.length > 0) && (
        <Panel
          title={`Monthly agency and approved partner records · ${caseId}`}
          subtitle="Separate active monthly records add together. Mark an individual duplicate or erroneous record as superseded without deleting it."
          testId="panel-monthly-partner-sources"
        >
          {agencyRecords.length > 0 && (
            <div className="usa-table-container--scrollable" tabIndex={0}>
              <table
                className="usa-table usa-table--borderless"
                data-testid="table-monthly-agency-sources"
              >
                <caption>Monthly agency records for {caseId}</caption>
                <thead>
                  <tr>
                    <th>Record</th>
                    <th>Month</th>
                    <th>Program</th>
                    <th>Value</th>
                    <th>Source</th>
                    <th>Review</th>
                  </tr>
                </thead>
                <tbody>
                  {agencyRecords.map(rec => (
                    <tr
                      key={rec.id}
                      data-testid={`row-agency-record-${rec.id}`}
                    >
                      <td className="mono">{rec.id}</td>
                      <td>{rec.month}</td>
                      <td>
                        {rec.program ? rec.program.toUpperCase() : 'Both'}
                      </td>
                      <td>
                        {rec.kind === 'hours'
                          ? `${rec.hours ?? 0} hours`
                          : rec.kind === 'income'
                            ? `$${(rec.monthlyIncome ?? 0).toLocaleString('en-US')}/mo`
                            : rec.exemptionCode || 'Exemption'}
                      </td>
                      <td>
                        {rec.source}
                        <div className="text-base-dark font-sans-3xs">
                          {rec.addedBy}
                        </div>
                      </td>
                      <td>
                        {renderActionCell(
                          `monthly:${rec.id}`,
                          rec.id,
                          rec.supersededAt
                            ? {
                                by: rec.supersededBy,
                                at: rec.supersededAt,
                                reason: rec.supersededReason,
                              }
                            : null,
                          !rec.supersededAt,
                          async trimmed => {
                            await api.supersedeAgencyMonthlyRecord(
                              caseId,
                              rec.id,
                              trimmed,
                            );
                          },
                          `Monthly agency record ${rec.id} marked as superseded.`,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {partnerReports.length > 0 && (
            <div
              className="usa-table-container--scrollable"
              tabIndex={0}
              style={{marginTop: agencyRecords.length > 0 ? 16 : 0}}
            >
              <table
                className="usa-table usa-table--borderless"
                data-testid="table-partner-report-sources"
              >
                <caption>Approved partner reports for {caseId}</caption>
                <thead>
                  <tr>
                    <th>Report</th>
                    <th>Organization</th>
                    <th>Program</th>
                    <th>Details</th>
                    <th>Status</th>
                    <th>Review</th>
                  </tr>
                </thead>
                <tbody>
                  {partnerReports.map(rep => (
                    <tr
                      key={rep.id}
                      data-testid={`row-partner-report-${rep.id}`}
                    >
                      <td className="mono">{rep.id}</td>
                      <td>{rep.organization}</td>
                      <td>{rep.program.toUpperCase()}</td>
                      <td>
                        {rep.kind === 'activity'
                          ? `${rep.hours} hours (${String(rep.report.activityTypeCode || 'activity')})`
                          : `Exemption (${String(rep.report.exemptionBasis || '')})`}
                      </td>
                      <td>
                        <span
                          className={tagClass(
                            rep.status === 'approved' ? 'approved' : 'pending',
                          )}
                        >
                          {rep.status}
                        </span>
                      </td>
                      <td>
                        {renderActionCell(
                          `partner:${rep.id}`,
                          rep.id,
                          rep.staffSupersededAt
                            ? {
                                by: rep.staffSupersededBy,
                                at: rep.staffSupersededAt,
                                reason: rep.staffSupersededReason,
                              }
                            : null,
                          rep.status === 'approved' && !rep.staffSupersededAt,
                          async trimmed => {
                            await api.supersedePartnerReport(
                              caseId,
                              rep.id,
                              trimmed,
                            );
                          },
                          `Approved partner report ${rep.id} marked as superseded.`,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
