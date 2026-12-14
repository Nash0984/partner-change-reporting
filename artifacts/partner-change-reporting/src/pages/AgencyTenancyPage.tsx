import {useEffect, useState} from 'react';
import {api, type AgencyTenant} from '../api';
import type {DesignThemeId} from '@workspace/design-tokens';
import {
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
} from '../components';
import {formatDate, useRemote} from '../useRemote';
import {HealthNav} from './PlatformHealthPages';

type ScopeOptions = Awaited<ReturnType<typeof api.platformAgencyOptions>>;

const emptyCreateForm = {
  agencyKey: '',
  displayName: '',
  jurisdictionCode: '',
  enabledPrograms: [] as string[],
  themeId: '' as DesignThemeId | '',
  adminUsername: '',
  adminDisplayName: '',
};

function ProgramChoices({
  options,
  jurisdiction,
  selected,
  onChange,
  disabled = false,
}: {
  options: ScopeOptions | null;
  jurisdiction: string;
  selected: string[];
  onChange: (programs: string[]) => void;
  disabled?: boolean;
}) {
  const allowed = options?.programsByJurisdiction[jurisdiction] || [];
  const byCode = new Map(
    (options?.programs || []).map(program => [program.code, program]),
  );
  function toggle(code: string) {
    onChange(
      selected.includes(code)
        ? selected.filter(item => item !== code)
        : [...selected, code].sort(),
    );
  }
  return (
    <fieldset className="usa-fieldset program-choices">
      <legend className="usa-legend">Enabled programs</legend>
      {!jurisdiction ? (
        <p className="text-base-dark font-sans-3xs">
          Choose a jurisdiction to see programs supported by the active rules
          release.
        </p>
      ) : allowed.length === 0 ? (
        <p className="text-base-dark font-sans-3xs">
          No programs are available for this jurisdiction in the active rules
          release.
        </p>
      ) : (
        <div className="program-choice-grid">
          {allowed.map(code => {
            const program = byCode.get(code);
            return (
              <Check
                key={code}
                checked={selected.includes(code)}
                disabled={disabled}
                onChange={() => toggle(code)}
              >
                {program?.fullName || code}{' '}
                <span className="mono">({code})</span>
              </Check>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

function AgencyCard({
  agency,
  options,
  onChanged,
}: {
  agency: AgencyTenant;
  options: ScopeOptions | null;
  onChanged: () => void;
}) {
  const [displayName, setDisplayName] = useState(agency.displayName);
  const [jurisdictionCode, setJurisdictionCode] = useState(
    agency.jurisdictionCode,
  );
  const [enabledPrograms, setEnabledPrograms] = useState(
    agency.enabledPrograms,
  );
  const [themeId, setThemeId] = useState<DesignThemeId | ''>(agency.themeId);
  const [domainName, setDomainName] = useState('');
  const [showDomainForm, setShowDomainForm] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmPause, setConfirmPause] = useState(false);
  const [confirmActivate, setConfirmActivate] = useState(false);

  useEffect(() => {
    setDisplayName(agency.displayName);
    setJurisdictionCode(agency.jurisdictionCode);
    setEnabledPrograms(agency.enabledPrograms);
    setThemeId(agency.themeId);
  }, [
    agency.displayName,
    agency.jurisdictionCode,
    agency.enabledPrograms,
    agency.themeId,
  ]);

  const hasChanges =
    displayName.trim() !== agency.displayName ||
    jurisdictionCode !== agency.jurisdictionCode ||
    themeId !== agency.themeId ||
    enabledPrograms.length !== agency.enabledPrograms.length ||
    agency.enabledPrograms.some(program => !enabledPrograms.includes(program));

  async function saveConfiguration(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy('save');
    try {
      await api.updatePlatformAgency(agency.agencyKey, {
        displayName: displayName.trim(),
        jurisdictionCode,
        enabledPrograms,
        themeId: themeId as DesignThemeId,
      });
      setMessage('Agency settings saved.');
      onChanged();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Agency settings could not be saved.',
      );
    } finally {
      setBusy('');
    }
  }

  async function updateStatus(active: boolean) {
    setError('');
    setMessage('');
    setBusy('status');
    try {
      await api.setPlatformAgencyActive(agency.agencyKey, active);
      setMessage(active ? 'Agency access restored.' : 'Agency access paused.');
      setConfirmPause(false);
      setConfirmActivate(false);
      onChanged();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Agency status could not be changed.',
      );
    } finally {
      setBusy('');
    }
  }

  async function addDomain(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy('domain');
    try {
      await api.addPlatformAgencyDomain(
        agency.agencyKey,
        domainName.trim().toLowerCase(),
      );
      setDomainName('');
      setShowDomainForm(false);
      setMessage(
        'Domain added. Publish the displayed DNS TXT challenge before verifying it.',
      );
      onChanged();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Domain could not be added.',
      );
    } finally {
      setBusy('');
    }
  }

  async function verifyDomain(hostname: string) {
    setError('');
    setMessage('');
    setBusy(`verify:${hostname}`);
    try {
      await api.verifyPlatformAgencyDomain(agency.agencyKey, hostname);
      setMessage(`${hostname} verified.`);
      onChanged();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Domain could not be verified.',
      );
    } finally {
      setBusy('');
    }
  }

  return (
    <article className="agency-card">
      <div className="agency-card-heading">
        <div>
          <p className="eyebrow">Agency</p>
          <h2>{agency.displayName}</h2>
          <p className="agency-key mono">{agency.agencyKey}</p>
        </div>
        <span
          className={tagClass(
            agency.status === 'active' ? 'active' : 'inactive',
          )}
        >
          {agency.status === 'active' ? 'Active' : 'Paused'}
        </span>
      </div>
      <p className="agency-summary">
        <strong>{agency.jurisdictionCode}</strong> ·{' '}
        {agency.enabledPrograms.length} enabled programs ·{' '}
        {options?.themes.find(theme => theme.id === agency.themeId)?.name ||
          agency.themeId}
      </p>
      <p className="text-base-dark font-sans-3xs">
        Created {formatDate(agency.createdAt)} · Updated{' '}
        {formatDate(agency.updatedAt)}
      </p>

      {message && <Notice tone="success">{message}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      <details className="agency-section">
        <summary>Agency settings</summary>
        <form
          className="form-grid agency-form"
          onSubmit={event => void saveConfiguration(event)}
        >
          <Field label="Agency display name">
            <input
              value={displayName}
              onChange={event => setDisplayName(event.target.value)}
              maxLength={100}
              required
            />
          </Field>
          <Field label="Jurisdiction">
            <select
              required
              value={jurisdictionCode}
              onChange={event => {
                const next = event.target.value;
                setJurisdictionCode(next);
                const allowed = new Set(
                  options?.programsByJurisdiction[next] || [],
                );
                setEnabledPrograms(current =>
                  current.filter(program => allowed.has(program)),
                );
              }}
            >
              <option value="">Choose a jurisdiction</option>
              {options?.jurisdictions.map(item => (
                <option key={item.code} value={item.code}>
                  {item.name} ({item.code})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Preset theme">
            <select
              required
              value={themeId}
              onChange={event =>
                setThemeId(event.target.value as DesignThemeId | '')
              }
            >
              <option value="">Choose a preset</option>
              {options?.themes.map(theme => (
                <option key={theme.id} value={theme.id}>
                  {theme.name}
                </option>
              ))}
            </select>
          </Field>
          <ProgramChoices
            options={options}
            jurisdiction={jurisdictionCode}
            selected={enabledPrograms}
            onChange={setEnabledPrograms}
          />
          <div className="wide agency-form-actions">
            <button
              className="usa-button"
              disabled={
                !hasChanges ||
                busy === 'save' ||
                !themeId ||
                enabledPrograms.length === 0
              }
            >
              {busy === 'save' ? 'Saving…' : 'Save agency settings'}
            </button>
            {agency.status === 'active' ? (
              <button
                className="usa-button usa-button--secondary"
                type="button"
                disabled={busy === 'status'}
                onClick={() => setConfirmPause(true)}
              >
                Pause agency access
              </button>
            ) : (
              <button
                className="usa-button usa-button--outline"
                type="button"
                disabled={busy === 'status'}
                onClick={() => setConfirmActivate(true)}
              >
                Restore agency access
              </button>
            )}
          </div>
        </form>
      </details>

      <section
        className="agency-section"
        aria-labelledby={`domains-${agency.agencyKey}`}
      >
        <div className="agency-section-head">
          <h3 id={`domains-${agency.agencyKey}`}>Verified domains</h3>
          <button
            className="usa-button usa-button--outline"
            type="button"
            onClick={() => setShowDomainForm(value => !value)}
          >
            {showDomainForm ? 'Cancel' : 'Add domain'}
          </button>
        </div>
        {showDomainForm && (
          <form
            className="agency-domain-form"
            onSubmit={event => void addDomain(event)}
          >
            <Field
              label="Public domain name"
              hint="Enter a hostname only, without https://, a path, or a port."
            >
              <input
                type="text"
                autoComplete="off"
                value={domainName}
                onChange={event => setDomainName(event.target.value)}
                maxLength={253}
                required
              />
            </Field>
            <button
              className="usa-button"
              disabled={busy === 'domain' || !domainName.trim()}
            >
              {busy === 'domain' ? 'Adding…' : 'Add domain'}
            </button>
          </form>
        )}
        {agency.domains.length === 0 ? (
          <Empty title="No domains registered">
            Residents and partners cannot reach this agency until a domain is
            verified.
          </Empty>
        ) : (
          <div className="agency-domain-list">
            {agency.domains.map(domain => (
              <div className="agency-domain" key={domain.hostname}>
                <div className="agency-domain-heading">
                  <strong className="mono">{domain.hostname}</strong>
                  <span
                    className={tagClass(
                      domain.verifiedAt ? 'active' : 'pending',
                    )}
                  >
                    {domain.verifiedAt ? 'Verified' : 'Verification needed'}
                  </span>
                </div>
                {domain.verifiedAt ? (
                  <p className="text-base-dark font-sans-3xs">
                    Verified {formatDate(domain.verifiedAt)}. Requests for this
                    hostname route to this agency.
                  </p>
                ) : (
                  <div className="dns-challenge">
                    <p>
                      Add this exact DNS TXT record, then verify it. DNS changes
                      can take time to appear.
                    </p>
                    <dl>
                      <div>
                        <dt>Record name</dt>
                        <dd>
                          <code>{domain.txtName}</code>
                        </dd>
                      </div>
                      <div>
                        <dt>Record value</dt>
                        <dd>
                          <code>
                            {domain.verificationToken ||
                              'Challenge unavailable; refresh the agency list.'}
                          </code>
                        </dd>
                      </div>
                    </dl>
                    <button
                      className="usa-button usa-button--outline"
                      type="button"
                      disabled={busy === `verify:${domain.hostname}`}
                      onClick={() => void verifyDomain(domain.hostname)}
                    >
                      {busy === `verify:${domain.hostname}`
                        ? 'Checking DNS…'
                        : 'Verify DNS record'}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
      {confirmPause && (
        <ConfirmDialog
          title={`Pause ${agency.displayName}?`}
          description="People and partners will no longer be able to use this agency’s verified domains. The agency’s existing records remain assigned and unchanged."
          confirmLabel="Pause agency"
          onCancel={() => setConfirmPause(false)}
          onConfirm={() => void updateStatus(false)}
        />
      )}
      {confirmActivate && (
        <ConfirmDialog
          title={`Restore ${agency.displayName}?`}
          description="Requests can reach this agency again through its verified domains. Its existing jurisdiction, programs, and branding will remain unchanged."
          confirmLabel="Restore agency"
          danger={false}
          onCancel={() => setConfirmActivate(false)}
          onConfirm={() => void updateStatus(true)}
        />
      )}
    </article>
  );
}

export function AgencyTenancyPage() {
  const options = useRemote(signal => api.platformAgencyOptions(signal), []);
  const agencies = useRemote(signal => api.platformAgencies(signal), []);
  const [form, setForm] = useState(emptyCreateForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [initialPassword, setInitialPassword] = useState('');

  async function createAgency(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    setInitialPassword('');
    setBusy(true);
    try {
      const result = await api.createPlatformAgency({
        agencyKey: form.agencyKey.trim().toLowerCase(),
        displayName: form.displayName.trim(),
        jurisdictionCode: form.jurisdictionCode,
        enabledPrograms: form.enabledPrograms,
        themeId: form.themeId as DesignThemeId,
        initialAdmin: {
          username: form.adminUsername.trim().toLowerCase(),
          displayName: form.adminDisplayName.trim(),
        },
      });
      setInitialPassword(result.initialAdmin.temporaryPassword);
      setMessage(
        `${result.agency.displayName} is ready. The temporary administrator password is shown once below.`,
      );
      setForm(emptyCreateForm);
      agencies.reload();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Agency could not be created.',
      );
    } finally {
      setBusy(false);
    }
  }

  const scopeOptions = options.data || null;
  const allowedProgramCodes =
    scopeOptions?.programsByJurisdiction[form.jurisdictionCode] || [];

  return (
    <>
      <PageIntro eyebrow="Central operations" title="Agency management">
        Provision isolated agencies in this shared portal. Each agency gets its
        own verified domain, jurisdiction, programs, staff accounts, case
        identifiers, and preset branding.
      </PageIntro>
      <HealthNav active="agencies" canAdmin />
      {message && <Notice tone="success">{message}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {initialPassword && (
        <Panel title="Initial agency administrator password — shown once">
          <p>
            Share this password privately with the named administrator. It is
            not stored in this browser and must be changed at first sign-in.
          </p>
          <div className="secret" tabIndex={0}>
            {initialPassword}
          </div>
          <button
            className="usa-button usa-button--outline"
            type="button"
            style={{marginTop: 12}}
            onClick={() => setInitialPassword('')}
          >
            Hide password
          </button>
        </Panel>
      )}
      <Panel
        title="Create an agency"
        subtitle={
          scopeOptions
            ? `Scope choices come from active shared rules release ${scopeOptions.releaseTag}.`
            : 'Agency scopes are available after a shared rules release has loaded.'
        }
      >
        {options.loading ? (
          <Loading label="Loading rule-backed agency scope options" />
        ) : options.error ? (
          <ErrorState message={options.error} retry={options.reload} />
        ) : (
          <form
            className="form-grid"
            onSubmit={event => void createAgency(event)}
          >
            <Field
              label="Agency identifier"
              hint="Use 3–64 lowercase letters, numbers, and single hyphens. This identifier does not change later."
            >
              <input
                value={form.agencyKey}
                onChange={event =>
                  setForm({
                    ...form,
                    agencyKey: event.target.value.toLowerCase(),
                  })
                }
                pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                minLength={3}
                maxLength={64}
                autoComplete="off"
                required
              />
            </Field>
            <Field label="Agency display name">
              <input
                value={form.displayName}
                onChange={event =>
                  setForm({...form, displayName: event.target.value})
                }
                maxLength={100}
                required
              />
            </Field>
            <Field label="Jurisdiction">
              <select
                value={form.jurisdictionCode}
                onChange={event =>
                  setForm({
                    ...form,
                    jurisdictionCode: event.target.value,
                    enabledPrograms: [],
                  })
                }
                required
              >
                <option value="">Choose a jurisdiction</option>
                {scopeOptions?.jurisdictions.map(item => (
                  <option key={item.code} value={item.code}>
                    {item.name} ({item.code})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Preset theme">
              <select
                value={form.themeId}
                onChange={event =>
                  setForm({
                    ...form,
                    themeId: event.target.value as DesignThemeId | '',
                  })
                }
                required
              >
                <option value="">Choose a preset</option>
                {scopeOptions?.themes.map(theme => (
                  <option key={theme.id} value={theme.id}>
                    {theme.name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="wide">
              <ProgramChoices
                options={scopeOptions}
                jurisdiction={form.jurisdictionCode}
                selected={form.enabledPrograms}
                onChange={enabledPrograms =>
                  setForm({...form, enabledPrograms})
                }
              />
            </div>
            {form.jurisdictionCode &&
              allowedProgramCodes.length > 0 &&
              form.enabledPrograms.length === 0 && (
                <div className="wide">
                  <Notice tone="warning">
                    Select at least one program. The agency cannot serve
                    requests outside the programs you enable.
                  </Notice>
                </div>
              )}
            <h3 className="wide agency-form-heading">
              First agency administrator
            </h3>
            <Field
              label="Administrator username"
              hint="3–32 lowercase letters, numbers, dots, dashes, or underscores."
            >
              <input
                value={form.adminUsername}
                onChange={event =>
                  setForm({
                    ...form,
                    adminUsername: event.target.value.toLowerCase(),
                  })
                }
                pattern="[a-z0-9][a-z0-9._-]{2,31}"
                minLength={3}
                maxLength={32}
                autoComplete="off"
                required
              />
            </Field>
            <Field label="Administrator display name">
              <input
                value={form.adminDisplayName}
                onChange={event =>
                  setForm({...form, adminDisplayName: event.target.value})
                }
                maxLength={100}
                required
              />
            </Field>
            <div className="wide">
              <button
                className="usa-button"
                disabled={
                  busy ||
                  !form.themeId ||
                  form.enabledPrograms.length === 0 ||
                  allowedProgramCodes.length === 0
                }
              >
                {busy ? 'Creating agency…' : 'Create agency'}
              </button>
            </div>
          </form>
        )}
      </Panel>
      <Panel
        title="Current agencies"
        subtitle="Existing records remain unassigned until they are explicitly created or assigned by a separate approved process."
        action={
          <button
            className="usa-button usa-button--outline"
            type="button"
            onClick={() => agencies.reload()}
          >
            Refresh agencies
          </button>
        }
      >
        {agencies.loading ? (
          <Loading label="Loading agencies" />
        ) : agencies.error ? (
          <ErrorState message={agencies.error} retry={agencies.reload} />
        ) : agencies.data?.agencies.length ? (
          <div className="agency-list">
            {agencies.data.agencies.map(agency => (
              <AgencyCard
                key={agency.agencyKey}
                agency={agency}
                options={scopeOptions}
                onChanged={agencies.reload}
              />
            ))}
          </div>
        ) : (
          <Empty title="No agencies provisioned">
            Create an agency above. Existing records have not been assigned to a
            tenant.
          </Empty>
        )}
      </Panel>
    </>
  );
}
