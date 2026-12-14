import {useState} from 'react';
import {api} from '../api';
import {
  ConfirmDialog,
  Empty,
  ErrorState,
  Loading,
  Notice,
  PageIntro,
  Panel,
  Check,
  tagClass,
  Field,
} from '../components';
import {caseIdValid, formatDate, safeText, useRemote} from '../useRemote';

type Consent = {
  id: number;
  partnerId: number;
  partner: string;
  status: string;
  inEffect: boolean;
  startsOn: string;
  endsOn: string;
  grantedBy?: string;
  stoppedAt?: string | null;
};
export function ConsentsPage() {
  const [entry, setEntry] = useState('');
  const [caseId, setCaseId] = useState('');
  const [validation, setValidation] = useState('');
  const [identityChecked, setIdentityChecked] = useState(false);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState<Consent | null>(null);
  const remote = useRemote(
    signal =>
      caseId ? api.consents(caseId, signal) : Promise.resolve(null),
    [caseId],
  );
  const data = remote.data as Record<string, unknown> | null;
  const consents = Array.isArray(data?.consents)
    ? (data.consents as Consent[])
    : [];
  function search(e: React.FormEvent) {
    e.preventDefault();
    const value = entry.trim();
    if (!caseIdValid(value)) {
      setValidation(
        'Enter a case number using 3 to 64 letters, numbers or dashes.',
      );
      return;
    }
    setCaseId(value);
    setCode('');
    setMessage('');
    setError('');
    setValidation('');
    setIdentityChecked(false);
  }
  async function issueCode(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    setCode('');
    if (!identityChecked) {
      setError(
        'Confirm that you checked who the person is before issuing a code.',
      );
      return;
    }
    try {
      const result = (await api.accessCode(caseId)) as Record<string, unknown>;
      setCode(safeText(result.code, ''));
      setMessage(safeText(result.note, 'Code issued. It is shown only once.'));
      setIdentityChecked(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'A code could not be issued.');
    }
  }
  async function revoke() {
    if (!pending) return;
    const selected = pending;
    try {
      await api.revokeConsent(caseId, selected.partnerId);
      setMessage(`Sharing permission for ${selected.partner} was stopped.`);
      setPending(null);
      remote.reload();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'The consent could not be stopped.',
      );
      setPending(null);
    }
  }
  return (
    <>
      <PageIntro
        eyebrow="Person-directed access"
        title="Consents and access codes"
      >
        Help a person manage who may send information for their case. Issue a
        one-time code only after checking identity.
      </PageIntro>
      <Panel title="Find a case">
        <form className="toolbar" onSubmit={search}>
          <Field label="Case number">
            <input
              id="consent-case"
              value={entry}
              onChange={e => setEntry(e.target.value)}
              maxLength={64}
              autoComplete="off"
              required
              data-testid="input-consent-case"
            />
          </Field>
          <button
            type="submit"
            className="usa-button"
            data-testid="button-consent-search"
          >
            Show consents
          </button>
        </form>
        {validation && <Notice tone="error">{validation}</Notice>}
      </Panel>
      {message && (
        <Notice tone="success" testId="status-consents-success">
          {message}
        </Notice>
      )}
      {error && (
        <Notice tone="error" testId="status-consents-error">
          {error}
        </Notice>
      )}
      {caseId && (
        <>
          <Panel
            title="Issue a one-time access code"
            subtitle="The code can be used once within 24 hours. It will not be shown again after leaving this page."
          >
            <form onSubmit={issueCode} className="stack">
              <Check
                checked={identityChecked}
                onChange={e => setIdentityChecked(e.target.checked)}
                data-testid="checkbox-identity-confirm"
              >
                I checked the identity of the person on case {caseId} in person
                or by phone.
              </Check>
              <div>
                <button
                  className="usa-button"
                  type="submit"
                  data-testid="button-issue-code"
                >
                  Issue access code
                </button>
              </div>
            </form>
            {code && (
              <div
                className="callout"
                style={{marginTop: 14}}
                data-testid="result-access-code"
              >
                <p>
                  <strong>
                    Share this code privately. It will not be available again.
                  </strong>
                </p>
                <div className="secret">{code}</div>
                <p>{message}</p>
                <button
                  className="usa-button usa-button--outline"
                  type="button"
                  onClick={async () => {
                    try {
                      if (!navigator.clipboard)
                        throw new Error('Clipboard unavailable');
                      await navigator.clipboard.writeText(code);
                      setMessage(
                        'Code copied. It remains visible only on this page.',
                      );
                    } catch {
                      setMessage(
                        'Copy is unavailable here. Select the code and copy it securely.',
                      );
                    }
                  }}
                  data-testid="button-copy-access-code"
                >
                  Copy code
                </button>
              </div>
            )}
          </Panel>
          <Panel
            title={`Consents on case ${caseId}`}
            subtitle="A person can stop sharing at any time. Confirm their request before recording a stop."
            action={
              <button
                type="button"
                className="usa-button usa-button--outline"
                onClick={() => remote.reload()}
                data-testid="button-refresh-consents"
              >
                Refresh
              </button>
            }
          >
            {remote.loading ? (
              <Loading />
            ) : remote.error ? (
              <ErrorState message={remote.error} retry={remote.reload} />
            ) : consents.length === 0 ? (
              <Empty title="No consent records returned">
                If a person chooses to share with an organization, it will
                appear here.
              </Empty>
            ) : (
              <div className="usa-table-container--scrollable" tabIndex={0}>
                <table
                  className="usa-table usa-table--borderless"
                  data-testid="table-consents"
                >
                  <caption>Consent history, newest first</caption>
                  <thead>
                    <tr>
                      <th>Organization</th>
                      <th>Status</th>
                      <th>From</th>
                      <th>Until</th>
                      <th>Given by</th>
                      <th>Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {consents.map(item => (
                      <tr key={item.id} data-testid={`row-consent-${item.id}`}>
                        <td>{item.partner}</td>
                        <td>
                          <span
                            className={tagClass(
                              item.inEffect ? 'active' : 'inactive',
                            )}
                          >
                            {item.inEffect
                              ? 'In effect'
                              : item.status === 'active'
                                ? 'Ended'
                                : 'Stopped'}
                          </span>
                        </td>
                        <td>{formatDate(item.startsOn)}</td>
                        <td>{formatDate(item.endsOn)}</td>
                        <td>{safeText(item.grantedBy)}</td>
                        <td>
                          {item.inEffect ? (
                            <button
                              className="usa-button usa-button--secondary"
                              type="button"
                              onClick={() => setPending(item)}
                              data-testid={`button-revoke-consent-${item.id}`}
                            >
                              Stop sharing
                            </button>
                          ) : item.stoppedAt ? (
                            `Stopped ${formatDate(item.stoppedAt)}`
                          ) : (
                            'No action'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}
      {pending && (
        <ConfirmDialog
          title={`Stop sharing with ${pending.partner}?`}
          description="This stops the active consent for this case and organization. Reports from this organization will no longer be accepted under this consent."
          confirmLabel="Stop sharing"
          onCancel={() => setPending(null)}
          onConfirm={() => void revoke()}
        />
      )}
    </>
  );
}
