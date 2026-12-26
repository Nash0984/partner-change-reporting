// Staff record the notices that ask a person to show their hours. The person then sees the last day to answer on their
// own page. The API works out Medicaid's last day from the shared rules.
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {api, type Program, type RecordedNotice} from '../api';
import {
  Check,
  ConfirmDialog,
  DateText,
  ErrorState,
  Field,
  Loading,
  Notice,
  Panel,
  tagClass,
} from '../components';
import {
  PROGRAM_NAMES,
  daysBetween,
  daysLeftInWords,
  monthInWords,
  monthsInWords,
  todayHere,
} from '../residentWords';
import {formatDate, responseError, useRemote} from '../useRemote';

/** The newest months first: this month and the five before it, and any other month the caller names. */
function monthChoices(others: string[]): string[] {
  const now = new Date();
  const recent = Array.from({length: 6}, (_, back) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1))
      .toISOString()
      .slice(0, 7),
  );
  return [...new Set([...recent, ...others])].sort().reverse();
}

const daysLeft = (notice: RecordedNotice) =>
  daysBetween(todayHere(), notice.lastDay);

export function AnswerDeadlinesPanel({
  caseId,
  programs,
  shortMonths,
}: {
  caseId: string;
  programs: Program[];
  /** Months this case is short of hours, so staff can pick them. */
  shortMonths: string[];
}) {
  const notices = useRemote(
    signal => api.answerDeadlines(caseId, signal),
    [caseId],
  );
  const [adding, setAdding] = useState(false);
  const [late, setLate] = useState<RecordedNotice | null>(null);
  const [mistake, setMistake] = useState<RecordedNotice | null>(null);
  const [receivedOn, setReceivedOn] = useState('');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const rows = notices.data?.deadlines ?? [];
  const open = rows.filter(({withdrawnAt}) => !withdrawnAt);
  const off = rows.filter(({withdrawnAt}) => withdrawnAt);

  // Where focus goes when the form or button that had it is gone.
  const top = useRef<HTMLDivElement>(null);
  function closeDialogs() {
    setLate(null);
    setMistake(null);
    setReceivedOn('');
    setReason('');
  }

  async function save(run: () => Promise<unknown>, done: string) {
    setError('');
    setMessage('');
    try {
      await run();
      setMessage(done);
      notices.reload();
    } catch (e) {
      setError(responseError(e));
    }
    closeDialogs();
    top.current?.focus();
  }

  return (
    <Panel
      title="Notices this person has to answer"
      subtitle="Record each notice that asks them to show their hours. They see the last day on their own page."
      testId="panel-answer-deadlines"
      action={
        !adding && (
          <button
            type="button"
            className="usa-button"
            onClick={() => {
              setAdding(true);
              setMessage('');
            }}
            data-testid="button-record-notice"
          >
            Record a notice
          </button>
        )
      }
    >
      <div ref={top} tabIndex={-1} role="group" aria-label="Notices">
        {message && (
          <Notice tone="success" testId="status-answer-deadline">
            {message}
          </Notice>
        )}
        {error && (
          <Notice tone="error" testId="status-answer-deadline-error">
            {error}
          </Notice>
        )}
      </div>
      {adding && (
        <RecordNotice
          caseId={caseId}
          programs={programs}
          months={monthChoices(shortMonths)}
          onCancel={() => {
            setAdding(false);
            top.current?.focus();
          }}
          onSaved={notice => {
            setAdding(false);
            setError('');
            setMessage(
              `Notice recorded. ${PROGRAM_NAMES[notice.program]} has to be answered by ${formatDate(notice.lastDay)}.`,
            );
            notices.reload();
            top.current?.focus();
          }}
        />
      )}
      {notices.loading ? (
        <Loading />
      ) : notices.error ? (
        <ErrorState message={notices.error} retry={notices.reload} />
      ) : open.length === 0 ? (
        <p>
          No notice is recorded. The person is told to look for the last day on
          their notice.
        </p>
      ) : (
        open.map(notice => (
          <div
            key={notice.id}
            className="consent-row"
            data-testid={`row-answer-deadline-${notice.id}`}
          >
            <div>
              <strong>
                {PROGRAM_NAMES[notice.program]}, {monthsInWords(notice.months)}:
                answer by <DateText value={notice.lastDay} />
              </strong>{' '}
              <span
                className={tagClass(
                  daysLeft(notice) < 0
                    ? 'inactive'
                    : daysLeft(notice) <= 7
                      ? 'pending'
                      : 'active',
                )}
              >
                {daysLeftInWords(daysLeft(notice))}
              </span>
              <p className="margin-y-05">
                Notice dated <DateText value={notice.noticeDate} />.
                {notice.receivedOn && (
                  <>
                    {' '}
                    Received <DateText value={notice.receivedOn} />:{' '}
                    {notice.receivedOnReason}
                  </>
                )}
                {notice.hearingBy && (
                  <>
                    {' '}
                    Hearing request by <DateText value={notice.hearingBy} />.
                  </>
                )}
              </p>
            </div>
            <div className="page-actions">
              {notice.program === 'medicaid' && (
                <button
                  type="button"
                  className="usa-button usa-button--outline"
                  onClick={() => setLate(notice)}
                  data-testid={`button-late-${notice.id}`}
                >
                  It came later
                </button>
              )}
              <button
                type="button"
                className="usa-button usa-button--outline"
                onClick={() => setMistake(notice)}
                data-testid={`button-withdraw-${notice.id}`}
              >
                Take off
              </button>
            </div>
          </div>
        ))
      )}
      {off.length > 0 && (
        <details>
          <summary>Taken off ({off.length})</summary>
          <ul>
            {off.map(notice => (
              <li key={notice.id}>
                {PROGRAM_NAMES[notice.program]} notice dated{' '}
                <DateText value={notice.noticeDate} />: {notice.withdrawnReason}
              </li>
            ))}
          </ul>
        </details>
      )}
      {late && (
        <ConfirmDialog
          title="When did the notice come?"
          description="Use this when the person shows that the notice came later than 42 CFR 435.558(c)(4) assumes. Their days to answer start on that day."
          confirmLabel="Change the last day"
          danger={false}
          confirmDisabled={!receivedOn || !reason.trim()}
          onCancel={closeDialogs}
          onConfirm={() =>
            void save(
              () =>
                api.correctReceiptDay(caseId, late.id, {receivedOn, reason}),
              'The last day to answer was changed.',
            )
          }
        >
          <Field label="Day it came">
            <input
              type="date"
              value={receivedOn}
              onChange={e => setReceivedOn(e.target.value)}
              data-testid="input-received-on"
            />
          </Field>
          <ReasonField
            label="How the person showed this"
            value={reason}
            onChange={setReason}
          />
        </ConfirmDialog>
      )}
      {mistake && (
        <ConfirmDialog
          title="Take this notice off?"
          description="Use this when it was recorded by mistake, or when the agency has decided. The person stops seeing its date. The record and your reason are kept."
          confirmLabel="Take off"
          confirmDisabled={!reason.trim()}
          onCancel={closeDialogs}
          onConfirm={() =>
            void save(
              () => api.withdrawAnswerDeadline(caseId, mistake.id, reason),
              'The notice was taken off.',
            )
          }
        >
          <ReasonField label="Reason" value={reason} onChange={setReason} />
        </ConfirmDialog>
      )}
    </Panel>
  );
}

