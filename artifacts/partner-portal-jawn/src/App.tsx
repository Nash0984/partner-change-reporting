import {useEffect, useState, type ReactNode} from 'react';
import {Link, Redirect, Route, Switch, useLocation} from 'wouter';
import {api, formatStaffRole, staffHasVitaAccess, type StaffUser} from './api';
import {authClient} from './auth-client';
import {Field, Loading, Notice, PageIntro, Panel, Shell} from './components';
import {AccountsPage, AuditPage, PartnersPage} from './pages/AdminPages';
import {ApiPage} from './pages/ApiPage';
import {ApplyPage} from './pages/ApplyPage';
import {ConsentsPage} from './pages/ConsentsPage';
import {EligibilityPage} from './pages/EligibilityPage';
import {ExPartePage} from './pages/ExPartePage';
import {CorrespondencePage} from './pages/CorrespondencePage';
import {LedgerPage} from './pages/LedgerPage';
import {MonthlyPage} from './pages/MonthlyPage';
import {PersonPage} from './pages/PersonPage';
import {QueuePage} from './pages/QueuePage';
import {VitaCertificationsPage, VitaReturnsPage} from './pages/VitaPages';
import {TaxRulesPage} from './pages/TaxRulesPage';
import {VitaEfilePage} from './pages/VitaEfilePage';
import {
  OwnerSetupPage,
  PlatformAccountsPage,
  PlatformAuditPage,
  PlatformHealthPage,
} from './pages/PlatformHealthPages';
import {AgencyTenancyPage} from './pages/AgencyTenancyPage';
import {
  SecondFactorCodeForm,
  SecondFactorGate,
} from './components/SecondFactorGate';
import {SecondFactorSettings} from './components/SecondFactorSettings';
import {secondFactorPending} from './secondFactor';
import {
  passwordHint,
  passwordTooShortMessage,
  usePasswordPolicy,
} from './passwordPolicy';

const SIGN_IN_MAX_WIDTH_PX = 600;
const SIGN_IN_TOP_PADDING_PX = 26;

