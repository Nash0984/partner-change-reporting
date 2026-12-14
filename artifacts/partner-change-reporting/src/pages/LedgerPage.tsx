import {useState} from 'react';
import {api} from '../api';
import {
  Empty,
  ErrorState,
  Loading,
  Notice,
  PageIntro,
  Panel,
  tagClass,
  Field,
} from '../components';
import {caseIdValid, safeText, useRemote} from '../useRemote';

type LedgerRow = {
  month?: string;
  inputChange?: string;
  source?: string;
  documented?: boolean;
  expectedChange?: number | null;
  recordedChange?: number | null;
  result?: string;
  hours?: number;
};
export function LedgerPage() {
  const [input, setInput] = useState('');
  const [caseId, setCaseId] = useState('');
  const [validation, setValidation] = useState('');
  const remote = useRemote(
    signal =>
      caseId ? api.ledger(caseId, signal) : Promise.resolve(null),
    [caseId],
  );
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = input.trim();
    if (!caseIdValid(value)) {
      setValidation(
        'Enter a case number using 3 to 64 letters, numbers or dashes.',
      );
      return;
    }
    setValidation('');
    setCaseId(value);
  }
  const data = remote.data as Record<string, unknown> | null;
  const rows = Array.isArray(data?.rows) ? (data.rows as LedgerRow[]) : [];
  return (
    <>
      <PageIntro eyebrow="Case review" title="Case ledger">
        Review documented input changes alongside recorded benefit changes. The
        ledger is available to staff assigned to SNAP.
      </PageIntro>
      <Panel
        title="Find a case"
        subtitle="Enter the case number from an agency notice."
      >
        <form className="toolbar" onSubmit={submit}>
          <Field label="Case number">
            <input
              id="ledger-case"
              value={input}
              onChange={e => setInput(e.target.value)}
              autoComplete="off"
              maxLength={64}
              required
              data-testid="input-ledger-case"
            />
          </Field>
          <button
            className="usa-button"
            type="submit"
            data-testid="button-ledger-search"
          >
            Show case
          </button>
        </form>
        {validation && <Notice tone="error">{validation}</Notice>}
      </Panel>
      {caseId && (
        <Panel
          title={`Case ${caseId}`}
          subtitle="Each row shows the source and whether a cause was documented."
          testId="panel-ledger-result"
        >
          {remote.loading ? (
            <Loading />
          ) : remote.error ? (
            <ErrorState message={remote.error} retry={remote.reload} />
          ) : (
            data && (
              <>
                <div className="toolbar">
                  <span className="usa-tag" data-testid="text-ledger-balanced">
                    {safeText(data.balanced, '0')} balanced rows
                  </span>
                  <span className="usa-tag" data-testid="text-ledger-review">
                    {safeText(data.dollarsToReview, '0')} value to review
                  </span>
                  <span className="usa-tag" data-testid="text-ledger-hours">
                    {safeText(data.partnerHours, '0')} partner hours
                  </span>
                </div>
                {rows.length === 0 ? (
                  <Empty title="No ledger entries for this case">
                    No case changes have been returned by the service.
                  </Empty>
                ) : (
                  <div className="usa-table-container--scrollable" tabIndex={0}>
                    <table
                      className="usa-table usa-table--borderless"
                      data-testid="table-ledger"
                    >
                      <caption>Case ledger entries for {caseId}</caption>
                      <thead>
                        <tr>
                          <th>Month</th>
                          <th>Input change</th>
                          <th>Source</th>
                          <th>Expected change</th>
                          <th>Recorded change</th>
                          <th>Result</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row, i) => (
                          <tr
                            key={`${row.month}-${i}`}
                            data-testid={`row-ledger-${i}`}
                          >
                            <td>{safeText(row.month)}</td>
                            <td>{safeText(row.inputChange)}</td>
                            <td>{safeText(row.source)}</td>
                            <td>
                              {row.expectedChange === null ||
                              row.expectedChange === undefined
                                ? 'Not calculated'
                                : `$${row.expectedChange}`}
                            </td>
                            <td>
                              {row.recordedChange === null ||
                              row.recordedChange === undefined
                                ? 'Not recorded'
                                : `$${row.recordedChange}`}
                            </td>
                            <td>
                              <span
                                className={tagClass(
                                  row.result === 'balanced'
                                    ? 'approved'
                                    : 'pending',
                                )}
                              >
                                {safeText(row.result)}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )
          )}
        </Panel>
      )}
    </>
  );
}
