// Staff sign-in: password, passkey, emailed link or agency single sign-on, then the second step.
import {useEffect, useState} from 'react';
import {Link} from 'wouter';
import {api, type StaffUser} from '../api';
import {authClient} from '../auth-client';
import {Notice, PageIntro} from '../components';
import {TextAnswer} from '../components/QuestionParts';
import {SecondFactorCodeForm} from '../components/SecondFactorGate';

export function SignInPage({
  onSuccess,
  reason,
}: {
  onSuccess: (user: StaffUser) => void;
  /** Why the person is here, such as a session that ended. */
  reason?: string;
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
      setError('Enter your agency email address first.');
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
            'No agency sign-in is set up for that email address.',
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Your agency’s sign-in could not be started.',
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
      <div className="apply">
        <PageIntro title="Enter your code">
          Your password is right. Now enter the 6 digit code from your
          authenticator app, or a backup code.
        </PageIntro>
        <SecondFactorCodeForm onVerified={onSuccess} allowPasskey={false} />
        <button
          type="button"
          className="usa-button usa-button--unstyled margin-top-3"
          onClick={() => setCodeStep(false)}
        >
          Back to sign in
        </button>
      </div>
    );
  return (
    <div className="apply">
      <PageIntro title="Staff sign in">
        Use your own account. If you need one, ask an administrator.
      </PageIntro>
      {reason && <Notice testId="status-sign-in-reason">{reason}</Notice>}
      {/* The setup page is the only form that creates the first owner: it asks for the setup code the server requires. */}
      {noOwnerYet && (
        <Notice silent testId="status-no-owner-yet">
          This portal has no staff accounts yet. The person who runs it can{' '}
          <Link href="/staff/owner-setup">set up the first account</Link>.
        </Notice>
      )}
      <form
        onSubmit={event => void submit(event)}
        data-testid="form-staff-sign-in"
      >
        <TextAnswer
          id="staff-username"
          label="Email or username"
          value={identifier}
          onChange={setIdentifier}
          autoComplete="username"
          autoCapitalize="none"
          required
          spellCheck={false}
          testId="input-staff-username"
        />
        <TextAnswer
          id="staff-sign-in-password"
          label="Password"
          type={showPassword ? 'text' : 'password'}
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          maxLength={200}
          required
          testId="input-staff-password"
        />
        <button
          className="usa-button usa-button--unstyled apply-back"
          type="button"
          aria-pressed={showPassword}
          onClick={() => setShowPassword(value => !value)}
        >
          {showPassword ? 'Hide password' : 'Show password'}
        </button>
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
        <div className="apply-actions">
          <button
            type="submit"
            className="usa-button"
            disabled={busy}
            data-testid="button-staff-sign-in"
          >
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
        <h2>Other ways to sign in</h2>
        <ul className="case-links">
          <li>
            <button
              type="button"
              className="usa-button usa-button--unstyled"
              disabled={busy}
              onClick={() => void signInWithPasskey()}
              data-testid="button-staff-passkey-sign-in"
            >
              Use a passkey
            </button>
            <span>Your fingerprint, face or security key.</span>
          </li>
          <li>
            <button
              type="button"
              className="usa-button usa-button--unstyled"
              disabled={busy}
              onClick={() => void sendMagicLink()}
              data-testid="button-staff-magic-link"
            >
              Email me a link
            </button>
            <span>Enter your email address above first.</span>
          </li>
          <li>
            <button
              type="button"
              className="usa-button usa-button--unstyled"
              disabled={busy}
              onClick={() => void signInWithSso()}
              data-testid="button-staff-sso-sign-in"
            >
              Use your agency’s sign-in
            </button>
            <span>Enter your agency email address above first.</span>
          </li>
        </ul>
      </form>
    </div>
  );
}
