import {useMemo, useState, type ReactNode} from 'react';
import {authClient} from '../auth-client';
import {
  api,
  type ApiError,
  type HealthWindow,
  type PlatformHealthAlert,
  type PlatformHealthOverview,
  type RetentionAuthorityType,
  type RetentionClockType,
  type RetentionPeriod,
  type RetentionPolicy,
  type StaffUser,
} from '../api';
import {
  ConfirmDialog,
  Empty,
  ErrorState,
  Field,
  Loading,
  Notice,
  PageIntro,
  Panel,
  Check,
  tagClass,
  Card,
} from '../components';
import {
  passwordHint,
  passwordTooShortMessage,
  usePasswordPolicy,
} from '../passwordPolicy';
import {formatDate, safeText, useRemote} from '../useRemote';
import {ProductBrandingSettings} from '../ProductBrandingSettings';

const windows: HealthWindow[] = ['1h', '24h', '7d', '30d'];
const statusLabel = (status: RetentionPolicy['status']) =>
  status === 'verified'
    ? 'Source reviewed'
    : status === 'conditional'
      ? 'Applies in some cases'
      : 'No source yet';
const authorityTypeLabels: Record<RetentionAuthorityType, string> = {
  binding_law: 'Binding law',
  agency_guidance: 'Agency guidance',
  agency_safeguard_guidance: 'Agency safeguard guidance',
  procurement_or_contract: 'Procurement or contract',
  voluntary_standard: 'Voluntary standard',
  unverified: 'Unverified',
};
const authorityTypeOptions: Array<{
  value: Exclude<RetentionAuthorityType, 'unverified'>;
  label: string;
}> = [
  {value: 'binding_law', label: authorityTypeLabels.binding_law},
  {value: 'agency_guidance', label: authorityTypeLabels.agency_guidance},
  {
    value: 'agency_safeguard_guidance',
    label: authorityTypeLabels.agency_safeguard_guidance,
  },
  {
    value: 'procurement_or_contract',
    label: authorityTypeLabels.procurement_or_contract,
  },
  {value: 'voluntary_standard', label: authorityTypeLabels.voluntary_standard},
];
const periodKey = (period: RetentionPeriod) =>
  `${period.deploymentId}::${period.programCode}::${period.periodKey}`;
const scheduleKey = (deploymentId: string, programCode: string) =>
  `${deploymentId}::${programCode}`;
const clockOptions: Array<{value: RetentionClockType; label: string}> = [
  {value: 'event_date', label: 'Each health check date'},
  {value: 'month_of_origin', label: "End of each check's month"},
  {value: 'calendar_year_end', label: "End of each check's calendar year"},
  {value: 'period_end', label: 'End of the program period'},
  {value: 'manual_anchor', label: 'A manually entered anchor date'},
];
type ScheduleDraft = {
  recordScope: string;
  authorityType: Exclude<RetentionAuthorityType, 'unverified'> | '';
  authorityReference: string;
  sourceUrl: string;
  clockType: RetentionClockType | '';
  retentionMonths: string;
};
type PeriodDraft = {
  periodStartDate: string;
  periodEndDate: string | null;
  status: RetentionPeriod['status'];
  retentionAnchorDate: string | null;
  scopeConfirmed: boolean;
  holdActive: boolean;
  holdReasonCode: RetentionPeriod['holdReasonCode'];
};

/** One group of settings or details, closed until someone needs it. */
function Section({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <details className="settings-section">
      <summary>{title}</summary>
      <p>{intro}</p>
      {children}
    </details>
  );
}

