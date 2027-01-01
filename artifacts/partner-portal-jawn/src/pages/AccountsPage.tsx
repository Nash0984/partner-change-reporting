// Staff accounts of one agency: who can do what. Opening one shows the programs it covers and turns it on or off.
import {useEffect, useState, type FormEvent} from 'react';
import {Link, useLocation, useSearch} from 'wouter';
import {
  api,
  formatStaffRole,
  STAFF_ROLE_LABELS,
  type EligibilityProgram,
  type ProgramKey,
  type StaffRole,
} from '../api';
import {useCatalog} from '../catalog';
import {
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
  plainName,
  ProgramPicker,
  useAction,
  type Action,
} from '../components/AdminParts';
import {isPlatformRole} from '../navigation';
import {safeText, useRemote} from '../useRemote';

type Account = {
  username: string;
  displayName: string;
  email?: string | null;
  role: string;
  programs: ProgramKey[];
  status: string;
  isOwner?: boolean;
};

const ACCOUNTS = '/staff/accounts';
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const ROLE_WORK: Partial<Record<string, string>> = {
  caseworker:
    'Reviews partner reports and works on cases, for the programs on the account.',
  eligibility_supervisor:
    'Opens the same pages as a caseworker, for the programs on the account.',
  vita_preparer: 'Prepares free tax returns.',
  vita_quality_reviewer: 'Checks free tax returns that someone else prepared.',
  vita_site_coordinator:
    'Runs free tax help: returns, volunteer certifications and tax rules.',
  admin:
    'Works on cases, and manages partners, staff accounts and the audit log.',
};
// Platform accounts are added on their own page. The server refuses them here.
const AGENCY_ROLES = (Object.keys(STAFF_ROLE_LABELS) as StaffRole[]).filter(
  role => !isPlatformRole(role),
);
const statusWords = (status: string) =>
  status === 'active'
    ? 'Active'
    : status === 'locked'
      ? 'Locked'
      : 'Turned off';

function StatusTag({status}: {status: string}) {
  return (
    <span className={tagClass(status === 'active' ? 'active' : 'inactive')}>
      {statusWords(status)}
    </span>
  );
}

const choicesFrom = (programs: EligibilityProgram[]) =>
  programs.map(({key, code, label, fullName}) => ({
    value: key,
    name: ['snap', 'medicaid'].includes(key) ? label : plainName(fullName),
    find: `${code} ${label}`,
  }));

function Programs({
  chosen,
  onChange,
  programs,
  disabled,
  testId,
}: {
  chosen: ProgramKey[];
  onChange: (programs: ProgramKey[]) => void;
  programs: EligibilityProgram[];
  disabled?: boolean;
  testId: (key: string) => string;
}) {
  return (
    <ProgramPicker
      legend="Programs this person works on"
      choices={choicesFrom(programs)}
      first={['snap', 'medicaid']}
      chosen={chosen}
      onChange={onChange}
      disabled={disabled}
      testId={testId}
    />
  );
}

export function AccountsPage({currentUsername}: {currentUsername: string}) {
  const remote = useRemote(signal => api.users(signal), []);
  const catalog = useCatalog();
  const action = useAction();
  const place = new URLSearchParams(useSearch());
  const accounts = (remote.data?.users as Account[] | undefined) ?? [];
  const programs = catalog.data?.programs ?? [];
  const open = accounts.find(
    ({username}) => username === place.get('account'),
  );
  const names = (keys: ProgramKey[]) =>
    keys.map(
      key => programs.find(program => program.key === key)?.label ?? key,
    );

  if (!remote.data)
    return (
      <>
        <PageIntro title="Staff accounts" />
        {remote.error ? (
          <ErrorState message={remote.error} retry={remote.reload} />
        ) : (
          <Loading label="Loading staff accounts" />
        )}
      </>
    );
  if (place.get('add'))
    return (
      <AddAccount
        programs={programs}
        action={action}
        onAdded={remote.reload}
      />
    );
  if (open)
    return (
      <OneAccount
        key={open.username}
        account={open}
        mine={open.username === currentUsername}
        programs={programs}
        action={action}
        onChanged={remote.reload}
      />
    );
  return (
    <>
      <PageIntro
        title="Staff accounts"
        actions={
          <>
            <Link
              className="usa-button"
              href={`${ACCOUNTS}?add=account`}
              data-testid="link-add-account"
            >
              Add an account
            </Link>
            <button
              type="button"
              className="usa-button usa-button--outline"
              onClick={remote.reload}
              data-testid="button-refresh-users"
            >
              Refresh
            </button>
          </>
        }
      >
        Who can sign in, what they can do, and which programs they work on.
      </PageIntro>
      <Outcome action={action} />
      {remote.error && (
        <ErrorState message={remote.error} retry={remote.reload} />
      )}
      <ListTable
        label="Staff accounts"
        columns={['Name', 'What they do', 'Programs', 'Status']}
        testId="table-staff-accounts"
      >
        {accounts.map(account => (
          <tr
            key={account.username}
            data-testid={`row-user-${account.username}`}
          >
            <th scope="row">
              <Link
                href={`${ACCOUNTS}?account=${encodeURIComponent(account.username)}`}
                data-testid={`link-account-${account.username}`}
              >
                {account.displayName}
              </Link>
              <span className="staff-table__under">{account.username}</span>
            </th>
            <td>
              {formatStaffRole(account.role)}
              {account.isOwner && ', owner'}
              <span className="staff-table__under">
                {ROLE_WORK[account.role]}
              </span>
            </td>
            <td>{names(account.programs).join(', ') || 'None'}</td>
            <td>
              <StatusTag status={account.status} />
            </td>
          </tr>
        ))}
      </ListTable>
      <JurisdictionServed action={action} onSaved={catalog.reload} />
    </>
  );
}

