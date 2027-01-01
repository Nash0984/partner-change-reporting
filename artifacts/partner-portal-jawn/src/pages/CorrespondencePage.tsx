// Email people sent about one case, and whether the case is open in each program. Email never changes a case by itself.
import {useState, type FormEvent} from 'react';
import {
  api,
  type CaseCorrespondence,
  type CaseProgramStatus,
  type EditableProgramStatus,
  type Program,
  type StaffUser,
} from '../api';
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
import {ActionMessage} from '../components/ActionMessage';
import {CasePage} from '../components/CasePage';
import {personInWords} from '../components/eligibilityWords';
import {PROGRAM_NAMES, todayHere} from '../residentWords';
import {formatDate, responseError, useRemote} from '../useRemote';

const PROGRAMS: Program[] = ['snap', 'medicaid'];
const STATUSES: Record<EditableProgramStatus, string> = {
  active: 'Open',
  closed: 'Closed',
  not_enrolled: 'Not enrolled',
};
type Result = {done?: string; problem?: string};

export function CorrespondencePage({user}: {user: StaffUser}) {
  return (
    <CasePage
      title="Mail"
      intro="Email people sent about this case. No one has checked who sent it, and it does not change the case."
      user={user}
    >
      {caseId => <Mail caseId={caseId} user={user} />}
    </CasePage>
  );
}

function Mail({caseId, user}: {caseId: string; user: StaffUser}) {
  const statuses = useRemote(
    () => api.caseProgramStatus(caseId),
    [caseId],
  );
  const mail = useRemote(() => api.caseCorrespondence(caseId), [caseId]);
  const [result, setResult] = useState<Result>({});
  const [busy, setBusy] = useState(false);
  const admin = user.role === 'admin';
  const mine = (program: Program) => admin || user.programs.includes(program);
  const programs = PROGRAMS.filter(mine);

  /** Saves one change, says what happened, and reads the page again. */
  async function save(change: () => Promise<unknown>, done: string) {
    setBusy(true);
    setResult({});
    try {
      await change();
      setResult({done});
      statuses.reload();
      mail.reload();
    } catch (e) {
      setResult({problem: responseError(e)});
    } finally {
      setBusy(false);
    }
  }

  const messages = (mail.data?.messages ?? []).filter(
    item => admin || item.programs.some(mine),
  );
  const toRead = messages.filter(
    ({reviewStatus}) => reviewStatus === 'unreviewed',
  );
  const read = messages.filter(({reviewStatus}) => reviewStatus === 'reviewed');
  const list = (items: CaseCorrespondence[]) => (
    <div className="list-cards">
      {items.map(item => (
        <Message
          key={item.id}
          item={item}
          admin={admin}
          busy={busy}
          onSave={save}
        />
      ))}
    </div>
  );
  return (
    <div className="stack">
      <ActionMessage
        done={result.done}
        problem={result.problem}
        testId="status-correspondence"
      />
      {mail.error ? (
        <ErrorState message={mail.error} retry={mail.reload} />
      ) : !mail.data ? (
        <Loading label="Loading email" />
      ) : (
        <>
          <section aria-labelledby="mail-to-read">
            <h2 id="mail-to-read">To read ({toRead.length})</h2>
            {toRead.length > 0 ? (
              list(toRead)
            ) : (
              <p data-testid="text-no-mail">There is no new email to read.</p>
            )}
          </section>
          {read.length > 0 && (
            <section aria-labelledby="mail-read">
              <h2 id="mail-read">Already read ({read.length})</h2>
              {list(read)}
            </section>
          )}
        </>
      )}
      <Panel
        title="Is the case open?"
        subtitle="Each program is kept on its own. Mail for a closed program is still saved here."
      >
        {statuses.error ? (
          <ErrorState message={statuses.error} retry={statuses.reload} />
        ) : !statuses.data ? (
          <Loading label="Loading the program status" />
        ) : programs.length === 0 ? (
          <Notice tone="warning" silent>
            Your account has neither SNAP nor Medicaid. Ask an administrator to
            add one.
          </Notice>
        ) : (
          programs.map(program => {
            const current = statuses.data?.statuses.find(
              item => item.program === program,
            );
            return (
              <ProgramStatus
                key={`${program} ${current?.updatedAt}`}
                program={program}
                current={current}
                busy={busy}
                onSave={(status, closedAt) =>
                  void save(
                    () =>
                      api.saveCaseProgramStatus(caseId, {
                        program,
                        status,
                        closedAt,
                      }),
                    `The ${PROGRAM_NAMES[program]} status is saved as ${STATUSES[status].toLowerCase()}.`,
                  )
                }
              />
            );
          })
        )}
      </Panel>
    </div>
  );
}

