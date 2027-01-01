// Deletes a filing season's tax returns once the site has finished them. IRS Publication 4299 ties this to the end of
// the season and sets no number of years.
import {useState} from 'react';
import {api, type ApiError, type StaffUser} from '../api';
import {
  Check,
  ConfirmDialog,
  DateText,
  ErrorState,
  Facts,
  Field,
  Loading,
  Notice,
} from '../components';
import {ActionMessage} from '../components/ActionMessage';
import {todayHere} from '../residentWords';
import {responseError, useRemote} from '../useRemote';

const YEARS = [2024, 2025, 2026, 2027, 2028, 2029, 2030];

export function VitaRetentionPanel({
  user,
  onClosed,
}: {
  user: StaffUser;
  onClosed: () => void;
}) {
  const [year, setYear] = useState(Number(todayHere().slice(0, 4)) - 1);
  const [asking, setAsking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{done?: string; problem?: string}>({});
  const preview = useRemote(
    signal => api.vitaFilingSeasonRetention(year, signal),
    [year],
  );
  // The last year's counts stay in memory while the next year loads, and must not be deleted by mistake.
  const season = preview.data?.taxYear === year ? preview.data : null;
  const canClose =
    user.role === 'admin' || user.role === 'vita_site_coordinator';
  const held = season?.counts.legalHoldCount ?? 0;

  async function close() {
    if (!season) return;
    setBusy(true);
    setResult({});
    try {
      const {deletedCounts} = await api.closeVitaFilingSeason(
        year,
        season.counts,
      );
      setResult({
        done: `The ${year} season is closed. ${deletedCounts.returnCount} returns and everything made from them are deleted.`,
      });
      preview.reload();
      onClosed();
    } catch (caught) {
      setResult({problem: responseError(caught)});
      // The counts changed since they were shown, so show the new ones.
      if ((caught as ApiError | null)?.status === 409) preview.reload();
    } finally {
      setBusy(false);
      setAsking(false);
      setChecked(false);
    }
  }

  return (
    <div data-testid="panel-vita-season-retention">
      <p>
        When your site has finished its returns for a season, the IRS has you
        delete the taxpayer data.
      </p>
      <ActionMessage
        done={result.done}
        problem={result.problem}
        testId="status-vita-retention"
      />
      <Field label="Tax year">
        <select
          value={year}
          onChange={event => {
            setYear(Number(event.target.value));
            setResult({});
          }}
          data-testid="input-vita-retention-year"
        >
          {YEARS.map(one => (
            <option key={one} value={one}>
              {one}
            </option>
          ))}
        </select>
      </Field>
      {preview.error ? (
        <ErrorState message={preview.error} retry={preview.reload} />
      ) : !season ? (
        <Loading label="Counting the records" />
      ) : season.closedAt ? (
        <Notice tone="info" silent testId="status-vita-season-closed">
          This season was closed on <DateText value={season.closedAt} />.{' '}
          {season.deletedCounts?.returnCount ?? 0} returns were deleted.
        </Notice>
      ) : (
        <>
          <Facts
            facts={[
              {label: 'Tax returns', value: season.counts.returnCount},
              {label: 'E-file documents', value: season.counts.mefPayloadCount},
              {
                label: 'Records of sending',
                value: season.counts.transmissionCount,
              },
              {label: 'Returns on legal hold', value: held},
            ]}
          />
          {!canClose ? (
            <p>
              Only an administrator or a site coordinator can close a season.
            </p>
          ) : held > 0 ? (
            <Notice tone="warning" silent>
              {held === 1 ? 'A return is' : `${held} returns are`} on legal
              hold, so this season cannot be closed yet.
            </Notice>
          ) : (
            <button
              className="usa-button usa-button--secondary"
              type="button"
              onClick={() => setAsking(true)}
              disabled={busy || preview.loading}
              data-testid="button-vita-retention-close"
            >
              Close {year} and delete its returns
            </button>
          )}
        </>
      )}
      {season && (
        <details>
          <summary>What the IRS says</summary>
          <ul className="usa-list">
            {season.retentionPolicy.notes.map(note => (
              <li key={note}>{note}</li>
            ))}
            {season.retentionPolicy.sources.map(source => (
              <li key={source.url}>
                <a href={source.url} target="_blank" rel="noreferrer">
                  {source.title}
                </a>
              </li>
            ))}
            <li>
              Backups of the database may keep older copies until they expire.
            </li>
          </ul>
        </details>
      )}
      {asking && season && (
        <ConfirmDialog
          title={`Delete every ${year} return?`}
          description={`This deletes ${season.counts.returnCount} returns, ${season.counts.mefPayloadCount} e-file documents and ${season.counts.transmissionCount} records of sending. It cannot be undone, and no one can add to ${year} again.`}
          confirmLabel={busy ? 'Deleting…' : 'Delete them'}
          cancelLabel="Keep them"
          confirmDisabled={!checked || busy}
          onCancel={() => {
            if (!busy) setAsking(false);
          }}
          onConfirm={() => void close()}
        >
          <Check
            checked={checked}
            onChange={event => setChecked(event.target.checked)}
            data-testid="checkbox-vita-retention-confirm"
          >
            Our site has finished all its returns for {year}
          </Check>
        </ConfirmDialog>
      )}
    </div>
  );
}
