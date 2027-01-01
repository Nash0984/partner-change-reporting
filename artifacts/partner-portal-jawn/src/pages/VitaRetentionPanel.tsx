import {useState} from 'react';
import {
  api,
  type ApiError,
  type StaffUser,
  type VitaRetentionCounts,
} from '../api';
import {
  DateText,
  ErrorState,
  Field,
  Loading,
  Notice,
  Panel,
} from '../components';
import {lastTaxYear} from '../lastTaxYear';
import {responseError, useRemote} from '../useRemote';

function countRows(counts: VitaRetentionCounts) {
  return [
    ['Tax returns', counts.returnCount],
    ['Generated XML payloads', counts.mefPayloadCount],
    ['Transmission records', counts.transmissionCount],
    ['Returns on legal hold', counts.legalHoldCount],
  ] as const;
}

export function VitaRetentionPanel({
  user,
  onClosed,
}: {
  user: StaffUser;
  onClosed: () => void;
}) {
  const [taxYear, setTaxYear] = useState(lastTaxYear);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [actionError, setActionError] = useState<unknown>(null);
  const year = Number(taxYear);
  const validYear = Number.isInteger(year) && year >= 2024 && year <= 2030;
  const preview = useRemote(
    signal => api.vitaFilingSeasonRetention(validYear ? year : 0, signal),
    [validYear ? year : 0],
  );
  const isCurrentPreview = preview.data?.taxYear === year;
  const canClose =
    user.role === 'admin' || user.role === 'vita_site_coordinator';
  const seasonClosed = Boolean(isCurrentPreview && preview.data?.closedAt);

  async function closeSeason() {
    if (
      !canClose ||
      !confirmed ||
      !validYear ||
      !isCurrentPreview ||
      !preview.data ||
      preview.data.closedAt
    ) {
      return;
    }
    setBusy(true);
    setActionError(null);
    setMessage('');
    try {
      const result = await api.closeVitaFilingSeason(year, preview.data.counts);
      setMessage(
        `Tax year ${result.taxYear} closed. Deleted ${result.deletedCounts.returnCount} returns, ${result.deletedCounts.mefPayloadCount} XML payloads, and ${result.deletedCounts.transmissionCount} transmission records.`,
      );
      setConfirmed(false);
      preview.reload();
      onClosed();
    } catch (caught) {
      setActionError(caught);
      if ((caught as ApiError | null)?.status === 409) preview.reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="Filing-season taxpayer-data deletion"
      subtitle="IRS Publication 4299 uses an event, not a fixed number of years: delete electronic taxpayer data when the site's filing-season return-preparation activities end."
      testId="panel-vita-season-retention"
    >
      <div className="form-grid">
        <Field
          label="Tax year"
          hint="Choose the site's completed filing season. Supported years: 2024–2030."
        >
          <input
            type="number"
            min={2024}
            max={2030}
            step={1}
            value={taxYear}
            onChange={event => {
              setTaxYear(event.target.value);
              setConfirmed(false);
              setMessage('');
              setActionError(null);
            }}
            data-testid="input-vita-retention-year"
          />
        </Field>
        <div className="field">
          <strong>Preview counts</strong>
          <button
            className="button secondary compact"
            type="button"
            onClick={preview.reload}
            disabled={!validYear || preview.loading}
            data-testid="button-vita-retention-preview"
          >
            Refresh preview
          </button>
        </div>

        {preview.loading && <Loading label="Loading VITA retention preview" />}
        {!preview.loading && preview.error && (
          <div className="wide">
            <ErrorState message={preview.error} retry={preview.reload} />
          </div>
        )}
        {!preview.loading &&
          !preview.error &&
          isCurrentPreview &&
          preview.data && (
            <div className="wide">
              {seasonClosed ? (
                <Notice tone="success" testId="status-vita-season-closed">
                  Tax year {year} was closed on{' '}
                  <DateText value={preview.data.closedAt} />. The service
                  deleted {preview.data.deletedCounts?.returnCount ?? 0}{' '}
                  returns, {preview.data.deletedCounts?.mefPayloadCount ?? 0}{' '}
                  XML payloads, and{' '}
                  {preview.data.deletedCounts?.transmissionCount ?? 0}{' '}
                  transmission records.
                </Notice>
              ) : (
                <div
                  className="vita-stat-grid"
                  role="group"
                  aria-label="Records in this tax year"
                >
                  {countRows(preview.data.counts).map(([label, count]) => (
                    <div className="report-card" key={label}>
                      <strong>{count}</strong>
                      <div>{label}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

        {preview.data?.retentionPolicy.sources && (
          <div className="wide report-detail">
            <h3>IRS sources</h3>
            <ul>
              {preview.data.retentionPolicy.sources.map(source => (
                <li key={source.url}>
                  <a href={source.url} target="_blank" rel="noreferrer">
                    {source.title}
                  </a>
                </li>
              ))}
            </ul>
            <p className="notice-quiet">
              This removes rows from the live application database. Database
              backups may retain older copies until the database provider's
              backup-expiration policy removes them; this action does not erase
              those backup copies.
            </p>
          </div>
        )}

        {actionError !== null && (
          <div className="wide">
            <Notice tone="error" testId="status-vita-retention-error">
              {responseError(actionError)}
            </Notice>
          </div>
        )}
        {message && (
          <div className="wide">
            <Notice tone="success" testId="status-vita-retention-success">
              {message}
            </Notice>
          </div>
        )}

        {!seasonClosed && canClose && isCurrentPreview && preview.data && (
          <>
            {preview.data.counts.legalHoldCount > 0 && (
              <div className="wide">
                <Notice tone="error">
                  Deletion is blocked because{' '}
                  {preview.data.counts.legalHoldCount} return(s) have an active
                  legal hold. This app has no legal-hold release action; keep
                  the season open until the hold is resolved outside this
                  workflow.
                </Notice>
              </div>
            )}
            <div className="wide">
              <Notice tone="warning">
                Close this year only after the site's tax-return preparation
                activities for the filing season have ended. The action is
                irreversible in the live database.
              </Notice>
            </div>
            {preview.data.counts.legalHoldCount === 0 && (
              <>
                <div className="wide">
                  <label className="checkline">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={event => setConfirmed(event.target.checked)}
                      disabled={busy}
                      data-testid="checkbox-vita-retention-confirm"
                    />
                    <span>
                      I reviewed the counts and confirm deletion of the taxpayer
                      return data for this tax year.
                    </span>
                  </label>
                </div>
                <div className="wide">
                  <button
                    className="button danger"
                    type="button"
                    onClick={() => void closeSeason()}
                    disabled={!confirmed || busy || preview.loading}
                    data-testid="button-vita-retention-close"
                  >
                    {busy
                      ? 'Deleting records…'
                      : 'Close season and delete records'}
                  </button>
                </div>
              </>
            )}
          </>
        )}
        {!canClose && (
          <p className="wide notice-quiet">
            Only an agency administrator or VITA site coordinator can close a
            filing season.
          </p>
        )}
        {preview.data?.retentionPolicy.notes.map(note => (
          <p className="wide table-note" key={note}>
            {note}
          </p>
        ))}
      </div>
    </Panel>
  );
}