function SignIn({onSuccess}: {onSuccess: (user: StaffUser) => void}) {
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [noOwnerYet, setNoOwnerYet] = useState<boolean | null>(null);
  const [codeStep, setCodeStep] = useState(false);
  const passwordPolicy = usePasswordPolicy();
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
    if (noOwnerYet) {
      if (password.length < passwordPolicy.minimumLength) {
        setError(passwordTooShortMessage(passwordPolicy.minimumLength));
        return;
      }
      setBusy(true);
      try {
        const created = await authClient.signUp.email({
          name: name.trim(),
          email: trimmedIdentifier,
          password,
        });
        if (created.error) {
          setError(
            created.error.message || 'Owner account could not be created.',
          );
          return;
        }
        const session = await api.staffSession();
        setPassword('');
        onSuccess(session.user);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Owner account could not be created.',
        );
      } finally {
        setBusy(false);
      }
      return;
    }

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
      <PageIntro
        eyebrow={noOwnerYet ? 'First-time setup' : 'Staff access'}
        title={noOwnerYet ? 'Create platform owner' : 'Sign in'}
      >
        {noOwnerYet
          ? 'No owner account exists yet. Create your platform owner account below—once created, open sign-up closes automatically, and you set up a second sign-in step (a code from an authenticator app) before the portal opens.'
          : 'Use your individual staff or platform account. If you need access, ask an administrator.'}
      </PageIntro>
      <Panel title={noOwnerYet ? 'Platform owner account' : 'Staff sign in'}>
        <form
          onSubmit={submit}
          className="stack"
          data-testid="form-staff-sign-in"
        >
          {noOwnerYet && (
            <Field label="Your name">
              <input
                value={name}
                onChange={e => setName(e.target.value)}
                autoComplete="name"
                maxLength={100}
                required
                data-testid="input-owner-name"
              />
            </Field>
          )}
          <Field label={noOwnerYet ? 'Email address' : 'Email or username'}>
            <input
              type={noOwnerYet ? 'email' : 'text'}
              value={identifier}
              onChange={e => setIdentifier(e.target.value)}
              autoComplete="username"
              required
              data-testid="input-staff-username"
            />
          </Field>
          <div className="usa-form-group app-field">
            <label className="usa-label" htmlFor="staff-sign-in-password">
              {noOwnerYet ? 'Owner password' : 'Password'}
            </label>
            {noOwnerYet && (
              <div className="usa-hint" id="staff-sign-in-password-hint">
                {passwordHint(passwordPolicy.minimumLength)}
              </div>
            )}
            <div style={{display: 'grid', gap: 8}}>
              <input
                className="usa-input"
                id="staff-sign-in-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                autoComplete={noOwnerYet ? 'new-password' : 'current-password'}
                minLength={
                  noOwnerYet ? passwordPolicy.minimumLength : undefined
                }
                maxLength={200}
                required
                aria-describedby={
                  noOwnerYet ? 'staff-sign-in-password-hint' : undefined
                }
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
              {busy
                ? noOwnerYet
                  ? 'Creating owner…'
                  : 'Signing in…'
                : noOwnerYet
                  ? 'Create platform owner'
                  : 'Sign in'}
            </button>
          </div>
          {!noOwnerYet && (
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
          )}
        </form>
      </Panel>
      <Panel
        title="Public services & integrations"
        subtitle="Residents and partner developers can use these portals without a staff account."
      >
        <div style={{display: 'flex', flexWrap: 'wrap', gap: 10}}>
          <Link
            className="usa-button usa-button--outline margin-0"
            href="/apply"
            data-testid="link-signin-to-apply"
          >
            Start multi-benefit application
          </Link>
          <Link
            className="usa-button usa-button--outline margin-0"
            href="/consent"
            data-testid="link-signin-to-consent"
          >
            Resident sharing &amp; status
          </Link>
          <Link
            className="usa-button usa-button--outline margin-0"
            href="/developer/api"
            data-testid="link-signin-to-api"
          >
            API directory
          </Link>
        </div>
      </Panel>
    </div>
  );
}

function NotFound() {
  return (
    <>
      <PageIntro eyebrow="Page not found" title="We could not find that page">
        The address may be out of date, or the page may have moved.
      </PageIntro>
      <Panel title="Continue in the service">
        <p>
          Use the staff navigation to open a reporting task, or go back to the
          review queue.
        </p>
        <Link
          className="usa-button"
          href="/staff/queue"
          data-testid="link-return-queue"
        >
          Go to review reports
        </Link>
      </Panel>
    </>
  );
}

const isConsentPath = (pathname: string) =>
  pathname === '/consent.html' || pathname === '/consent';

