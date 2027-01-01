// People passed between free tax help and the benefit programs, in both directions.
import {useState, type FormEvent} from 'react';
import {api, type CaseReferral, type CaseReferralStatus} from '../api';
import {
  Check,
  DateText,
  ErrorState,
  Field,
  Loading,
  tagClass,
} from '../components';
import {ActionMessage} from '../components/ActionMessage';
import {ListTable} from '../components/AdminParts';
import {caseIdValid, responseError, useRemote} from '../useRemote';

const PROGRAMS: Record<string, string> = {
  SNAP: 'SNAP (food)',
  MEDICAID: 'Medicaid (health coverage)',
  LIHEAP: 'LIHEAP (heating and cooling bills)',
  WIC: 'WIC (food for women, babies and young children)',
  TANF: 'TANF (cash help)',
};
const STATUSES: Record<CaseReferralStatus, {label: string; tone?: string}> = {
  requested: {label: 'New', tone: 'pending'},
  contacted: {label: 'Contacted', tone: 'pending'},
  completed: {label: 'Done', tone: 'approved'},
  declined: {label: 'Not going ahead'},
  cancelled: {label: 'Cancelled'},
};
const isOpen = ({status}: CaseReferral) =>
  status === 'requested' || status === 'contacted';
type Result = {done?: string; problem?: string};

export function VitaReferralsPanel() {
  const remote = useRemote(signal => api.vitaReferrals(signal), []);
  const [result, setResult] = useState<Result>({});
  const [busy, setBusy] = useState(false);
  const referrals = remote.data?.referrals ?? [];
  const open = referrals.filter(isOpen);
  const closed = referrals.filter(item => !isOpen(item));

  async function save(work: () => Promise<unknown>, done: string) {
    setBusy(true);
    setResult({});
    try {
      await work();
      setResult({done});
      remote.reload();
      return true;
    } catch (e) {
      setResult({problem: responseError(e)});
      return false;
    } finally {
      setBusy(false);
    }
  }
  const list = (items: CaseReferral[], label: string) => (
    <ListTable label={label} columns={['Person', 'Status', 'Sent', 'Update']}>
      {items.map(item => (
        <tr key={item.id} data-testid={`card-vita-referral-${item.id}`}>
          <th scope="row">
            <strong>
              {item.direction === 'benefits_to_vita'
                ? 'Wants free tax help'
                : `Wants help with ${item.targetPrograms.join(', ')}`}
            </strong>
            <span className="staff-table__under">
              Case {item.caseId}.{' '}
              {item.taxDataShared
                ? `Tax details shared with the written consent of ${item.taxConsentSignedBy ?? 'the taxpayer'}.`
                : 'No tax details shared.'}
            </span>
            {item.contactNote && (
              <span className="staff-table__under">{item.contactNote}</span>
            )}
          </th>
          <td>
            <span className={tagClass(STATUSES[item.status].tone)}>
              {STATUSES[item.status].label}
            </span>
          </td>
          <td>
            <DateText value={item.createdAt} />
          </td>
          <td>
            {isOpen(item)
              ? (['contacted', 'completed', 'declined'] as const)
                  .filter(status => status !== item.status)
                  .map(status => (
                    <button
                      key={status}
                      type="button"
                      className="usa-button usa-button--unstyled record-stop"
                      disabled={busy}
                      onClick={() =>
                        void save(
                          () => api.updateVitaReferralStatus(item.id, status),
                          `The referral for case ${item.caseId} is marked “${STATUSES[status].label}”.`,
                        )
                      }
                      data-testid={`button-vita-referral-${status}-${item.id}`}
                    >
                      Mark as {STATUSES[status].label.toLowerCase()}
                      <span className="usa-sr-only">, case {item.caseId}</span>
                    </button>
                  ))
              : 'Closed'}
          </td>
        </tr>
      ))}
    </ListTable>
  );
  return (
    <section
      aria-labelledby="referrals-heading"
      data-testid="panel-vita-referrals"
    >
      <h2 id="referrals-heading">People to contact ({open.length})</h2>
      <ActionMessage
        done={result.done}
        problem={result.problem}
        testId="status-vita-referral"
      />
      {remote.error ? (
        <ErrorState message={remote.error} retry={remote.reload} />
      ) : !remote.data ? (
        <Loading label="Loading referrals" />
      ) : open.length > 0 ? (
        list(open, 'People to contact')
      ) : (
        <p>No one is waiting to be contacted.</p>
      )}
      {closed.length > 0 && (
        <details>
          <summary>Closed referrals ({closed.length})</summary>
          {list(closed, 'Closed referrals')}
        </details>
      )}
      <details>
        <summary>Send a tax help client to a benefit program</summary>
        <SendReferral busy={busy} onSave={save} onProblem={setResult} />
      </details>
    </section>
  );
}

