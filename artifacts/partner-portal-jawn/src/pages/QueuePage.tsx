import {useMemo, useState} from 'react';
import {Link} from 'wouter';
import {api, type QueueItem, type StaffUser} from '../api';
import {
  DateText,
  Card,
  Empty,
  ErrorState,
  Loading,
  Notice,
  PageIntro,
  Panel,
  tagClass,
  Field,
} from '../components';
import {nameInWords, RecordDetails} from '../components/RecordDetails';
import {HOURS_THAT_COUNT} from '../residentWords';
import {useRemote} from '../useRemote';

/** The codes in a partner's report, in words. */
function reportWords({program, report}: QueueItem) {
  const code = (name: string) => String(report?.[name] ?? '');
  const activity = code('activityTypeCode');
  const basis = code('exemptionBasis');
  return {
    ...(activity && {
      activityTypeCode: HOURS_THAT_COUNT[program]?.[activity],
    }),
    ...(basis && {exemptionBasis: nameInWords(basis)}),
  };
}

export function QueuePage({user}: {user: StaffUser}) {
  const remote = useRemote(signal => api.queue(signal), []);
  const [filter, setFilter] = useState('');
  const [busyId, setBusyId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const visible = useMemo(
    () =>
      (remote.data?.items || []).filter(
        item => !filter || item.program === filter,
      ),
    [remote.data, filter],
  );
  const nearestDeadline = visible.find(
    item => item.status === 'pending' && item.responseDue,
  );
  async function decide(item: QueueItem, decision: 'approve' | 'return') {
    setBusyId(item.id);
    setMessage('');
    setError('');
    try {
      await api.decision(item.id, decision, notes[item.id]);
      setMessage(
        `${item.id} was ${decision === 'approve' ? 'approved' : 'returned'}.`,
      );
      await remote.reload();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'The decision could not be saved.',
      );
    } finally {
      setBusyId('');
    }
  }
  return (
    <>
      <PageIntro eyebrow="Staff workspace" title="Review reports">
        Partner reports stay pending until a staff member records a decision.
        The queue order is supplied by the agency service.
      </PageIntro>
      {message && (
        <Notice tone="success" testId="status-queue-success">
          {message}
        </Notice>
      )}
      {error && (
        <Notice tone="error" testId="status-queue-error">
          {error}
        </Notice>
      )}
      {nearestDeadline && (
        <Notice tone="warning" testId="alert-nearest-medicaid-deadline">
          The nearest Medicaid notice response deadline is for case{' '}
          {nearestDeadline.clientCaseId}:{' '}
          <DateText value={nearestDeadline.responseDue} />. This date applies to
          the case notice, not to a program-wide deadline.
        </Notice>
      )}
      <Panel
        title="Report queue"
        subtitle="Pending reports come first, nearest response date first. Recent decisions follow."
        action={
          <button
            className="usa-button usa-button--outline"
            onClick={() => remote.reload()}
            type="button"
            data-testid="button-refresh-queue"
          >
            Refresh
          </button>
        }
      >
        <div className="toolbar">
          <Field label="Filter by program">
            <select
              id="queue-program"
              value={filter}
              onChange={e => setFilter(e.target.value)}
              data-testid="select-queue-program"
            >
              <option value="">All assigned programs</option>
              {user.programs.map(p => (
                <option key={p} value={p}>
                  {p.toUpperCase()}
                </option>
              ))}
            </select>
          </Field>
          <span
            className="text-base-dark font-sans-3xs"
            data-testid="text-queue-count"
          >
            {visible.length} {visible.length === 1 ? 'report' : 'reports'} shown
          </span>
        </div>
        {remote.loading ? (
          <Loading label="Loading reports" />
        ) : remote.error ? (
          <ErrorState message={remote.error} retry={remote.reload} />
        ) : visible.length === 0 ? (
          <Empty
            title={
              filter ? 'No reports for this program' : 'No reports to show'
            }
          >
            When partner reports arrive, their review status will appear here.
          </Empty>
        ) : (
          <div className="list-cards" data-testid="list-review-reports">
            {visible.map(item => {
              const pending = item.status === 'pending';
              return (
                <Card key={item.id} data-testid={`card-report-${item.id}`}>
                  <div className="report-top">
                    <div>
                      <h3>{item.organization}</h3>
                      <div className="report-meta">
                        <span className="mono">{item.id}</span>
                        <span>{item.program.toUpperCase()}</span>
                        <span>Case {item.clientCaseId}</span>
                        <span>
                          {item.kind === 'activity'
                            ? 'Activity report'
                            : 'Exemption report'}
                        </span>
                      </div>
                    </div>
                    <span
                      className={tagClass(
                        pending
                          ? 'pending'
                          : item.status === 'approved'
                            ? 'approved'
                            : 'returned',
                      )}
                      data-testid={`status-report-${item.id}`}
                    >
                      {pending
                        ? 'Pending review'
                        : item.status === 'approved'
                          ? 'Approved'
                          : 'Returned'}
                    </span>
                  </div>
                  <div className="report-meta">
                    <span>
                      Received <DateText value={item.receivedAt} />
                    </span>
                    {item.reviewedAt && (
                      <span>
                        Reviewed <DateText value={item.reviewedAt} />
                      </span>
                    )}
                    <Link
                      href={`/staff/eligibility?caseId=${encodeURIComponent(item.clientCaseId)}`}
                      data-testid={`link-queue-eligibility-${item.id}`}
                    >
                      Eligibility profile
                    </Link>
                    <Link
                      href={`/staff/ex-parte?caseId=${encodeURIComponent(item.clientCaseId)}`}
                      data-testid={`link-queue-ex-parte-${item.id}`}
                    >
                      Ex parte renewal
                    </Link>
                  </div>
                  {item.responseDue && (
                    <Notice
                      tone="warning"
                      testId={`alert-medicaid-case-deadline-${item.id}`}
                    >
                      Medicaid notice response deadline for this case:{' '}
                      <DateText value={item.responseDue} />.
                    </Notice>
                  )}
                  {item.citation && (
                    <p className="text-base-dark font-sans-3xs">
                      {item.citation}
                    </p>
                  )}
                  {item.report && (
                    <details className="report-detail">
                      <summary>View submitted record</summary>
                      <RecordDetails
                        record={item.report}
                        words={reportWords(item)}
                      />
                    </details>
                  )}
                  {item.reviewNotes && (
                    <Notice
                      tone="warning"
                      silent
                      testId={`text-review-notes-${item.id}`}
                    >
                      Review note: {item.reviewNotes}
                    </Notice>
                  )}
                  {pending && (
                    <div className="report-detail">
                      <Field label="Decision note (optional)">
                        <textarea
                          id={`notes-${item.id}`}
                          maxLength={500}
                          value={notes[item.id] || ''}
                          onChange={e =>
                            setNotes(old => ({
                              ...old,
                              [item.id]: e.target.value,
                            }))
                          }
                          data-testid={`input-decision-notes-${item.id}`}
                        />
                      </Field>
                      <div className="decision-actions">
                        <button
                          className="usa-button"
                          disabled={busyId === item.id}
                          type="button"
                          onClick={() => decide(item, 'approve')}
                          data-testid={`button-approve-${item.id}`}
                        >
                          {busyId === item.id ? 'Saving…' : 'Approve report'}
                        </button>
                        <button
                          className="usa-button usa-button--secondary"
                          disabled={busyId === item.id}
                          type="button"
                          onClick={() => decide(item, 'return')}
                          data-testid={`button-return-${item.id}`}
                        >
                          Return report
                        </button>
                      </div>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </Panel>
    </>
  );
}