function ReasonField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <textarea
        value={value}
        onChange={e => onChange(e.target.value)}
        maxLength={300}
        rows={2}
        data-testid="input-notice-reason"
      />
    </Field>
  );
}

function RecordNotice({
  caseId,
  programs,
  months,
  onCancel,
  onSaved,
}: {
  caseId: string;
  programs: Program[];
  months: string[];
  onCancel: () => void;
  onSaved: (notice: RecordedNotice) => void;
}) {
  const [program, setProgram] = useState<Program | ''>(
    programs.length === 1 ? programs[0] : '',
  );
  const [asked, setAsked] = useState<string[]>([]);
  const [noticeDate, setNoticeDate] = useState('');
  const [dateOnNotice, setDateOnNotice] = useState('');
  const [hearingBy, setHearingBy] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // The button that opened this form is gone, so focus moves to the first question.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.querySelector('select')?.focus();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!program) {
      setError('Choose the program.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const {deadline} = await api.recordAnswerDeadline(caseId, {
        program,
        months: asked,
        noticeDate,
        ...(dateOnNotice ? {dateOnNotice} : {}),
        ...(hearingBy ? {hearingBy} : {}),
      });
      onSaved(deadline);
    } catch (e) {
      setError(responseError(e));
      setBusy(false);
    }
  }
  return (
    <form
      ref={form}
      className="form-grid margin-bottom-3"
      onSubmit={event => void submit(event)}
      data-testid="form-record-notice"
    >
      <Field label="Program">
        <select
          value={program}
          onChange={e => setProgram(e.target.value as Program | '')}
          data-testid="select-notice-program"
        >
          {programs.length > 1 && <option value="">Choose one</option>}
          {programs.map(item => (
            <option key={item} value={item}>
              {PROGRAM_NAMES[item]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Date on the notice">
        <input
          type="date"
          value={noticeDate}
          onChange={e => setNoticeDate(e.target.value)}
          data-testid="input-notice-date"
        />
      </Field>
      <fieldset className="usa-fieldset wide">
        <legend className="usa-legend">Months it asks about</legend>
        {months.map(month => (
          <Check
            key={month}
            checked={asked.includes(month)}
            onChange={() =>
              setAsked(
                asked.includes(month)
                  ? asked.filter(other => other !== month)
                  : [...asked, month],
              )
            }
            data-testid={`checkbox-notice-month-${month}`}
          >
            {monthInWords(month)}
          </Check>
        ))}
      </fieldset>
      <Field
        label={
          program === 'snap'
            ? 'Last day to answer on the notice'
            : 'Last day to answer on the notice (optional)'
        }
        hint={
          program === 'snap'
            ? 'SNAP uses the day your notice gives.'
            : 'Leave it empty to count the days in 42 CFR 435.558. A later day on the notice stands.'
        }
      >
        <input
          type="date"
          value={dateOnNotice}
          onChange={e => setDateOnNotice(e.target.value)}
          data-testid="input-date-on-notice"
        />
      </Field>
      <Field
        label="Last day to ask for a hearing (optional)"
        hint="Enter it if the notice gives one."
      >
        <input
          type="date"
          value={hearingBy}
          onChange={e => setHearingBy(e.target.value)}
          data-testid="input-hearing-by"
        />
      </Field>
      {error && (
        <div className="wide">
          <Notice tone="error" testId="status-record-notice-error">
            {error}
          </Notice>
        </div>
      )}
      <div className="wide page-actions">
        <button
          type="submit"
          className="usa-button"
          disabled={busy}
          data-testid="button-save-notice"
        >
          {busy ? 'Saving…' : 'Save notice'}
        </button>
        <button
          type="button"
          className="usa-button usa-button--outline"
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
