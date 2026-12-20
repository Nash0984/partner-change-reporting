// "Sign-in security": a signed-in person adds a passkey or makes a new set of backup codes. The server lets a session
// change its second factors only after it has passed one, so these controls work for a session that signed in with
// a code or a passkey.
import {useState} from 'react';
import type {StaffUser} from '../api';
import {authClient} from '../auth-client';
import {Field, Notice, PageIntro, Panel} from '../components';
import {BackupCodesList} from './BackupCodesList';

const failureMessage = (
  result: {error?: {message?: string} | null} | null | undefined,
  fallback: string,
) => (result?.error ? result.error.message || fallback : '');
const errorMessage = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : fallback;

export function SecondFactorSettings({user}: {user: StaffUser}) {
  const factor = user.secondFactor;
  const [password, setPassword] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  async function addPasskey() {
    setError('');
    setMessage('');
    setBusy('passkey');
    try {
      const result = await authClient.passkey.addPasskey({
        name: 'Sign-in passkey',
      });
      const failed = failureMessage(
        result ?? undefined,
        'The passkey could not be added.',
      );
      if (failed) {
        setError(failed);
        return;
      }
      setMessage(
        'Passkey added. You can use it to sign in with your fingerprint, face or device PIN.',
      );
    } catch (err) {
      setError(errorMessage(err, 'The passkey could not be added.'));
    } finally {
      setBusy('');
    }
  }

  async function makeBackupCodes(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy('codes');
    try {
      const result = await authClient.twoFactor.generateBackupCodes({
        ...(password ? {password} : {}),
      });
      const failed = failureMessage(
        result,
        'New backup codes could not be made. Check your password and try again.',
      );
      if (failed || !result.data) {
        setError(failed || 'New backup codes could not be made.');
        return;
      }
      setPassword('');
      setCodes(result.data.backupCodes);
      setMessage('New backup codes made. The old ones no longer work.');
    } catch (err) {
      setError(errorMessage(err, 'New backup codes could not be made.'));
    } finally {
      setBusy('');
    }
  }

  return (
    <>
      <PageIntro eyebrow="Your account" title="Sign-in security">
        Your second sign-in step is{' '}
        {factor?.authenticatorEnrolled ? 'an authenticator app' : 'a passkey'}
        {factor && factor.passkeys > 0
          ? ` and ${factor.passkeys} passkey${factor.passkeys === 1 ? '' : 's'}`
          : ''}
        . Add a passkey for the strongest protection, and keep a current set of
        backup codes.
      </PageIntro>
      {message && <Notice tone="success">{message}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      <Panel
        title="Passkey"
        subtitle="A passkey uses your fingerprint, face or device PIN and cannot be tricked by a fake sign-in page."
      >
        <button
          type="button"
          className="usa-button"
          disabled={busy === 'passkey'}
          onClick={() => void addPasskey()}
          data-testid="button-add-passkey-security"
        >
          {busy === 'passkey' ? 'Waiting for your device…' : 'Add a passkey'}
        </button>
      </Panel>
      {factor?.authenticatorEnrolled && (
        <Panel
          title="Backup codes"
          subtitle="Each code works once and signs you in if you lose your phone. Making new codes ends the old ones."
        >
          <form
            className="stack"
            onSubmit={event => void makeBackupCodes(event)}
          >
            <Field
              label="Your password"
              hint="Leave it empty only if you have never set a password."
            >
              <input
                type="password"
                value={password}
                onChange={event => setPassword(event.target.value)}
                autoComplete="current-password"
                maxLength={200}
                data-testid="input-backup-codes-password"
              />
            </Field>
            <div>
              <button
                type="submit"
                className="usa-button usa-button--outline"
                disabled={busy === 'codes'}
                data-testid="button-make-backup-codes"
              >
                {busy === 'codes' ? 'Making codes…' : 'Make new backup codes'}
              </button>
            </div>
          </form>
          {codes && (
            <div className="stack margin-top-2">
              <Notice tone="warning">
                Save these now, somewhere safe and apart from your phone. They
                are not shown again.
              </Notice>
              <BackupCodesList
                codes={codes}
                account={user.email || user.username}
              />
            </div>
          )}
        </Panel>
      )}
    </>
  );
}
