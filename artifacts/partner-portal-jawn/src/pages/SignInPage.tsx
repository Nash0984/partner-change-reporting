// Staff sign-in: password, passkey, emailed link or agency single sign-on, then the second step.
import {useEffect, useState} from 'react';
import {Link} from 'wouter';
import {api, type StaffUser} from '../api';
import {authClient} from '../auth-client';
import {Field, Loading, Notice, PageIntro, Panel} from '../components';
import {SecondFactorCodeForm} from '../components/SecondFactorGate';

const SIGN_IN_MAX_WIDTH_PX = 600;
const SIGN_IN_TOP_PADDING_PX = 26;

export function SignInPage({
  onSuccess,
}: {
  onSuccess: (user: StaffUser) => void;
}) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [noOwnerYet, setNoOwnerYet] = useState<boolean | null>(null);
  const [codeStep, setCodeStep] = useState(false);
  useEffect(() => {
    let active = true;
    api
      .ownerSetupStatus()
      .then(status => {
        if (active) setNoOwnerYet(!status.ownerExists);
      })
      .catch(() => {
        if (active) setNoOwnerYet(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function signInWithPasskey() {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const result = await authClient.signIn.passkey();
      if (result?.error) {
        setError(result.error.message || 'Passkey sign-in was not completed.');
        return;
      }
      const session = await api.staffSession();
      onSuccess(session.user);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Passkey sign-in was not completed.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function sendMagicLink() {
    setError('');
    setNotice('');
    const email = identifier.trim().toLowerCase();
    if (!email.includes('@')) {
      setError('Enter your email address first to get a sign-in link.');
      return;
    }
    setBusy(true);
    try {
      const result = await authClient.signIn.magicLink({
        email,
        callbackURL: '/staff/queue',
      });
      if (result?.error) {
        setError(
          result.error.message || 'Could not send a sign-in link right now.',
        );
        return;
      }
      setNotice(`Check ${email} for your one-time sign-in link.`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not send a sign-in link right now.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function signInWithSso() {
    setError('');
    setNotice('');
    const email = identifier.trim().toLowerCase();
    if (!email.includes('@')) {
      setError('Enter your agency email address first to use agency SSO.');
      return;
    }
    setBusy(true);
    try {
      const result = await authClient.signIn.sso({
        email,
        callbackURL: '/staff/queue',
      });
      if (result?.error) {
        setError(
          result.error.message ||
            'No agency SSO provider is configured for that email domain.',
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Agency SSO sign-in could not be started.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const trimmedIdentifier = identifier.trim().toLowerCase();
    setBusy(true);
    try {
      const signed = await authClient.signIn.email({
        email: trimmedIdentifier,
        password,
      });
      if (signed.error) {
        setError(
          signed.error.message || 'Sign-in was not successful. Try again.',
        );
        return;
      }
      // A person with an authenticator gets no session yet. The code step below turns the password step into one.
      if (
        (signed.data as {twoFactorRedirect?: boolean} | null)?.twoFactorRedirect
      ) {
        setPassword('');
        setCodeStep(true);
        return;
      }
      const session = await api.staffSession();
      setPassword('');
      onSuccess(session.user);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Sign-in was not successful. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  if (codeStep)
    return (
      <div
        className="maxw-tablet-lg margin-x-auto padding-x-2 padding-bottom-6"
        style={{
          maxWidth: SIGN_IN_MAX_WIDTH_PX,
          paddingTop: SIGN_IN_TOP_PADDING_PX,
        }}
      >
        <PageIntro eyebrow="Second sign-in step" title="Enter your code">
          Your password was accepted. Enter the 6-digit code from your
          authenticator app, or use a backup code.
        </PageIntro>
        <Panel title="Check it is you">
          <SecondFactorCodeForm onVerified={onSuccess} allowPasskey={false} />
          <button
            type="button"
            className="usa-button usa-button--unstyled margin-top-2"
            onClick={() => setCodeStep(false)}
          >
            Back to sign in
          </button>
        </Panel>
      </div>
    );
  if (noOwnerYet === null)
    return (
      <div
        className="maxw-tablet-lg margin-x-auto padding-x-2 padding-bottom-6"
        style={{
          maxWidth: SIGN_IN_MAX_WIDTH_PX,
          paddingTop: SIGN_IN_TOP_PADDING_PX,
        }}
      >
        <Loading label="Checking portal setup" />
      </div>
    );
  return (
    <div
      className="maxw-tablet-lg margin-x-auto padding-x-2 padding-bottom-6"
      style={{
        maxWidth: SIGN_IN_MAX_WIDTH_PX,
        paddingTop: SIGN_IN_TOP_PADDING_PX,
      }}
    >
      <PageIntro eyebrow="Staff access" title="Sign in">
        Use your individual staff or platform account. If you need access, ask
        an administrator.
      </PageIntro>
      {/* The setup page is the only form that creates the first owner: it asks for the setup code the server requires. */}
      {noOwnerYet && (
        <Notice silent testId="status-no-owner-yet">
          This portal has no staff accounts yet. The person who runs it can{' '}
          <Link href="/staff/owner-setup">set up the first account</Link>.
        </Notice>
      )}
      <Panel title="Staff sign in">
        <form
          onSubmit={submit}
          className="stack"
          data-testid="form-staff-sign-in"
        >
          <Field label="Email or username">
            <input
              type="text"
              value={identifier}
              onChange={e => setIdentifier(e.target.value)}
              autoComplete="username"
              required
              data-testid="input-staff-username"
            />
          </Field>
          <div className="usa-form-group app-field">
            <label className="usa-label" htmlFor="staff-sign-in-password">
              Password
            </label>
            <div style={{display: 'grid', gap: 8}}>
              <input
                className="usa-input"
                id="staff-sign-in-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                autoComplete="current-password"
                maxLength={200}
                required
                style={{width: '100%'}}
                data-testid="input-staff-password"
              />
              <button
                className="usa-button usa-button--outline"
                type="button"
                aria-pressed={showPassword}
                onClick={() => setShowPassword(value => !value)}
                style={{
                  minHeight: 44,
                  margin: 0,
                  justifySelf: 'start',
                  whiteSpace: 'nowrap',
                }}
              >
                {showPassword ? 'Hide password' : 'Show password'}
              </button>
            </div>
          </div>
          {notice && (
            <Notice tone="success" testId="status-staff-sign-in-notice">
              {notice}
            </Notice>
          )}
          {error && (
            <Notice tone="error" testId="status-staff-sign-in-error">
              {error}
            </Notice>
          )}
          <div>
            <button
              type="submit"
              className="usa-button"
              disabled={busy}
              data-testid="button-staff-sign-in"
            >
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </div>
          <div className="border-top-1px border-base-lighter padding-top-2 stack">
            <p className="margin-0 text-base-dark font-sans-3xs">
              Other ways to sign in
            </p>
            <div style={{display: 'flex', flexWrap: 'wrap', gap: 8}}>
              <button
                type="button"
                className="usa-button usa-button--outline margin-0"
                disabled={busy}
                onClick={() => void signInWithPasskey()}
                data-testid="button-staff-passkey-sign-in"
              >
                Sign in with passkey
              </button>
              <button
                type="button"
                className="usa-button usa-button--outline margin-0"
                disabled={busy}
                onClick={() => void sendMagicLink()}
                data-testid="button-staff-magic-link"
              >
                Email me a sign-in link
              </button>
              <button
                type="button"
                className="usa-button usa-button--outline margin-0"
                disabled={busy}
                onClick={() => void signInWithSso()}
                data-testid="button-staff-sso-sign-in"
              >
                Sign in with agency SSO
              </button>
            </div>
          </div>
        </form>
      </Panel>
    </div>
  );
}
