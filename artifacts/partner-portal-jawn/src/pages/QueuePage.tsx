// Partner reports waiting for a decision. The list says what is due. Opening a report shows the facts, what a decision
// changes, and the decision itself on one screen. Saving opens the next one.
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {Link, useLocation, useSearch} from 'wouter';
import {api, type QueueItem, type StaffUser} from '../api';
import {
  Check,
  DateText,
  ErrorState,
  Facts,
  Field,
  Loading,
  Notice,
  PageIntro,
  tagClass,
  type Fact,
} from '../components';
import {caseLink} from '../components/CasePage';
import {
  HOURS_THAT_COUNT,
  PROGRAM_NAMES,
  daysBetween,
  daysLeftInWords,
  monthInWords,
  todayHere,
} from '../residentWords';
import {formatDate, responseError, safeText, useRemote} from '../useRemote';

type Labels = Record<string, string>;
const QUEUE = '/staff/queue';
const reportLink = (id: string) => `${QUEUE}?report=${encodeURIComponent(id)}`;

const reportTitle = (item: QueueItem) =>
  item.kind === 'activity'
    ? `${safeText(item.report?.hoursCertified, 'No')} hours`
    : 'A reason the hours do not apply';

function labelsFrom(data: unknown): Labels {
  const record = (data ?? {}) as Record<
    string,
    Array<{id: string; label: string}>
  >;
  return Object.fromEntries([
    ...(record.exemptionBases ?? []).map(({id, label}) => [
      `snap ${id}`,
      label,
    ]),
    ...(record.medicaidExemptionBases ?? []).map(({id, label}) => [
      `medicaid ${id}`,
      label,
    ]),
  ]) as Labels;
}

export function QueuePage({user}: {user: StaffUser}) {
  const remote = useRemote(signal => api.queue(signal), []);
  const reference = useRemote(signal => api.reference(signal), []);
  const [, setLocation] = useLocation();
  const openId = new URLSearchParams(useSearch()).get('report');
  const [filter, setFilter] = useState('');
  const [message, setMessage] = useState('');
  const items = (remote.data?.items ?? []).filter(
    item => !filter || item.program === filter,
  );
  const waiting = items.filter(({status}) => status === 'pending');
  const decided = items.filter(({status}) => status !== 'pending');
  const open = remote.data?.items.find(({id}) => id === openId);

  if (remote.loading && !remote.data)
    return (
      <>
        <PageIntro title="Review reports" />
        <Loading label="Loading reports" />
      </>
    );
  if (remote.error && !remote.data)
    return (
      <>
        <PageIntro title="Review reports" />
        <ErrorState message={remote.error} retry={remote.reload} />
      </>
    );
  if (openId)
    return open ? (
      <ReviewReport
        key={open.id}
        item={open}
        labels={labelsFrom(reference.data)}
        message={message}
        onSaved={saved => {
          const next = waiting.find(({id}) => id !== open.id);
          setMessage(saved);
          remote.reload();
          setLocation(next ? reportLink(next.id) : QUEUE);
        }}
      />
    ) : (
      <>
        <PageIntro title="That report is not in your queue">
          Someone may have decided it, or it is for a program you do not work
          on.
        </PageIntro>
        <Link className="usa-button" href={QUEUE}>
          Go to the queue
        </Link>
      </>
    );

  return (
    <>
      <PageIntro
        title="Review reports"
        actions={
          <button
            className="usa-button usa-button--outline"
            onClick={() => {
              setMessage('');
              remote.reload();
            }}
            type="button"
            data-testid="button-refresh-queue"
          >
            Refresh
          </button>
        }
      >
        <span data-testid="text-queue-count">
          {waiting.length === 0
            ? 'No reports are waiting.'
            : waiting.length === 1
              ? '1 report is waiting.'
              : `${waiting.length} reports are waiting.`}
        </span>{' '}
        People with a last day to answer come first.
      </PageIntro>
      {message && (
        <Notice tone="success" testId="status-queue-success">
          {message}
        </Notice>
      )}
      {remote.error && (
        <ErrorState message={remote.error} retry={remote.reload} />
      )}
      {user.programs.length > 1 && (
        <Field label="Program">
          <select
            value={filter}
            onChange={e => setFilter(e.target.value)}
            data-testid="select-queue-program"
          >
            <option value="">All your programs</option>
            {user.programs.map(program => (
              <option key={program} value={program}>
                {program in PROGRAM_NAMES
                  ? PROGRAM_NAMES[program as keyof typeof PROGRAM_NAMES]
                  : program.toUpperCase()}
              </option>
            ))}
          </select>
        </Field>
      )}
      {waiting.length > 0 && (
        <ReportTable
          label="Reports waiting"
          testId="list-review-reports"
          items={waiting}
        />
      )}
      {decided.length > 0 && (
        <details className="margin-top-4">
          <summary>Recent decisions ({decided.length})</summary>
          <ReportTable
            label="Recent decisions"
            testId="list-decided-reports"
            items={decided}
          />
        </details>
      )}
    </>
  );
}

