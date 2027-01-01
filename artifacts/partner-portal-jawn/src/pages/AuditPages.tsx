// The agency's audit log and the platform's own.
import {api} from '../api';
import {ErrorState, Facts, Loading, Notice, PageIntro} from '../components';
import {AuditEntries} from '../components/AuditEntries';
import type {AuditEntry} from '../components/auditWords';
import {formatDateTime, safeText, useRemote} from '../useRemote';

/** The server names at most this many changed entries. */
const MOST_CHANGED_NAMED = 20;

type Check = {
  entriesChecked?: number;
  changedEntryIds?: number[];
  checkpoint?: {madeAt?: string; treeSize?: number} | null;
  checkpointMatches?: boolean | null;
};

export function AuditPage() {
  const remote = useRemote(signal => api.audit(signal), []);
  const data = remote.data as {entries?: AuditEntry[]; check?: Check} | null;
  const entries = data?.entries ?? [];
  return (
    <>
      <PageIntro
        title="Audit log"
        actions={
          <button
            type="button"
            className="usa-button usa-button--outline"
            onClick={remote.reload}
            data-testid="button-refresh-audit"
          >
            Refresh
          </button>
        }
      >
        Who did what, and when. No one can change or delete an entry here.
      </PageIntro>
      {remote.loading ? (
        <Loading label="Loading the audit log" />
      ) : remote.error ? (
        <ErrorState message={remote.error} retry={remote.reload} />
      ) : (
        <>
          {data?.check && <WasAnythingChanged check={data.check} />}
          <h2>
            {entries.length === 1
              ? 'The latest entry'
              : `The latest ${entries.length} entries`}
          </h2>
          {entries.length === 0 ? (
            <p>Nothing has been recorded yet.</p>
          ) : (
            <AuditEntries entries={entries} testId="table-audit" />
          )}
        </>
      )}
    </>
  );
}

function sealInWords({checkpoint, checkpointMatches}: Check): string {
  if (!checkpoint)
    return 'None yet. The portal signs one a day once the person who runs it adds a signing key in the hosting settings.';
  const seal = `Signed ${formatDateTime(checkpoint.madeAt)}, over the first ${safeText(checkpoint.treeSize, 'unknown number of')} entries`;
  if (checkpointMatches === true) return `${seal}. It matches.`;
  if (checkpointMatches === false) return `${seal}. It does not match.`;
  return `${seal}. The portal has no key to check it with.`;
}

function WasAnythingChanged({check}: {check: Check}) {
  const changed = check.changedEntryIds ?? [];
  const entriesMatch = changed.length === 0;
  const sealMatches = check.checkpointMatches !== false;
  return (
    <section className="margin-bottom-4" data-testid="status-audit-check">
      <Notice tone={entriesMatch && sealMatches ? 'success' : 'error'} silent>
        {entriesMatch && sealMatches ? (
          <strong>The log is as it was written.</strong>
        ) : (
          <>
            <strong>Someone may have changed the log.</strong> Tell the person
            who runs this portal today. Write down the entry numbers below
            first.
          </>
        )}
      </Notice>
      <details open={!entriesMatch || !sealMatches || undefined}>
        <summary>How the portal checks this</summary>
        <p>
          Each entry gets a fingerprint when it is written. The portal compares
          every entry with its fingerprint each time this page opens. The daily
          seal also shows if an entry was removed.
        </p>
        <Facts
          facts={[
            {
              label: 'Entries checked',
              value: safeText(check.entriesChecked, '0'),
            },
            {
              label: 'Entries that do not match',
              value: entriesMatch
                ? 'None'
                : `${changed.length >= MOST_CHANGED_NAMED ? 'At least ' : ''}${changed.length}: number ${changed.join(', ')}`,
            },
            {label: 'Daily seal', value: sealInWords(check)},
          ]}
        />
      </details>
    </section>
  );
}

export function PlatformAuditPage() {
  const remote = useRemote(signal => api.platformHealthAudit(signal), []);
  const entries = remote.data?.entries ?? [];
  return (
    <>
      <PageIntro
        title="Platform audit log"
        actions={
          <button
            type="button"
            className="usa-button usa-button--outline"
            onClick={remote.reload}
          >
            Refresh
          </button>
        }
      >
        Changes to agencies, service health and password rules, newest first.
      </PageIntro>
      {remote.loading ? (
        <Loading label="Loading the platform audit log" />
      ) : remote.error ? (
        <ErrorState message={remote.error} retry={remote.reload} />
      ) : entries.length === 0 ? (
        <p>Nothing has been recorded yet.</p>
      ) : (
        <AuditEntries entries={entries} />
      )}
    </>
  );
}
