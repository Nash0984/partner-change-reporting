import {useState, type FormEvent} from 'react';
import {api, type CaseReferral, type CaseReferralStatus} from '../api';
import {
  Card,
  Check,
  DateText,
  Empty,
  ErrorState,
  Field,
  Loading,
  Notice,
  Panel,
  tagClass,
} from '../components';
import {caseIdValid, responseError, useRemote} from '../useRemote';

const BENEFIT_PROGRAM_CHOICES = [
  {code: 'SNAP', label: 'SNAP (food assistance)'},
  {code: 'MEDICAID', label: 'Medicaid (health coverage)'},
  {code: 'LIHEAP', label: 'LIHEAP (energy assistance)'},
  {code: 'WIC', label: 'WIC (nutrition for women, infants, and children)'},
  {code: 'TANF', label: 'TANF (cash assistance)'},
];

function referralStatusTone(status: CaseReferralStatus): string {
  if (status === 'completed') return 'approved';
  if (status === 'declined' || status === 'cancelled') return 'returned';
  return 'pending';
}

export function VitaReferralsPanel() {
  const remote = useRemote(signal => api.vitaReferrals(signal), []);
  const [caseId, setCaseId] = useState('');
  const [selectedPrograms, setSelectedPrograms] = useState<string[]>([
    'SNAP',
    'MEDICAID',
  ]);
  const [contactNote, setContactNote] = useState('');
  const [includeTaxSummary, setIncludeTaxSummary] = useState(false);
  const [taxConsentRecorded, setTaxConsentRecorded] = useState(false);
  const [taxConsentSignedBy, setTaxConsentSignedBy] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const referrals: CaseReferral[] = remote.data?.referrals || [];

  function toggleProgram(code: string) {
    setSelectedPrograms(current =>
      current.includes(code)
        ? current.filter(item => item !== code)
        : [...current, code],
    );
  }

  async function submitReferral(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setError('');
    if (!caseIdValid(caseId)) {
      setError(
        'Enter a valid household case number (3 to 64 letters, digits, or dashes).',
      );
      return;
    }
    if (selectedPrograms.length === 0) {
      setError('Choose at least one benefit program for this referral.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.createVitaToBenefitsReferral({
        caseId: caseId.trim(),
        targetPrograms: selectedPrograms,
        contactNote: contactNote.trim() || undefined,
        includeTaxSummary,
        taxConsentRecorded: includeTaxSummary ? taxConsentRecorded : false,
        taxConsentSignedBy: includeTaxSummary
          ? taxConsentSignedBy.trim()
          : undefined,
      });
      setMessage(
        res.referral.taxDataShared
          ? `Referred case ${res.referral.caseId} to ${res.referral.targetPrograms.join(', ')} with recorded written tax-disclosure consent.`
          : `Sent warm handoff for case ${res.referral.caseId} to ${res.referral.targetPrograms.join(', ')} without sharing tax return details.`,
      );
      setCaseId('');
      setContactNote('');
      setIncludeTaxSummary(false);
      setTaxConsentRecorded(false);
      setTaxConsentSignedBy('');
      remote.reload();
    } catch (err) {
      setError(responseError(err));
    } finally {
      setBusy(false);
    }
  }

  async function updateStatus(
    referral: CaseReferral,
    status: CaseReferralStatus,
  ) {
    setMessage('');
    setError('');
    setBusy(true);
    try {
      await api.updateVitaReferralStatus(referral.id, status);
      setMessage(`Updated referral #${referral.id} to ${status}.`);
      remote.reload();
    } catch (err) {
      setError(responseError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="Benefits and VITA connections"
      subtitle="Respond to benefit households requesting free tax help, or refer VITA clients to public-benefits enrollment with consent protection."
      testId="panel-vita-referrals"
    >
      {message && (
        <Notice tone="success" testId="status-vita-referral-message">
          {message}
        </Notice>
      )}
      {error && (
        <Notice tone="error" testId="status-vita-referral-error">
          {error}
        </Notice>
      )}
      <form
        onSubmit={submitReferral}
        className="stack margin-bottom-3"
        data-testid="form-vita-to-benefits-referral"
      >
        <h3 className="margin-top-0 margin-bottom-1">
          Refer a VITA client to public benefits
        </h3>
        <Field
          label="Household case number"
          hint="Use the household case number to connect the referral."
        >
          <input
            value={caseId}
            onChange={e => setCaseId(e.target.value)}
            maxLength={64}
            required
            data-testid="input-vita-referral-case"
          />
        </Field>
        <Field label="Benefit programs to connect with">
          <div className="stack">
            {BENEFIT_PROGRAM_CHOICES.map(item => (
              <Check
                key={item.code}
                checked={selectedPrograms.includes(item.code)}
                onChange={() => toggleProgram(item.code)}
                data-testid={`checkbox-vita-referral-program-${item.code}`}
              >
                {item.label}
              </Check>
            ))}
          </div>
        </Field>
        <Field
          label="Follow-up note (optional)"
          hint="Plain-language scheduling or contact preference. Do not enter tax figures here."
        >
          <input
            value={contactNote}
            onChange={e => setContactNote(e.target.value)}
            maxLength={300}
            data-testid="input-vita-referral-note"
          />
        </Field>
        <Check
          checked={includeTaxSummary}
          onChange={e => {
            setIncludeTaxSummary(e.target.checked);
            if (!e.target.checked) {
              setTaxConsentRecorded(false);
              setTaxConsentSignedBy('');
            }
          }}
          data-testid="checkbox-vita-referral-include-tax"
        >
          Include a tax summary with this referral (requires valid written
          taxpayer consent)
        </Check>
        {includeTaxSummary && (
          <div className="border-left-05 border-primary padding-left-2 stack">
            <Check
              checked={taxConsentRecorded}
              onChange={e => setTaxConsentRecorded(e.target.checked)}
              required
              data-testid="checkbox-vita-referral-7216-consent"
            >
              Valid written taxpayer consent to disclose tax return information
              has been obtained (IRC section 7216)
            </Check>
            <Field label="Taxpayer signature name">
              <input
                value={taxConsentSignedBy}
                onChange={e => setTaxConsentSignedBy(e.target.value)}
                maxLength={120}
                required
                data-testid="input-vita-referral-consent-signer"
              />
            </Field>
          </div>
        )}
        <div>
          <button
            type="submit"
            className="usa-button"
            disabled={busy}
            data-testid="button-vita-create-referral"
          >
            {busy
              ? 'Saving referral…'
              : includeTaxSummary
                ? 'Send referral with recorded consent'
                : 'Send warm handoff without tax details'}
          </button>
        </div>
      </form>

      <h3 className="margin-top-3 margin-bottom-1">
        Active and past referrals
      </h3>
      {remote.loading ? (
        <Loading label="Loading Benefits and VITA referrals" />
      ) : remote.error ? (
        <ErrorState message={remote.error} retry={remote.reload} />
      ) : referrals.length === 0 ? (
        <Empty title="No referrals yet">
          Requests from benefit households for VITA tax help and referrals from
          VITA clients to benefit programs appear here.
        </Empty>
      ) : (
        <div className="stack">
          {referrals.map(ref => (
            <Card key={ref.id} data-testid={`card-vita-referral-${ref.id}`}>
              <div>
                <strong>
                  {ref.direction === 'benefits_to_vita'
                    ? 'Benefits → VITA tax help'
                    : 'VITA → Benefits enrollment'}
                </strong>{' '}
                · Case {ref.caseId}{' '}
                <span className={tagClass(referralStatusTone(ref.status))}>
                  {ref.status}
                </span>
              </div>
              <p className="margin-y-05 text-base-dark font-sans-3xs">
                Programs: {ref.targetPrograms.join(', ')} ·{' '}
                {ref.taxDataShared
                  ? `Tax disclosure consent recorded (${ref.taxConsentSignedBy || 'signed'})`
                  : 'No tax details shared'}
                {' · '}
                Created <DateText value={ref.createdAt} />
              </p>
              {ref.contactNote && (
                <p className="margin-y-05">{ref.contactNote}</p>
              )}
              {(ref.status === 'requested' || ref.status === 'contacted') && (
                <div className="margin-top-1">
                  {ref.status === 'requested' && (
                    <button
                      type="button"
                      className="usa-button usa-button--outline margin-right-1"
                      disabled={busy}
                      onClick={() => void updateStatus(ref, 'contacted')}
                      data-testid={`button-vita-referral-contacted-${ref.id}`}
                    >
                      Mark contacted
                    </button>
                  )}
                  <button
                    type="button"
                    className="usa-button margin-right-1"
                    disabled={busy}
                    onClick={() => void updateStatus(ref, 'completed')}
                    data-testid={`button-vita-referral-completed-${ref.id}`}
                  >
                    Mark completed
                  </button>
                  <button
                    type="button"
                    className="usa-button usa-button--secondary"
                    disabled={busy}
                    onClick={() => void updateStatus(ref, 'declined')}
                    data-testid={`button-vita-referral-declined-${ref.id}`}
                  >
                    Decline
                  </button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </Panel>
  );
}