export default function App() {
  const [location, setLocation] = useLocation();
  const [user, setUser] = useState<StaffUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [serviceAvailable, setServiceAvailable] = useState<boolean | null>(
    null,
  );
  const [healthDetail, setHealthDetail] = useState('');
  useEffect(() => {
    if (isConsentPath(window.location.pathname)) {
      setLoading(false);
      return;
    }
    let alive = true;
    api
      .health()
      .then(async result => {
        if (!alive) return;
        const available =
          result.success &&
          !/unavailable|disconnected|offline|error/i.test(
            result.database || '',
          );
        setServiceAvailable(available);
        setHealthDetail(result.database || '');
        if (!available) return;
        try {
          const session = await api.staffSession();
          if (alive) setUser(session.user);
        } catch (e) {
          if (alive && (e as {status?: number}).status !== 401)
            setSessionError(
              e instanceof Error ? e.message : 'Could not check staff access.',
            );
        }
      })
      .catch(() => {
        if (alive) {
          setServiceAvailable(false);
          setHealthDetail('Health check could not be reached.');
        }
      })
      .finally(() => {
        if (alive) {
          setLoading(false);
        }
      });
    const expired = () => {
      setUser(null);
      setSessionError('Your staff session ended. Sign in again to continue.');
    };
    window.addEventListener('agency-session-expired', expired);
    return () => {
      alive = false;
      window.removeEventListener('agency-session-expired', expired);
    };
  }, []);
  useEffect(() => {
    const titles: Record<string, string> = {
      '/staff/queue': 'Review reports | Benefits agency',
      '/staff/ledger': 'Case ledger | Benefits agency',
      '/staff/monthly-results': 'Monthly results | Benefits agency',
      '/staff/eligibility': 'Eligibility screening | Benefits agency',
      '/staff/ex-parte': 'Ex parte renewals | Benefits agency',
      '/staff/tax-rules': 'Tax and policy rules | Benefits agency',
      '/staff/consents': 'Consents and codes | Benefits agency',
      '/staff/correspondence': 'Case correspondence | Benefits agency',
      '/staff/vita/returns': 'VITA tax returns | Benefits agency',
      '/staff/vita/certifications': 'IRS certifications | Benefits agency',
      '/staff/vita-efile': 'VITA e-file | Benefits agency',
      '/staff/audit': 'Audit log | Benefits agency',
      '/staff/partners': 'Partners and keys | Benefits agency',
      '/staff/accounts': 'Staff accounts | Benefits agency',
      '/staff/security': 'Sign-in security | Benefits agency',
      '/developer/api': 'API directory | Benefits agency',
      '/staff/platform-health': 'Platform health | Partner Portal JAWN',
      '/staff/platform-health/accounts':
        'Platform accounts | Partner Portal JAWN',
      '/staff/platform-health/audit': 'Platform audit | Partner Portal JAWN',
      '/staff/platform-health/agencies':
        'Agency management | Partner Portal JAWN',
      '/staff/owner-setup': 'First owner setup | Partner Portal JAWN',
    };
    document.title = isConsentPath(location)
      ? 'Your sharing choices | Benefits agency'
      : location === '/apply' || location.startsWith('/apply/')
        ? 'Apply for benefits | Benefits agency'
        : titles[location] || 'Partner reporting | Benefits agency';
  }, [location]);
  async function signOut() {
    try {
      await Promise.allSettled([authClient.signOut(), api.signOut()]);
      setSessionError('');
    } catch (e) {
      const status = (e as {status?: number}).status;
      setSessionError(
        status === 401
          ? 'Your staff session has already ended.'
          : 'We could not confirm sign-out. Close this browser window before leaving this device, then try again when the connection returns.',
      );
    } finally {
      setUser(null);
      setLocation('/staff/queue');
    }
  }
  const personRoute = isConsentPath(location);
  if (personRoute) return <PersonPage />;
  if (loading)
    return (
      <Shell user={null} onSignOut={() => undefined}>
        <div className="maxw-tablet-lg margin-x-auto padding-x-2 padding-bottom-6">
          <Loading label="Checking staff session" />
        </div>
      </Shell>
    );
  if (serviceAvailable === false)
    return (
      <Shell user={null} onSignOut={() => undefined}>
        <div
          className="maxw-tablet-lg margin-x-auto padding-x-2 padding-bottom-6"
          style={{paddingTop: 30}}
        >
          <PageIntro
            eyebrow="Service status"
            title="Service temporarily unavailable"
          >
            The live health check reports that the database-backed service is
            unavailable. Protected data has not been requested.
          </PageIntro>
          <Panel title="Waiting for the service">
            <Notice tone="error">
              No platform or agency records can be loaded until the service
              health check reports availability.
              {healthDetail ? ` Returned health detail: ${healthDetail}` : ''}
            </Notice>
            <button
              type="button"
              className="usa-button usa-button--outline"
              style={{marginTop: 14}}
              onClick={() => window.location.reload()}
            >
              Check service again
            </button>
          </Panel>
        </div>
      </Shell>
    );
  // A session with no second factor yet reaches only this screen: the server refuses it everywhere else.
  if (user && secondFactorPending(user))
    return (
      <Shell user={user} onSignOut={() => void signOut()}>
        <SecondFactorGate
          user={user}
          onVerified={verified => {
            setUser(verified);
            setSessionError('');
          }}
        />
      </Shell>
    );
  if (location === '/')
    return (
      <Redirect
        to={
          user?.role === 'platform_admin' || user?.role === 'platform_operator'
            ? '/staff/platform-health'
            : '/staff/queue'
        }
      />
    );
  const protectedPage = (
    children: (current: StaffUser) => ReactNode,
    admin = false,
    allowedRoles?: StaffUser['role'][],
  ) => {
    if (!user)
      return (
        <div className="maxw-tablet-lg margin-x-auto padding-x-2 padding-bottom-6">
          {sessionError && <Notice tone="error">{sessionError}</Notice>}
          <SignIn
            onSuccess={signedUser => {
              setUser(signedUser);
              setSessionError('');
              if (
                signedUser.role === 'platform_admin' ||
                signedUser.role === 'platform_operator'
              )
                setLocation('/staff/platform-health');
            }}
          />
        </div>
      );
    const platformRole =
      user.role === 'platform_admin' || user.role === 'platform_operator';
    if (platformRole && !allowedRoles?.includes(user.role))
      return (
        <>
          <PageIntro
            eyebrow="Access restricted"
            title="Agency account required"
          >
            Platform accounts can use platform health and administration
            screens, but not agency case records.
          </PageIntro>
          <Panel title="Access scope">
            <p>Sign in with an account authorized for this service.</p>
          </Panel>
        </>
      );
    if (admin && user.role !== 'admin' && user.role !== 'platform_admin')
      return (
        <>
          <PageIntro
            eyebrow="Access restricted"
            title="Administrator access required"
          >
            This page is available only to authorized administrators.
          </PageIntro>
          <Panel title="Return to your work">
            <p>
              Your {formatStaffRole(user.role).toLowerCase()} access remains
              available.
            </p>
            <Link className="usa-button" href="/staff/queue">
              Review reports
            </Link>
          </Panel>
        </>
      );
    if (allowedRoles && !allowedRoles.includes(user.role))
      return (
        <>
          <PageIntro
            eyebrow="Access restricted"
            title="Authorized policy access required"
          >
            This page is available only to agency administrators and VITA site
            coordinators.
          </PageIntro>
          <Panel title="Return to your work">
            <p>
              Your {formatStaffRole(user.role).toLowerCase()} access remains
              available.
            </p>
            <Link
              className="usa-button"
              href="/staff/queue"
              data-testid="link-restricted-queue"
            >
              Review reports
            </Link>
          </Panel>
        </>
      );
    return children(user);
  };
  const vitaProtectedPage = (children: (current: StaffUser) => ReactNode) =>
    protectedPage(current =>
      staffHasVitaAccess(current) ? (
        children(current)
      ) : (
        <>
          <PageIntro eyebrow="Access restricted" title="VITA access required">
            Your account does not have access to VITA tax workflows.
          </PageIntro>
          <Panel title="Request access">
            <p>Ask an administrator to assign VITA access to your account.</p>
            <Link className="usa-button" href="/staff/queue">
              Return to staff work
            </Link>
          </Panel>
        </>
      ),
    );
  return (
    <Shell user={user} onSignOut={() => void signOut()}>
      <Switch>
        <Route path="/staff/owner-setup">
          {() => (
            <OwnerSetupPage
              onComplete={owner => {
                setUser(owner);
                setSessionError('');
                setLocation(
                  owner.role === 'platform_admin'
                    ? '/staff/platform-health'
                    : '/staff/queue',
                );
              }}
            />
          )}
        </Route>
        <Route path="/staff/platform-health/accounts">
          {protectedPage(
            current => (
              <PlatformAccountsPage user={current} />
            ),
            true,
            ['admin', 'platform_admin'],
          )}
        </Route>
        <Route path="/staff/platform-health/audit">
          {protectedPage(
            () => (
              <PlatformAuditPage />
            ),
            true,
            ['admin', 'platform_admin'],
          )}
        </Route>
        <Route path="/staff/platform-health/agencies">
          {protectedPage(
            () => (
              <AgencyTenancyPage />
            ),
            true,
            ['admin', 'platform_admin'],
          )}
        </Route>
        <Route path="/staff/platform-health">
          {protectedPage(
            current => (
              <PlatformHealthPage user={current} />
            ),
            false,
            ['admin', 'platform_admin', 'platform_operator'],
          )}
        </Route>
        <Route path="/apply">{() => <ApplyPage />}</Route>
        <Route path="/apply/:programCode">
          {params => <ApplyPage initialProgramCode={params.programCode} />}
        </Route>
        <Route path="/staff/queue">
          {protectedPage(current => (
            <QueuePage key={current.username} user={current} />
          ))}
        </Route>
        <Route path="/staff/ledger">
          {protectedPage(current => (
            <LedgerPage key={current.username} />
          ))}
        </Route>
        <Route path="/staff/monthly-results">
          {protectedPage(current => (
            <MonthlyPage key={current.username} user={current} />
          ))}
        </Route>
        <Route path="/staff/eligibility">
          {protectedPage(current => (
            <EligibilityPage key={current.username} user={current} />
          ))}
        </Route>
        <Route path="/staff/ex-parte">
          {protectedPage(current => (
            <ExPartePage key={current.username} user={current} />
          ))}
        </Route>
        <Route path="/staff/tax-rules">
          {protectedPage(
            current => (
              <TaxRulesPage key={current.username} />
            ),
            false,
            ['admin', 'vita_site_coordinator'],
          )}
        </Route>
        <Route path="/staff/consents">
          {protectedPage(current => (
            <ConsentsPage key={current.username} />
          ))}
        </Route>
        <Route path="/staff/vita/returns">
          {vitaProtectedPage(current => (
            <VitaReturnsPage key={current.username} user={current} />
          ))}
        </Route>
        <Route path="/staff/vita/certifications">
          {vitaProtectedPage(current => (
            <VitaCertificationsPage key={current.username} user={current} />
          ))}
        </Route>
        <Route path="/staff/vita-efile">
          {vitaProtectedPage(current => (
            <VitaEfilePage key={current.username} user={current} />
          ))}
        </Route>
        <Route path="/staff/audit">
          {protectedPage(
            current => (
              <AuditPage key={current.username} />
            ),
            true,
          )}
        </Route>
        <Route path="/staff/partners">
          {protectedPage(
            current => (
              <PartnersPage key={current.username} />
            ),
            true,
          )}
        </Route>
        <Route path="/staff/accounts">
          {protectedPage(
            current => (
              <AccountsPage
                key={current.username}
                currentUsername={current.username}
              />
            ),
            true,
          )}
        </Route>
        <Route path="/staff/security">
          {protectedPage(
            current => (
              <SecondFactorSettings key={current.username} user={current} />
            ),
            false,
            [
              'caseworker',
              'eligibility_supervisor',
              'vita_preparer',
              'vita_quality_reviewer',
              'vita_site_coordinator',
              'admin',
              'platform_admin',
              'platform_operator',
            ],
          )}
        </Route>
        <Route path="/staff/correspondence">
          {protectedPage(current => (
            <CorrespondencePage key={current.username} user={current} />
          ))}
        </Route>
        <Route path="/developer/api">
          <ApiPage />
        </Route>
        <Route component={NotFound} />
      </Switch>
    </Shell>
  );
}
