import {useEffect, useMemo, useState} from 'react';
import {
  api,
  formatStaffRole,
  STAFF_ROLE_LABELS,
  type Program,
  type ProgramKey,
  type StaffRole,
} from '../api';
import {
  AuditEntriesTable,
  breakAfter,
  ConfirmDialog,
  Empty,
  ErrorState,
  Field,
  Loading,
  Notice,
  PageIntro,
  Panel,
  Check,
  tagClass,
  Card,
} from '../components';
import {formatDate, safeText, useRemote} from '../useRemote';

export function AuditPage() {
  const remote = useRemote(signal => api.audit(signal), []);
  const data = remote.data as Record<string, unknown> | null;
  const entries = Array.isArray(data?.entries)
    ? (data.entries as Array<Record<string, unknown>>)
    : [];
  const check =
    data?.check && typeof data.check === 'object'
      ? (data.check as Record<string, unknown>)
      : null;
  const changedIds = Array.isArray(check?.changedEntryIds)
    ? check.changedEntryIds
    : [];
  const checkpoint =
    check?.checkpoint && typeof check.checkpoint === 'object'
      ? (check.checkpoint as Record<string, unknown>)
      : null;
  const checkedCount =
    typeof check?.entriesChecked === 'number' ? check.entriesChecked : 0;
  return (
    <>
      <PageIntro eyebrow="Administration" title="Audit log">
        Review recorded changes and the service's hash and checkpoint validation
        status.
      </PageIntro>
      <Panel
        title="Integrity check"
        subtitle="Status returned by the live audit service."
        action={
          <button
            type="button"
            className="usa-button usa-button--outline"
            onClick={remote.reload}
            data-testid="button-refresh-audit"
          >
            Refresh
          </button>
        }
      >
        {remote.loading ? (
          <Loading />
        ) : remote.error ? (
          <ErrorState message={remote.error} retry={remote.reload} />
        ) : (
          check && (
            <div className="integrity-grid" data-testid="status-audit-check">
              <div className="integrity-card">
                <span>Entry hashes</span>
                <strong>
                  {changedIds.length === 0 ? 'Verified' : 'Mismatch found'}
                </strong>
                <p>
                  {changedIds.length === 0
                    ? `${checkedCount} entries match their recorded hashes.`
                    : `${changedIds.length} entries do not match their recorded hashes.`}
                </p>
              </div>
              <div className="integrity-card">
                <span>Signed checkpoint</span>
                <strong>
                  {!checkpoint
                    ? 'Not available'
                    : check.checkpointMatches === true
                      ? 'Verified'
                      : check.checkpointMatches === false
                        ? 'Mismatch found'
                        : 'Not verified'}
                </strong>
                <p>
                  {!checkpoint
                    ? 'No signed checkpoint has been returned.'
                    : check.checkpointMatches === true
                      ? `The checkpoint matches ${safeText(checkpoint.treeSize, 'an unknown number of')} entries.`
                      : check.checkpointMatches === false
                        ? 'The signed checkpoint did not match the audit log.'
                        : 'The service returned a checkpoint but could not verify it.'}
                </p>
              </div>
            </div>
          )
        )}
      </Panel>
      <Panel
        title="Recent activity"
        subtitle="The most recent entries returned by the service."
      >
        <div>
          {remote.loading ? (
            <Loading />
          ) : remote.error ? null : entries.length === 0 ? (
            <Empty title="No audit entries returned" />
          ) : (
            <AuditEntriesTable
              entries={entries}
              detailsLabel="View details"
              testId="table-audit"
            />
          )}
        </div>
      </Panel>
    </>
  );
}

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
  keys: Array<{
    id: number;
    fingerprint: string;
    status: string;
    addedAt: string;
    revokedAt?: string | null;
    revokedReason?: string | null;
  }>;
};
type PartnerTypeOption = {id: string; label: string};
const STATUS_WORDS: Record<Partner['status'], string> = {
  pending: 'Pending approval',
  approved: 'Approved',
  suspended: 'Suspended',
};
// The reason kept with an approval, a suspension or a key revocation.
function ReasonField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field
      label="Reason"
      hint="Kept with your name and the date. Up to 200 characters. Do not enter a Social Security number."
    >
      <textarea
        id="partner-reason"
        value={value}
        onChange={e => onChange(e.target.value)}
        maxLength={200}
        required
        data-testid="input-partner-reason"
      />
    </Field>
  );
}

