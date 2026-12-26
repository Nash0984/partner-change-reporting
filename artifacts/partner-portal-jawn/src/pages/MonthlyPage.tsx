// One case, month by month: the hours counted, the notices to answer, and the agency's own records.
import {useMemo, useState} from 'react';
import {Link} from 'wouter';
import {api, type Program, type StaffUser} from '../api';
import {
  ErrorState,
  Field,
  Loading,
  Notice,
  Panel,
  tagClass,
} from '../components';
import {AnswerDeadlinesPanel} from '../components/AnswerDeadlinesPanel';
import {CasePage} from '../components/CasePage';
import {PROGRAM_NAMES, monthInWords} from '../residentWords';
import {formatDate, safeText, useRemote} from '../useRemote';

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
  return (
    <CasePage
      title="Hours and notices"
      intro="What the agency counted each month, and the notices this person has to answer."
      user={user}
    >
      {caseId => <HoursAndNotices caseId={caseId} user={user} />}
    </CasePage>
  );
}

const MONTH_RESULTS: Record<string, string> = {
  met: 'Enough',
  exempt: 'Hours do not apply',
  excluded: 'Hours do not apply',
  short: 'Not enough',
  unknown: 'No hours needed',
};

function HoursAndNotices({caseId, user}: {caseId: string; user: StaffUser}) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loadingRecord, setLoadingRecord] = useState('');
  const months = useRemote(signal => api.months(caseId, signal), [caseId]);
  const records = useRemote(
    signal => api.agencyRecords(caseId, signal),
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
  const basisLabels = useMemo(() => {
    const data = refData.data as Record<string, Basis[]> | null;
    return new Map(
      [
        ...(data?.exemptionBases ?? []),
        ...(data?.medicaidExemptionBases ?? []),
      ].map(({id, label}) => [id, label]),
    );
  }, [refData.data]);
  async function addRecord(e: React.FormEvent) {
    e.preventDefault();
    setMessage('');
    setError('');
    if (!caseId || !month || !source.trim()) {
      setError('Enter the month and the source.');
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
        'Income counts only for Medicaid. Choose Medicaid and enter an amount.',
      );
      return;
    }
    if (kind === 'exemption' && !exemption) {
      setError('Choose a reason.');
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
        `The record for ${monthInWords(m)} was downloaded. The audit log shows that you took a copy.`,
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
  const hasPendingReports = grouped.some(period =>
    period.results.some(result => Number(result.pendingPartnerRecords) > 0),
  );
  return (
    <>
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
      <div className="stack">
        <Panel
          title="Month by month"
          subtitle="The agency's own records are checked first, then approved partner reports."
          action={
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
          }
        >
          {hasPendingReports && (
            <Notice tone="info" silent testId="alert-monthly-pending-reports">
              A partner report for this case is still waiting for a decision, so
              it is not counted here.{' '}
              <Link href="/staff/queue">Review reports</Link>
            </Notice>
          )}
          {months.loading ? (
            <Loading />
          ) : months.error ? (
            <ErrorState message={months.error} retry={months.reload} />
          ) : grouped.length === 0 ? (
            <p>There are no months to show.</p>
          ) : (
            grouped.map(period => (
              <section
                className="month-block"
                key={period.month}
                data-testid={`period-${period.month}`}
              >
                <div className="month-block__head">
                  <h3>{monthInWords(period.month)}</h3>
                  <button
                    className="usa-button usa-button--unstyled"
                    type="button"
                    disabled={loadingRecord === period.month}
                    onClick={() => void download(period.month)}
                    data-testid={`button-download-record-${period.month}`}
                  >
                    {loadingRecord === period.month
                      ? 'Preparing…'
                      : 'Download the record'}
                    <span className="usa-sr-only">
                      {' '}
                      for {monthInWords(period.month)}
                    </span>
                  </button>
                </div>
                {period.results.map(result => (
                  <MonthResult
                    key={safeText(result.program)}
                    month={period.month}
                    result={result}
                  />
                ))}
              </section>
            ))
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
          subtitle="What the agency already had. Only your programs are shown."
        >
          {records.loading ? (
            <Loading />
          ) : records.error ? (
            <ErrorState message={records.error} retry={records.reload} />
          ) : agencyRows.length === 0 ? (
            <p>There are no agency records on this case.</p>
          ) : (
            <div
              className="usa-table-container--scrollable"
              tabIndex={0}
              role="region"
              aria-label="Agency records"
            >
              <table
                className="usa-table usa-table--borderless staff-table"
                data-testid="table-agency-records"
              >
                <thead>
                  <tr>
                    <th scope="col">Month</th>
                    <th scope="col">Record</th>
                    <th scope="col">Program</th>
                    <th scope="col">Source</th>
                    <th scope="col">Added</th>
                  </tr>
                </thead>
                <tbody>
                  {agencyRows.map(r => (
                    <tr key={r.id} data-testid={`row-agency-record-${r.id}`}>
                      <th scope="row">
                        {monthInWords(r.month)}
                        <span className="staff-table__under">{r.id}</span>
                      </th>
                      <td>
                        {r.kind === 'hours'
                          ? `${r.hours ?? 'Unknown'} hours`
                          : r.kind === 'income'
                            ? `$${(r.monthlyIncome ?? 0).toLocaleString('en-US')} income`
                            : (basisLabels.get(r.exemptionCode ?? '') ??
                              safeText(r.exemptionCode))}
                      </td>
                      <td>
                        {r.program
                          ? (PROGRAM_NAMES[r.program as Program] ?? r.program)
                          : 'Both'}
                      </td>
                      <td>{r.source}</td>
                      <td>
                        {formatDate(r.addedAt)}
                        <span className="staff-table__under">
                          {safeText(r.addedBy)}
                        </span>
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
          subtitle="Only from a source the agency has checked."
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
                      {PROGRAM_NAMES[p]}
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
                  <option value="exemption">
                    Reason the hours do not apply
                  </option>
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
                <Field label="Reason">
                  {refData.loading ? (
                    <select disabled>
                      <option>Loading reasons…</option>
                    </select>
                  ) : (
                    <select
                      value={exemption}
                      onChange={e => setExemption(e.target.value)}
                      required
                      data-testid="select-record-exemption"
                    >
                      <option value="">Choose a reason</option>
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
    </>
  );
}

/** One program's result for one month, with the reason and the rule behind it. */
function MonthResult({
  month,
  result,
}: {
  month: string;
  result: Record<string, unknown>;
}) {
  const program = safeText(result.program);
  const status = safeText(result.status);
  const hours = result.hours as Record<string, unknown> | undefined;
  const protection = result.coverageProtection as
    Record<string, unknown> | undefined;
  const sources = Array.isArray(result.sourcesChecked)
    ? (result.sourcesChecked as Array<Record<string, unknown>>)
    : [];
  const citation = resultCitation(result);
  return (
    <div className="month-result" data-testid={`result-${month}-${program}`}>
      <h4>
        {PROGRAM_NAMES[program as Program] ?? program}{' '}
        <span
          className={tagClass(
            status === 'short'
              ? 'pending'
              : status === 'unknown'
                ? undefined
                : 'approved',
          )}
        >
          {MONTH_RESULTS[status] ?? status}
        </span>
      </h4>
      {hours && (
        <p>
          <strong>
            {safeText(
              hours.total,
              String(Number(hours.agency ?? 0) + Number(hours.partners ?? 0)),
            )}{' '}
            of {safeText(result.hoursRequired)} hours.
          </strong>{' '}
          {safeText(hours.agency, '0')} from agency records,{' '}
          {safeText(hours.partners, '0')} from partners.
        </p>
      )}
      {protection && (
        <p data-testid={`protection-${month}`}>
          <strong>Coverage cannot end for these hours alone.</strong>{' '}
          {safeText(protection.reason)} ({safeText(protection.citation, '')})
        </p>
      )}
      <details>
        <summary>
          Reason and rule
          <span className="usa-sr-only">
            {' '}
            for {program}, {monthInWords(month)}
          </span>
        </summary>
        <p>
          {safeText(
            result.reason,
            result.decidedBy
              ? `Settled by ${safeText(result.decidedBy)}.`
              : 'No reason is on record.',
          )}
        </p>
        {citation && (
          <p data-testid={`citation-${month}-${program}`}>Rule: {citation}</p>
        )}
        {sources.length > 0 && (
          <ol>
            {sources.map(item => (
              <li key={safeText(item.source)}>
                {safeText(item.source)}: {safeText(item.found, '0')} found.{' '}
                {safeText(item.citation, '')}
              </li>
            ))}
          </ol>
        )}
      </details>
    </div>
  );
}
