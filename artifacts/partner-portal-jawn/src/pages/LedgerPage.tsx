// How SNAP benefits changed on one case, next to what should have changed them.
import {api, type StaffUser} from '../api';
import {ErrorState, Facts, Loading, tagClass} from '../components';
import {CasePage} from '../components/CasePage';
import {safeText, useRemote} from '../useRemote';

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
const RESULTS: Record<string, string> = {
  balanced: 'Matches',
  unexplained: 'No reason on record',
  'not applied': 'Change not made',
  undocumented: 'Not written down',
};
const dollars = (amount: number | null | undefined, missing: string) =>
  amount === null || amount === undefined
    ? missing
    : `${amount < 0 ? '-' : ''}$${Math.abs(amount).toLocaleString('en-US')}`;

export function LedgerPage({user}: {user: StaffUser}) {
  return (
    <CasePage
      title="SNAP changes"
      intro="Each row is a change someone reported, the benefit change it should cause, and the change on record."
      user={user}
    >
      {caseId => <Ledger caseId={caseId} />}
    </CasePage>
  );
}

function Ledger({caseId}: {caseId: string}) {
  const remote = useRemote(signal => api.ledger(caseId, signal), [caseId]);
  if (remote.loading) return <Loading label="Loading changes" />;
  if (remote.error)
    return <ErrorState message={remote.error} retry={remote.reload} />;
  const data = (remote.data ?? {}) as Record<string, unknown>;
  const rows = Array.isArray(data.rows) ? (data.rows as LedgerRow[]) : [];
  if (rows.length === 0)
    return <p data-testid="text-no-ledger">No changes are on record.</p>;
  return (
    <div data-testid="panel-ledger-result">
      <Facts
        facts={[
          {
            label: 'Rows that match',
            value: `${safeText(data.balanced, '0')} of ${rows.length}`,
          },
          {
            label: 'Benefits to look into',
            value: dollars(Number(data.dollarsToReview ?? 0), '$0'),
          },
          {
            label: 'Hours from partners',
            value: safeText(data.partnerHours, '0'),
          },
        ]}
      />
      <div
        className="usa-table-container--scrollable"
        tabIndex={0}
        role="region"
        aria-label="SNAP changes"
      >
        <table
          className="usa-table usa-table--borderless staff-table"
          data-testid="table-ledger"
        >
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col">What changed</th>
              <th scope="col">Should change by</th>
              <th scope="col">Changed by</th>
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={`${row.month}-${i}`} data-testid={`row-ledger-${i}`}>
                <th scope="row">{safeText(row.month)}</th>
                <td>
                  {safeText(row.inputChange)}
                  <span className="staff-table__under">
                    From {safeText(row.source)}
                  </span>
                </td>
                <td>{dollars(row.expectedChange, 'Not worked out')}</td>
                <td>{dollars(row.recordedChange, 'Not recorded')}</td>
                <td>
                  <span
                    className={tagClass(
                      row.result === 'balanced' ? 'approved' : 'pending',
                    )}
                  >
                    {RESULTS[row.result ?? ''] ?? safeText(row.result)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