export function PartnersPage() {
  const remote = useRemote(signal => api.partners(signal), []);
  const [name, setName] = useState('');
  const [agreement, setAgreement] = useState(false);
  const [pem, setPem] = useState('');
  const [partnerType, setPartnerType] = useState('');
  const [newKey, setNewKey] = useState<Record<number, string>>({});
  const [typeChoice, setTypeChoice] = useState<Record<number, string>>({});
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState<{
    partner: Partner;
    keyId: number;
    fingerprint: string;
  } | null>(null);
  const [decision, setDecision] = useState<{
    partner: Partner;
    action: 'approve' | 'suspend';
  } | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const data = remote.data as Record<string, unknown> | null;
  const partners = Array.isArray(data?.partners)
    ? (data.partners as Partner[])
    : [];
  const partnerTypes = Array.isArray(data?.partnerTypes)
    ? (data.partnerTypes as PartnerTypeOption[])
    : [];
  const typeLabel = (id: string | null) =>
    partnerTypes.find(t => t.id === id)?.label ?? 'No type set';
  const partnersNeedingType = partners.filter(p => p.partnerTypeNeeded).length;
  async function addPartner(e: React.FormEvent) {
    e.preventDefault();
    setMessage('');
    setError('');
    setBusy(true);
    try {
      await api.addPartner({
        name: name.trim(),
        dataSharingAgreement: agreement,
        partnerType,
        publicKeyPem: pem.trim(),
      });
      setName('');
      setAgreement(false);
      setPem('');
      setPartnerType('');
      setMessage(
        'Partner and initial public key added. The partner is pending until you approve it.',
      );
      remote.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Partner could not be added.');
    } finally {
      setBusy(false);
    }
  }
  async function addKey(partner: Partner) {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await api.addKey(partner.id, newKey[partner.id]?.trim() || '');
      setNewKey(old => ({...old, [partner.id]: ''}));
      setMessage(`Public key added for ${partner.name}.`);
      remote.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Key could not be added.');
    } finally {
      setBusy(false);
    }
  }
  async function revokeKey() {
    if (!confirm) return;
    const selected = confirm;
    try {
      await api.revokeKey(selected.partner.id, selected.keyId, reason.trim());
      setMessage(
        `Key ${selected.fingerprint.slice(0, 12)}… revoked. It cannot be restored.`,
      );
      setConfirm(null);
      setReason('');
      remote.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Key could not be revoked.');
      setConfirm(null);
    }
  }
  async function changeStatus() {
    if (!decision) return;
    const selected = decision;
    try {
      await api.partnerStatus(
        selected.partner.id,
        selected.action,
        reason.trim(),
      );
      setMessage(
        selected.action === 'approve'
          ? `${selected.partner.name} is approved and can send reports.`
          : `${selected.partner.name} is suspended and cannot send reports.`,
      );
      setDecision(null);
      setReason('');
      remote.reload();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'The partner status was not changed.',
      );
      setDecision(null);
    }
  }
  async function saveType(partner: Partner) {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await api.partnerType(partner.id, typeChoice[partner.id] || '');
      setMessage(`Partner type saved for ${partner.name}.`);
      remote.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Type could not be saved.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageIntro eyebrow="Administration" title="Partners and signing keys">
        Approve or suspend partners, set the partner type that limits which
        reports a partner may send, and manage Ed25519 public keys. Private keys
        must never be collected.
      </PageIntro>
      {message && <Notice tone="success">{message}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {partnersNeedingType > 0 && (
        <Notice tone="warning">
          {partnersNeedingType === 1
            ? '1 partner has no partner type.'
            : `${partnersNeedingType} partners have no partner type.`}{' '}
          They can still send reports, with no limit by type, until you set one
          under Change the partner type.
        </Notice>
      )}
      <Panel
        title="Registered partners"
        subtitle="A revoked key is refused on the next request and cannot be added back."
        action={
          <button
            type="button"
            className="usa-button usa-button--outline"
            onClick={remote.reload}
            data-testid="button-refresh-partners"
          >
            Refresh
          </button>
        }
      >
        {remote.loading ? (
          <Loading />
        ) : remote.error ? (
          <ErrorState message={remote.error} retry={remote.reload} />
        ) : partners.length === 0 ? (
          <Empty title="No partners returned" />
        ) : (
          <div className="stack">
            {partners.map(partner => (
              <Card key={partner.id} data-testid={`card-partner-${partner.id}`}>
                <div className="report-top">
                  <div>
                    <h3>{partner.name}</h3>
                    <p className="report-meta">
                      Partner {partner.id} · {typeLabel(partner.partnerType)} ·
                      Data sharing agreement:{' '}
                      <strong>
                        {partner.dataSharingAgreement ? 'Active' : 'Not active'}
                      </strong>
                    </p>
                    {partner.statusChangedAt && (
                      <p className="report-meta">
                        {STATUS_WORDS[partner.status]} by{' '}
                        {partner.statusChangedBy || 'staff'} on{' '}
                        {formatDate(partner.statusChangedAt)}.
                        {partner.statusReason
                          ? ` Reason: ${partner.statusReason}`
                          : ''}
                      </p>
                    )}
                  </div>
                  <span
                    className={tagClass(partner.status)}
                    data-testid={`tag-partner-status-${partner.id}`}
                  >
                    {STATUS_WORDS[partner.status]}
                  </span>
                  {partner.partnerTypeNeeded && (
                    <span
                      className={tagClass('warning')}
                      data-testid={`tag-partner-type-needed-${partner.id}`}
                    >
                      Needs a partner type
                    </span>
                  )}
                </div>
                <ul className="usa-button-group">
                  {partner.status !== 'approved' && (
                    <li className="usa-button-group__item">
                      <button
                        type="button"
                        className="usa-button"
                        onClick={() => {
                          setReason('');
                          setDecision({partner, action: 'approve'});
                        }}
                        data-testid={`button-approve-partner-${partner.id}`}
                      >
                        Approve partner
                      </button>
                    </li>
                  )}
                  {partner.status !== 'suspended' && (
                    <li className="usa-button-group__item">
                      <button
                        type="button"
                        className="usa-button usa-button--secondary"
                        onClick={() => {
                          setReason('');
                          setDecision({partner, action: 'suspend'});
                        }}
                        data-testid={`button-suspend-partner-${partner.id}`}
                      >
                        Suspend partner
                      </button>
                    </li>
                  )}
                </ul>
                {partner.keys?.length ? (
                  <div className="usa-table-container--scrollable" tabIndex={0}>
                    <table className="usa-table usa-table--borderless">
                      <thead>
                        <tr>
                          <th>Fingerprint</th>
                          <th>Status</th>
                          <th>Added</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {partner.keys.map(key => (
                          <tr
                            key={key.id}
                            data-testid={`row-partner-key-${key.id}`}
                          >
                            <td className="mono">{key.fingerprint}</td>
                            <td>
                              <span
                                className={tagClass(
                                  key.status === 'active'
                                    ? 'active'
                                    : 'inactive',
                                )}
                              >
                                {key.status}
                              </span>
                            </td>
                            <td>{formatDate(key.addedAt)}</td>
                            <td>
                              {key.status === 'active' ? (
                                <button
                                  type="button"
                                  className="usa-button usa-button--secondary"
                                  onClick={() =>
                                    setConfirm({
                                      partner,
                                      keyId: key.id,
                                      fingerprint: key.fingerprint,
                                    })
                                  }
                                  data-testid={`button-revoke-key-${key.id}`}
                                >
                                  Revoke key
                                </button>
                              ) : key.revokedAt ? (
                                `Revoked ${formatDate(key.revokedAt)}${key.revokedReason ? `. Reason: ${key.revokedReason}` : ''}`
                              ) : (
                                'Revoked'
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-base-dark font-sans-3xs">
                    No keys were returned for this partner.
                  </p>
                )}
                <details className="report-detail">
                  <summary>Change the partner type</summary>
                  <div style={{marginTop: 10}}>
                    <Field label="Partner type">
                      <select
                        id={`partner-type-${partner.id}`}
                        value={
                          typeChoice[partner.id] ?? partner.partnerType ?? ''
                        }
                        onChange={e =>
                          setTypeChoice(old => ({
                            ...old,
                            [partner.id]: e.target.value,
                          }))
                        }
                        data-testid={`select-partner-type-${partner.id}`}
                      >
                        <option value="">Choose a type</option>
                        {partnerTypes.map(t => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <button
                    className="usa-button usa-button--outline"
                    type="button"
                    disabled={busy || !(typeChoice[partner.id] || '')}
                    onClick={() => void saveType(partner)}
                    data-testid={`button-save-type-${partner.id}`}
                  >
                    Save partner type
                  </button>
                </details>
                <details className="report-detail">
                  <summary>Add a public key</summary>
                  <div style={{marginTop: 10}}>
                    <Field label="Ed25519 public key (PEM)">
                      <textarea
                        id={`partner-key-${partner.id}`}
                        value={newKey[partner.id] || ''}
                        onChange={e =>
                          setNewKey(old => ({
                            ...old,
                            [partner.id]: e.target.value,
                          }))
                        }
                        maxLength={1000}
                        data-testid={`input-partner-key-${partner.id}`}
                      />
                    </Field>
                  </div>
                  <button
                    className="usa-button usa-button--outline"
                    type="button"
                    disabled={busy}
                    onClick={() => void addKey(partner)}
                    data-testid={`button-add-key-${partner.id}`}
                  >
                    Add public key
                  </button>
                </details>
              </Card>
            ))}
          </div>
        )}
      </Panel>
      <Panel
        title="Add a partner"
        subtitle="Partner name, type and first key are saved together. The new partner is pending until you approve it. The partner supplies only a public key."
      >
        <form onSubmit={addPartner} className="form-grid">
          <Field label="Organization name">
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              maxLength={200}
              required
              data-testid="input-partner-name"
            />
          </Field>
          <Field
            label="Partner type"
            hint="The type limits which reports this partner may send."
          >
            <select
              id="partner-type-new"
              value={partnerType}
              onChange={e => setPartnerType(e.target.value)}
              required
              data-testid="select-partner-type"
            >
              <option value="">Choose a type</option>
              {partnerTypes.map(t => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <div>
            <Check
              checked={agreement}
              onChange={e => setAgreement(e.target.checked)}
              data-testid="checkbox-partner-agreement"
            >
              Active data sharing agreement is on file
            </Check>
          </div>
          <Field
            label="First Ed25519 public key (PEM)"
            hint="Do not enter or request a private key."
            wide
          >
            <textarea
              value={pem}
              onChange={e => setPem(e.target.value)}
              maxLength={1000}
              required
              data-testid="input-partner-public-key"
            />
          </Field>
          <div className="wide">
            <button
              className="usa-button"
              type="submit"
              disabled={busy}
              data-testid="button-add-partner"
            >
              {busy ? 'Saving…' : 'Add partner'}
            </button>
          </div>
        </form>
      </Panel>
      {confirm && (
        <ConfirmDialog
          title="Revoke this public key?"
          description={`This action is irreversible. ${confirm.fingerprint} will be refused for partner ${confirm.partner.name} from the next request onward.`}
          confirmLabel="Revoke key permanently"
          confirmDisabled={!reason.trim()}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void revokeKey()}
        >
          <ReasonField value={reason} onChange={setReason} />
        </ConfirmDialog>
      )}
      {decision && (
        <ConfirmDialog
          title={
            decision.action === 'approve'
              ? 'Approve this partner?'
              : 'Suspend this partner?'
          }
          description={
            decision.action === 'approve'
              ? `${decision.partner.name} will be able to send reports for people who gave consent.`
              : `${decision.partner.name} will be refused on its next request until you approve it again.`
          }
          confirmLabel={
            decision.action === 'approve'
              ? 'Approve partner'
              : 'Suspend partner'
          }
          danger={decision.action === 'suspend'}
          confirmDisabled={!reason.trim()}
          onCancel={() => setDecision(null)}
          onConfirm={() => void changeStatus()}
        >
          <ReasonField value={reason} onChange={setReason} />
        </ConfirmDialog>
      )}
    </>
  );
}

type UserRow = {
  username: string;
  displayName: string;
  role: string;
  programs: ProgramKey[];
  status: string;
  isOwner?: boolean;
};
export function AccountsPage({currentUsername}: {currentUsername: string}) {
  const remote = useRemote(signal => api.users(signal), []);
  const catalog = useRemote(signal => api.eligibilityPrograms(signal), []);
  const scopeRemote = useRemote(signal => api.instanceScope(signal), []);
  const [scopeJurisdiction, setScopeJurisdiction] = useState('');
  const [scopeAgencyName, setScopeAgencyName] = useState('');
  const [scopeSaving, setScopeSaving] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  useEffect(() => {
    if (scopeRemote.data?.instanceScope) {
      setScopeJurisdiction(
        scopeRemote.data.instanceScope.jurisdictionCode || '',
      );
      setScopeAgencyName(scopeRemote.data.instanceScope.agencyName || '');
    }
  }, [
    scopeRemote.data?.instanceScope?.jurisdictionCode,
    scopeRemote.data?.instanceScope?.agencyName,
  ]);
  async function saveScope(e: React.FormEvent) {
    e.preventDefault();
    setScopeSaving(true);
    setError('');
    setMessage('');
    try {
      const res = await api.saveInstanceScope({
        jurisdictionCode: scopeJurisdiction || null,
        agencyName: scopeAgencyName.trim() || null,
      });
      setMessage(
        res.instanceScope.locked
          ? `White-label agency scope locked to ${res.instanceScope.jurisdictionName} (${res.instanceScope.jurisdictionCode}).`
          : 'Agency jurisdiction lock cleared (multi-jurisdiction mode).',
      );
      scopeRemote.reload();
      catalog.reload();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not update agency jurisdiction scope.',
      );
    } finally {
      setScopeSaving(false);
    }
  }
  const [role, setRole] = useState<StaffRole>('caseworker');
  const [programs, setPrograms] = useState<ProgramKey[]>([]);
  const [programFilter, setProgramFilter] = useState('');
  const [tempPassword, setTempPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const usersData = remote.data as Record<string, unknown> | null;
  const users = Array.isArray(usersData?.users)
    ? (usersData.users as UserRow[])
    : [];
  const allCatalogPrograms = catalog.data?.programs || [];
  const additionalCatalogPrograms = useMemo(
    () =>
      allCatalogPrograms.filter(p => p.key !== 'snap' && p.key !== 'medicaid'),
    [allCatalogPrograms],
  );
  const filteredNewPrograms = useMemo(() => {
    const q = programFilter.trim().toLowerCase();
    if (!q) return additionalCatalogPrograms;
    return additionalCatalogPrograms.filter(
      p =>
        p.code.toLowerCase().includes(q) ||
        p.label.toLowerCase().includes(q) ||
        p.fullName.toLowerCase().includes(q),
    );
  }, [additionalCatalogPrograms, programFilter]);
  function toggleProgram(p: ProgramKey) {
    setPrograms(old =>
      old.includes(p) ? old.filter(x => x !== p) : [...old, p],
    );
  }
  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');
    setTempPassword('');
    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) {
      setError(
        'Username must be 3 to 32 lower-case letters, numbers, dots, dashes or underscores.',
      );
      return;
    }
    if (!displayName.trim() || !programs.length) {
      setError('Enter a name and choose at least one program.');
      return;
    }
    try {
      const result = (await api.addUser({
        username,
        displayName: displayName.trim(),
        role,
        programs,
      })) as Record<string, unknown>;
      setTempPassword(safeText(result.temporaryPassword, ''));
      setMessage(
        safeText(
          result.note,
          'Account created. Give the temporary password privately; it is shown once.',
        ),
      );
      setUsername('');
      setDisplayName('');
      setPrograms([]);
      remote.reload();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Account could not be created.',
      );
    }
  }
  async function updateStatus(user: UserRow, active: boolean) {
    setBusy(user.username);
    setError('');
    setMessage('');
    setTempPassword('');
    try {
      const result = (await api.userStatus(user.username, active)) as Record<
        string,
        unknown
      >;
      if (typeof result.temporaryPassword === 'string')
        setTempPassword(result.temporaryPassword);
      setMessage(
        active
          ? safeText(
              result.note,
              'Account turned on. Temporary password shown once.',
            )
          : `${user.username} turned off; their sessions have ended.`,
      );
      remote.reload();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Account status could not be changed.',
      );
    } finally {
      setBusy('');
    }
  }
  async function savePrograms(user: UserRow, newPrograms: ProgramKey[]) {
    setBusy(user.username);
    setError('');
    setMessage('');
    try {
      await api.userPrograms(user.username, newPrograms);
      setMessage(`Program access updated for ${user.username}.`);
      remote.reload();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Program access could not be updated.',
      );
    } finally {
      setBusy('');
    }
  }
  return (
    <>
      <PageIntro eyebrow="Administration" title="Staff accounts">
        Manage staff access, agency roles, and program scope across all{' '}
        {allCatalogPrograms.length || 41} catalog programs. Temporary passwords
        are displayed once and are not stored in this browser.
      </PageIntro>
      {message && <Notice tone="success">{message}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {tempPassword && (
        <Panel title="Temporary password — shown once">
          <p>
            Give this password to the staff member privately. They must change
            it at first sign-in.
          </p>
          <div className="secret" data-testid="text-temporary-password">
            {tempPassword}
          </div>
        </Panel>
      )}
      <Panel
        title="Accounts"
        subtitle="Turning an account on issues a new temporary password."
      >
        <button
          type="button"
          className="usa-button usa-button--outline"
          onClick={remote.reload}
          data-testid="button-refresh-users"
        >
          Refresh accounts
        </button>
        {remote.loading ? (
          <Loading />
        ) : remote.error ? (
          <ErrorState message={remote.error} retry={remote.reload} />
        ) : users.length === 0 ? (
          <Empty title="No staff accounts returned" />
        ) : (
          <div
            className="usa-table-container--scrollable"
            tabIndex={0}
            style={{marginTop: 14}}
          >
            <table
              className="usa-table usa-table--borderless usa-table--stacked"
              data-testid="table-staff-accounts"
            >
              <thead>
                <tr>
                  <th>Staff member</th>
                  <th>Role</th>
                  <th>Program access</th>
                  <th>Status and action</th>
                </tr>
              </thead>
              <tbody>
                {users.map(person => (
                  <tr
                    key={person.username}
                    data-testid={`row-user-${person.username}`}
                  >
                    <td data-label="Staff member">
                      {person.displayName}
                      <br />
                      <span className="mono parts text-base-dark">
                        {breakAfter(person.username, '.')}
                      </span>
                    </td>
                    <td data-label="Role">
                      {person.isOwner
                        ? 'Protected owner'
                        : formatStaffRole(person.role)}
                    </td>
                    <td data-label="Program access">
                      <div className="stack" style={{gap: 7}}>
                        {(['snap', 'medicaid'] as Program[]).map(p => (
                          <Check
                            key={p}
                            checked={person.programs.includes(p)}
                            disabled={
                              person.isOwner || busy === person.username
                            }
                            onChange={e =>
                              void savePrograms(
                                person,
                                e.target.checked
                                  ? [...person.programs, p]
                                  : person.programs.filter(x => x !== p),
                              )
                            }
                            data-testid={`checkbox-program-${person.username}-${p}`}
                          >
                            {p.toUpperCase()}
                          </Check>
                        ))}
                        {additionalCatalogPrograms.length > 0 && (
                          <details>
                            <summary className="text-base-dark font-sans-3xs">
                              More programs (
                              {
                                person.programs.filter(
                                  k => k !== 'snap' && k !== 'medicaid',
                                ).length
                              }{' '}
                              assigned)
                            </summary>
                            <div
                              className="stack"
                              style={{
                                gap: 6,
                                marginTop: 8,
                                maxHeight: 200,
                                overflowY: 'auto',
                              }}
                            >
                              {additionalCatalogPrograms.map(prog => (
                                <Check
                                  key={prog.key}
                                  checked={person.programs.includes(prog.key)}
                                  disabled={
                                    person.isOwner || busy === person.username
                                  }
                                  onChange={e =>
                                    void savePrograms(
                                      person,
                                      e.target.checked
                                        ? [...person.programs, prog.key]
                                        : person.programs.filter(
                                            x => x !== prog.key,
                                          ),
                                    )
                                  }
                                  data-testid={`checkbox-program-${person.username}-${prog.key}`}
                                >
                                  {prog.code} — {prog.label}
                                </Check>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                    </td>
                    <td data-label="Status and action">
                      <span
                        className={tagClass(
                          person.status === 'active' ? 'active' : 'inactive',
                        )}
                      >
                        {person.status}
                      </span>
                      <br />
                      {person.isOwner || person.username === currentUsername ? (
                        <span className="text-base-dark font-sans-3xs">
                          Protected account
                        </span>
                      ) : person.status === 'active' ? (
                        <button
                          className="usa-button usa-button--secondary"
                          type="button"
                          disabled={busy === person.username}
                          onClick={() => void updateStatus(person, false)}
                          data-testid={`button-disable-${person.username}`}
                        >
                          Turn off
                        </button>
                      ) : (
                        <button
                          className="usa-button usa-button--outline"
                          type="button"
                          disabled={busy === person.username}
                          onClick={() => void updateStatus(person, true)}
                          data-testid={`button-enable-${person.username}`}
                        >
                          Turn on and reset
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel
        title="Add a staff account"
        subtitle="Temporary password lasts 24 hours and must be changed at first sign-in."
      >
        <form
          onSubmit={create}
          className="form-grid"
          data-testid="form-new-account"
        >
          <Field
            label="Username"
            hint="3 to 32 lower-case letters, numbers, dots, dashes or underscores."
          >
            <input
              value={username}
              onChange={e => setUsername(e.target.value.toLowerCase())}
              autoComplete="off"
              pattern="[a-z0-9][a-z0-9._-]{2,31}"
              maxLength={32}
              required
              data-testid="input-new-username"
            />
          </Field>
          <Field label="Full name">
            <input
              value={displayName}
              onChange={e => setDisplayName(e.target.value)}
              maxLength={100}
              required
              data-testid="input-new-display-name"
            />
          </Field>
          <Field label="Role">
            <select
              value={role}
              onChange={e => setRole(e.target.value as StaffRole)}
              data-testid="select-new-role"
            >
              {(Object.keys(STAFF_ROLE_LABELS) as StaffRole[]).map(r => (
                <option key={r} value={r}>
                  {STAFF_ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </Field>
          <fieldset className="usa-fieldset app-field">
            <legend className="usa-legend">Core reporting programs</legend>
            <Check
              checked={programs.includes('snap')}
              onChange={() => toggleProgram('snap')}
              data-testid="checkbox-new-snap"
            >
              SNAP
            </Check>
            <Check
              checked={programs.includes('medicaid')}
              onChange={() => toggleProgram('medicaid')}
              data-testid="checkbox-new-medicaid"
            >
              Medicaid
            </Check>
          </fieldset>
          {additionalCatalogPrograms.length > 0 && (
            <details className="wide report-detail">
              <summary>
                Assign additional catalog programs (
                {programs.filter(k => k !== 'snap' && k !== 'medicaid').length}{' '}
                selected)
              </summary>
              <div style={{marginTop: 10}}>
                <Field label="Filter programs">
                  <input
                    id="new-account-program-filter"
                    value={programFilter}
                    onChange={e => setProgramFilter(e.target.value)}
                    placeholder="Code or program name"
                    data-testid="input-new-program-filter"
                  />
                </Field>
              </div>
              <div
                className="form-grid"
                style={{marginTop: 10, maxHeight: 240, overflowY: 'auto'}}
              >
                {filteredNewPrograms.map(prog => (
                  <Check
                    key={prog.key}
                    checked={programs.includes(prog.key)}
                    onChange={() => toggleProgram(prog.key)}
                    data-testid={`checkbox-new-${prog.key}`}
                  >
                    {prog.code} — {prog.label}
                  </Check>
                ))}
              </div>
            </details>
          )}
          <div className="wide">
            <button
              className="usa-button"
              type="submit"
              data-testid="button-create-account"
            >
              Create account
            </button>
          </div>
        </form>
      </Panel>
      <Panel
        title="White-label agency jurisdiction scope"
        subtitle="Lock this agency instance to a single jurisdiction so applicants and staff never see programs or fields from other jurisdictions."
        testId="panel-instance-scope"
      >
        {scopeRemote.loading ? (
          <Loading label="Loading agency scope" />
        ) : scopeRemote.error ? (
          <ErrorState message={scopeRemote.error} retry={scopeRemote.reload} />
        ) : (
          <form
            onSubmit={saveScope}
            className="form-grid"
            data-testid="form-instance-scope"
          >
            <Field
              label="Locked jurisdiction"
              hint={
                scopeRemote.data?.instanceScope.lockedByEnv
                  ? 'Locked by deployment environment variable (AGENCY_JURISDICTION).'
                  : 'Leave unlocked for multi-jurisdiction evaluation, or pick one jurisdiction for white-label isolation.'
              }
            >
              <select
                value={scopeJurisdiction}
                disabled={Boolean(scopeRemote.data?.instanceScope.lockedByEnv)}
                onChange={e => setScopeJurisdiction(e.target.value)}
                data-testid="select-instance-jurisdiction"
              >
                <option value="">Unlocked (all jurisdictions)</option>
                {(scopeRemote.data?.allJurisdictions || []).map(j => (
                  <option key={j.code} value={j.code}>
                    {j.name} ({j.code})
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Agency display name"
              hint="Shown in the portal header for white-label deployments."
            >
              <input
                value={scopeAgencyName}
                disabled={Boolean(scopeRemote.data?.instanceScope.lockedByEnv)}
                onChange={e => setScopeAgencyName(e.target.value)}
                maxLength={120}
                placeholder="e.g. Example State Department of Human Services"
                data-testid="input-instance-agency-name"
              />
            </Field>
            <div className="wide">
              <button
                className="usa-button"
                type="submit"
                disabled={
                  scopeSaving ||
                  Boolean(scopeRemote.data?.instanceScope.lockedByEnv)
                }
                data-testid="button-save-instance-scope"
              >
                {scopeSaving
                  ? 'Saving scope…'
                  : 'Save agency jurisdiction scope'}
              </button>
            </div>
          </form>
        )}
      </Panel>
    </>
  );
}