function SendReferral({
  busy,
  onSave,
  onProblem,
}: {
  busy: boolean;
  onSave: (work: () => Promise<unknown>, done: string) => Promise<boolean>;
  onProblem: (result: Result) => void;
}) {
  const [caseId, setCaseId] = useState('');
  const [programs, setPrograms] = useState(['SNAP', 'MEDICAID']);
  const [note, setNote] = useState('');
  const [share, setShare] = useState(false);
  const [consent, setConsent] = useState(false);
  const [signedBy, setSignedBy] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem = !caseIdValid(caseId.trim())
      ? 'Enter a case number with 3 to 64 letters, numbers or dashes.'
      : programs.length === 0
        ? 'Choose at least one program.'
        : '';
    if (problem) {
      onProblem({problem});
      return;
    }
    const sent = await onSave(
      () =>
        api.createVitaToBenefitsReferral({
          caseId: caseId.trim(),
          targetPrograms: programs,
          contactNote: note.trim() || undefined,
          includeTaxSummary: share,
          taxConsentRecorded: share && consent,
          taxConsentSignedBy: share ? signedBy.trim() : undefined,
        }),
      `Case ${caseId.trim()} is sent to ${programs.join(', ')}, ${share ? 'with the tax summary' : 'with no tax details'}.`,
    );
    if (!sent) return;
    setCaseId('');
    setNote('');
    setShare(false);
    setConsent(false);
    setSignedBy('');
  }
  return (
    <form
      onSubmit={event => void submit(event)}
      data-testid="form-vita-to-benefits-referral"
    >
      <Field label="Case number">
        <input
          value={caseId}
          onChange={e => setCaseId(e.target.value)}
          maxLength={64}
          required
          autoComplete="off"
          data-testid="input-vita-referral-case"
        />
      </Field>
      <fieldset className="usa-fieldset">
        <legend className="usa-legend">Programs they want help with</legend>
        {Object.entries(PROGRAMS).map(([code, label]) => (
          <Check
            key={code}
            checked={programs.includes(code)}
            onChange={() =>
              setPrograms(
                programs.includes(code)
                  ? programs.filter(one => one !== code)
                  : [...programs, code],
              )
            }
            data-testid={`checkbox-vita-referral-program-${code}`}
          >
            {label}
          </Check>
        ))}
      </fieldset>
      <Field
        label="Note (optional)"
        hint="When or how to reach them. No tax figures."
      >
        <input
          value={note}
          onChange={e => setNote(e.target.value)}
          maxLength={300}
          data-testid="input-vita-referral-note"
        />
      </Field>
      <Check
        checked={share}
        onChange={e => {
          setShare(e.target.checked);
          if (e.target.checked) return;
          setConsent(false);
          setSignedBy('');
        }}
        data-testid="checkbox-vita-referral-include-tax"
      >
        Share a tax summary too. The taxpayer has to agree in writing first.
      </Check>
      {share && (
        <div className="apply-follow-up">
          <Check
            checked={consent}
            onChange={e => setConsent(e.target.checked)}
            required
            data-testid="checkbox-vita-referral-7216-consent"
          >
            I have the taxpayer’s valid written consent to share tax return
            information (26 U.S.C. 7216)
          </Check>
          <Field label="Name the taxpayer signed with">
            <input
              value={signedBy}
              onChange={e => setSignedBy(e.target.value)}
              maxLength={120}
              required
              autoComplete="off"
              data-testid="input-vita-referral-consent-signer"
            />
          </Field>
        </div>
      )}
      <button
        type="submit"
        className="usa-button margin-top-2"
        disabled={busy}
        data-testid="button-vita-create-referral"
      >
        {share ? 'Send with the tax summary' : 'Send with no tax details'}
      </button>
    </form>
  );
}
