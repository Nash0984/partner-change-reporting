import {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  ChevronDown,
  Mail,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  api,
  type CaseCorrespondence,
  type CaseProgramStatus,
  type EditableProgramStatus,
  type Program,
  type ProgramStatusValue,
  type StaffUser,
} from '../api';
import {
  DateText,
  Empty,
  ErrorState,
  Loading,
  Notice,
  PageIntro,
  Panel,
} from '../components';
import {caseIdValid} from '../useRemote';

const PROGRAMS: Program[] = ['snap', 'medicaid'];
const PROGRAM_LABEL: Record<Program, string> = {
  snap: 'SNAP',
  medicaid: 'Medicaid',
};
const STATUS_LABEL: Record<ProgramStatusValue, string> = {
  unknown: 'Unknown',
  active: 'Active',
  closed: 'Closed',
  not_enrolled: 'Not enrolled',
};

function localDate(value?: string | null) {
  if (!value) return '';
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function statusTone(status?: ProgramStatusValue) {
  if (status === 'active') return 'active';
  if (status === 'closed' || status === 'not_enrolled') return 'inactive';
  return '';
}

export function CorrespondencePage({user}: {user: StaffUser}) {
  const [caseEntry, setCaseEntry] = useState('');
  const [caseId, setCaseId] = useState('');
  const [searchError, setSearchError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [correspondenceError, setCorrespondenceError] = useState('');
  const [loading, setLoading] = useState(false);
  const [statuses, setStatuses] = useState<CaseProgramStatus[]>([]);
  const [messages, setMessages] = useState<CaseCorrespondence[]>([]);
  const [message, setMessage] = useState('');
  const [mutationError, setMutationError] = useState('');
  const [busy, setBusy] = useState('');
  const [draftStatuses, setDraftStatuses] = useState<
    Record<Program, EditableProgramStatus | ''>
  >({snap: '', medicaid: ''});
  const [draftClosedAt, setDraftClosedAt] = useState<Record<Program, string>>({
    snap: '',
    medicaid: '',
  });
  const [assignmentDraft, setAssignmentDraft] = useState<
    Record<string, Program[]>
  >({});
  const [deleteTarget, setDeleteTarget] = useState<CaseCorrespondence | null>(
    null,
  );
  const [scheduleConfirmed, setScheduleConfirmed] = useState(false);
  const requestToken = useRef(0);
  const admin = user.role === 'admin';
  const allowedPrograms = useMemo(
    () => new Set(user.programs),
    [user.programs],
  );
  const visiblePrograms = useMemo(
    () =>
      admin
        ? PROGRAMS
        : PROGRAMS.filter(program => allowedPrograms.has(program)),
    [admin, allowedPrograms],
  );
  const visibleMessages = useMemo(
    () =>
      messages.filter(
        item =>
          admin || item.programs.some(program => allowedPrograms.has(program)),
      ),
    [messages, admin, allowedPrograms],
  );

  async function loadCase(selectedCase: string) {
    const token = ++requestToken.current;
    setLoading(true);
    setLoadError('');
    setMutationError('');
    setMessage('');
    setCorrespondenceError('');
    const [statusResult, correspondenceResult] = await Promise.allSettled([
      api.caseProgramStatus(selectedCase),
      api.caseCorrespondence(selectedCase),
    ]);
    if (token !== requestToken.current) return;
    if (statusResult.status === 'fulfilled') {
      setStatuses(statusResult.value.statuses);
      const nextDrafts: Record<Program, EditableProgramStatus | ''> = {
        snap: '',
        medicaid: '',
      };
      const nextDates: Record<Program, string> = {snap: '', medicaid: ''};
      statusResult.value.statuses.forEach(item => {
        if (item.status !== 'unknown') nextDrafts[item.program] = item.status;
        nextDates[item.program] = localDate(item.closedAt);
      });
      setDraftStatuses(nextDrafts);
      setDraftClosedAt(nextDates);
      setLoadError('');
    } else {
      setLoadError(
        statusResult.reason instanceof Error
          ? statusResult.reason.message
          : 'Program status could not be loaded.',
      );
      setStatuses([]);
    }
    if (correspondenceResult.status === 'fulfilled') {
      setMessages(correspondenceResult.value.messages);
      setCorrespondenceError('');
    } else {
      setCorrespondenceError(
        correspondenceResult.reason instanceof Error
          ? correspondenceResult.reason.message
          : 'Email could not be loaded.',
      );
      setMessages([]);
    }
    setAssignmentDraft({});
    setLoading(false);
  }

  useEffect(() => {
    if (caseId) void loadCase(caseId);
    return () => {
      requestToken.current += 1;
    };
  }, [caseId]);

  function search(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = caseEntry.trim();
    if (!caseIdValid(value)) {
      setSearchError(
        'Enter a case number using 3 to 64 letters, numbers or dashes.',
      );
      return;
    }
    setSearchError('');
    if (value === caseId) void loadCase(value);
    else setCaseId(value);
  }

  async function saveStatus(program: Program) {
    const status = draftStatuses[program];
    if (!status) {
      setMutationError(
        `Choose a ${PROGRAM_LABEL[program]} status before saving.`,
      );
      return;
    }
    if (status === 'closed' && !draftClosedAt[program]) {
      setMutationError(`Enter the closure date for ${PROGRAM_LABEL[program]}.`);
      return;
    }
    setBusy(`status-${program}`);
    setMutationError('');
    setMessage('');
    try {
      await api.saveCaseProgramStatus(caseId, {
        program,
        status,
        closedAt: status === 'closed' ? draftClosedAt[program] : null,
      });
      await loadCase(caseId);
      setMessage(`${PROGRAM_LABEL[program]} case status saved.`);
    } catch (error) {
      setMutationError(
        error instanceof Error
          ? error.message
          : `${PROGRAM_LABEL[program]} status could not be saved.`,
      );
    } finally {
      setBusy('');
    }
  }

  async function assignPrograms(item: CaseCorrespondence) {
    const programs = assignmentDraft[item.id] ?? [];
    if (!programs.length) {
      setMutationError(
        'Choose SNAP, Medicaid, or both before assigning this message.',
      );
      return;
    }
    setBusy(`assign-${item.id}`);
    setMutationError('');
    setMessage('');
    try {
      await api.assignCorrespondencePrograms(caseId, item.id, programs);
      await loadCase(caseId);
      setMessage(
        `Message assigned to ${programs.map(program => PROGRAM_LABEL[program]).join(' and ')}.`,
      );
    } catch (error) {
      setMutationError(
        error instanceof Error
          ? error.message
          : 'The message could not be assigned.',
      );
    } finally {
      setBusy('');
    }
  }

  async function markReviewed(item: CaseCorrespondence) {
    setBusy(`review-${item.id}`);
    setMutationError('');
    setMessage('');
    try {
      await api.reviewCorrespondence(caseId, item.id);
      await loadCase(caseId);
      setMessage('Message marked reviewed.');
    } catch (error) {
      setMutationError(
        error instanceof Error
          ? error.message
          : 'The message could not be marked reviewed.',
      );
    } finally {
      setBusy('');
    }
  }

  async function deleteMessage() {
    if (!deleteTarget || !scheduleConfirmed) return;
    const target = deleteTarget;
    setBusy(`delete-${target.id}`);
    setMutationError('');
    setMessage('');
    try {
      await api.deleteCorrespondence(caseId, target.id, true);
      setDeleteTarget(null);
      setScheduleConfirmed(false);
      await loadCase(caseId);
      setMessage('Message deleted after retention review.');
    } catch (error) {
      setMutationError(
        error instanceof Error
          ? error.message
          : 'The message could not be deleted.',
      );
      setDeleteTarget(null);
      setScheduleConfirmed(false);
    } finally {
      setBusy('');
    }
  }

  function toggleAssignment(id: number, program: Program) {
    setAssignmentDraft(previous => {
      const current = previous[id] ?? [];
      return {
        ...previous,
        [id]: current.includes(program)
          ? current.filter(item => item !== program)
          : [...current, program],
      };
    });
  }

  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const canDelete = (item: CaseCorrespondence) => {
    if (!item.retentionReviewAfter) return false;
    return item.retentionReviewAfter <= todayKey;
  };

  return (
    <>
      <PageIntro eyebrow="Staff casework" title="Case correspondence">
        Search a case to review program status and email received for its
        record. Correspondence is unverified and does not change benefit or case
        data.
      </PageIntro>

      <Panel
        title="Find a case"
        subtitle="Use the case number to load program status and assigned correspondence."
      >
        <form className="toolbar" onSubmit={search}>
          <div className="field">
            <label htmlFor="correspondence-case">Case number</label>
            <input
              id="correspondence-case"
              value={caseEntry}
              onChange={event => {
                setCaseEntry(event.target.value);
                setSearchError('');
              }}
              maxLength={64}
              autoComplete="off"
              required
              aria-describedby={
                searchError ? 'correspondence-search-error' : undefined
              }
              data-testid="input-correspondence-case"
            />
            {searchError && (
              <small id="correspondence-search-error" role="alert">
                {searchError}
              </small>
            )}
          </div>
          <button
            type="submit"
            className="button"
            disabled={loading}
            data-testid="button-correspondence-search"
          >
            <Search size={16} aria-hidden="true" /> Search case
          </button>
        </form>
      </Panel>

      {message && (
        <Notice tone="success" testId="status-correspondence-success">
          {message}
        </Notice>
      )}
      {mutationError && (
        <Notice tone="error" testId="status-correspondence-error">
          {mutationError}
        </Notice>
      )}

      {caseId && (
        <div aria-busy={loading}>
          {loading ? (
            <div className="stack">
              <Loading label="Loading case statuses and correspondence" />
              <Loading label="Loading messages" />
            </div>
          ) : (
            <>
              <Panel
                title={`Program status · case ${caseId}`}
                subtitle="SNAP and Medicaid status are maintained separately."
              >
                {loadError ? (
                  <ErrorState
                    message={loadError}
                    retry={() => void loadCase(caseId)}
                  />
                ) : (
                  <>
                    <div className="stack">
                      {visiblePrograms.map(program => {
                        const current = statuses.find(
                          item => item.program === program,
                        );
                        return (
                          <section
                            key={program}
                            className="callout"
                            aria-labelledby={`status-heading-${program}`}
                          >
                            <div className="panel-head">
                              <div>
                                <h3 id={`status-heading-${program}`}>
                                  {PROGRAM_LABEL[program]}
                                </h3>
                                <p>
                                  {current ? (
                                    <>
                                      Current record:{' '}
                                      <span
                                        className={`badge ${statusTone(current.status)}`}
                                      >
                                        {STATUS_LABEL[current.status]}
                                      </span>
                                      {current.status === 'closed' && (
                                        <>
                                          {' '}
                                          · Closed{' '}
                                          <DateText value={current.closedAt} />
                                        </>
                                      )}
                                    </>
                                  ) : (
                                    'No status record returned for this program.'
                                  )}
                                </p>
                                {current && (
                                  <small>
                                    Updated{' '}
                                    <DateText value={current.updatedAt} /> by{' '}
                                    {current.updatedBy}
                                  </small>
                                )}
                              </div>
                            </div>
                            <div className="toolbar">
                              <div className="field">
                                <label htmlFor={`status-select-${program}`}>
                                  Set {PROGRAM_LABEL[program]} status
                                </label>
                                <div className="select-wrap">
                                  <select
                                    id={`status-select-${program}`}
                                    value={draftStatuses[program]}
                                    onChange={event =>
                                      setDraftStatuses(previous => ({
                                        ...previous,
                                        [program]: event.target.value as
                                          EditableProgramStatus | '',
                                      }))
                                    }
                                    data-testid={`select-status-${program}`}
                                  >
                                    <option value="">Choose a status</option>
                                    {Object.entries(STATUS_LABEL)
                                      .filter(([value]) => value !== 'unknown')
                                      .map(([value, label]) => (
                                        <option key={value} value={value}>
                                          {label}
                                        </option>
                                      ))}
                                  </select>
                                  <ChevronDown size={15} aria-hidden="true" />
                                </div>
                              </div>
                              {draftStatuses[program] === 'closed' && (
                                <div className="field">
                                  <label htmlFor={`closed-date-${program}`}>
                                    Closure date
                                  </label>
                                  <input
                                    id={`closed-date-${program}`}
                                    type="date"
                                    value={draftClosedAt[program]}
                                    onChange={event =>
                                      setDraftClosedAt(previous => ({
                                        ...previous,
                                        [program]: event.target.value,
                                      }))
                                    }
                                    required
                                    data-testid={`input-closed-date-${program}`}
                                  />
                                </div>
                              )}
                              <button
                                className="button secondary"
                                type="button"
                                onClick={() => void saveStatus(program)}
                                disabled={Boolean(busy)}
                                data-testid={`button-save-status-${program}`}
                              >
                                <Check size={15} aria-hidden="true" /> Save
                                status
                              </button>
                            </div>
                          </section>
                        );
                      })}
                      {!visiblePrograms.length && (
                        <Empty title="No program access assigned">
                          Ask an administrator to assign SNAP or Medicaid access
                          before updating case status.
                        </Empty>
                      )}
                    </div>
                  </>
                )}
              </Panel>

              <Panel
                title="Inbound email"
                subtitle={
                  admin
                    ? 'Messages without a program assignment are available for administrative review.'
                    : `Messages assigned to ${user.programs.map(program => PROGRAM_LABEL[program as Program] ?? program.toUpperCase()).join(' and ') || 'your programs'} are shown here.`
                }
                action={
                  <button
                    type="button"
                    className="button secondary compact"
                    onClick={() => void loadCase(caseId)}
                    disabled={loading || Boolean(busy)}
                    data-testid="button-refresh-correspondence"
                  >
                    <RefreshCw size={14} aria-hidden="true" /> Refresh
                  </button>
                }
              >
                {correspondenceError ? (
                  <ErrorState
                    message={correspondenceError}
                    retry={() => void loadCase(caseId)}
                  />
                ) : !visibleMessages.length ? (
                  <Empty title="No correspondence returned for this case">
                    Email is shown only when it is available to your staff role
                    and program access.
                  </Empty>
                ) : (
                  <div className="stack">
                    {visibleMessages.map(item => {
                      const unassigned = item.programs.length === 0;
                      const canReview =
                        item.reviewStatus === 'unreviewed' &&
                        !unassigned &&
                        (admin ||
                          item.programs.some(program =>
                            allowedPrograms.has(program),
                          ));
                      const canRemove =
                        admin &&
                        item.reviewStatus === 'reviewed' &&
                        canDelete(item);
                      return (
                        <article
                          className="callout correspondence-card"
                          key={item.id}
                          data-testid={`card-correspondence-${item.id}`}
                        >
                          <div className="correspondence-head">
                            <div>
                              <p className="eyebrow">
                                <Mail size={13} aria-hidden="true" /> Received{' '}
                                <DateText value={item.receivedAt} />
                              </p>
                              <h3>{item.subject || 'No subject'}</h3>
                              <p className="correspondence-meta">
                                From <strong>{item.senderEmail}</strong> ·
                                Message ID {item.id}
                              </p>
                            </div>
                            <span
                              className={`badge ${item.reviewStatus === 'reviewed' ? 'active' : 'inactive'}`}
                            >
                              {item.reviewStatus === 'reviewed'
                                ? 'Reviewed'
                                : 'Unreviewed'}
                            </span>
                          </div>
                          <div className="correspondence-labels">
                            <span className="eyebrow">Program assignment</span>
                            {unassigned ? (
                              <span className="badge inactive">Unassigned</span>
                            ) : (
                              item.programs.map(program => (
                                <span key={program} className="badge active">
                                  {PROGRAM_LABEL[program]}
                                </span>
                              ))
                            )}
                          </div>
                          <div
                            className="correspondence-body"
                            aria-label="Plain text email body"
                          >
                            {item.textBody}
                          </div>
                          {item.reviewStatus === 'reviewed' &&
                            item.reviewedAt && (
                              <p className="correspondence-meta">
                                Reviewed <DateText value={item.reviewedAt} />
                                {item.reviewedBy
                                  ? ` by ${item.reviewedBy}`
                                  : ''}
                              </p>
                            )}

                          {admin && unassigned && (
                            <div className="assign-area">
                              <fieldset>
                                <legend>Assign this message</legend>
                                {PROGRAMS.map(program => (
                                  <label className="checkline" key={program}>
                                    <input
                                      type="checkbox"
                                      checked={(
                                        assignmentDraft[item.id] ?? []
                                      ).includes(program)}
                                      onChange={() =>
                                        toggleAssignment(item.id, program)
                                      }
                                      data-testid={`checkbox-assign-${program}-${item.id}`}
                                    />
                                    <span>{PROGRAM_LABEL[program]}</span>
                                  </label>
                                ))}
                              </fieldset>
                              <button
                                type="button"
                                className="button"
                                onClick={() => void assignPrograms(item)}
                                disabled={Boolean(busy)}
                                data-testid={`button-assign-correspondence-${item.id}`}
                              >
                                Assign message
                              </button>
                            </div>
                          )}

                          {canReview && (
                            <div className="correspondence-actions">
                              <button
                                type="button"
                                className="button secondary"
                                onClick={() => void markReviewed(item)}
                                disabled={Boolean(busy)}
                                data-testid={`button-review-correspondence-${item.id}`}
                              >
                                <Check size={15} aria-hidden="true" /> Mark
                                reviewed
                              </button>
                            </div>
                          )}

                          {admin && (
                            <div className="retention-row">
                              <span>
                                <ShieldCheck size={15} aria-hidden="true" />{' '}
                                Retention review:{' '}
                                <DateText value={item.retentionReviewAfter} />
                              </span>
                              {canRemove ? (
                                <button
                                  type="button"
                                  className="button danger compact"
                                  onClick={() => {
                                    setDeleteTarget(item);
                                    setScheduleConfirmed(false);
                                  }}
                                  disabled={Boolean(busy)}
                                  data-testid={`button-delete-correspondence-${item.id}`}
                                >
                                  <Archive size={14} aria-hidden="true" />{' '}
                                  Delete message
                                </button>
                              ) : (
                                <span className="muted">
                                  {item.reviewStatus !== 'reviewed'
                                    ? 'Mark the message reviewed before retention deletion.'
                                    : item.retentionReviewAfter
                                      ? 'Deletion review date has not arrived.'
                                      : 'No retention review date returned; deletion is unavailable.'}
                                </span>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </Panel>
              <Notice tone="warning">
                <AlertTriangle size={16} aria-hidden="true" /> Email is
                unverified correspondence. It is not a benefits decision and
                does not update case or program records.
              </Notice>
            </>
          )}
        </div>
      )}

      {deleteTarget && (
        <DeleteConfirmation
          item={deleteTarget}
          checked={scheduleConfirmed}
          busy={busy === `delete-${deleteTarget.id}`}
          onCheck={setScheduleConfirmed}
          onCancel={() => {
            setDeleteTarget(null);
            setScheduleConfirmed(false);
          }}
          onConfirm={() => void deleteMessage()}
        />
      )}
    </>
  );
}

function DeleteConfirmation({
  item,
  checked,
  busy,
  onCheck,
  onCancel,
  onConfirm,
}: {
  item: CaseCorrespondence;
  checked: boolean;
  busy: boolean;
  onCheck: (value: boolean) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.querySelector<HTMLInputElement>('input')?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);
  return (
    <div className="modal-backdrop">
      <section
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-correspondence-title"
        aria-describedby="delete-correspondence-description"
        ref={dialogRef}
        tabIndex={-1}
        onKeyDown={event => {
          if (event.key === 'Escape' && !busy) onCancel();
          if (event.key === 'Tab' && dialogRef.current) {
            const controls = Array.from(
              dialogRef.current.querySelectorAll<HTMLElement>(
                'input:not([disabled]),button:not([disabled])',
              ),
            );
            const first = controls[0];
            const last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        <h2 id="delete-correspondence-title">Delete this message?</h2>
        <p id="delete-correspondence-description">
          This permanently removes the inbound email from case {item.caseId}.
          The retention review date is guidance, not automatic deletion. Confirm
          that you reviewed the applicable agency retention schedule before
          proceeding.
        </p>
        <label className="checkline">
          <input
            type="checkbox"
            checked={checked}
            onChange={event => onCheck(event.target.checked)}
            data-testid="checkbox-retention-schedule-confirm"
          />
          <span>
            I reviewed the applicable agency retention schedule for this
            message.
          </span>
        </label>
        <div className="dialog-actions">
          <button
            className="button secondary"
            type="button"
            onClick={onCancel}
            disabled={busy}
            data-testid="button-cancel-delete-correspondence"
          >
            Keep message
          </button>
          <button
            className="button danger"
            type="button"
            onClick={onConfirm}
            disabled={!checked || busy}
            data-testid="button-confirm-delete-correspondence"
          >
            {busy ? 'Deleting…' : 'Delete message'}
          </button>
        </div>
      </section>
    </div>
  );
}