function ProgramStatus({
  program,
  current,
  busy,
  onSave,
}: {
  program: Program;
  current?: CaseProgramStatus;
  busy: boolean;
  onSave: (status: EditableProgramStatus, closedAt: string | null) => void;
}) {
  const recorded =
    current && current.status !== 'unknown' ? current.status : '';
  const [status, setStatus] = useState<EditableProgramStatus | ''>(recorded);
  const [closedAt, setClosedAt] = useState(
    current?.closedAt?.slice(0, 10) ?? '',
  );
  const [problem, setProblem] = useState('');
  const name = PROGRAM_NAMES[program];
  function submit(event: FormEvent) {
    event.preventDefault();
    const missing = !status
      ? 'Choose a status.'
      : status === 'closed' && !closedAt
        ? 'Enter the day the case closed.'
        : '';
    setProblem(missing);
    if (missing || !status) return;
    onSave(status, status === 'closed' ? closedAt : null);
  }
  return (
    <form className="program-status" noValidate onSubmit={submit}>
      <h3>{name}</h3>
      <p>
        {recorded ? (
          <>
            {STATUSES[recorded]}
            {recorded === 'closed' && current?.closedAt && (
              <> since {formatDate(current.closedAt)}</>
            )}
            . Saved by {personInWords(current?.updatedBy)} on{' '}
            <DateText value={current?.updatedAt} />.
          </>
        ) : (
          'No one has recorded a status.'
        )}
      </p>
      <div className="answer-grid">
        <Field
          label={`${name} status`}
          error={status ? undefined : problem}
          errorId={`status-error-${program}`}
        >
          <select
            value={status}
            onChange={e =>
              setStatus(e.target.value as EditableProgramStatus | '')
            }
            aria-describedby={
              problem && !status ? `status-error-${program}` : undefined
            }
            data-testid={`select-status-${program}`}
          >
            <option value="">Choose a status</option>
            {Object.entries(STATUSES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {status === 'closed' && (
          <Field
            label={`Day ${name} closed`}
            error={problem || undefined}
            errorId={`closed-error-${program}`}
          >
            <input
              type="date"
              value={closedAt}
              onChange={e => setClosedAt(e.target.value)}
              aria-describedby={problem ? `closed-error-${program}` : undefined}
              data-testid={`input-closed-date-${program}`}
            />
          </Field>
        )}
        <div>
          <button
            className="usa-button usa-button--outline"
            type="submit"
            disabled={busy}
            data-testid={`button-save-status-${program}`}
          >
            Save {name} status
          </button>
        </div>
      </div>
    </form>
  );
}

function Message({
  item,
  admin,
  busy,
  onSave,
}: {
  item: CaseCorrespondence;
  admin: boolean;
  busy: boolean;
  onSave: (change: () => Promise<unknown>, done: string) => Promise<void>;
}) {
  const [chosen, setChosen] = useState<Program[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [checked, setChecked] = useState(false);
  const subject = item.subject || 'No subject';
  const unassigned = item.programs.length === 0;
  const read = item.reviewStatus === 'reviewed';
  const keepUntil = item.retentionReviewAfter;
  const canDelete = read && keepUntil !== null && keepUntil <= todayHere();
  return (
    <article
      className="mail-message"
      data-testid={`card-correspondence-${item.id}`}
      aria-labelledby={`mail-${item.id}`}
    >
      <div className="report-top">
        <h3 id={`mail-${item.id}`}>{subject}</h3>
        <span className={tagClass(read ? undefined : 'pending')}>
          {read ? 'Read' : 'New'}
        </span>
      </div>
      <p>
        From <strong>{item.senderEmail}</strong>, received{' '}
        <DateText value={item.receivedAt} />.{' '}
        {unassigned
          ? 'Not given to a program yet.'
          : `For ${item.programs.map(program => PROGRAM_NAMES[program]).join(' and ')}.`}
      </p>
      <div className="mail-body">{item.textBody}</div>
      {read && item.reviewedAt && (
        <p className="usa-hint">
          Read by {personInWords(item.reviewedBy)} on{' '}
          <DateText value={item.reviewedAt} />
        </p>
      )}
      {admin && unassigned && (
        <>
          <fieldset className="usa-fieldset">
            <legend className="usa-legend">
              Which program should read this?
            </legend>
            {PROGRAMS.map(program => (
              <Check
                key={program}
                checked={chosen.includes(program)}
                onChange={() =>
                  setChosen(
                    chosen.includes(program)
                      ? chosen.filter(one => one !== program)
                      : [...chosen, program],
                  )
                }
                data-testid={`checkbox-assign-${program}-${item.id}`}
              >
                {PROGRAM_NAMES[program]}
              </Check>
            ))}
          </fieldset>
          <button
            type="button"
            className="usa-button margin-top-2"
            onClick={() =>
              void onSave(
                () =>
                  api.assignCorrespondencePrograms(
                    item.caseId,
                    item.id,
                    chosen,
                  ),
                `“${subject}” now goes to ${chosen.map(program => PROGRAM_NAMES[program]).join(' and ')}.`,
              )
            }
            disabled={busy || chosen.length === 0}
            data-testid={`button-assign-correspondence-${item.id}`}
          >
            Give it to the program
          </button>
        </>
      )}
      {!read && !unassigned && (
        <button
          type="button"
          className="usa-button"
          onClick={() =>
            void onSave(
              () => api.reviewCorrespondence(item.caseId, item.id),
              `“${subject}” is marked as read.`,
            )
          }
          disabled={busy}
          data-testid={`button-review-correspondence-${item.id}`}
        >
          Mark as read<span className="usa-sr-only">: {subject}</span>
        </button>
      )}
      {admin && read && (
        <p className="usa-hint">
          {canDelete ? (
            <button
              type="button"
              className="usa-button usa-button--unstyled"
              onClick={() => {
                setChecked(false);
                setDeleting(true);
              }}
              disabled={busy}
              data-testid={`button-delete-correspondence-${item.id}`}
            >
              Delete this email<span className="usa-sr-only">: {subject}</span>
            </button>
          ) : keepUntil ? (
            <>
              Keep until at least <DateText value={keepUntil} />.
            </>
          ) : (
            'This email has no date to keep it until, so it cannot be deleted.'
          )}
        </p>
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete this email?"
          description={`“${subject}” will be deleted from case ${item.caseId} for good. The date shown is a guide. Your agency’s retention schedule decides.`}
          confirmLabel={busy ? 'Deleting…' : 'Delete this email'}
          cancelLabel="Keep it"
          confirmDisabled={!checked || busy}
          onCancel={() => {
            if (!busy) setDeleting(false);
          }}
          onConfirm={() =>
            void onSave(
              () => api.deleteCorrespondence(item.caseId, item.id, true),
              `“${subject}” is deleted.`,
            ).then(() => setDeleting(false))
          }
        >
          <Check
            checked={checked}
            onChange={e => setChecked(e.target.checked)}
            data-testid="checkbox-retention-schedule-confirm"
          >
            I checked the agency’s retention schedule for this email
          </Check>
        </ConfirmDialog>
      )}
    </article>
  );
}
