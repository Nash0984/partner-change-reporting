// The second factor screens. Staff must pass a second factor before any staff or platform page opens. A person who
// has set up an authenticator app enters a code (or a backup code, or signs in with a passkey). A person who has
// not is walked through setup: what it is, scan or type the key, enter the 6 digit code, save backup codes.
import {useState} from 'react';
import {api, type StaffUser} from '../api';
import {authClient} from '../auth-client';
import {Field, Notice, PageIntro, Panel} from '../components';
import {BackupCodesList} from './BackupCodesList';
import {
  cleanAuthenticatorCode,
  cleanBackupCode,
  groupSecret,
  isSixDigitCode,
  totpSecretFromUri,
} from '../secondFactor';
import {qrPath} from '../qrPath';

const QR_SIZE_PX = 220;
const GATE_MAX_WIDTH_PX = 650;
const GATE_TOP_PADDING_PX = 28;

type Failure = {error?: {message?: string} | null};
const failureMessage = (result: Failure | undefined, fallback: string) =>
  result?.error ? result.error.message || fallback : '';
const errorMessage = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : fallback;

// The code prompt, shared by the sign-in form (after a password) and the gate (for an email link session).
export function SecondFactorCodeForm({
  onVerified,
  allowPasskey = true,
}: {
  onVerified: (user: StaffUser) => void;
  allowPasskey?: boolean;
}) {
  const [useBackup, setUseBackup] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function finish() {
    const session = await api.staffSession();
    if (session.user.secondFactor?.satisfied) {
      onVerified(session.user);
      return;
    }
    setError('That did not open this session. Try again.');
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (!useBackup && !isSixDigitCode(code)) {
      setError('Enter the 6 digits shown in your authenticator app.');
      return;
    }
    setBusy(true);
    try {
      const result = useBackup
        ? await authClient.twoFactor.verifyBackupCode({
            code: cleanBackupCode(code),
          })
        : await authClient.twoFactor.verifyTotp({
            code: cleanAuthenticatorCode(code),
            trustDevice: false,
          });
      const failed = failureMessage(
        result,
        useBackup
          ? 'That backup code was not accepted.'
          : 'That code was not accepted. Wait for a new code and try again.',
      );
      if (failed) {
        setError(failed);
        return;
      }
      setCode('');
      await finish();
    } catch (err) {
      setError(errorMessage(err, 'The code could not be checked.'));
    } finally {
      setBusy(false);
    }
  }

  async function signInWithPasskey() {
    setError('');
    setBusy(true);
    try {
      const result = await authClient.signIn.passkey();
      const failed = failureMessage(
        result,
        'Passkey sign-in was not completed.',
      );
      if (failed) {
        setError(failed);
        return;
      }
      await finish();
    } catch (err) {
      setError(errorMessage(err, 'Passkey sign-in was not completed.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="stack"
      onSubmit={event => void submit(event)}
      data-testid="form-second-factor-code"
    >
      <Field
        label={useBackup ? 'Backup code' : '6-digit code'}
        hint={
          useBackup
            ? 'Each backup code works once.'
            : 'Open your authenticator app and type the 6 digits it shows for this account.'
        }
      >
        <input
          value={code}
          onChange={event => setCode(event.target.value)}
          inputMode={useBackup ? 'text' : 'numeric'}
          autoComplete="one-time-code"
          maxLength={32}
          required
          data-testid="input-second-factor-code"
        />
      </Field>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="button-row">
        <button
          type="submit"
          className="usa-button"
          disabled={busy}
          data-testid="button-second-factor-check"
        >
          {busy ? 'Checking…' : 'Check code'}
        </button>
        <button
          type="button"
          className="usa-button usa-button--outline"
          disabled={busy}
          onClick={() => {
            setUseBackup(value => !value);
            setCode('');
            setError('');
          }}
        >
          {useBackup ? 'Use my authenticator app' : 'Use a backup code'}
        </button>
        {allowPasskey && (
          <button
            type="button"
            className="usa-button usa-button--outline"
            disabled={busy}
            onClick={() => void signInWithPasskey()}
          >
            Use a passkey
          </button>
        )}
      </div>
    </form>
  );
}

type Setup = {totpURI: string; backupCodes: string[]};

function QrCode({text}: {text: string}) {
  const {size, path} = qrPath(text);
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="QR code to scan with your authenticator app"
      style={{width: QR_SIZE_PX, height: QR_SIZE_PX, background: '#fff'}}
      shapeRendering="crispEdges"
      data-testid="qr-second-factor"
    >
      <path d={path} fill="#000" />
    </svg>
  );
}

function EnrollmentFlow({
  user,
  onVerified,
}: {
  user: StaffUser;
  onVerified: (user: StaffUser) => void;
}) {
  const [password, setPassword] = useState('');
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState('');
  const [verified, setVerified] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function start(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = await authClient.twoFactor.enable({
        ...(password ? {password} : {}),
        method: 'totp',
        issuer: 'Partner Portal JAWN',
      });
      const failed = failureMessage(
        result,
        'Setup could not be started. Check your password and try again.',
      );
      if (failed || !result.data || result.data.method !== 'totp') {
        setError(failed || 'Setup could not be started.');
        return;
      }
      setPassword('');
      setSetup({
        totpURI: result.data.totpURI,
        backupCodes: result.data.backupCodes,
      });
    } catch (err) {
      setError(errorMessage(err, 'Setup could not be started.'));
    } finally {
      setBusy(false);
    }
  }

  // A passkey with user verification counts as a second factor on its own. Registering it adds it to the account,
  // and signing in with it gives this browser a session that has passed the second factor.
  async function enrollWithPasskey() {
    setError('');
    setBusy(true);
    try {
      const added = await authClient.passkey.addPasskey({
        name: 'Sign-in passkey',
      });
      const addFailed = failureMessage(
        added ?? undefined,
        'The passkey could not be added.',
      );
      if (addFailed) {
        setError(addFailed);
        return;
      }
      const signedIn = await authClient.signIn.passkey();
      const signInFailed = failureMessage(
        signedIn ?? undefined,
        'The passkey was added, but signing in with it did not finish.',
      );
      if (signInFailed) {
        setError(signInFailed);
        return;
      }
      const session = await api.staffSession();
      if (!session.user.secondFactor?.satisfied) {
        setError('This session is not open yet. Try the passkey again.');
        return;
      }
      onVerified(session.user);
    } catch (err) {
      setError(errorMessage(err, 'The passkey could not be added.'));
    } finally {
      setBusy(false);
    }
  }

  async function check(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (!isSixDigitCode(code)) {
      setError('Enter the 6 digits shown in your authenticator app.');
      return;
    }
    setBusy(true);
    try {
      const result = await authClient.twoFactor.verifyTotp({
        code: cleanAuthenticatorCode(code),
        trustDevice: false,
      });
      const failed = failureMessage(
        result,
        'That code was not accepted. Wait for a new code and try again.',
      );
      if (failed) {
        setError(failed);
        return;
      }
      setVerified(true);
    } catch (err) {
      setError(errorMessage(err, 'The code could not be checked.'));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setBusy(true);
    setError('');
    try {
      const session = await api.staffSession();
      if (!session.user.secondFactor?.satisfied) {
        setError('This session is not open yet. Check your code again.');
        setVerified(false);
        return;
      }
      onVerified(session.user);
    } catch (err) {
      setError(errorMessage(err, 'Could not open your session.'));
    } finally {
      setBusy(false);
    }
  }

  if (!setup)
    return (
      <>
        <Panel
          title="Best option: a passkey"
          subtitle="A passkey uses your device's fingerprint, face or PIN. It cannot be tricked by a fake sign-in page."
        >
          <div className="stack">
            <p>
              Use a passkey if this device or a security key supports one. It
              takes one step and needs no phone app. If you lose the device, the
              platform owner can reset your sign-in so you can set up a new one.
            </p>
            {error && <Notice tone="error">{error}</Notice>}
            <div>
              <button
                type="button"
                className="usa-button"
                disabled={busy}
                onClick={() => void enrollWithPasskey()}
                data-testid="button-second-factor-passkey"
              >
                {busy ? 'Waiting for your device…' : 'Set up a passkey'}
              </button>
            </div>
          </div>
        </Panel>
        <Panel
          title="Or use an authenticator app: step 1 of 3"
          subtitle="A second sign-in step keeps your account safe even if someone learns your password."
        >
          <form className="stack" onSubmit={event => void start(event)}>
            <p>
              From now on, a password alone does not open this system. You also
              type a 6-digit code from an authenticator app on your phone, such
              as Google Authenticator, Microsoft Authenticator or 1Password. The
              code changes every 30 seconds. Setup takes about two minutes.
            </p>
            <Field
              label="Your password"
              hint="Type the password you use to sign in. Leave it empty only if you have never set a password and sign in with an email link."
            >
              <input
                type="password"
                value={password}
                onChange={event => setPassword(event.target.value)}
                autoComplete="current-password"
                maxLength={200}
                data-testid="input-second-factor-password"
              />
            </Field>
            {error && <Notice tone="error">{error}</Notice>}
            <div>
              <button
                type="submit"
                className="usa-button"
                disabled={busy}
                data-testid="button-second-factor-start"
              >
                {busy ? 'Starting…' : 'Start setup'}
              </button>
            </div>
          </form>
        </Panel>
      </>
    );

  if (verified)
    return (
      <Panel
        title="Step 3 of 3: Save your backup codes"
        subtitle="Your authenticator works. Backup codes get you in if you lose your phone."
      >
        <div className="stack">
          <Notice tone="warning">
            Each code works once. Save them now, somewhere safe and apart from
            your phone. They are not shown again. If you lose both your phone
            and these codes, the platform owner can reset your second factor.
          </Notice>
          <BackupCodesList
            codes={setup.backupCodes}
            account={user.email || user.username}
          />
          <div className="usa-checkbox">
            <input
              className="usa-checkbox__input"
              id="second-factor-saved"
              type="checkbox"
              checked={saved}
              onChange={event => setSaved(event.target.checked)}
            />
            <label
              className="usa-checkbox__label"
              htmlFor="second-factor-saved"
            >
              I saved my backup codes
            </label>
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <div>
            <button
              type="button"
              className="usa-button"
              disabled={!saved || busy}
              onClick={() => void finish()}
              data-testid="button-second-factor-finish"
            >
              Continue to the portal
            </button>
          </div>
        </div>
      </Panel>
    );

  const secret = totpSecretFromUri(setup.totpURI);
  return (
    <Panel
      title="Step 2 of 3: Add this account to your app"
      subtitle="Scan the square with your authenticator app, or type the key by hand. Then enter the 6 digits it shows."
    >
      <div className="stack">
        <QrCode text={setup.totpURI} />
        <div>
          <p className="margin-bottom-1">Cannot scan? Type this key instead:</p>
          <p
            className="mono"
            style={{fontSize: '1.2rem'}}
            data-testid="text-second-factor-key"
          >
            {groupSecret(secret)}
          </p>
          <p>
            On a phone, you can also{' '}
            <a href={setup.totpURI}>open this link in your authenticator app</a>
            .
          </p>
        </div>
        <form className="stack" onSubmit={event => void check(event)}>
          <Field label="6-digit code">
            <input
              value={code}
              onChange={event => setCode(event.target.value)}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={12}
              required
              data-testid="input-second-factor-code"
            />
          </Field>
          {error && <Notice tone="error">{error}</Notice>}
          <div>
            <button
              type="submit"
              className="usa-button"
              disabled={busy}
              data-testid="button-second-factor-check"
            >
              {busy ? 'Checking…' : 'Check code'}
            </button>
          </div>
        </form>
      </div>
    </Panel>
  );
}

export function SecondFactorGate({
  user,
  onVerified,
}: {
  user: StaffUser;
  onVerified: (user: StaffUser) => void;
}) {
  const enrolled = Boolean(user.secondFactor?.authenticatorEnrolled);
  return (
    <div
      className="maxw-tablet-lg margin-x-auto padding-x-2 padding-bottom-6"
      style={{maxWidth: GATE_MAX_WIDTH_PX, paddingTop: GATE_TOP_PADDING_PX}}
      data-testid="second-factor-gate"
    >
      <PageIntro
        eyebrow="Second sign-in step"
        title={enrolled ? 'Enter your code' : 'Set up your second sign-in step'}
      >
        {enrolled
          ? 'You signed in with a password or an email link. Enter the code from your authenticator app to open the portal.'
          : 'This portal now needs two things to sign in: your password and a code from your phone.'}
      </PageIntro>
      {enrolled ? (
        <Panel title="Check it is you">
          <SecondFactorCodeForm onVerified={onVerified} />
        </Panel>
      ) : (
        <>
          <EnrollmentFlow user={user} onVerified={onVerified} />
          {user.secondFactor && user.secondFactor.passkeys > 0 && (
            <Panel
              title="You already have a passkey"
              subtitle="A passkey also counts as your second step."
            >
              <SecondFactorCodeForm onVerified={onVerified} allowPasskey />
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