function OneAccount({
  account,
  mine,
  programs,
  action,
  onChanged,
}: {
  account: Account;
  mine: boolean;
  programs: EligibilityProgram[];
  action: Action;
  onChanged: () => void;
}) {
  const [chosen, setChosen] = useState(account.programs);
  const [asking, setAsking] = useState(false);
  const active = account.status === 'active';
  const same =
    chosen.length === account.programs.length &&
    chosen.every(key => account.programs.includes(key));
  function savePrograms(event: FormEvent) {
    event.preventDefault();
    void action.run('programs', async () => {
      await api.userPrograms(account.username, chosen);
      onChanged();
      return `The programs for ${account.displayName} are saved.`;
    });
  }
  const turn = (on: boolean) =>
    action.run('status', async () => {
      const result = await api.userStatus(account.username, on);
      onChanged();
      return on
        ? safeText(result.note, `${account.displayName} can sign in again.`)
        : `${account.displayName} is signed out and cannot sign in.`;
    });
  return (
    <>
      <BackTo href={ACCOUNTS}>Back to staff accounts</BackTo>
      <PageIntro title={account.displayName}>
        <StatusTag status={account.status} />
      </PageIntro>
      <Outcome action={action} />
      <Facts
        facts={[
          {label: 'Username', value: account.username},
          {label: 'Email', value: account.email || 'None on file'},
          {
            label: 'Role',
            value: `${formatStaffRole(account.role)}. ${ROLE_WORK[account.role] ?? ''}`,
          },
        ]}
      />
      {account.isOwner ? (
        <p>This is the owner account. No one can change it here.</p>
      ) : mine ? (
        <p>This is your account, so you cannot turn it off.</p>
      ) : active ? (
        <button
          className="usa-button usa-button--secondary"
          type="button"
          disabled={action.busy === 'status'}
          onClick={() => setAsking(true)}
          data-testid={`button-disable-${account.username}`}
        >
          Turn off this account
        </button>
      ) : (
        <button
          className="usa-button"
          type="button"
          disabled={action.busy === 'status'}
          onClick={() => void turn(true)}
          data-testid={`button-enable-${account.username}`}
        >
          {account.status === 'locked'
            ? 'Unlock this account'
            : 'Turn on this account'}
        </button>
      )}
      <form className="stack staff-form margin-top-4" onSubmit={savePrograms}>
        <Programs
          chosen={chosen}
          onChange={setChosen}
          programs={programs}
          disabled={account.isOwner}
          testId={key => `checkbox-program-${account.username}-${key}`}
        />
        {!account.isOwner && (
          <div>
            <button
              type="submit"
              className="usa-button usa-button--outline"
              disabled={same || action.busy === 'programs'}
              data-testid={`button-save-programs-${account.username}`}
            >
              {action.busy === 'programs' ? 'Saving…' : 'Save programs'}
            </button>
          </div>
        )}
      </form>
      {asking && (
        <ConfirmDialog
          title={`Turn off the account of ${account.displayName}?`}
          description="They are signed out right away and cannot sign in. Their past work stays on record. You can turn the account on again."
          confirmLabel="Turn off"
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            void turn(false);
          }}
        />
      )}
    </>
  );
}

