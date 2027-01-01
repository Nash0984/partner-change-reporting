// The organizations that send reports. The list says what each one is missing. Opening one shows its facts, the keys
// that prove a report is theirs, their accounts, and the decision to let them send or stop them.
import {useState, type FormEvent} from 'react';
import {Link, useLocation, useSearch} from 'wouter';
import {api, request} from '../api';
import {
  Check,
  ConfirmDialog,
  ErrorState,
  Facts,
  Field,
  Loading,
  PageIntro,
  Panel,
  tagClass,
} from '../components';
import {
  BackTo,
  ListTable,
  Outcome,
  useAction,
  type Action,
} from '../components/AdminParts';
import {formatDate, useRemote} from '../useRemote';

type PartnerKey = {
  id: number;
  fingerprint: string;
  status: string;
  addedAt: string;
  revokedAt?: string | null;
  revokedReason?: string | null;
};
type Partner = {
  id: number;
  name: string;
  dataSharingAgreement: boolean;
  partnerType: string | null;
  partnerTypeNeeded?: boolean;
  status: 'pending' | 'approved' | 'suspended';
  statusChangedAt?: string | null;
  statusChangedBy?: string | null;
  statusReason?: string | null;
  keys: PartnerKey[];
};
type Kind = {id: string; label: string};
type PartnerAccount = {
  username: string;
  displayName: string;
  email: string | null;
  status: string;
};

const PARTNERS = '/staff/partners';
const partnerLink = (id: number) => `${PARTNERS}?partner=${id}`;
const STATUS_WORDS: Record<Partner['status'], string> = {
  pending: 'Waiting for approval',
  approved: 'Approved',
  suspended: 'Suspended',
};
const by = (actor?: string | null) =>
  actor?.replace(/^staff:/, '') || 'a staff member';

/** What stops this partner's reports, or will once it is approved. */
const missingFrom = (partner: Partner): string[] =>
  [
    partner.dataSharingAgreement ? '' : 'Data sharing agreement',
    partner.partnerTypeNeeded ? 'Kind of partner' : '',
    partner.keys.some(({status}) => status === 'active') ? '' : 'Key',
  ].filter(Boolean);

function KindSelect({
  kinds,
  ...select
}: {kinds: Kind[]} & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...select}>
      <option value="">Choose one</option>
      {kinds.map(({id, label}) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </select>
  );
}

export function PartnersPage() {
  const remote = useRemote(signal => api.partners(signal), []);
  const action = useAction();
  const place = new URLSearchParams(useSearch());
  const data = remote.data as {
    partners?: Partner[];
    partnerTypes?: Kind[];
  } | null;
  const partners = data?.partners ?? [];
  const kinds = data?.partnerTypes ?? [];
  const open = partners.find(({id}) => String(id) === place.get('partner'));

  // A partner just added is on the list only after it loads again.
  if (!data || (remote.loading && place.get('partner') && !open))
    return (
      <>
        <PageIntro title="Partners" />
        {remote.error ? (
          <ErrorState message={remote.error} retry={remote.reload} />
        ) : (
          <Loading label="Loading partners" />
        )}
      </>
    );
  if (place.get('add'))
    return <AddPartner kinds={kinds} action={action} onAdded={remote.reload} />;
  if (open)
    return (
      <OnePartner
        key={open.id}
        partner={open}
        kinds={kinds}
        action={action}
        onChanged={remote.reload}
      />
    );
  const order = ['pending', 'approved', 'suspended'];
  const sorted = [...partners].sort(
    (a, b) => order.indexOf(a.status) - order.indexOf(b.status),
  );
  const waiting = partners.filter(({status}) => status === 'pending').length;
  return (
    <>
      <PageIntro
        title="Partners"
        actions={
          <>
            <Link
              className="usa-button"
              href={`${PARTNERS}?add=partner`}
              data-testid="link-add-partner"
            >
              Add a partner
            </Link>
            <button
              type="button"
              className="usa-button usa-button--outline"
              onClick={remote.reload}
              data-testid="button-refresh-partners"
            >
              Refresh
            </button>
          </>
        }
      >
        {waiting > 0 &&
          (waiting === 1
            ? '1 partner is waiting for approval. '
            : `${waiting} partners are waiting for approval. `)}
        A partner can send reports when it is approved and nothing is missing.
      </PageIntro>
      {remote.error && (
        <ErrorState message={remote.error} retry={remote.reload} />
      )}
      {place.get('partner') && <p>That partner is not on the list.</p>}
      {partners.length === 0 ? (
        <p>There are no partners yet.</p>
      ) : (
        <ListTable
          label="Partners"
          columns={['Partner', 'Status', 'Missing']}
          testId="table-partners"
        >
          {sorted.map(partner => (
            <tr key={partner.id} data-testid={`card-partner-${partner.id}`}>
              <th scope="row">
                <Link
                  href={partnerLink(partner.id)}
                  data-testid={`link-partner-${partner.id}`}
                >
                  {partner.name}
                </Link>
                <span className="staff-table__under">
                  {kinds.find(({id}) => id === partner.partnerType)?.label ??
                    'Kind not set'}
                </span>
              </th>
              <td>
                <span
                  className={tagClass(partner.status)}
                  data-testid={`tag-partner-status-${partner.id}`}
                >
                  {STATUS_WORDS[partner.status]}
                </span>
              </td>
              <td>{missingFrom(partner).join(', ') || 'Nothing'}</td>
            </tr>
          ))}
        </ListTable>
      )}
    </>
  );
}

