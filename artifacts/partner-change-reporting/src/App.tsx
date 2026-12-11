import {useEffect, useState, type ReactNode} from 'react';
import {Link, Redirect, Route, Switch, useLocation} from 'wouter';
import {
  api,
  formatStaffRole,
  staffHasVitaAccess,
  type PlatformHealthMode,
  type StaffUser,
} from './api';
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

function SignIn({
  onSuccess,
  centralMode,
}: {
  onSuccess: (user: StaffUser) => void;
  centralMode: boolean;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ownerSetupAvailable, setOwnerSetupAvailable] = useState(false);
  useEffect(() => {
    if (!centralMode) return;
    let active = true;
    api
      .ownerSetupStatus()
      .then(status => {
        if (active) setOwnerSetupAvailable(status.setupAvailable);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [centralMode]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = await api.signIn(username.trim().toLowerCase(), password);
      setPassword('');
      onSuccess(result.user);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Sign-in was not successful. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="person-shell" style={{maxWidth: 600, paddingTop: 26}}>
      <PageIntro
        eyebrow={centralMode ? 'Central platform access' : 'Staff access'}
        title="Sign in"
      >
        {centralMode
          ? 'Use your individual platform account. Platform operators have read-only access; administrators can manage central configuration.'
          : 'Use your individual agency account. If you need access, ask an administrator.'}
      </PageIntro>
      <Panel title={centralMode ? 'Platform sign in' : 'Staff sign in'}>
        <form
          onSubmit={submit}
          className="stack"
          data-testid="form-staff-sign-in"
        >
          <Field label="Username">
            <input
              value={username}
              onChange={e => setUsername(e.target.value)}
              autoComplete="username"
              required
              data-testid="input-staff-username"
            />
          </Field>
          <Field label="Password">
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              data-testid="input-staff-password"
            />
          </Field>
          {error && (
            <Notice tone="error" testId="status-staff-sign-in-error">
              {error}
            </Notice>
          )}
          <div>
            <button
              type="submit"
              className="button"
              disabled={busy}
              data-testid="button-staff-sign-in"
            >
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </div>
        </form>
      </Panel>
      {centralMode && ownerSetupAvailable && (
        <Panel
          title="First-time platform setup"
          subtitle="The platform reports that no owner has been established yet."
        >
          <Link className="button secondary" href="/staff/owner-setup">
            Set up the first platform owner
          </Link>
        </Panel>
      )}
      {!centralMode && (
        <Panel
          title="Applying for benefits?"
          subtitle="No account or sign-in is required to screen and apply across all 41 programs directly on this site."
        >
          <Link
            className="button secondary"
            href="/apply"
            data-testid="link-signin-to-apply"
          >
            Start multi-benefit application
          </Link>
        </Panel>
      )}
    </div>
  );
}

function PasswordChange({
  user,
  onComplete,
  centralMode,
}: {
  user: StaffUser;
  onComplete: () => void;
  centralMode: boolean;
}) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (next.length < 15) {
      setError('Use at least 15 characters.');
      return;
    }
    if (next !== confirm) {
      setError('The new passwords do not match.');
      return;
    }
    try {
      await api.changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      setDone(true);
      onComplete();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Password could not be changed.',
      );
    }
  }
  return (
    <div className="person-shell" style={{maxWidth: 650, paddingTop: 28}}>
      <PageIntro
        eyebrow={
          centralMode ? 'Secure your platform account' : 'Secure your account'
        }
        title="Choose a new password"
      >
        A temporary password was used for this sign-in. Change it before
        continuing.
      </PageIntro>
      <Panel
        title={
          centralMode
            ? `Platform account · ${user.displayName}`
            : `Hello, ${user.displayName}`
        }
      >
        <form
          onSubmit={submit}
          className="stack"
          data-testid="form-password-change"
        >
          <Field label="Current password">
            <input
              type="password"
              value={current}
              onChange={e => setCurrent(e.target.value)}
              autoComplete="current-password"
              required
              data-testid="input-current-password"
            />
          </Field>
          <Field
            label="New password"
            hint="Use at least 15 characters. A few ordinary words in a row work well."
          >
            <input
              type="password"
              value={next}
              onChange={e => setNext(e.target.value)}
              autoComplete="new-password"
              minLength={15}
              maxLength={200}
              required
              data-testid="input-new-password"
            />
          </Field>
          <Field label="Confirm new password">
            <input
              type="password"
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
              autoComplete="new-password"
              minLength={15}
              maxLength={200}
              required
              data-testid="input-confirm-password"
            />
          </Field>
          {error && <Notice tone="error">{error}</Notice>}
          {done && (
            <Notice tone="success">
              Password changed. Your other active sessions have ended.
            </Notice>
          )}
          <div>
            <button
              type="submit"
              className="button"
              data-testid="button-save-password"
            >
              Save password
            </button>
          </div>
        </form>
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
          className="button"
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
  const [mode, setMode] = useState<PlatformHealthMode>('agency');
  const [modeReady, setModeReady] = useState(false);
  const [serviceAvailable, setServiceAvailable] = useState<boolean | null>(
    null,
  );
  const [healthDetail, setHealthDetail] = useState('');
  useEffect(() => {
    if (isConsentPath(window.location.pathname)) {
      setLoading(false);
      setModeReady(true);
      return;
    }
    let alive = true;
    api
      .health()
      .then(async result => {
        if (!alive) return;
        if (result.mode) setMode(result.mode);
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
          setModeReady(true);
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
      '/developer/api': 'API directory | Benefits agency',
      '/staff/platform-health': 'Platform health | Partner Change Reporting',
      '/staff/platform-health/accounts':
        'Platform accounts | Partner Change Reporting',
      '/staff/platform-health/audit':
        'Platform audit | Partner Change Reporting',
      '/staff/platform-health/agencies':
        'Agency management | Partner Change Reporting',
      '/staff/owner-setup': 'First owner setup | Partner Change Reporting',
    };
    document.title = isConsentPath(location)
      ? 'Your sharing choices | Benefits agency'
      : location === '/apply' || location.startsWith('/apply/')
        ? 'Apply for benefits | Benefits agency'
        : titles[location] ||
          (mode === 'central'
            ? 'Platform operations | Partner Change Reporting'
            : 'Partner reporting | Benefits agency');
  }, [location, mode]);
  async function signOut() {
    try {
      await api.signOut();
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
      setLocation(
        mode === 'central' ? '/staff/platform-health' : '/staff/queue',
      );
    }
  }
  const personRoute = isConsentPath(location);
  if (personRoute) return <PersonPage />;
  if (loading || !modeReady)
    return (
      <Shell user={null} onSignOut={() => undefined}>
        <div className="person-shell">
          <Loading
            label={
              modeReady ? 'Checking staff session' : 'Checking deployment mode'
            }
          />
        </div>
      </Shell>
    );
  if (serviceAvailable === false)
    return (
      <Shell user={null} onSignOut={() => undefined}>
        <div className="person-shell" style={{paddingTop: 30}}>
          <PageIntro
            eyebrow={
              mode === 'central'
                ? 'Central platform status'
                : 'Agency service status'
            }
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
              className="button secondary"
              style={{marginTop: 14}}
              onClick={() => window.location.reload()}
            >
              Check service again
            </button>
          </Panel>
        </div>
      </Shell>
    );
  if (
    mode === 'central' &&
    location !== '/staff/platform-health' &&
    location !== '/staff/platform-health/accounts' &&
    location !== '/staff/platform-health/audit' &&
    location !== '/staff/platform-health/agencies' &&
    location !== '/staff/owner-setup'
  )
    return <Redirect to="/staff/platform-health" />;
  if (location === '/')
    return (
      <Redirect
        to={mode === 'central' ? '/staff/platform-health' : '/staff/queue'}
      />
    );
  const protectedPage = (
    children: (current: StaffUser) => ReactNode,
    admin = false,
    allowedRoles?: StaffUser['role'][],
  ) => {
    if (!user)
      return (
        <div className="person-shell">
          {sessionError && <Notice tone="error">{sessionError}</Notice>}
          <SignIn
            centralMode={mode === 'central'}
            onSuccess={signedUser => {
              setUser(signedUser);
              setSessionError('');
              setLocation(
                signedUser.mustChangePassword
                  ? mode === 'central'
                    ? '/staff/platform-health'
                    : '/staff/queue'
                  : location,
              );
            }}
          />
        </div>
      );
    if (user.mustChangePassword)
      return (
        <PasswordChange
          user={user}
          centralMode={mode === 'central'}
          onComplete={() => setUser({...user, mustChangePassword: false})}
        />
      );
    const platformRole =
      user.role === 'platform_admin' || user.role === 'platform_operator';
    if (
      (mode === 'central' && !platformRole) ||
      (mode === 'agency' && platformRole)
    )
      return (
        <>
          <PageIntro
            eyebrow="Access restricted"
            title={
              mode === 'central'
                ? 'Platform account required'
                : 'Agency account required'
            }
          >
            This account is not assigned to this deployment mode.
          </PageIntro>
          <Panel title="Access scope">
            <p>Sign in with an account authorized for this service.</p>
          </Panel>
        </>
      );
    if (mode === 'central' && admin && user.role !== 'platform_admin')
      return (
        <>
          <PageIntro
            eyebrow="Access restricted"
            title="Platform administrator access required"
          >
            Only platform administrators can change central accounts and
            configuration.
          </PageIntro>
          <Panel title="Read-only access">
            <p>
              Your platform operator account can review health, retention rules
              and the audit trail.
            </p>
            <Link className="button" href="/staff/platform-health">
              Return to platform health
            </Link>
          </Panel>
        </>
      );
    if (
      admin &&
      (mode === 'central'
        ? user.role !== 'platform_admin'
        : user.role !== 'admin')
    )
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
            <Link
              className="button"
              href={
                mode === 'central' ? '/staff/platform-health' : '/staff/queue'
              }
            >
              {mode === 'central'
                ? 'Return to platform health'
                : 'Review reports'}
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
              className="button"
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
            <Link className="button" href="/staff/queue">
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
          {() =>
            mode === 'central' ? (
              <OwnerSetupPage
                onComplete={owner => {
                  setUser(owner);
                  setSessionError('');
                  setLocation('/staff/platform-health');
                }}
              />
            ) : (
              <>
                <PageIntro
                  eyebrow="Setup unavailable"
                  title="First-owner setup is central only"
                >
                  This setup route is available only in central platform mode.
                </PageIntro>
                <Panel title="Agency access">
                  <Link className="button" href="/staff/queue">
                    Return to agency staff access
                  </Link>
                </Panel>
              </>
            )
          }
        </Route>
        <Route path="/staff/platform-health/accounts">
          {protectedPage(
            current => (
              <PlatformAccountsPage user={current} />
            ),
            true,
          )}
        </Route>
        <Route path="/staff/platform-health/audit">
          {protectedPage(
            () => (
              <PlatformAuditPage />
            ),
            true,
          )}
        </Route>
        <Route path="/staff/platform-health/agencies">
          {protectedPage(
            () => (
              <AgencyTenancyPage />
            ),
            true,
          )}
        </Route>
        <Route path="/staff/platform-health">
          {protectedPage(current => (
            <PlatformHealthPage user={current} />
          ))}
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