function Metric({
  label,
  value,
  note,
}: {
  label: string;
  value: string | number;
  note: string;
}) {
  return (
    <div className="platform-metric">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}

function TrendChart({series}: {series: PlatformHealthOverview['series']}) {
  if (!series.length)
    return (
      <Empty title="No probe samples in this window">
        The service returned no minute-level availability checks.
      </Empty>
    );
  const width = 680,
    height = 210,
    padX = 30,
    padY = 20;
  const max = Math.max(
    1,
    ...series.map(point => Math.max(point.checks, point.errors)),
  );
  const points = (field: 'checks' | 'errors') =>
    series
      .map((point, index) => {
        const x =
          padX +
          (series.length < 2
            ? 0
            : (index * (width - padX * 2)) / (series.length - 1));
        const y = height - padY - (point[field] / max) * (height - padY * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  return (
    <div>
      <svg
        className="platform-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Minute-level database availability probe checks and errors"
      >
        {[0, 0.5, 1].map(fraction => (
          <line
            key={fraction}
            className="gridline"
            x1={padX}
            x2={width - padX}
            y1={padY + fraction * (height - padY * 2)}
            y2={padY + fraction * (height - padY * 2)}
          />
        ))}
        <polyline className="line-checks" points={points('checks')} />
        <polyline className="line-errors" points={points('errors')} />
        <text x={padX} y={height - 3}>
          {formatDate(series[0].at)}
        </text>
        <text x={width - padX} y={height - 3} textAnchor="end">
          {formatDate(series[series.length - 1].at)}
        </text>
      </svg>
      <div className="platform-legend">
        <span>
          <i className="legend-mark" /> Checks made
        </span>
        <span>
          <i className="legend-mark error" /> Checks that failed
        </span>
      </div>
      <p className="text-base-dark font-sans-3xs" style={{marginTop: 12}}>
        The portal checks its database every minute. These are not visits by
        people.
      </p>
    </div>
  );
}

export function PlatformHealthPage({user}: {user: StaffUser}) {
  const [window, setWindow] = useState<HealthWindow>('24h');
  const [refresh, setRefresh] = useState(0);
  const canAdmin = user.role === 'platform_admin';
  const overview = useRemote(
    signal => api.platformHealthOverview(window, signal),
    [window, refresh],
  );
  const retention = useRemote(
    signal => api.platformHealthRetention(signal),
    [refresh],
  );
  const deployments = useRemote(
    signal => api.platformHealthDeployments(signal),
    [refresh],
  );
  const alerts = useRemote(
    signal => api.platformHealthAlerts(signal),
    [refresh],
  );
  const settings = useRemote(
    signal => api.platformHealthSettings(signal),
    [refresh],
  );
  const passwordPolicy = useRemote(
    signal => api.passwordPolicy(signal),
    [refresh],
  );
  const [passwordMinimumDraft, setPasswordMinimumDraft] = useState<
    string | null
  >(null);
  // Matches the server: the platform owner has no agency key. An agency owner is also isOwner.
  const canEditPasswordMinimum = user.isOwner === true && !user.agencyKey;
  const [deploymentId, setDeploymentId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [programCodes, setProgramCodes] = useState<string[]>([]);
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [settingsForm, setSettingsForm] = useState<{
    errorRatePercent: string;
    errorWindowMinutes: string;
    staleAfterMinutes: string;
  } | null>(null);
  const [periodEdits, setPeriodEdits] = useState<
    Record<string, Partial<PeriodDraft>>
  >({});
  const [scheduleDrafts, setScheduleDrafts] = useState<
    Record<string, Partial<ScheduleDraft>>
  >({});
  const [scheduleConfirmation, setScheduleConfirmation] = useState<{
    deploymentId: string;
    programCode: string;
  } | null>(null);
  const [newPeriod, setNewPeriod] = useState({
    deploymentId: '',
    programCode: '',
    periodKey: '',
    periodStartDate: '',
    scopeConfirmed: false,
  });
  const result = overview.data;
  const policies = useMemo(
    () => retention.data?.programs ?? [],
    [retention.data?.programs],
  );
  const allPrograms = useMemo(
    () => Array.from(new Set(policies.map(policy => policy.programCode))),
    [policies],
  );
  const coverage = retention.data?.coverage;
  const activeAlerts = alerts.data?.alerts || result?.alerts || [];
  const getSchedule = (deploymentId: string, programCode: string) =>
    policies
      .find(policy => policy.programCode === programCode)
      ?.deploymentSchedules.find(item => item.deploymentId === deploymentId);
  const scheduleConfigured = (deploymentId: string, programCode: string) => {
    const schedule = getSchedule(deploymentId, programCode);
    return Boolean(schedule && schedule.authorityType !== 'unverified');
  };
  const selectedDeployment = deployments.data?.deployments.find(
    item => item.id === newPeriod.deploymentId,
  );
  const selectedProgramCodes = selectedDeployment?.programCodes || [];
  const toggleProgram = (code: string) =>
    setProgramCodes(old =>
      old.includes(code) ? old.filter(item => item !== code) : [...old, code],
    );
  const changeSettings = (
    field: 'errorRatePercent' | 'errorWindowMinutes' | 'staleAfterMinutes',
    value: string,
  ) => {
    const source =
      settingsForm ||
      (settings.data
        ? {
            errorRatePercent: String(settings.data.settings.errorRatePercent),
            errorWindowMinutes: String(
              settings.data.settings.errorWindowMinutes,
            ),
            staleAfterMinutes: String(settings.data.settings.staleAfterMinutes),
          }
        : {
            errorRatePercent: '',
            errorWindowMinutes: '',
            staleAfterMinutes: '',
          });
    setSettingsForm({...source, [field]: value});
  };
  async function addDeployment(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    setSaving('deployment');
    try {
      await api.addPlatformHealthDeployment({
        id: deploymentId.trim(),
        displayName: displayName.trim(),
        programCodes,
        ingestToken: token,
      });
      setDeploymentId('');
      setDisplayName('');
      setProgramCodes([]);
      setToken('');
      setMessage(
        'Deployment saved. Its ingest token is not returned and cannot be recovered.',
      );
      setRefresh(value => value + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Deployment could not be saved.',
      );
    } finally {
      setSaving('');
    }
  }
  async function setDeploymentActive(id: string, active: boolean) {
    setError('');
    setMessage('');
    setSaving(id);
    try {
      await api.setPlatformHealthDeploymentActive(id, active);
      setMessage(`Deployment ${id} ${active ? 'activated' : 'paused'}.`);
      setRefresh(value => value + 1);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Deployment status could not be changed.',
      );
    } finally {
      setSaving('');
    }
  }
  async function saveSettings(event: React.FormEvent) {
    event.preventDefault();
    if (!settingsForm) return;
    setError('');
    setMessage('');
    setSaving('settings');
    try {
      const saved = await api.savePlatformHealthSettings({
        errorRatePercent: Number(settingsForm.errorRatePercent),
        errorWindowMinutes: Number(settingsForm.errorWindowMinutes),
        staleAfterMinutes: Number(settingsForm.staleAfterMinutes),
      });
      setSettingsForm(null);
      settings.setData({success: true, settings: saved.settings});
      setMessage('Alert thresholds updated.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Settings could not be saved.',
      );
    } finally {
      setSaving('');
    }
  }
  async function savePasswordMinimum(event: React.FormEvent) {
    event.preventDefault();
    if (passwordMinimumDraft === null) return;
    setError('');
    setMessage('');
    setSaving('password-policy');
    try {
      const saved = await api.savePasswordPolicy(Number(passwordMinimumDraft));
      setPasswordMinimumDraft(null);
      passwordPolicy.setData({
        success: true,
        passwordPolicy: saved.passwordPolicy,
      });
      setMessage('Minimum password length updated.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'The minimum password length could not be saved.',
      );
    } finally {
      setSaving('');
    }
  }
  async function acknowledge(alert: PlatformHealthAlert) {
    setError('');
    setSaving(`alert-${alert.id}`);
    try {
      await api.acknowledgePlatformHealthAlert(alert.id);
      setMessage('Alert acknowledged.');
      setRefresh(value => value + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Alert could not be acknowledged.',
      );
    } finally {
      setSaving('');
    }
  }
  async function savePeriod(period: RetentionPeriod) {
    const edit = periodEdits[periodKey(period)] || {};
    const nextStatus = edit.status || period.status;
    const nextStartDate = edit.periodStartDate ?? period.periodStartDate;
    const nextEndDate =
      edit.periodEndDate === undefined
        ? period.periodEndDate
        : edit.periodEndDate || null;
    const schedule = getSchedule(period.deploymentId, period.programCode);
    const nextAnchorDate =
      edit.retentionAnchorDate === undefined
        ? period.retentionAnchorDate ||
          (nextStatus === 'active' ? null : nextEndDate)
        : edit.retentionAnchorDate;
    if (
      nextStatus === 'active' &&
      period.status !== 'active' &&
      !scheduleConfigured(period.deploymentId, period.programCode)
    ) {
      setError(
        'Configure a deployment-specific retention schedule before reopening this program period.',
      );
      return;
    }
    if (
      nextStatus !== 'active' &&
      schedule?.clockType === 'manual_anchor' &&
      !nextAnchorDate
    ) {
      setError(
        'Enter the manually defined retention anchor date before closing this period.',
      );
      return;
    }
    if (nextEndDate && nextEndDate < nextStartDate) {
      setError('Period end date cannot precede its start date.');
      return;
    }
    if (
      (edit.holdActive ?? period.holdActive) &&
      !(edit.holdReasonCode ?? period.holdReasonCode)
    ) {
      setError('Choose a legal hold reason before saving the hold.');
      return;
    }
    setError('');
    setMessage('');
    setSaving(`period-${periodKey(period)}`);
    try {
      await api.savePlatformRetentionPeriod(
        period.deploymentId,
        period.programCode,
        period.periodKey,
        {
          periodStartDate: nextStartDate,
          periodEndDate: nextEndDate,
          status: nextStatus,
          retentionAnchorDate: nextAnchorDate,
          scopeConfirmed:
            edit.scopeConfirmed === undefined
              ? period.scopeConfirmed
              : edit.scopeConfirmed,
          holdActive:
            edit.holdActive === undefined ? period.holdActive : edit.holdActive,
          holdReasonCode:
            edit.holdReasonCode === undefined
              ? period.holdReasonCode
              : edit.holdReasonCode,
        },
      );
      setMessage(`Period ${period.periodKey} updated.`);
      setPeriodEdits(old => {
        const next = {...old};
        delete next[periodKey(period)];
        return next;
      });
      setRefresh(value => value + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Period could not be saved.',
      );
    } finally {
      setSaving('');
    }
  }
  const setEdit = (period: RetentionPeriod, patch: Partial<PeriodDraft>) =>
    setPeriodEdits(old => ({
      ...old,
      [periodKey(period)]: {...old[periodKey(period)], ...patch},
    }));
  function setScheduleField(
    deploymentId: string,
    programCode: string,
    patch: Partial<ScheduleDraft>,
  ) {
    const key = scheduleKey(deploymentId, programCode);
    setScheduleDrafts(old => ({...old, [key]: {...old[key], ...patch}}));
  }
  async function saveSchedule(
    deploymentId: string,
    programCode: string,
    applyToExisting = false,
  ) {
    const key = scheduleKey(deploymentId, programCode);
    const schedule = getSchedule(deploymentId, programCode);
    const draft = scheduleDrafts[key] || {};
    const values: ScheduleDraft = {
      recordScope: draft.recordScope ?? schedule?.recordScope ?? '',
      authorityType:
        draft.authorityType ??
        (schedule && schedule.authorityType !== 'unverified'
          ? schedule.authorityType
          : ''),
      authorityReference:
        draft.authorityReference ?? schedule?.authorityReference ?? '',
      sourceUrl: draft.sourceUrl ?? schedule?.sourceUrl ?? '',
      clockType: draft.clockType ?? schedule?.clockType ?? '',
      retentionMonths:
        draft.retentionMonths ??
        (schedule ? String(schedule.retentionMonths) : ''),
    };
    if (
      !values.recordScope.trim() ||
      !values.authorityType ||
      !values.authorityReference.trim() ||
      !values.clockType ||
      !/^\d+$/.test(values.retentionMonths) ||
      Number(values.retentionMonths) < 1 ||
      Number(values.retentionMonths) > 1200
    ) {
      setError(
        'Complete the schedule fields, including source type. Retention must be an integer from 1 to 1,200 months.',
      );
      return;
    }
    const sourceUrl = values.sourceUrl.trim();
    if (sourceUrl && !/^https:\/\//i.test(sourceUrl)) {
      setError('Source URL must use HTTPS, or be left empty.');
      return;
    }
    setError('');
    setMessage('');
    setSaving(`schedule-${key}`);
    try {
      const saved = await api.savePlatformRetentionSchedule(
        deploymentId,
        programCode,
        {
          recordScope: values.recordScope.trim(),
          authorityType: values.authorityType,
          authorityReference: values.authorityReference.trim(),
          sourceUrl: sourceUrl || null,
          clockType: values.clockType,
          retentionMonths: Number(values.retentionMonths),
          applyToExisting,
        },
      );
      if (!applyToExisting && saved.requiresExistingDataConfirmation) {
        setScheduleConfirmation({deploymentId, programCode});
        return;
      }
      setMessage(
        `Schedule saved for ${deploymentId}, ${programCode}${saved.updatedExistingChecks ? `; ${saved.updatedExistingChecks} existing checks updated.` : '.'}`,
      );
      setScheduleDrafts(old => {
        const next = {...old};
        delete next[key];
        return next;
      });
      setScheduleConfirmation(null);
      setRefresh(value => value + 1);
    } catch (err) {
      const apiError = err as ApiError;
      if (
        !applyToExisting &&
        (apiError.status === 409 ||
          apiError.code === 'requiresExistingDataConfirmation')
      ) {
        setScheduleConfirmation({deploymentId, programCode});
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Retention schedule could not be saved.',
        );
      }
    } finally {
      setSaving('');
    }
  }
  async function openPeriod(event: React.FormEvent) {
    event.preventDefault();
    if (!scheduleConfigured(newPeriod.deploymentId, newPeriod.programCode)) {
      setError(
        'Configure a deployment-specific retention schedule before opening this program period.',
      );
      return;
    }
    if (!newPeriod.scopeConfirmed) {
      setError(
        "Confirm that the agency has approved this program's record scope before opening the period.",
      );
      return;
    }
    if (!newPeriod.periodKey.trim() || !newPeriod.periodStartDate) {
      setError('Enter a period key and start date.');
      return;
    }
    setError('');
    setMessage('');
    setSaving('new-period');
    try {
      await api.savePlatformRetentionPeriod(
        newPeriod.deploymentId,
        newPeriod.programCode,
        newPeriod.periodKey.trim(),
        {
          periodStartDate: newPeriod.periodStartDate,
          periodEndDate: null,
          status: 'active',
          retentionAnchorDate: null,
          scopeConfirmed: newPeriod.scopeConfirmed,
          holdActive: false,
          holdReasonCode: null,
        },
      );
      setMessage(`Period ${newPeriod.periodKey.trim()} opened.`);
      setNewPeriod(current => ({
        ...current,
        periodKey: '',
        periodStartDate: '',
        scopeConfirmed: false,
      }));
      setRefresh(value => value + 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Period could not be opened.',
      );
    } finally {
      setSaving('');
    }
  }
  return (
    <>
      <PageIntro
        title="Service health"
        actions={
          <button
            className="usa-button usa-button--outline"
            type="button"
            onClick={() => setRefresh(value => value + 1)}
          >
            Refresh
          </button>
        }
      >
        Whether the portal is working, and the settings that apply to every
        agency on it.
        {!canAdmin && ' Your account can read this page and change nothing.'}
      </PageIntro>
      {(message || error) && (
        <div className="stack margin-bottom-2">
          {message && <Notice tone="success">{message}</Notice>}
          {error && <Notice tone="error">{error}</Notice>}
        </div>
      )}
      <div className="toolbar">
        <Field label="Time shown">
          <select
            value={window}
            onChange={event => setWindow(event.target.value as HealthWindow)}
          >
            {windows.map(item => (
              <option key={item} value={item}>
                {item === '1h'
                  ? 'Last hour'
                  : item === '24h'
                    ? 'Last 24 hours'
                    : item === '7d'
                      ? 'Last 7 days'
                      : 'Last 30 days'}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {overview.loading ? (
        <Loading label="Loading platform health" />
      ) : overview.error ? (
        <ErrorState message={overview.error} retry={overview.reload} />
      ) : (
        result && (
          <>
            <Panel title="Needs attention">
              {alerts.loading ? (
                <Loading label="Loading platform alerts" />
              ) : alerts.error ? (
                <ErrorState message={alerts.error} retry={alerts.reload} />
              ) : activeAlerts.length === 0 ? (
                <p>Nothing needs attention right now.</p>
              ) : (
                <div>
                  {activeAlerts.map(alert => (
                    <article className="alert-row" key={alert.id}>
                      <span
                        className={`alert-mark ${alert.severity}`}
                        aria-hidden="true"
                      />
                      <div>
                        <h3>{alert.summary}</h3>
                        <p>
                          {alert.severity === 'critical' ? 'Urgent' : 'Warning'}
                          .{' '}
                          {[
                            alert.deployment_id || 'All deployments',
                            alert.program_code,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                          . First seen {formatDate(alert.first_seen)}.
                        </p>
                        <p>
                          {alert.acknowledged_by
                            ? `Seen by ${alert.acknowledged_by}.`
                            : 'No one has marked it as seen.'}
                        </p>
                      </div>
                      {alert.status === 'open' && canAdmin && (
                        <button
                          className="usa-button usa-button--outline"
                          type="button"
                          disabled={saving === `alert-${alert.id}`}
                          onClick={() => void acknowledge(alert)}
                        >
                          {saving === `alert-${alert.id}`
                            ? 'Saving…'
                            : 'Mark as seen'}
                        </button>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </Panel>
            <div className="platform-metrics">
              <Metric
                label="Checks made"
                value={result.totals.checks.toLocaleString()}
                note={result.windowLabel}
              />
              <Metric
                label="Checks that failed"
                value={result.totals.errors.toLocaleString()}
                note={`${result.totals.errorRatePercent}% of the checks`}
              />
              <Metric
                label="Running deployments"
                value={result.totals.activeDeployments}
                note={`${result.deployments.length} in all`}
              />
              <Metric
                label="Open alerts"
                value={
                  activeAlerts.filter(alert => alert.status === 'open').length
                }
                note="Listed above"
              />
            </div>
            <div className="platform-grid">
              <Panel title="Checks over time" subtitle={result.windowLabel}>
                <TrendChart series={result.series} />
              </Panel>
              <Panel
                title="Where the record rules come from"
                subtitle={
                  retention.data
                    ? `${coverage?.total ?? policies.length} programs`
                    : 'Loading'
                }
              >
                {retention.loading ? (
                  <Loading label="Loading retention coverage" />
                ) : retention.error ? (
                  <ErrorState
                    message={retention.error}
                    retry={retention.reload}
                  />
                ) : (
                  coverage && (
                    <>
                      <div
                        className="coverage-bar"
                        role="img"
                        aria-label={`${coverage.verified} sources reviewed, ${coverage.conditional} sources with conditional scope, ${coverage.scheduleUnverified} sources unverified`}
                      >
                        {coverage.total > 0 && (
                          <>
                            <span
                              className="coverage-verified"
                              style={{
                                width: `${(coverage.verified / coverage.total) * 100}%`,
                              }}
                            />
                            <span
                              className="coverage-conditional"
                              style={{
                                width: `${(coverage.conditional / coverage.total) * 100}%`,
                              }}
                            />
                            <span
                              className="coverage-unverified"
                              style={{
                                width: `${(coverage.scheduleUnverified / coverage.total) * 100}%`,
                              }}
                            />
                          </>
                        )}
                      </div>
                      <div className="coverage-key">
                        <div>
                          <strong>{coverage.verified}</strong>Source reviewed
                        </div>
                        <div>
                          <strong>{coverage.conditional}</strong>Applies in some
                          cases
                        </div>
                        <div>
                          <strong>{coverage.scheduleUnverified}</strong>No
                          source yet
                        </div>
                      </div>
                      <p
                        className="text-base-dark font-sans-3xs"
                        style={{marginTop: 12}}
                      >
                        This counts the law or guidance found for each program.
                        It does not show whether an agency set a schedule.
                      </p>
                    </>
                  )
                )}
              </Panel>
            </div>
            <h2>Details and settings</h2>
            <Section
              title="Checks by program"
              intro="The portal checks its database every minute. These are not visits by people."
            >
              {result.byProgram.length === 0 ? (
                <Empty title="No checks yet" />
              ) : (
                <div className="usa-table-container--scrollable" tabIndex={0}>
                  <table className="usa-table usa-table--borderless">
                    <thead>
                      <tr>
                        <th>Deployment</th>
                        <th>Program</th>
                        <th>Checks</th>
                        <th>Errors</th>
                        <th>Average time</th>
                        <th>Last check</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.byProgram.map((row, index) => (
                        <tr
                          key={`${row.deploymentId}-${row.programCode}-${index}`}
                        >
                          <td className="mono">{row.deploymentId}</td>
                          <td>{row.programCode}</td>
                          <td>{row.checks.toLocaleString()}</td>
                          <td>{row.errors.toLocaleString()}</td>
                          <td>{row.meanDurationMs} ms</td>
                          <td>
                            {row.lastSeen
                              ? formatDate(row.lastSeen)
                              : 'Not recorded'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>
            <Section
              title="Deployments"
              intro="A deployment is one running copy of the portal. Its token is never shown again after you save it."
            >
              {deployments.loading ? (
                <Loading label="Loading deployments" />
              ) : deployments.error ? (
                <ErrorState
                  message={deployments.error}
                  retry={deployments.reload}
                />
              ) : deployments.data?.deployments.length ? (
                <div className="usa-table-container--scrollable" tabIndex={0}>
                  <table className="usa-table usa-table--borderless">
                    <thead>
                      <tr>
                        <th>Deployment</th>
                        <th>Programs</th>
                        <th>Status</th>
                        <th>Control</th>
                      </tr>
                    </thead>
                    <tbody>
                      {deployments.data.deployments.map(deployment => (
                        <tr key={deployment.id}>
                          <td>
                            <strong>{deployment.displayName}</strong>
                            <br />
                            <span className="mono">{deployment.id}</span>
                          </td>
                          <td>
                            {deployment.programCodes.join(', ') ||
                              'No programs'}
                          </td>
                          <td>
                            <span
                              className={tagClass(
                                deployment.active ? 'active' : 'inactive',
                              )}
                            >
                              {deployment.active ? 'Active' : 'Paused'}
                            </span>
                          </td>
                          <td>
                            {canAdmin && (
                              <button
                                className={`usa-button ${deployment.active ? 'usa-button--secondary' : 'usa-button--outline'}`}
                                type="button"
                                disabled={saving === deployment.id}
                                onClick={() =>
                                  void setDeploymentActive(
                                    deployment.id,
                                    !deployment.active,
                                  )
                                }
                              >
                                {deployment.active ? 'Pause' : 'Activate'}
                              </button>
                            )}
                            {!canAdmin && 'Read only'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>No deployment has been added.</p>
              )}
              {canAdmin && (
                <form
                  onSubmit={event => void addDeployment(event)}
                  className="form-grid"
                  style={{marginTop: 20}}
                >
                  <Field
                    label="Deployment identifier"
                    hint="3 to 64 lowercase letters, numbers or hyphens."
                  >
                    <input
                      value={deploymentId}
                      onChange={event => setDeploymentId(event.target.value)}
                      autoComplete="off"
                      pattern="[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])"
                      maxLength={64}
                      required
                    />
                  </Field>
                  <Field label="Display name">
                    <input
                      value={displayName}
                      onChange={event => setDisplayName(event.target.value)}
                      maxLength={100}
                      required
                    />
                  </Field>
                  <fieldset className="usa-fieldset app-field wide">
                    <legend className="usa-legend">Program codes</legend>
                    {allPrograms.length ? (
                      <div className="form-grid">
                        {allPrograms.map(code => (
                          <Check
                            key={code}
                            checked={programCodes.includes(code)}
                            onChange={() => toggleProgram(code)}
                          >
                            {code}
                          </Check>
                        ))}
                      </div>
                    ) : (
                      <p className="text-base-dark font-sans-3xs">
                        No program codes have been returned in the retention
                        catalog.
                      </p>
                    )}
                  </fieldset>
                  <Field
                    label="Deployment token"
                    hint="Make it in a password manager, then paste it here."
                    wide
                  >
                    <input
                      type="password"
                      value={token}
                      onChange={event => setToken(event.target.value)}
                      autoComplete="off"
                      required
                    />
                  </Field>
                  <div className="wide">
                    <Notice tone="warning" silent>
                      Save this token in a password manager first. It cannot be
                      shown or recovered after you press the button.
                    </Notice>
                  </div>
                  <div className="wide">
                    <button
                      type="submit"
                      className="usa-button"
                      disabled={saving === 'deployment' || !programCodes.length}
                    >
                      {saving === 'deployment'
                        ? 'Saving deployment…'
                        : 'Add deployment'}
                    </button>
                  </div>
                </form>
              )}
            </Section>
            <Section
              title="When to raise an alert"
              intro="How many failed checks, over how long, before something shows under Needs attention."
            >
              {settings.loading ? (
                <Loading label="Loading alert thresholds" />
              ) : settings.error ? (
                <ErrorState message={settings.error} retry={settings.reload} />
              ) : (
                settings.data &&
                (canAdmin ? (
                  <form
                    className="form-grid"
                    onSubmit={event => void saveSettings(event)}
                  >
                    <Field label="Share of checks that fail (%)">
                      <input
                        type="number"
                        min="0.01"
                        max="100"
                        step="0.1"
                        value={
                          settingsForm?.errorRatePercent ??
                          settings.data.settings.errorRatePercent
                        }
                        onChange={event =>
                          changeSettings('errorRatePercent', event.target.value)
                        }
                        required
                      />
                    </Field>
                    <Field label="Over how many minutes">
                      <input
                        type="number"
                        min="1"
                        max="1440"
                        step="1"
                        value={
                          settingsForm?.errorWindowMinutes ??
                          settings.data.settings.errorWindowMinutes
                        }
                        onChange={event =>
                          changeSettings(
                            'errorWindowMinutes',
                            event.target.value,
                          )
                        }
                        required
                      />
                    </Field>
                    <Field label="Minutes with no check">
                      <input
                        type="number"
                        min="1"
                        max="1440"
                        step="1"
                        value={
                          settingsForm?.staleAfterMinutes ??
                          settings.data.settings.staleAfterMinutes
                        }
                        onChange={event =>
                          changeSettings(
                            'staleAfterMinutes',
                            event.target.value,
                          )
                        }
                        required
                      />
                    </Field>
                    <div className="wide">
                      <button
                        className="usa-button"
                        type="submit"
                        disabled={saving === 'settings'}
                      >
                        {saving === 'settings' ? 'Saving…' : 'Save'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <Notice tone="info" silent>
                    Current thresholds: error rate{' '}
                    {settings.data.settings.errorRatePercent}%, over{' '}
                    {settings.data.settings.errorWindowMinutes} minutes; stale
                    after {settings.data.settings.staleAfterMinutes} minutes.
                  </Notice>
                ))
              )}
            </Section>
            <Section
              title="Shortest password allowed"
              intro="For new and changed passwords. Everyone also needs a second sign-in step, which is why 8 characters can be enough (NIST SP 800-63B-4)."
            >
              {passwordPolicy.loading ? (
                <Loading label="Loading the minimum password length" />
              ) : passwordPolicy.error ? (
                <ErrorState
                  message={passwordPolicy.error}
                  retry={passwordPolicy.reload}
                />
              ) : (
                passwordPolicy.data &&
                (canEditPasswordMinimum ? (
                  <form
                    className="form-grid"
                    onSubmit={event => void savePasswordMinimum(event)}
                  >
                    <Field
                      label="Minimum password length"
                      hint={`Applies only to new or changed passwords. Existing passwords keep working. Allowed: ${passwordPolicy.data.passwordPolicy.floor} to ${passwordPolicy.data.passwordPolicy.ceiling}.`}
                    >
                      <input
                        type="number"
                        inputMode="numeric"
                        min={passwordPolicy.data.passwordPolicy.floor}
                        max={passwordPolicy.data.passwordPolicy.ceiling}
                        step="1"
                        value={
                          passwordMinimumDraft ??
                          passwordPolicy.data.passwordPolicy.minimumLength
                        }
                        onChange={event =>
                          setPasswordMinimumDraft(event.target.value)
                        }
                        required
                      />
                    </Field>
                    <div className="wide">
                      <button
                        className="usa-button"
                        type="submit"
                        disabled={
                          saving === 'password-policy' ||
                          passwordMinimumDraft === null
                        }
                      >
                        {saving === 'password-policy'
                          ? 'Saving…'
                          : 'Save minimum password length'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <Notice tone="info" silent>
                    Minimum password length:{' '}
                    {passwordPolicy.data.passwordPolicy.minimumLength}{' '}
                    characters. Only the platform owner can change it.
                  </Notice>
                ))
              )}
            </Section>
            <ProductBrandingSettings canAdmin={canAdmin} />
            <h2>How long records are kept</h2>
            <Section
              title="The law or guidance for each program"
              intro="What was found for each program. It sets no number of years by itself."
            >
              {retention.loading ? (
                <Loading label="Loading program source cross-references" />
              ) : retention.error ? (
                <ErrorState
                  message={retention.error}
                  retry={retention.reload}
                />
              ) : policies.length === 0 ? (
                <Empty title="No programs yet" />
              ) : (
                <div className="program-list">
                  {policies.map(policy => (
                    <article className="program-item" key={policy.programCode}>
                      <div>
                        <h3>
                          {policy.programName}{' '}
                          <span className="mono">({policy.programCode})</span>
                        </h3>
                        <p>
                          {authorityTypeLabels[policy.authorityType]},{' '}
                          {policy.authority || 'no law named'},{' '}
                          {policy.recordScope || 'no records named'}
                        </p>
                        <p>
                          {policy.conditions || 'No conditions.'}{' '}
                          {policy.sourceUrl && (
                            <a
                              href={policy.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Open the source
                            </a>
                          )}
                          {!policy.sourceUrl && 'No link.'}
                        </p>
                      </div>
                      <span
                        className={tagClass(
                          policy.status === 'verified'
                            ? 'active'
                            : policy.status === 'conditional'
                              ? 'pending'
                              : 'inactive',
                        )}
                      >
                        {statusLabel(policy.status)}
                      </span>
                    </article>
                  ))}
                </div>
              )}
              <div style={{marginTop: 14}}>
                <Notice tone="info" silent>
                  A reviewed source does not set how long to keep a record. The
                  schedules below do that.
                </Notice>
              </div>
            </Section>
            <Section
              title="Schedules"
              intro="Each deployment sets its own schedule for each program. Nothing is filled in for you."
            >
              {deployments.loading || retention.loading ? (
                <Loading label="Loading deployment retention schedules" />
              ) : deployments.error ? (
                <ErrorState
                  message={deployments.error}
                  retry={deployments.reload}
                />
              ) : retention.error ? (
                <ErrorState
                  message={retention.error}
                  retry={retention.reload}
                />
              ) : !deployments.data?.deployments.length ? (
                <Empty title="No deployments yet" />
              ) : (
                <div className="stack">
                  {deployments.data.deployments.flatMap(deployment =>
                    deployment.programCodes.map(code => {
                      const schedule = getSchedule(deployment.id, code);
                      const scheduleReady = Boolean(
                        schedule && schedule.authorityType !== 'unverified',
                      );
                      const key = scheduleKey(deployment.id, code);
                      const draft = scheduleDrafts[key] || {};
                      const disabled =
                        !canAdmin || saving === `schedule-${key}`;
                      return (
                        <Card key={key}>
                          <div className="report-top">
                            <div>
                              <h3>
                                {deployment.displayName}, {code}
                              </h3>
                              <p className="report-meta">
                                {deployment.id},{' '}
                                {deployment.active ? 'active' : 'paused'}
                              </p>
                            </div>
                            <span
                              className={tagClass(
                                scheduleReady ? 'active' : 'inactive',
                              )}
                            >
                              {scheduleReady
                                ? 'Schedule set'
                                : schedule
                                  ? 'Needs a source type'
                                  : 'No schedule'}
                            </span>
                          </div>
                          {schedule && (
                            <p className="text-base-dark font-sans-3xs">
                              {authorityTypeLabels[schedule.authorityType]},{' '}
                              {schedule.recordScope},{' '}
                              {schedule.authorityReference},{' '}
                              {schedule.clockType.replace(/_/g, ' ')},{' '}
                              {schedule.retentionMonths} months
                              {schedule.sourceUrl ? (
                                <>
                                  {' '}
                                  ·{' '}
                                  <a
                                    href={schedule.sourceUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    Schedule source
                                  </a>
                                </>
                              ) : (
                                ''
                              )}
                            </p>
                          )}
                          {schedule && !scheduleReady && (
                            <Notice tone="info" silent>
                              An administrator has to say what kind of source
                              this schedule comes from before it is used.
                            </Notice>
                          )}
                          {!schedule && (
                            <Notice tone="info" silent>
                              There is no schedule yet. A period cannot be
                              opened until an administrator sets one.
                            </Notice>
                          )}
                          {canAdmin && (
                            <form
                              className="form-grid"
                              onSubmit={event => {
                                event.preventDefault();
                                void saveSchedule(deployment.id, code);
                              }}
                            >
                              <Field label="Record scope">
                                <input
                                  value={
                                    draft.recordScope ??
                                    schedule?.recordScope ??
                                    ''
                                  }
                                  onChange={event =>
                                    setScheduleField(deployment.id, code, {
                                      recordScope: event.target.value,
                                    })
                                  }
                                  maxLength={500}
                                  required
                                />
                              </Field>
                              <Field label="Source type">
                                <select
                                  value={
                                    draft.authorityType ??
                                    (schedule &&
                                    schedule.authorityType !== 'unverified'
                                      ? schedule.authorityType
                                      : '')
                                  }
                                  onChange={event =>
                                    setScheduleField(deployment.id, code, {
                                      authorityType: event.target
                                        .value as ScheduleDraft['authorityType'],
                                    })
                                  }
                                  required
                                >
                                  <option value="" disabled>
                                    Select source type
                                  </option>
                                  {authorityTypeOptions.map(option => (
                                    <option
                                      key={option.value}
                                      value={option.value}
                                    >
                                      {option.label}
                                    </option>
                                  ))}
                                </select>
                              </Field>
                              <Field label="Authority reference">
                                <input
                                  value={
                                    draft.authorityReference ??
                                    schedule?.authorityReference ??
                                    ''
                                  }
                                  onChange={event =>
                                    setScheduleField(deployment.id, code, {
                                      authorityReference: event.target.value,
                                    })
                                  }
                                  maxLength={300}
                                  required
                                />
                              </Field>
                              <Field
                                label="Source URL (optional)"
                                hint="Use an HTTPS source."
                              >
                                <input
                                  type="url"
                                  value={
                                    draft.sourceUrl ?? schedule?.sourceUrl ?? ''
                                  }
                                  onChange={event =>
                                    setScheduleField(deployment.id, code, {
                                      sourceUrl: event.target.value,
                                    })
                                  }
                                />
                              </Field>
                              <Field label="Retention clock">
                                <select
                                  value={
                                    draft.clockType ?? schedule?.clockType ?? ''
                                  }
                                  onChange={event =>
                                    setScheduleField(deployment.id, code, {
                                      clockType: event.target.value as
                                        RetentionClockType | '',
                                    })
                                  }
                                  required
                                >
                                  <option value="" disabled>
                                    Select a clock
                                  </option>
                                  {clockOptions.map(option => (
                                    <option
                                      key={option.value}
                                      value={option.value}
                                    >
                                      {option.label}
                                    </option>
                                  ))}
                                </select>
                              </Field>
                              <Field
                                label="Retention duration (months)"
                                hint="Integer from 1 to 1,200. No default duration is supplied."
                              >
                                <input
                                  type="number"
                                  min="1"
                                  max="1200"
                                  step="1"
                                  value={
                                    draft.retentionMonths ??
                                    (schedule
                                      ? String(schedule.retentionMonths)
                                      : '')
                                  }
                                  onChange={event =>
                                    setScheduleField(deployment.id, code, {
                                      retentionMonths: event.target.value,
                                    })
                                  }
                                  required
                                />
                              </Field>
                              <div className="wide">
                                <button
                                  type="submit"
                                  className="usa-button"
                                  disabled={disabled}
                                >
                                  {saving === `schedule-${key}`
                                    ? 'Saving schedule…'
                                    : schedule
                                      ? 'Save schedule'
                                      : 'Set the schedule'}
                                </button>
                              </div>
                            </form>
                          )}
                          {!canAdmin && (
                            <p className="text-base-dark font-sans-3xs">
                              Platform operators can review this schedule but
                              cannot change it.
                            </p>
                          )}
                        </Card>
                      );
                    }),
                  )}
                </div>
              )}
            </Section>
            <Section
              title="Periods and legal holds"
              intro="Set the schedule first. Then open a period, or put one on hold."
            >
              {deployments.loading || retention.loading ? (
                <Loading label="Loading program periods" />
              ) : deployments.error ? (
                <ErrorState
                  message={deployments.error}
                  retry={deployments.reload}
                />
              ) : retention.error ? (
                <ErrorState
                  message={retention.error}
                  retry={retention.reload}
                />
              ) : (
                <>
                  {canAdmin && deployments.data?.deployments.length ? (
                    <form
                      className="form-grid"
                      onSubmit={event => void openPeriod(event)}
                    >
                      <Field label="Deployment">
                        <select
                          required
                          value={newPeriod.deploymentId}
                          onChange={event =>
                            setNewPeriod({
                              ...newPeriod,
                              deploymentId: event.target.value,
                              programCode: '',
                            })
                          }
                        >
                          <option value="">Select deployment</option>
                          {deployments.data.deployments.map(deployment => (
                            <option key={deployment.id} value={deployment.id}>
                              {deployment.displayName}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Program">
                        <select
                          required
                          value={newPeriod.programCode}
                          onChange={event =>
                            setNewPeriod({
                              ...newPeriod,
                              programCode: event.target.value,
                            })
                          }
                        >
                          <option value="">Select program</option>
                          {selectedProgramCodes.map(code => (
                            <option key={code} value={code}>
                              {policies.find(
                                policy => policy.programCode === code,
                              )?.programName || code}{' '}
                              ({code})
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Period name">
                        <input
                          value={newPeriod.periodKey}
                          onChange={event =>
                            setNewPeriod({
                              ...newPeriod,
                              periodKey: event.target.value,
                            })
                          }
                          maxLength={120}
                          required
                        />
                      </Field>
                      <Field label="Period start date">
                        <input
                          type="date"
                          value={newPeriod.periodStartDate}
                          onChange={event =>
                            setNewPeriod({
                              ...newPeriod,
                              periodStartDate: event.target.value,
                            })
                          }
                          required
                        />
                      </Field>
                      <Check
                        checked={newPeriod.scopeConfirmed}
                        onChange={event =>
                          setNewPeriod({
                            ...newPeriod,
                            scopeConfirmed: event.target.checked,
                          })
                        }
                      >
                        Record scope confirmed
                      </Check>
                      {newPeriod.deploymentId &&
                        newPeriod.programCode &&
                        !scheduleConfigured(
                          newPeriod.deploymentId,
                          newPeriod.programCode,
                        ) && (
                          <div className="wide">
                            <Notice tone="warning" silent>
                              This program has no schedule here. Set one above
                              first.
                            </Notice>
                          </div>
                        )}
                      <div className="wide">
                        <button
                          type="submit"
                          className="usa-button"
                          disabled={
                            saving === 'new-period' ||
                            !scheduleConfigured(
                              newPeriod.deploymentId,
                              newPeriod.programCode,
                            )
                          }
                        >
                          {saving === 'new-period'
                            ? 'Opening period…'
                            : 'Open program period'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    !canAdmin && (
                      <Notice tone="info" silent>
                        Platform operators have read-only access. Only
                        administrators can open periods or change holds.
                      </Notice>
                    )
                  )}
                  {policies.every(policy => policy.periods.length === 0) ? (
                    <Empty title="No periods yet">
                      Open one above when its schedule is set.
                    </Empty>
                  ) : (
                    <div className="stack" style={{marginTop: 18}}>
                      {policies.flatMap(policy =>
                        policy.periods.map(period => {
                          const edit = periodEdits[periodKey(period)] || {};
                          const disabled =
                            !canAdmin ||
                            saving === `period-${periodKey(period)}`;
                          return (
                            <details
                              className="period-card"
                              key={periodKey(period)}
                            >
                              <summary>
                                <span>
                                  {policy.programName}, {period.periodKey},{' '}
                                  {period.deploymentId}
                                </span>
                                <span
                                  className={tagClass(
                                    period.holdActive ? 'pending' : 'active',
                                  )}
                                >
                                  {period.holdActive
                                    ? 'Legal hold active'
                                    : period.status.replace(/_/g, ' ')}
                                </span>
                              </summary>
                              <div className="period-body">
                                <div className="period-editor">
                                  <Field label="Period start date">
                                    <input
                                      disabled={disabled}
                                      type="date"
                                      value={
                                        edit.periodStartDate ??
                                        period.periodStartDate
                                      }
                                      onChange={event =>
                                        setEdit(period, {
                                          periodStartDate: event.target.value,
                                        })
                                      }
                                      required
                                    />
                                  </Field>
                                  <Field label="Period end date">
                                    <input
                                      disabled={disabled}
                                      type="date"
                                      value={
                                        edit.periodEndDate === undefined
                                          ? period.periodEndDate || ''
                                          : edit.periodEndDate || ''
                                      }
                                      onChange={event =>
                                        setEdit(period, {
                                          periodEndDate: event.target.value,
                                        })
                                      }
                                    />
                                  </Field>
                                  <Field label="Period status">
                                    <select
                                      disabled={disabled}
                                      value={edit.status || period.status}
                                      onChange={event =>
                                        setEdit(period, {
                                          status: event.target
                                            .value as RetentionPeriod['status'],
                                        })
                                      }
                                    >
                                      <option value="active">Active</option>
                                      <option value="final_reported">
                                        Final reported
                                      </option>
                                      <option value="closed">Closed</option>
                                    </select>
                                  </Field>
                                  <Field label="Retention anchor date">
                                    <input
                                      disabled={disabled}
                                      type="date"
                                      value={
                                        edit.retentionAnchorDate === undefined
                                          ? period.retentionAnchorDate || ''
                                          : edit.retentionAnchorDate || ''
                                      }
                                      onChange={event =>
                                        setEdit(period, {
                                          retentionAnchorDate:
                                            event.target.value || null,
                                        })
                                      }
                                    />
                                  </Field>
                                  <Check
                                    disabled={disabled}
                                    checked={
                                      edit.scopeConfirmed ??
                                      period.scopeConfirmed
                                    }
                                    onChange={event =>
                                      setEdit(period, {
                                        scopeConfirmed: event.target.checked,
                                      })
                                    }
                                  >
                                    Record scope confirmed
                                  </Check>
                                  <Check
                                    disabled={disabled}
                                    checked={
                                      edit.holdActive ?? period.holdActive
                                    }
                                    onChange={event =>
                                      setEdit(period, {
                                        holdActive: event.target.checked,
                                        holdReasonCode: event.target.checked
                                          ? (edit.holdReasonCode ??
                                            period.holdReasonCode)
                                          : null,
                                      })
                                    }
                                  >
                                    Active legal hold
                                  </Check>
                                  {(edit.holdActive ?? period.holdActive) && (
                                    <Field label="Legal hold reason">
                                      <select
                                        disabled={disabled}
                                        value={
                                          edit.holdReasonCode ??
                                          period.holdReasonCode ??
                                          ''
                                        }
                                        onChange={event =>
                                          setEdit(period, {
                                            holdReasonCode: (event.target
                                              .value ||
                                              null) as RetentionPeriod['holdReasonCode'],
                                          })
                                        }
                                        required
                                      >
                                        <option value="" disabled>
                                          Choose a reason
                                        </option>
                                        <option value="audit">Audit</option>
                                        <option value="litigation">
                                          Litigation
                                        </option>
                                        <option value="claim">Claim</option>
                                        <option value="investigation">
                                          Investigation
                                        </option>
                                        <option value="other">Other</option>
                                      </select>
                                    </Field>
                                  )}
                                  {canAdmin && (
                                    <div className="wide">
                                      <button
                                        className="usa-button"
                                        type="button"
                                        disabled={disabled}
                                        onClick={() => void savePeriod(period)}
                                      >
                                        {saving ===
                                        `period-${periodKey(period)}`
                                          ? 'Saving…'
                                          : 'Save period controls'}
                                      </button>
                                    </div>
                                  )}
                                </div>
                                {!canAdmin && (
                                  <p className="text-base-dark font-sans-3xs">
                                    Platform operators can review period
                                    controls but cannot change them.
                                  </p>
                                )}
                              </div>
                            </details>
                          );
                        }),
                      )}
                    </div>
                  )}
                </>
              )}
            </Section>
            {scheduleConfirmation && (
              <ConfirmDialog
                title="Recalculate existing check expiry?"
                description={`Changing the retention schedule for ${scheduleConfirmation.deploymentId} · ${scheduleConfirmation.programCode} will recalculate expiry for existing service checks. Continue only if this change has been reviewed and approved.`}
                confirmLabel="Apply to existing checks"
                danger
                onCancel={() => setScheduleConfirmation(null)}
                onConfirm={() =>
                  void saveSchedule(
                    scheduleConfirmation.deploymentId,
                    scheduleConfirmation.programCode,
                    true,
                  )
                }
              />
            )}
          </>
        )
      )}
    </>
  );
}

type Account = {
  username: string;
  displayName: string;
  role: string;
  status?: string;
  active?: boolean;
  isOwner?: boolean;
  secondFactor?: {authenticator: boolean; passkeys: number};
};

function secondFactorLabel(account: Account) {
  const factor = account.secondFactor;
  if (!factor) return 'Unknown';
  const parts = [
    factor.authenticator ? 'Authenticator app' : '',
    factor.passkeys > 0
      ? `${factor.passkeys} passkey${factor.passkeys === 1 ? '' : 's'}`
      : '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'Not set up yet';
}
export function PlatformAccountsPage({user}: {user: StaffUser}) {
  const remote = useRemote(signal => api.users(signal), []);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'platform_operator' | 'platform_admin'>(
    'platform_operator',
  );
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [confirmReset, setConfirmReset] = useState('');
  const body = remote.data as Record<string, unknown> | null;
  const accounts = Array.isArray(body?.users) ? (body.users as Account[]) : [];
  // Only the platform owner can reset another person's second factor.
  const canResetSecondFactor = user.isOwner === true && !user.agencyKey;
  const platformAccounts = accounts.filter(
    account =>
      account.role === 'platform_admin' || account.role === 'platform_operator',
  );
  async function create(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy('create');
    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) {
      setError(
        'Use 3 to 32 lowercase letters, numbers, dots, dashes or underscores.',
      );
      setBusy('');
      return;
    }
    try {
      const response = (await api.addUser({
        username,
        displayName: displayName.trim(),
        email: email.trim().toLowerCase(),
        role,
        programs: [],
      })) as Record<string, unknown>;
      setMessage(
        safeText(
          response.note,
          'Platform account invited. They can sign in using their email link, passkey, or agency SSO.',
        ),
      );
      setUsername('');
      setDisplayName('');
      setEmail('');
      remote.reload();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Platform account could not be created.',
      );
    } finally {
      setBusy('');
    }
  }
  async function resetSecondFactor(account: Account) {
    setError('');
    setMessage('');
    setBusy(account.username);
    try {
      const response = (await api.resetSecondFactor(
        account.username,
      )) as Record<string, unknown>;
      setMessage(
        safeText(
          response.note,
          `${account.username} will set up a new second factor at their next sign-in.`,
        ),
      );
      setConfirmReset('');
      remote.reload();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'The second factor could not be reset.',
      );
    } finally {
      setBusy('');
    }
  }
  async function updateStatus(account: Account, active: boolean) {
    setError('');
    setMessage('');
    setBusy(account.username);
    try {
      const response = (await api.userStatus(
        account.username,
        active,
      )) as Record<string, unknown>;
      setMessage(
        active
          ? safeText(response.note, `${account.username} enabled.`)
          : `${account.username} disabled. Active sessions have ended.`,
      );
      remote.reload();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Account status could not be changed.',
      );
    } finally {
      setBusy('');
    }
  }
  return (
    <>
      <PageIntro title="Platform accounts">
        People who run the portal itself. They do not see cases. If someone
        loses their phone and backup codes, the platform owner can reset their
        second sign-in step, and they set up a new one the next time they sign
        in.
      </PageIntro>
      {message && <Notice tone="success">{message}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      <Panel
        title="Accounts"
        action={
          <button
            className="usa-button usa-button--outline"
            type="button"
            onClick={remote.reload}
          >
            Refresh
          </button>
        }
      >
        {remote.loading ? (
          <Loading />
        ) : remote.error ? (
          <ErrorState message={remote.error} retry={remote.reload} />
        ) : platformAccounts.length === 0 ? (
          <p>There are no platform accounts yet.</p>
        ) : (
          <div className="usa-table-container--scrollable" tabIndex={0}>
            <table className="usa-table usa-table--borderless">
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Second sign-in step</th>
                  <th>Change</th>
                </tr>
              </thead>
              <tbody>
                {platformAccounts.map(account => {
                  const active = account.active ?? account.status === 'active';
                  const protectedAccount =
                    account.isOwner || account.username === user.username;
                  return (
                    <tr key={account.username}>
                      <td className="mono">{account.username}</td>
                      <td>{account.displayName}</td>
                      <td>
                        {account.role === 'platform_admin'
                          ? 'Platform administrator'
                          : 'Platform operator'}
                      </td>
                      <td>
                        <span
                          className={tagClass(active ? 'active' : 'inactive')}
                        >
                          {active ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td>{secondFactorLabel(account)}</td>
                      <td>
                        {canResetSecondFactor &&
                          account.username !== user.username &&
                          (confirmReset === account.username ? (
                            <span className="button-row">
                              <button
                                className="usa-button usa-button--secondary"
                                type="button"
                                disabled={busy === account.username}
                                onClick={() => void resetSecondFactor(account)}
                                data-testid={`button-confirm-reset-${account.username}`}
                              >
                                Reset it now
                              </button>
                              <button
                                className="usa-button usa-button--outline"
                                type="button"
                                onClick={() => setConfirmReset('')}
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              className="usa-button usa-button--outline"
                              type="button"
                              disabled={busy === account.username}
                              onClick={() => setConfirmReset(account.username)}
                              data-testid={`button-reset-second-factor-${account.username}`}
                            >
                              Reset second sign-in step
                            </button>
                          ))}
                        {protectedAccount ? (
                          'Cannot be turned off here'
                        ) : active ? (
                          <button
                            className="usa-button usa-button--secondary"
                            type="button"
                            disabled={busy === account.username}
                            onClick={() => void updateStatus(account, false)}
                          >
                            Disable
                          </button>
                        ) : (
                          <button
                            className="usa-button usa-button--outline"
                            type="button"
                            disabled={busy === account.username}
                            onClick={() => void updateStatus(account, true)}
                          >
                            Enable
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel
        title="Invite someone"
        subtitle="They get an email with a link that signs them in once."
      >
        <form className="form-grid" onSubmit={event => void create(event)}>
          <Field
            label="Username"
            hint="3 to 32 lowercase letters, numbers, dots, dashes or underscores."
          >
            <input
              value={username}
              onChange={event => setUsername(event.target.value.toLowerCase())}
              autoComplete="off"
              pattern="[a-z0-9][a-z0-9._-]{2,31}"
              maxLength={32}
              required
            />
          </Field>
          <Field label="Display name">
            <input
              value={displayName}
              onChange={event => setDisplayName(event.target.value)}
              maxLength={100}
              required
            />
          </Field>
          <Field label="Email address">
            <input
              type="email"
              value={email}
              onChange={event => setEmail(event.target.value)}
              autoComplete="off"
              maxLength={254}
              required
            />
          </Field>
          <Field label="What can they do?">
            <select
              value={role}
              onChange={event => setRole(event.target.value as typeof role)}
            >
              <option value="platform_operator">
                Read only (platform operator)
              </option>
              <option value="platform_admin">
                Read and change settings (platform administrator)
              </option>
            </select>
          </Field>
          <div className="wide">
            <button
              type="submit"
              className="usa-button"
              disabled={busy === 'create'}
            >
              {busy === 'create' ? 'Sending…' : 'Send the invitation'}
            </button>
          </div>
        </form>
      </Panel>
      <AuthMethodsPanel />
    </>
  );
}

function AuthMethodsPanel() {
  const [passkeyMessage, setPasskeyMessage] = useState('');
  const [passkeyError, setPasskeyError] = useState('');
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  const [ssoProtocol, setSsoProtocol] = useState<'oidc' | 'saml'>('oidc');
  const [providerId, setProviderId] = useState('');
  const [domain, setDomain] = useState('');
  const [issuer, setIssuer] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [discoveryEndpoint, setDiscoveryEndpoint] = useState('');
  const [samlEntryPoint, setSamlEntryPoint] = useState('');
  const [samlCert, setSamlCert] = useState('');
  const [ssoMessage, setSsoMessage] = useState('');
  const [ssoError, setSsoError] = useState('');
  const [ssoBusy, setSsoBusy] = useState(false);

  async function addPasskey() {
    setPasskeyMessage('');
    setPasskeyError('');
    setPasskeyBusy(true);
    try {
      const result = await authClient.passkey.addPasskey({
        name: 'Primary device passkey',
      });
      if (result?.error) {
        setPasskeyError(
          result.error.message || 'Passkey could not be registered.',
        );
        return;
      }
      setPasskeyMessage(
        'Passkey added on this device. Next time you can sign in with Face ID, Touch ID, or your device PIN.',
      );
    } catch (err) {
      setPasskeyError(
        err instanceof Error ? err.message : 'Passkey could not be registered.',
      );
    } finally {
      setPasskeyBusy(false);
    }
  }

  async function registerSso(event: React.FormEvent) {
    event.preventDefault();
    setSsoMessage('');
    setSsoError('');
    setSsoBusy(true);
    try {
      const cleanProviderId = providerId.trim().toLowerCase();
      const cleanDomain = domain.trim().toLowerCase();
      const cleanIssuer = issuer.trim();
      const result =
        ssoProtocol === 'oidc'
          ? await authClient.sso.register({
              providerId: cleanProviderId,
              domain: cleanDomain,
              issuer: cleanIssuer,
              oidcConfig: {
                clientId: clientId.trim(),
                clientSecret: clientSecret.trim(),
                discoveryEndpoint: discoveryEndpoint.trim() || undefined,
              },
            })
          : await authClient.sso.register({
              providerId: cleanProviderId,
              domain: cleanDomain,
              issuer: cleanIssuer,
              samlConfig: {
                entryPoint: samlEntryPoint.trim(),
                cert: samlCert.trim(),
                callbackUrl: `${window.location.origin}/api/auth/sso/saml2/callback/${encodeURIComponent(cleanProviderId)}`,
                idpMetadata: {
                  entityID: cleanIssuer,
                  singleSignOnService: [
                    {
                      Binding:
                        'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect',
                      Location: samlEntryPoint.trim(),
                    },
                  ],
                  cert: samlCert.trim(),
                },
              },
            });
      if (result?.error) {
        setSsoError(
          result.error.message ||
            'The agency’s sign-in could not be connected.',
        );
        return;
      }
      setSsoMessage(
        `Staff with an address at ${cleanDomain} can now sign in with ${cleanProviderId}.`,
      );
      setClientSecret('');
    } catch (err) {
      setSsoError(
        err instanceof Error
          ? err.message
          : 'The agency’s sign-in could not be connected.',
      );
    } finally {
      setSsoBusy(false);
    }
  }

  return (
    <Panel
      title="Ways to sign in"
      subtitle="Add a passkey for yourself, or let an agency’s staff sign in with the account they already have."
    >
      <div className="stack">
        <div>
          <h3 className="margin-top-0 margin-bottom-1">Your passkey</h3>
          {passkeyMessage && <Notice tone="success">{passkeyMessage}</Notice>}
          {passkeyError && <Notice tone="error">{passkeyError}</Notice>}
          <button
            type="button"
            className="usa-button usa-button--outline"
            disabled={passkeyBusy}
            onClick={() => void addPasskey()}
            data-testid="button-add-passkey"
          >
            {passkeyBusy
              ? 'Waiting for device…'
              : 'Add a passkey on this device'}
          </button>
        </div>

        <form
          className="border-top-1px border-base-lighter padding-top-2 stack"
          onSubmit={event => void registerSso(event)}
          data-testid="form-register-sso"
        >
          <h3 className="margin-top-0 margin-bottom-1">
            Connect an agency’s own sign-in
          </h3>
          {ssoMessage && <Notice tone="success">{ssoMessage}</Notice>}
          {ssoError && <Notice tone="error">{ssoError}</Notice>}
          <Field label="Protocol">
            <select
              value={ssoProtocol}
              onChange={event =>
                setSsoProtocol(event.target.value as 'oidc' | 'saml')
              }
            >
              <option value="oidc">OpenID Connect (OIDC)</option>
              <option value="saml">SAML 2.0</option>
            </select>
          </Field>
          <Field
            label="Provider ID"
            hint="A short name, such as cedar-county-entra."
          >
            <input
              value={providerId}
              onChange={event => setProviderId(event.target.value)}
              required
            />
          </Field>
          <Field label="Agency email domain" hint="Such as example.gov.">
            <input
              value={domain}
              onChange={event => setDomain(event.target.value)}
              required
            />
          </Field>
          <Field label="Issuer URL">
            <input
              type="url"
              value={issuer}
              onChange={event => setIssuer(event.target.value)}
              required
            />
          </Field>
          {ssoProtocol === 'oidc' ? (
            <>
              <Field label="OIDC Client ID">
                <input
                  value={clientId}
                  onChange={event => setClientId(event.target.value)}
                  required
                />
              </Field>
              <Field label="OIDC Client Secret">
                <input
                  type="password"
                  value={clientSecret}
                  onChange={event => setClientSecret(event.target.value)}
                  autoComplete="off"
                  required
                />
              </Field>
              <Field
                label="Discovery endpoint (optional)"
                hint="Defaults to issuer/.well-known/openid-configuration."
              >
                <input
                  type="url"
                  value={discoveryEndpoint}
                  onChange={event => setDiscoveryEndpoint(event.target.value)}
                />
              </Field>
            </>
          ) : (
            <>
              <Field label="SAML sign-in address">
                <input
                  type="url"
                  value={samlEntryPoint}
                  onChange={event => setSamlEntryPoint(event.target.value)}
                  required
                />
              </Field>
              <Field label="Sign-in provider’s certificate (PEM)">
                <textarea
                  value={samlCert}
                  onChange={event => setSamlCert(event.target.value)}
                  rows={4}
                  required
                />
              </Field>
            </>
          )}
          <div>
            <button type="submit" className="usa-button" disabled={ssoBusy}>
              {ssoBusy ? 'Connecting…' : 'Connect this sign-in'}
            </button>
          </div>
        </form>
      </div>
    </Panel>
  );
}

export function OwnerSetupPage({
  onComplete,
}: {
  onComplete: (user: StaffUser) => void;
}) {
  const status = useRemote(signal => api.ownerSetupStatus(signal), []);
  const passwordPolicy = usePasswordPolicy();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (password.length < passwordPolicy.minimumLength) {
      setError(passwordTooShortMessage(passwordPolicy.minimumLength));
      return;
    }
    setBusy(true);
    try {
      const created = await authClient.signUp.email({
        name: displayName.trim(),
        email: email.trim().toLowerCase(),
        password,
        fetchOptions: {
          headers: {'x-owner-setup-code': setupCode},
        },
      });
      if (created.error) {
        setError(
          created.error.message || 'First-owner setup could not be completed.',
        );
        return;
      }
      const session = await api.staffSession();
      setSetupCode('');
      setPassword('');
      onComplete(session.user);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'First-owner setup could not be completed.',
      );
    } finally {
      setSetupCode('');
      setBusy(false);
    }
  }
  return (
    <div className="apply">
      <PageIntro title="Set up the first account">
        This account owns the portal, and only one can be made here. Next you
        add a second sign-in step, and then the portal opens.
      </PageIntro>
      <Panel title="Platform owner account">
        {status.loading ? (
          <Loading label="Checking owner setup availability" />
        ) : status.error ? (
          <ErrorState message={status.error} retry={status.reload} />
        ) : status.data?.ownerExists !== false ? (
          <Notice tone="warning">
            An owner account already exists. Sign in with your platform account.
          </Notice>
        ) : status.data.setupCodeRequired !== true ? (
          <Notice tone="error">
            The portal has no setup code yet. Whoever hosts it has to add one
            before this page works.
          </Notice>
        ) : (
          <form className="stack" onSubmit={event => void submit(event)}>
            <Field label="Your name">
              <input
                value={displayName}
                onChange={event => setDisplayName(event.target.value)}
                autoComplete="name"
                maxLength={100}
                required
              />
            </Field>
            <Field label="Email address">
              <input
                type="email"
                value={email}
                onChange={event => setEmail(event.target.value)}
                autoComplete="email"
                required
              />
            </Field>
            <Field
              label="Setup code"
              hint="It is in the portal’s hosting settings, as OWNER_SETUP_CODE."
            >
              <input
                type="password"
                value={setupCode}
                onChange={event => setSetupCode(event.target.value)}
                autoComplete="off"
                maxLength={512}
                required
              />
            </Field>
            <div className="usa-form-group app-field">
              <label className="usa-label" htmlFor="owner-setup-password">
                New password
              </label>
              <div className="usa-hint" id="owner-setup-password-hint">
                {passwordHint(passwordPolicy.minimumLength)}
              </div>
              <div className="stack">
                <input
                  className="usa-input"
                  id="owner-setup-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                  autoComplete="new-password"
                  minLength={passwordPolicy.minimumLength}
                  maxLength={200}
                  required
                  aria-describedby="owner-setup-password-hint"
                />
                <button
                  className="usa-button usa-button--unstyled"
                  type="button"
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword(value => !value)}
                >
                  {showPassword ? 'Hide password' : 'Show password'}
                </button>
              </div>
            </div>
            {error && <Notice tone="error">{error}</Notice>}
            <div>
              <button type="submit" className="usa-button" disabled={busy}>
                {busy ? 'Creating owner…' : 'Create platform owner'}
              </button>
            </div>
          </form>
        )}
      </Panel>
    </div>
  );
}