function ReportTable({
  label,
  testId,
  items,
}: {
  label: string;
  testId: string;
  items: QueueItem[];
}) {
  const waiting = items[0].status === 'pending';
  return (
    <div
      className="usa-table-container--scrollable"
      tabIndex={0}
      role="region"
      aria-label={label}
    >
      <table
        className="usa-table usa-table--borderless staff-table"
        data-testid={testId}
      >
        <thead>
          <tr>
            <th scope="col">Report</th>
            <th scope="col">
              {waiting ? 'Person must answer by' : 'Decision'}
            </th>
            <th scope="col">Program</th>
            <th scope="col">{waiting ? 'Received' : 'Decided'}</th>
          </tr>
        </thead>
        <tbody>
          {items.map(item => (
            <tr key={item.id} data-testid={`card-report-${item.id}`}>
              <th scope="row">
                <Link
                  href={reportLink(item.id)}
                  data-testid={`link-report-${item.id}`}
                >
                  {reportTitle(item)}
                  <span className="usa-sr-only">
                    , case {item.clientCaseId}
                  </span>
                </Link>
                <span className="staff-table__under">
                  Case {item.clientCaseId}, from {item.organization}
                </span>
              </th>
              <td data-testid={`status-report-${item.id}`}>
                {waiting ? (
                  <AnswerBy day={item.responseDue} />
                ) : (
                  <Decision item={item} />
                )}
              </td>
              <td>{PROGRAM_NAMES[item.program]}</td>
              <td>
                <DateText value={waiting ? item.receivedAt : item.reviewedAt} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AnswerBy({day}: {day: string | null}) {
  if (!day) return <>No notice recorded</>;
  const left = daysBetween(todayHere(), day);
  return (
    <>
      <DateText value={day} />
      <span className="staff-table__under">
        {left <= 7 ? (
          <strong>{daysLeftInWords(left)}</strong>
        ) : (
          daysLeftInWords(left)
        )}
      </span>
    </>
  );
}

function Decision({item}: {item: QueueItem}) {
  const words =
    item.status === 'approved'
      ? 'Approved'
      : item.status === 'returned'
        ? 'Returned'
        : 'Replaced by a newer report';
  return <span className={tagClass(item.status)}>{words}</span>;
}

/** What approving does to the month, from the same check that decides it. */
const EFFECTS: Record<string, string> = {
  would_resolve_shortfall: 'Approving gives this person enough for the month.',
  shortfall_remains:
    'Approving adds to the month, but the person still needs more.',
  redundant_with_agency_records:
    'The agency’s own records already settle this month.',
  already_resolved_by_approved_partner_records:
    'Reports already approved settle this month.',
  not_applicable: 'No monthly hours are needed for this month.',
};

function factsOf(item: QueueItem, labels: Labels): Fact[] {
  const report = item.report ?? {};
  const text = (name: string) => safeText(report[name], '');
  const days = (from: string, to: string) =>
    to && to !== from
      ? `${formatDate(from)} to ${formatDate(to)}`
      : formatDate(from);
  const official = [
    text('certifyingOfficialName'),
    text('certifyingOfficialTitle'),
  ].filter(Boolean);
  const code = text('activityTypeCode');
  const facts: Fact[] =
    item.kind === 'activity'
      ? [
          {label: 'Hours', value: text('hoursCertified')},
          {
            label: 'What the person did',
            value: HOURS_THAT_COUNT[item.program][code] ?? code,
          },
          {
            label: 'Dates',
            value: days(text('activityStartDate'), text('activityEndDate')),
          },
          {
            label: 'Proof named in the report',
            value: text('supportingEvidence'),
          },
          {label: 'Who can confirm it', value: text('confirmingContact')},
        ]
      : [
          {
            label: 'Reason',
            value:
              labels[`${item.program} ${text('exemptionBasis')}`] ??
              text('exemptionBasis'),
          },
          {
            label: 'Dates',
            value: text('appliesThrough')
              ? days(text('appliesFrom'), text('appliesThrough'))
              : `From ${formatDate(text('appliesFrom'))}, with no end date`,
          },
          {
            label: 'Statement from a provider',
            value:
              report.providerStatementAttached === true
                ? 'The partner says it has one'
                : 'None named',
          },
        ];
  return [
    ...facts,
    {label: 'Signed by', value: official.join(', ')},
    {label: 'Received', value: formatDate(item.receivedAt)},
    {label: 'Report number', value: item.id},
    {label: 'Rule', value: item.citation ?? ''},
  ].filter(({value}) => value);
}

function ReviewReport({
  item,
  labels,
  message,
  onSaved,
}: {
  item: QueueItem;
  labels: Labels;
  /** The decision just saved, when this report opened by itself after it. */
  message: string;
  onSaved: (message: string) => void;
}) {
  const [decision, setDecision] = useState<'approve' | 'return' | null>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const problem = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) problem.current?.focus();
  }, [error]);
  const waiting = item.status === 'pending';
  const effect = item.monthlyVerification;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!decision) {
      setError('Choose approve or return.');
      return;
    }
    if (decision === 'return' && !notes.trim()) {
      setError('Say why you are returning this report.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.decision(item.id, decision, notes.trim() || undefined);
      onSaved(
        `${item.id} for case ${item.clientCaseId} was ${decision === 'approve' ? 'approved' : 'returned'}.`,
      );
    } catch (e) {
      setError(responseError(e));
      setBusy(false);
    }
  }

  return (
    <div data-testid={`review-${item.id}`}>
      <Link
        className="apply-back"
        href={QUEUE}
        data-testid="link-back-to-queue"
      >
        Back to the queue
      </Link>
      {message && (
        <Notice tone="success" testId="status-queue-success">
          {message}
          {waiting && ' This is the next one.'}
        </Notice>
      )}
      <PageIntro
        title={`${reportTitle(item)} for ${PROGRAM_NAMES[item.program]}`}
      >
        Case {item.clientCaseId}, from {item.organization}.
      </PageIntro>
      <div className="review-columns">
        <div>
          <h2>What the partner reported</h2>
          <Facts facts={factsOf(item, labels)} />
          <p>
            <Link
              href={caseLink('/staff/monthly-results', item.clientCaseId)}
              data-testid={`link-queue-case-${item.id}`}
            >
              Open this case
            </Link>
          </p>
        </div>
        <div>
          {item.responseDue && (
            <p className="answer-by">
              <strong>
                The person must answer by <DateText value={item.responseDue} />
              </strong>
              <span>
                {daysLeftInWords(daysBetween(todayHere(), item.responseDue))}
              </span>
            </p>
          )}
          {waiting ? (
            <form
              onSubmit={event => void save(event)}
              className="decision-box"
              data-testid="form-decision"
            >
              <h2>Your decision</h2>
              {effect && (
                <p data-testid="text-approval-effect">
                  <strong>{monthInWords(effect.month)}:</strong>{' '}
                  {EFFECTS[effect.approvalEffect] ?? ''}
                </p>
              )}
              <div ref={problem} tabIndex={-1}>
                {error && (
                  <Notice tone="error" testId="status-queue-error">
                    {error}
                  </Notice>
                )}
              </div>
              <fieldset className="usa-fieldset">
                <legend className="usa-sr-only">Approve or return</legend>
                <Check
                  type="radio"
                  tile
                  name="decision"
                  checked={decision === 'approve'}
                  onChange={() => setDecision('approve')}
                  data-testid={`radio-approve-${item.id}`}
                >
                  Approve. It counts for the month.
                </Check>
                <Check
                  type="radio"
                  tile
                  name="decision"
                  checked={decision === 'return'}
                  onChange={() => setDecision('return')}
                  data-testid={`radio-return-${item.id}`}
                >
                  Return. It does not count.
                </Check>
              </fieldset>
              <Field
                label={
                  decision === 'return'
                    ? 'Why are you returning it?'
                    : 'Note (optional)'
                }
                hint="Only staff see this. The partner sees that the report was approved or returned, so call them if they need to fix something."
              >
                <textarea
                  maxLength={500}
                  rows={3}
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  data-testid={`input-decision-notes-${item.id}`}
                />
              </Field>
              <button
                className="usa-button margin-top-2"
                disabled={busy}
                type="submit"
                data-testid="button-save-decision"
              >
                {busy ? 'Saving…' : 'Save decision'}
              </button>
              <p className="usa-hint">
                A saved decision cannot be changed. The partner can send a new
                report.
              </p>
            </form>
          ) : (
            <div className="decision-box">
              <h2>Decision</h2>
              <p>
                <Decision item={item} /> <DateText value={item.reviewedAt} />
              </p>
              {item.reviewNotes && (
                <p data-testid={`text-review-notes-${item.id}`}>
                  {item.reviewNotes}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