function AddAccount({
  programs,
  action,
  onAdded,
}: {
  programs: EligibilityProgram[];
  action: Action;
  onAdded: () => void;
}) {
  const [, setLocation] = useLocation();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole>('caseworker');
  const [chosen, setChosen] = useState<ProgramKey[]>([]);
  function add(event: FormEvent) {
    event.preventDefault();
    const name = displayName.trim();
    const address = email.trim().toLowerCase();
    if (!USERNAME.test(username)) {
      action.refuse(
        'Enter a username of 3 to 32 lowercase letters, numbers, dots, dashes or underscores.',
      );
      return;
    }
    if (!name || !address || !chosen.length) {
      action.refuse(
        'Enter a name and an email address, and choose at least one program.',
      );
      return;
    }
    void action.run('add', async () => {
      const result = await api.addUser({
        username,
        displayName: name,
        email: address,
        role,
        programs: chosen,
      });
      onAdded();
      setLocation(ACCOUNTS);
      return invitationWords(name, address, result.inviteSent === true);
    });
  }
  return (
    <>
      <BackTo href={ACCOUNTS}>Back to staff accounts</BackTo>
      <PageIntro title="Add a staff account">
        The person gets an email with a link that works once. They use it to
        sign in and set up their own password or passkey.
      </PageIntro>
      <Outcome action={action} />
      <form
        onSubmit={add}
        className="stack staff-form"
        data-testid="form-new-account"
      >
        <Field label="Full name">
          <input
            value={displayName}
            onChange={event => setDisplayName(event.target.value)}
            autoComplete="off"
            maxLength={100}
            required
            data-testid="input-new-display-name"
          />
        </Field>
        <Field label="Work email">
          <input
            type="email"
            value={email}
            onChange={event => setEmail(event.target.value)}
            autoComplete="off"
            maxLength={254}
            required
            data-testid="input-new-email"
          />
        </Field>
        <Field
          label="Username"
          hint="3 to 32 lowercase letters, numbers, dots, dashes or underscores. It appears next to their work in the audit log."
        >
          <input
            value={username}
            onChange={event => setUsername(event.target.value.toLowerCase())}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            pattern="[a-z0-9][a-z0-9._\-]{2,31}"
            maxLength={32}
            required
            data-testid="input-new-username"
          />
        </Field>
        <Field label="Role" hint={ROLE_WORK[role]}>
          <select
            value={role}
            onChange={event => setRole(event.target.value as StaffRole)}
            data-testid="select-new-role"
          >
            {AGENCY_ROLES.map(item => (
              <option key={item} value={item}>
                {STAFF_ROLE_LABELS[item]}
              </option>
            ))}
          </select>
        </Field>
        <Programs
          chosen={chosen}
          onChange={setChosen}
          programs={programs}
          testId={key => `checkbox-new-${key}`}
        />
        <div>
          <button
            className="usa-button"
            type="submit"
            disabled={action.busy === 'add'}
            data-testid="button-create-account"
          >
            {action.busy === 'add' ? 'Adding…' : 'Add account'}
          </button>
        </div>
      </form>
    </>
  );
}

export const invitationWords = (name: string, email: string, sent: boolean) =>
  sent
    ? `${name} has an account. We emailed a sign-in link to ${email}.`
    : `${name} has an account, but no email was sent. Tell them it is ready and that they sign in with ${email}.`;

/** Rare, and for the whole portal: the one jurisdiction it serves, and the agency name on every page. */
function JurisdictionServed({
  action,
  onSaved,
}: {
  action: Action;
  onSaved: () => void;
}) {
  const remote = useRemote(signal => api.instanceScope(signal), []);
  const scope = remote.data?.instanceScope;
  const [jurisdiction, setJurisdiction] = useState('');
  const [agencyName, setAgencyName] = useState('');
  useEffect(() => {
    setJurisdiction(scope?.jurisdictionCode || '');
    setAgencyName(scope?.agencyName || '');
  }, [scope]);
  function save(event: FormEvent) {
    event.preventDefault();
    void action.run('scope', async () => {
      const {instanceScope} = await api.saveInstanceScope({
        jurisdictionCode: jurisdiction || null,
        agencyName: agencyName.trim() || null,
      });
      remote.reload();
      onSaved();
      return instanceScope.locked
        ? `This portal now serves ${instanceScope.jurisdictionName} only.`
        : 'This portal now shows programs from every jurisdiction.';
    });
  }
  return (
    <details className="margin-top-4" data-testid="panel-instance-scope">
      <summary>Agency name and jurisdiction</summary>
      {!scope ? (
        remote.error ? (
          <ErrorState message={remote.error} retry={remote.reload} />
        ) : (
          <Loading label="Loading the agency" />
        )
      ) : scope.lockedByEnv ? (
        <>
          <Facts
            facts={[
              {label: 'Agency', value: scope.agencyName || 'Not set'},
              {
                label: 'Jurisdiction',
                value: scope.jurisdictionName || 'All jurisdictions',
              },
            ]}
          />
          <p>
            Only a platform administrator, or the person who runs the hosting,
            can change these.
          </p>
        </>
      ) : (
        <form
          onSubmit={save}
          className="stack staff-form"
          data-testid="form-instance-scope"
        >
          <Field
            label="Jurisdiction this portal serves"
            hint="Choose one, and applicants and staff see only its programs."
          >
            <select
              value={jurisdiction}
              onChange={event => setJurisdiction(event.target.value)}
              data-testid="select-instance-jurisdiction"
            >
              <option value="">All jurisdictions</option>
              {(remote.data?.allJurisdictions ?? []).map(({code, name}) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Agency name"
            hint="Shown at the top of every page, for example Example County Department of Human Services."
          >
            <input
              value={agencyName}
              onChange={event => setAgencyName(event.target.value)}
              maxLength={120}
              data-testid="input-instance-agency-name"
            />
          </Field>
          <div>
            <button
              className="usa-button usa-button--outline"
              type="submit"
              disabled={action.busy === 'scope'}
              data-testid="button-save-instance-scope"
            >
              {action.busy === 'scope' ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      )}
    </details>
  );
}
