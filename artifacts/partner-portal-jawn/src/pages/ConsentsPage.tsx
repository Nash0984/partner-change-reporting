// One case: codes for the person's own page, and the organizations they let share about them.
import {useState} from 'react';
import {api, type StaffUser} from '../api';
import {
  ConfirmDialog,
  ErrorState,
  Loading,
  Notice,
  Panel,
  Check,
  tagClass,
} from '../components';
import {CasePage} from '../components/CasePage';
import {formatDate, safeText, useRemote} from '../useRemote';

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
export function ConsentsPage({user}: {user: StaffUser}) {
  return (
    <CasePage
      title="Sharing and codes"
      intro="Give the person a code to open their own page, and see who they let share about them."
      user={user}
    >
      {caseId => <SharingAndCodes caseId={caseId} />}
    </CasePage>
  );
}

function SharingAndCodes({caseId}: {caseId: string}) {
  const [identityChecked, setIdentityChecked] = useState(false);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState<Consent | null>(null);
  const remote = useRemote(signal => api.consents(caseId, signal), [caseId]);
  const data = remote.data as Record<string, unknown> | null;
  const consents = Array.isArray(data?.consents)
    ? (data.consents as Consent[])
    : [];
  async function issueCode(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    setCode('');
    if (!identityChecked) {
      setError('Check who the person is, then tick the box.');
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
      <div className="stack">
        <Panel
          title="Give the person a code"
          subtitle="With it they see what they must answer and by when. It works once, for 24 hours."
        >
          <form onSubmit={issueCode} className="stack">
            <Check
              checked={identityChecked}
              onChange={e => setIdentityChecked(e.target.checked)}
              data-testid="checkbox-identity-confirm"
            >
              I checked who the person is, face to face or by phone.
            </Check>
            <div>
              <button
                className="usa-button"
                type="submit"
                data-testid="button-issue-code"
              >
                Make a code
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
                  Give this code only to the person. You will not see it again.
                </strong>
              </p>
              <div className="secret">{code}</div>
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
          title="Who can share about this person"
          subtitle="The person can stop it at any time, here or on their own page."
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
            <p>No one. The person has not said yes to any organization.</p>
          ) : (
            <div
              className="usa-table-container--scrollable"
              tabIndex={0}
              role="region"
              aria-label="Sharing choices"
            >
              <table
                className="usa-table usa-table--borderless staff-table"
                data-testid="table-consents"
              >
                <thead>
                  <tr>
                    <th scope="col">Organization</th>
                    <th scope="col">Status</th>
                    <th scope="col">From</th>
                    <th scope="col">Until</th>
                    <th scope="col">Given by</th>
                    <th scope="col">Change</th>
                  </tr>
                </thead>
                <tbody>
                  {consents.map(item => (
                    <tr key={item.id} data-testid={`row-consent-${item.id}`}>
                      <th scope="row">{item.partner}</th>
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
                          ''
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
      {pending && (
        <ConfirmDialog
          title={`Stop sharing with ${pending.partner}?`}
          description="Do this only when the person asked. The organization cannot send anything new about them after this."
          confirmLabel="Stop sharing"
          onCancel={() => setPending(null)}
          onConfirm={() => void revoke()}
        />
      )}
    </>
  );
}