type Question =
  {about: 'approve' | 'suspend'} | {about: 'revoke'; key: PartnerKey};

function OnePartner({
  partner,
  kinds,
  action,
  onChanged,
}: {
  partner: Partner;
  kinds: Kind[];
  action: Action;
  onChanged: () => void;
}) {
  const [asking, setAsking] = useState<Question | null>(null);
  const [reason, setReason] = useState('');
  const [kind, setKind] = useState(partner.partnerType ?? '');
  const [newKey, setNewKey] = useState('');
  const {busy, run} = action;
  const ask = (question: Question) => {
    setReason('');
    setAsking(question);
  };
  const change = (name: string, work: () => Promise<string>) =>
    run(name, async () => {
      const done = await work();
      onChanged();
      return done;
    });

  function confirmed() {
    const question = asking;
    setAsking(null);
    if (!question) return;
    void change('partner', async () => {
      if (question.about === 'revoke') {
        await api.revokeKey(partner.id, question.key.id, reason.trim());
        return `The key that starts ${question.key.fingerprint.slice(0, 12)} is revoked. It cannot be used again.`;
      }
      await api.partnerStatus(partner.id, question.about, reason.trim());
      return question.about === 'approve'
        ? `${partner.name} is approved and can send reports.`
        : `${partner.name} is suspended and cannot send reports.`;
    });
  }
  function saveKind(event: FormEvent) {
    event.preventDefault();
    void change('kind', async () => {
      await api.partnerType(partner.id, kind);
      return 'The kind of partner is saved.';
    });
  }
  function addKey(event: FormEvent) {
    event.preventDefault();
    void change('key', async () => {
      await api.addKey(partner.id, newKey.trim());
      setNewKey('');
      return 'The key is added. The partner can sign reports with it now.';
    });
  }

  return (
    <div data-testid={`partner-${partner.id}`}>
      <BackTo href={PARTNERS}>Back to partners</BackTo>
      <PageIntro title={partner.name}>
        <span
          className={tagClass(partner.status)}
          data-testid={`tag-partner-status-${partner.id}`}
        >
          {STATUS_WORDS[partner.status]}
        </span>
      </PageIntro>
      <Outcome action={action} />
      <Facts
        facts={[
          {
            label: 'Last decision',
            value: partner.statusChangedAt
              ? `${STATUS_WORDS[partner.status]}, by ${by(partner.statusChangedBy)} on ${formatDate(partner.statusChangedAt)}`
              : 'None yet',
          },
          {label: 'Reason', value: partner.statusReason || 'None given'},
          {
            label: 'Kind of partner',
            value:
              kinds.find(({id}) => id === partner.partnerType)?.label ??
              'Not set',
          },
          {
            label: 'Data sharing agreement',
            value: partner.dataSharingAgreement
              ? 'On file'
              : 'Not on file. Reports from this partner are refused.',
          },
          {label: 'Partner number', value: partner.id},
        ]}
      />
      {partner.partnerTypeNeeded && partner.status !== 'approved' ? (
        <p>
          <strong>Set the kind of partner below before you approve it.</strong>
        </p>
      ) : (
        partner.status !== 'approved' && (
          <button
            type="button"
            className="usa-button"
            disabled={busy === 'partner'}
            onClick={() => ask({about: 'approve'})}
            data-testid={`button-approve-partner-${partner.id}`}
          >
            Approve this partner
          </button>
        )
      )}
      {partner.status !== 'suspended' && (
        <button
          type="button"
          className="usa-button usa-button--secondary"
          disabled={busy === 'partner'}
          onClick={() => ask({about: 'suspend'})}
          data-testid={`button-suspend-partner-${partner.id}`}
        >
          Suspend this partner
        </button>
      )}
      <div className="stack margin-top-4">
        <Panel
          title="Keys"
          subtitle="The partner signs each report with a private key. The public key here proves the report is theirs. A partner can have 5 at once."
        >
          {partner.keys.length === 0 ? (
            <p>This partner has no key, so it cannot send reports.</p>
          ) : (
            <ListTable
              label="Keys"
              columns={['Key fingerprint', 'Status', 'Added', 'Change']}
            >
              {partner.keys.map(key => (
                <tr key={key.id} data-testid={`row-partner-key-${key.id}`}>
                  <th scope="row" className="mono">
                    {key.fingerprint}
                  </th>
                  <td>
                    <span
                      className={tagClass(
                        key.status === 'active' ? 'active' : 'inactive',
                      )}
                    >
                      {key.status === 'active' ? 'In use' : 'Revoked'}
                    </span>
                  </td>
                  <td>{formatDate(key.addedAt)}</td>
                  <td>
                    {key.status === 'active' ? (
                      <button
                        type="button"
                        className="usa-button usa-button--secondary"
                        disabled={busy === 'partner'}
                        onClick={() => ask({about: 'revoke', key})}
                        data-testid={`button-revoke-key-${key.id}`}
                      >
                        Revoke
                        <span className="usa-sr-only">
                          {' '}
                          key {key.fingerprint.slice(0, 12)}
                        </span>
                      </button>
                    ) : (
                      `Revoked ${formatDate(key.revokedAt)}${key.revokedReason ? `. ${key.revokedReason}` : ''}`
                    )}
                  </td>
                </tr>
              ))}
            </ListTable>
          )}
          <details>
            <summary>Add a key</summary>
            <form className="stack staff-form" onSubmit={addKey}>
              <PublicKeyField
                value={newKey}
                onChange={setNewKey}
                testId={`input-partner-key-${partner.id}`}
              />
              <div>
                <button
                  className="usa-button"
                  type="submit"
                  disabled={busy === 'key'}
                  data-testid={`button-add-key-${partner.id}`}
                >
                  {busy === 'key' ? 'Adding…' : 'Add key'}
                </button>
              </div>
            </form>
          </details>
        </Panel>
        <PartnerAccounts partnerId={partner.id} />
        <Panel
          title="Kind of partner"
          subtitle="The kind decides which reports this partner may send."
        >
          <form className="stack staff-form" onSubmit={saveKind}>
            <Field label="Kind of partner">
              <KindSelect
                kinds={kinds}
                value={kind}
                onChange={event => setKind(event.target.value)}
                required
                data-testid={`select-partner-type-${partner.id}`}
              />
            </Field>
            <div>
              <button
                className="usa-button usa-button--outline"
                type="submit"
                disabled={busy === 'kind' || kind === partner.partnerType}
                data-testid={`button-save-type-${partner.id}`}
              >
                {busy === 'kind' ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </Panel>
      </div>
      {asking && (
        <ConfirmDialog
          title={
            asking.about === 'revoke'
              ? 'Revoke this key?'
              : asking.about === 'approve'
                ? `Approve ${partner.name}?`
                : `Suspend ${partner.name}?`
          }
          description={
            asking.about === 'revoke'
              ? `Reports signed with the key that starts ${asking.key.fingerprint.slice(0, 12)} are refused from now on. You cannot undo this.`
              : asking.about === 'approve'
                ? 'It can send reports about people who agreed to sharing.'
                : 'Its next report is refused, and every one after that, until you approve it again.'
          }
          confirmLabel={
            asking.about === 'revoke'
              ? 'Revoke key'
              : asking.about === 'approve'
                ? 'Approve'
                : 'Suspend'
          }
          danger={asking.about !== 'approve'}
          confirmDisabled={!reason.trim()}
          onCancel={() => setAsking(null)}
          onConfirm={confirmed}
        >
          <Field
            label="Reason"
            hint="Kept with your name and the date. Do not write a Social Security number."
          >
            <textarea
              value={reason}
              onChange={event => setReason(event.target.value)}
              maxLength={200}
              rows={3}
              required
              data-testid="input-partner-reason"
            />
          </Field>
        </ConfirmDialog>
      )}
    </div>
  );
}

function PartnerAccounts({partnerId}: {partnerId: number}) {
  const remote = useRemote(
    signal =>
      request<{users: PartnerAccount[]}>(
        `/v1/staff/partners/${partnerId}/users`,
        'GET',
        undefined,
        signal,
      ),
    [partnerId],
  );
  const accounts = remote.data?.users ?? [];
  return (
    <Panel
      title="People with an account"
      subtitle="They sign in to the Benefits Companion phone app to see what happened to each report. They cannot send one there."
    >
      {remote.loading ? (
        <Loading label="Loading accounts" />
      ) : remote.error ? (
        <ErrorState message={remote.error} retry={remote.reload} />
      ) : accounts.length === 0 ? (
        <p>No one at this partner has an account.</p>
      ) : (
        <ListTable label="Partner accounts" columns={['Name', 'Status']}>
          {accounts.map(account => (
            <tr key={account.username}>
              <th scope="row">
                {account.displayName}
                <span className="staff-table__under">
                  {account.email ?? account.username}
                </span>
              </th>
              <td>
                {account.status === 'active'
                  ? 'Active'
                  : account.status === 'locked'
                    ? 'Locked'
                    : 'Turned off'}
              </td>
            </tr>
          ))}
        </ListTable>
      )}
    </Panel>
  );
}

function PublicKeyField({
  value,
  onChange,
  testId,
}: {
  value: string;
  onChange: (value: string) => void;
  testId: string;
}) {
  return (
    <Field
      label="Public key"
      hint="Ask the partner for its Ed25519 public key. It starts with BEGIN PUBLIC KEY. Never ask for or accept a private key."
    >
      <textarea
        value={value}
        onChange={event => onChange(event.target.value)}
        maxLength={1000}
        rows={4}
        spellCheck={false}
        required
        data-testid={testId}
      />
    </Field>
  );
}

function AddPartner({
  kinds,
  action,
  onAdded,
}: {
  kinds: Kind[];
  action: Action;
  onAdded: () => void;
}) {
  const [, setLocation] = useLocation();
  const [name, setName] = useState('');
  const [kind, setKind] = useState('');
  const [agreement, setAgreement] = useState(false);
  const [publicKey, setPublicKey] = useState('');
  function add(event: FormEvent) {
    event.preventDefault();
    void action.run('add', async () => {
      const added = (await api.addPartner({
        name: name.trim(),
        dataSharingAgreement: agreement,
        partnerType: kind,
        publicKeyPem: publicKey.trim(),
      })) as {partner?: {id?: number}};
      onAdded();
      setLocation(added.partner?.id ? partnerLink(added.partner.id) : PARTNERS);
      return `${name.trim()} is added. It cannot send reports until you approve it.`;
    });
  }
  return (
    <>
      <BackTo href={PARTNERS}>Back to partners</BackTo>
      <PageIntro title="Add a partner">
        You need its public key and its data sharing agreement. The partner
        waits for approval after you add it.
      </PageIntro>
      <Outcome action={action} />
      <form className="stack staff-form" onSubmit={add}>
        <Field label="Name of the organization">
          <input
            value={name}
            onChange={event => setName(event.target.value)}
            maxLength={200}
            required
            data-testid="input-partner-name"
          />
        </Field>
        <Field
          label="Kind of partner"
          hint="The kind decides which reports it may send."
        >
          <KindSelect
            kinds={kinds}
            value={kind}
            onChange={event => setKind(event.target.value)}
            required
            data-testid="select-partner-type"
          />
        </Field>
        <PublicKeyField
          value={publicKey}
          onChange={setPublicKey}
          testId="input-partner-public-key"
        />
        <Check
          checked={agreement}
          onChange={event => setAgreement(event.target.checked)}
          data-testid="checkbox-partner-agreement"
        >
          A signed data sharing agreement is on file. Without one, its reports
          are refused.
        </Check>
        <div>
          <button
            className="usa-button"
            type="submit"
            disabled={action.busy === 'add'}
            data-testid="button-add-partner"
          >
            {action.busy === 'add' ? 'Adding…' : 'Add partner'}
          </button>
        </div>
      </form>
    </>
  );
}
