import {useMemo, useState} from 'react';
import {Link} from 'wouter';
import {api, type Program, type StaffUser} from '../api';
import {
  Empty,
  ErrorState,
  Field,
  Loading,
  Notice,
  PageIntro,
  Panel,
  tagClass,
} from '../components';
import {AnswerDeadlinesPanel} from '../components/AnswerDeadlinesPanel';
import {caseIdValid, formatDate, safeText, useRemote} from '../useRemote';

type Basis = {id: string; label: string; claimable: boolean; citation?: string};
type MonthRow = {month: string; results: Array<Record<string, unknown>>};
type AgencyRow = {
  id: string;
  month: string;
  program?: string | null;
  kind: string;
  hours?: number | null;
  monthlyIncome?: number | null;
  exemptionCode?: string | null;
  source: string;
  addedAt?: string;
  addedBy?: string;
};

// The authority the API returns with a result: an exemption basis, the Medicaid income test, or the hours rule.
function resultCitation(result: Record<string, unknown>): string {
  for (const key of ['exemption', 'income'] as const) {
    const part = result[key] as Record<string, unknown> | undefined;
    if (part && typeof part.citation === 'string' && part.citation.trim())
      return part.citation;
  }
  return typeof result.citation === 'string' ? result.citation : '';
}

export function MonthlyPage({user}: {user: StaffUser}) {
  const [entry, setEntry] = useState('');
  const [caseId, setCaseId] = useState('');
  const [validation, setValidation] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loadingRecord, setLoadingRecord] = useState('');
  const months = useRemote(
    signal => (caseId ? api.months(caseId, signal) : Promise.resolve(null)),
    [caseId],
  );
  const records = useRemote(
    signal =>
      caseId ? api.agencyRecords(caseId, signal) : Promise.resolve(null),
    [caseId],
  );
  const refData = useRemote(signal => api.reference(signal), []);
  const monthlyPrograms = useMemo(
    () =>
      user.programs.filter(
        (p): p is Program => p === 'snap' || p === 'medicaid',
      ),
    [user.programs],
  );
  const [month, setMonth] = useState('');
  const [program, setProgram] = useState<Program | ''>(
    monthlyPrograms.length === 1 ? monthlyPrograms[0] : '',
  );
  const [kind, setKind] = useState<'hours' | 'income' | 'exemption'>('hours');
  const [hours, setHours] = useState('');
  const [income, setIncome] = useState('');
  const [exemption, setExemption] = useState('');
  const [source, setSource] = useState('');
  const basisOptions = useMemo(() => {
    const data = refData.data as Record<string, unknown> | null;
    const snap = Array.isArray(data?.exemptionBases)
      ? (data.exemptionBases as Basis[]).filter(b => b.claimable)
      : [];
    const medicaid = Array.isArray(data?.medicaidExemptionBases)
      ? (data.medicaidExemptionBases as Basis[]).filter(b => b.claimable)
      : [];
    if (program === 'medicaid') return medicaid;
    if (program === 'snap') return snap;
    if (user.programs.includes('snap') && user.programs.includes('medicaid')) {
      const ids = new Set(medicaid.map(item => item.id));
      return snap.filter(item => ids.has(item.id));
    }
    return [];
  }, [refData.data, program, user.programs]);
  function findCase(e: React.FormEvent) {
    e.preventDefault();
    const value = entry.trim();
    if (!caseIdValid(value)) {
      setValidation(
        'Enter a case number using 3 to 64 letters, numbers or dashes.',
      );
      return;
    }
    setCaseId(value);
    setValidation('');
    setMessage('');
    setError('');
  }
  async function addRecord(e: React.FormEvent) {
    e.preventDefault();
    setMessage('');
    setError('');
    if (!caseId || !month || !source.trim()) {
      setError('Complete the month and source fields.');
      return;
    }
    if (program && !user.programs.includes(program)) {
      setError('Choose a program assigned to your account.');
      return;
    }
    if (
      !program &&
      !(user.programs.includes('snap') && user.programs.includes('medicaid'))
    ) {
      setError(
        'A record for both programs needs access to both. Choose your assigned program.',
      );
      return;
    }
    if (
      kind === 'hours' &&
      (!hours || Number(hours) < 0 || Number(hours) > 744)
    ) {
      setError('Enter hours from 0 to 744.');
      return;
    }
    if (
      kind === 'income' &&
      (program !== 'medicaid' || !income || Number(income) < 0)
    ) {
      setError(
        'Income records need Medicaid access and a non-negative amount.',
      );
      return;
    }
    if (kind === 'exemption' && !exemption) {
      setError('Choose an exemption basis from the agency reference list.');
      return;
    }
    const body: Record<string, unknown> = {month, kind, source: source.trim()};
    if (program) body.program = program;
    if (kind === 'hours') body.hours = Number(hours);
    if (kind === 'income') body.monthlyIncome = Number(income);
    if (kind === 'exemption') body.exemptionCode = exemption;
    try {
      await api.addAgencyRecord(caseId, body);
      setMessage('Agency record added.');
      setMonth('');
      setHours('');
      setIncome('');
      setExemption('');
      setSource('');
      months.reload();
      records.reload();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'The record could not be added.',
      );
    }
  }
  async function download(m: string) {
    setLoadingRecord(m);
    setError('');
    setMessage('');
    try {
      const data = await api.caseRecord(caseId, m);
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      const href = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = href;
      link.download = `case-record-${caseId}-${m}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(href);
      setMessage(
        `Case record for ${m} downloaded. The export request was recorded by the agency.`,
      );
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'The case record could not be downloaded.',
      );
    } finally {
      setLoadingRecord('');
    }
  }
  const monthData = months.data as Record<string, unknown> | null;
  const monthRows = Array.isArray(monthData?.months)
    ? (monthData.months as MonthRow[])
    : [];
  const recordData = records.data as Record<string, unknown> | null;
  const agencyRows = Array.isArray(recordData?.records)
    ? (recordData.records as AgencyRow[])
    : [];
  const grouped = [...monthRows].sort((a, b) => b.month.localeCompare(a.month));
  const shortResults = grouped.flatMap(period =>
    period.results
      .filter(result => result.status === 'short')
      .map(
        result => `${period.month} ${safeText(result.program).toUpperCase()}`,
      ),
  );
  const hasPendingReports = grouped.some(period =>
    period.results.some(result => Number(result.pendingPartnerRecords) > 0),
  );
  return (
    <>
      <PageIntro eyebrow="Case review" title="Monthly results">
        See results by period and the sources checked in order. Agency data is
        checked before approved partner records.
      </PageIntro>
      {shortResults.length > 0 && (
        <Notice tone="warning" testId="alert-monthly-short-results">
          The service returned below-requirement results for{' '}
          {shortResults.join(', ')}. Open a period to review the hours and
          sources checked.
        </Notice>
      )}
      {hasPendingReports && (
        <Notice tone="info" testId="alert-monthly-pending-reports">
          Some partner reports are still pending review and are not included in
          these monthly results.
        </Notice>
      )}
      <Panel
        title="Find a case"
        subtitle="Enter the case number from an agency notice."
      >
        <form className="toolbar" onSubmit={findCase}>
          <Field label="Case number">
            <input
              id="months-case"
              value={entry}
              onChange={e => setEntry(e.target.value)}
              autoComplete="off"
              maxLength={64}
              required
              data-testid="input-months-case"
            />
          </Field>
          <button
            className="usa-button"
            type="submit"
            data-testid="button-months-search"
          >
            Show results
          </button>
        </form>
        {validation && <Notice tone="error">{validation}</Notice>}
      </Panel>
      {message && (
        <Notice tone="success" testId="status-monthly-success">
          {message}
        </Notice>
      )}
      {error && (
        <Notice tone="error" testId="status-monthly-error">
          {error}
        </Notice>
      )}
      {caseId && (
        <div className="stack" style={{marginTop: 18}}>
          <Panel
            title={`Monthly results · ${caseId}`}
            subtitle="Results and source trails returned by the agency service."
            action={
              <div className="page-actions">
                <Link
                  className="usa-button usa-button--outline"
                  href={`/staff/eligibility?caseId=${encodeURIComponent(caseId)}`}
                  data-testid="link-monthly-to-eligibility"
                >
                  Eligibility profile
                </Link>
                <Link
                  className="usa-button usa-button--outline"
                  href={`/staff/ex-parte?caseId=${encodeURIComponent(caseId)}`}
                  data-testid="link-monthly-to-ex-parte"
                >
                  Ex parte renewal
                </Link>
                <button
                  type="button"
                  className="usa-button usa-button--outline"
                  onClick={() => {
                    months.reload();
                    records.reload();
                  }}
                  data-testid="button-refresh-months"
                >
                  Refresh
                </button>
              </div>
            }
          >
            {months.loading ? (
              <Loading />
            ) : months.error ? (
              <ErrorState message={months.error} retry={months.reload} />
            ) : grouped.length === 0 ? (
              <Empty title="No monthly results available">
                No result periods were returned for this case.
              </Empty>
            ) : (
              <div className="stack">
                {grouped.map(period => (
                  <details
                    className="period-card"
                    key={period.month}
                    open
                    data-testid={`period-${period.month}`}
                  >
                    <summary>
                      <span>{period.month}</span>
                      <span className="text-base-dark font-sans-3xs">
                        {period.results.length} program{' '}
                        {period.results.length === 1 ? 'result' : 'results'}
                      </span>
                    </summary>
                    <div className="period-body">
                      {period.results.map((result, i) => {
                        const sources = Array.isArray(result.sourcesChecked)
                          ? (result.sourcesChecked as Array<
                              Record<string, unknown>
                            >)
                          : [];
                        const protection = result.coverageProtection as
                          Record<string, unknown> | undefined;
                        const hours = result.hours as
                          Record<string, unknown> | undefined;
                        return (
                          <section
                            key={`${safeText(result.program)}-${i}`}
                            style={{paddingTop: 14}}
                            data-testid={`result-${period.month}-${safeText(result.program)}`}
                          >
                            <div className="report-top">
                              <h3>{safeText(result.program).toUpperCase()}</h3>
                              <span
                                className={tagClass(
                                  result.status === 'met' ||
                                    result.status === 'exempt' ||
                                    result.status === 'excluded'
                                    ? 'approved'
                                    : 'pending',
                                )}
                              >
                                {safeText(result.status)}
                              </span>
                            </div>
                            <p>
                              {safeText(
                                result.reason,
                                result.decidedBy
                                  ? `Determined by ${safeText(result.decidedBy)}.`
                                  : 'No additional explanation was returned.',
                              )}
                            </p>
                            {resultCitation(result) && (
                              <p
                                className="text-base-dark font-sans-3xs"
                                data-testid={`citation-${period.month}-${safeText(result.program)}`}
                              >
                                Authority: {resultCitation(result)}
                              </p>
                            )}
                            {protection && (
                              <p data-testid={`protection-${period.month}`}>
                                <strong>
                                  Coverage cannot end for these hours alone.
                                </strong>{' '}
                                {safeText(protection.reason)}{' '}
                                {safeText(protection.citation, '')}
                              </p>
                            )}
                            {hours && (
                              <p className="text-base-dark font-sans-3xs">
                                Agency hours: {safeText(hours.agency, '0')} ·
                                Partner hours: {safeText(hours.partners, '0')}
                                {hours.total !== undefined
                                  ? ` · Total: ${safeText(hours.total)}`
                                  : ''}
                              </p>
                            )}
                            <h4>Sources checked</h4>
                            {sources.length ? (
                              <ol className="trail">
                                {sources.map((item, index) => (
                                  <li key={index}>
                                    <strong>{safeText(item.source)}</strong> —{' '}
                                    {safeText(item.found, '0')} record(s) found.{' '}
                                    {safeText(item.citation, '')}
                                  </li>
                                ))}
                              </ol>
                            ) : (
                              <p className="text-base-dark font-sans-3xs">
                                No source entries were returned.
                              </p>
                            )}
                          </section>
                        );
                      })}
                      <button
                        className="usa-button usa-button--outline"
                        type="button"
                        disabled={loadingRecord === period.month}
                        onClick={() => download(period.month)}
                        data-testid={`button-download-record-${period.month}`}
                      >
                        {loadingRecord === period.month
                          ? 'Preparing…'
                          : 'Download audited case record'}
                      </button>
                    </div>
                  </details>
                ))}
              </div>
            )}
          </Panel>
          <AnswerDeadlinesPanel
            key={caseId}
            caseId={caseId}
            programs={monthlyPrograms}
            shortMonths={grouped
              .filter(period =>
                period.results.some(result => result.status === 'short'),
              )
              .map(period => period.month)}
          />
          <Panel
            title="Agency records"
            subtitle="Agency-provided records for the selected case."
          >
            <p className="text-base-dark font-sans-3xs">
              This list includes only programs available to your staff account.
            </p>
            {records.loading ? (
              <Loading />
            ) : records.error ? (
              <ErrorState message={records.error} retry={records.reload} />
            ) : agencyRows.length === 0 ? (
              <Empty title="No agency records returned">
                Add a record below only when you have a source in the agency
                system.
              </Empty>
            ) : (
              <div className="usa-table-container--scrollable" tabIndex={0}>
                <table
                  className="usa-table usa-table--borderless"
                  data-testid="table-agency-records"
                >
                  <thead>
                    <tr>
                      <th>Record</th>
                      <th>Month</th>
                      <th>Program</th>
                      <th>Type</th>
                      <th>Value</th>
                      <th>Source</th>
                      <th>Added by</th>
                    </tr>
                  </thead>
                  <tbody>
                    {agencyRows.map(r => (
                      <tr key={r.id} data-testid={`row-agency-record-${r.id}`}>
                        <td className="mono">{r.id}</td>
                        <td>{r.month}</td>
                        <td>{r.program?.toUpperCase() || 'Both'}</td>
                        <td>{r.kind}</td>
                        <td>
                          {r.kind === 'hours'
                            ? `${r.hours ?? 'Not recorded'} hours`
                            : r.kind === 'income'
                              ? `$${r.monthlyIncome ?? 'Not recorded'}`
                              : safeText(r.exemptionCode)}
                        </td>
                        <td>{r.source}</td>
                        <td>
                          {safeText(r.addedBy)} · {formatDate(r.addedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <Panel
            title="Add an agency record"
            subtitle="Use a verified agency source. Fields are checked again by the service."
          >
            {refData.error ? (
              <ErrorState message={refData.error} retry={refData.reload} />
            ) : (
              <form
                onSubmit={addRecord}
                className="form-grid"
                data-testid="form-agency-record"
              >
                <Field label="Month">
                  <input
                    type="month"
                    value={month}
                    onChange={e => setMonth(e.target.value)}
                    required
                    data-testid="input-record-month"
                  />
                </Field>
                <Field
                  label="Program"
                  hint={
                    !monthlyPrograms.includes('snap') ||
                    !monthlyPrograms.includes('medicaid')
                      ? 'Only programs assigned to your account are shown.'
                      : 'A record for both programs is allowed only when assigned to both.'
                  }
                >
                  <select
                    value={program}
                    onChange={e => setProgram(e.target.value as Program | '')}
                    data-testid="select-record-program"
                  >
                    {monthlyPrograms.length > 1 && (
                      <option value="">Both programs</option>
                    )}
                    {monthlyPrograms.map(p => (
                      <option key={p} value={p}>
                        {p.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Record type">
                  <select
                    value={kind}
                    onChange={e => setKind(e.target.value as typeof kind)}
                    data-testid="select-record-kind"
                  >
                    <option value="hours">Hours</option>
                    <option value="income">Monthly income (Medicaid)</option>
                    <option value="exemption">Exemption</option>
                  </select>
                </Field>
                {kind === 'hours' && (
                  <Field label="Hours" hint="Enter a value from 0 to 744.">
                    <input
                      type="number"
                      min="0"
                      max="744"
                      step="0.5"
                      value={hours}
                      onChange={e => setHours(e.target.value)}
                      required
                      data-testid="input-record-hours"
                    />
                  </Field>
                )}
                {kind === 'income' && (
                  <Field label="Monthly income in dollars">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={income}
                      onChange={e => setIncome(e.target.value)}
                      required
                      data-testid="input-record-income"
                    />
                  </Field>
                )}
                {kind === 'exemption' && (
                  <Field label="Exemption basis">
                    {refData.loading ? (
                      <select disabled>
                        <option>Loading agency options…</option>
                      </select>
                    ) : (
                      <select
                        value={exemption}
                        onChange={e => setExemption(e.target.value)}
                        required
                        data-testid="select-record-exemption"
                      >
                        <option value="">Select a basis</option>
                        {basisOptions.map(b => (
                          <option key={b.id} value={b.id}>
                            {b.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                )}
                <Field
                  label="Source"
                  hint="Name the agency data source, up to 200 characters."
                  wide
                >
                  <input
                    value={source}
                    onChange={e => setSource(e.target.value)}
                    maxLength={200}
                    required
                    data-testid="input-record-source"
                  />
                </Field>
                <div className="wide">
                  <button
                    className="usa-button"
                    type="submit"
                    data-testid="button-add-agency-record"
                  >
                    Add agency record
                  </button>
                </div>
              </form>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}
