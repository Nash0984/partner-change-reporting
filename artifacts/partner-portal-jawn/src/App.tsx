import {Suspense, lazy, useEffect, useState, type ReactNode} from 'react';
import {Link, Redirect, Route, Switch, useLocation} from 'wouter';
import {api, formatStaffRole, staffHasVitaAccess, type StaffUser} from './api';
import {Loading, Notice, PageIntro, Panel, Shell} from './components';
import {PublicPage, usePageTitle} from './components/PublicPage';
import {ApplyPage} from './pages/ApplyPage';
import {HomePage} from './pages/HomePage';
import {secondFactorPending} from './secondFactor';

// Visitors download the front page and Apply. Every other page loads when it is opened, so a phone on a slow
// connection does not wait for the staff tools.
const QueuePage = lazy(() =>
  import('./pages/QueuePage').then(page => ({default: page.QueuePage})),
);
const LedgerPage = lazy(() =>
  import('./pages/LedgerPage').then(page => ({default: page.LedgerPage})),
);
const MonthlyPage = lazy(() =>
  import('./pages/MonthlyPage').then(page => ({default: page.MonthlyPage})),
);
const CorrespondencePage = lazy(() =>
  import('./pages/CorrespondencePage').then(page => ({
    default: page.CorrespondencePage,
  })),
);
const ConsentsPage = lazy(() =>
  import('./pages/ConsentsPage').then(page => ({default: page.ConsentsPage})),
);
const EligibilityPage = lazy(() =>
  import('./pages/EligibilityPage').then(page => ({
    default: page.EligibilityPage,
  })),
);
const ExPartePage = lazy(() =>
  import('./pages/ExPartePage').then(page => ({default: page.ExPartePage})),
);
const TaxRulesPage = lazy(() =>
  import('./pages/TaxRulesPage').then(page => ({default: page.TaxRulesPage})),
);
const VitaEfilePage = lazy(() =>
  import('./pages/VitaEfilePage').then(page => ({default: page.VitaEfilePage})),
);
const AccountsPage = lazy(() =>
  import('./pages/AdminPages').then(page => ({default: page.AccountsPage})),
);
const AuditPage = lazy(() =>
  import('./pages/AdminPages').then(page => ({default: page.AuditPage})),
);
const PartnersPage = lazy(() =>
  import('./pages/AdminPages').then(page => ({default: page.PartnersPage})),
);
const VitaCertificationsPage = lazy(() =>
  import('./pages/VitaPages').then(page => ({
    default: page.VitaCertificationsPage,
  })),
);
const VitaReturnsPage = lazy(() =>
  import('./pages/VitaPages').then(page => ({default: page.VitaReturnsPage})),
);
const OwnerSetupPage = lazy(() =>
  import('./pages/PlatformHealthPages').then(page => ({
    default: page.OwnerSetupPage,
  })),
);
const PlatformAccountsPage = lazy(() =>
  import('./pages/PlatformHealthPages').then(page => ({
    default: page.PlatformAccountsPage,
  })),
);
const PlatformAuditPage = lazy(() =>
  import('./pages/PlatformHealthPages').then(page => ({
    default: page.PlatformAuditPage,
  })),
);
const PlatformHealthPage = lazy(() =>
  import('./pages/PlatformHealthPages').then(page => ({
    default: page.PlatformHealthPage,
  })),
);
const AgencyTenancyPage = lazy(() =>
  import('./pages/AgencyTenancyPage').then(page => ({
    default: page.AgencyTenancyPage,
  })),
);
const ApiPage = lazy(() =>
  import('./pages/ApiPage').then(page => ({default: page.ApiPage})),
);
const PersonPage = lazy(() =>
  import('./pages/PersonPage').then(page => ({default: page.PersonPage})),
);
const SignInPage = lazy(() =>
  import('./pages/SignInPage').then(page => ({default: page.SignInPage})),
);
const SecondFactorGate = lazy(() =>
  import('./components/SecondFactorGate').then(part => ({
    default: part.SecondFactorGate,
  })),
);
const SecondFactorSettings = lazy(() =>
  import('./components/SecondFactorSettings').then(part => ({
    default: part.SecondFactorSettings,
  })),
);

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

const AGENCY_ROLES = [
  'caseworker',
  'eligibility_supervisor',
  'vita_preparer',
  'vita_quality_reviewer',
  'vita_site_coordinator',
  'admin',
] as const satisfies readonly StaffUser['role'][];

export default function App() {
  const [location] = useLocation();
  const personRoute = isConsentPath(location);
  if (personRoute)
    return (
      <Suspense fallback={null}>
        <PersonPage />
      </Suspense>
    );
  if (location === '/staff' || location.startsWith('/staff/'))
    return <StaffApp />;
  return (
    <PublicPage>
      <Suspense
        fallback={
          <div className="public-width public-section">
            <Loading label="Loading the page" />
          </div>
        }
      >
        <Switch>
          <Route path="/">
            <HomePage />
          </Route>
          <Route path="/apply">{() => <ApplyPage />}</Route>
          <Route path="/apply/:programCode">
            {params => <ApplyPage initialProgramCode={params.programCode} />}
          </Route>
          <Route path="/developer/api">
            <PartnerApi />
          </Route>
          <Route>
            <PageNotFound />
          </Route>
        </Switch>
      </Suspense>
    </PublicPage>
  );
}

function PartnerApi() {
  usePageTitle('For partners');
  return (
    <div className="public-width public-section">
      <ApiPage />
    </div>
  );
}

function PageNotFound() {
  usePageTitle('Page not found');
  return (
    <div className="public-width public-section">
      <h1 data-testid="heading-page">We could not find that page</h1>
      <p>The address may be old, or the page may have moved.</p>
      <Link className="usa-button" href="/">
        Go to the front page
      </Link>
    </div>
  );
}

function StaffApp() {
  const [location, setLocation] = useLocation();
  const [user, setUser] = useState<StaffUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [serviceAvailable, setServiceAvailable] = useState<boolean | null>(
    null,
  );
  const [healthDetail, setHealthDetail] = useState('');
  useEffect(() => {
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
      '/staff/platform-health': 'Platform health | Partner Portal JAWN',
      '/staff/platform-health/accounts':
        'Platform accounts | Partner Portal JAWN',
      '/staff/platform-health/audit': 'Platform audit | Partner Portal JAWN',
      '/staff/platform-health/agencies':
        'Agency management | Partner Portal JAWN',
      '/staff/owner-setup': 'First owner setup | Partner Portal JAWN',
    };
    document.title = titles[location] || 'Staff | Benefits agency';
  }, [location]);
  async function signOut() {
    try {
      const {authClient} = await import('./auth-client');
      // The portal's own session is the one that opens records, so its answer decides what the person is told.
      await Promise.all([
        authClient.signOut().catch(() => undefined),
        api.signOut(),
      ]);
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
        <Suspense fallback={<Loading label="Loading the page" />}>
          <SecondFactorGate
            user={user}
            onVerified={verified => {
              setUser(verified);
              setSessionError('');
            }}
          />
        </Suspense>
      </Shell>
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
          <SignInPage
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
      <Suspense fallback={<Loading label="Loading the page" />}>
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
          <Route path="/staff">
            {protectedPage(
              current => (
                <Redirect
                  replace
                  to={
                    current.role === 'platform_admin' ||
                    current.role === 'platform_operator'
                      ? '/staff/platform-health'
                      : '/staff/queue'
                  }
                />
              ),
              false,
              ['platform_admin', 'platform_operator', ...AGENCY_ROLES],
            )}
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
              ['platform_admin', 'platform_operator', ...AGENCY_ROLES],
            )}
          </Route>
          <Route path="/staff/correspondence">
            {protectedPage(current => (
              <CorrespondencePage key={current.username} user={current} />
            ))}
          </Route>
          <Route component={NotFound} />
        </Switch>
      </Suspense>
    </Shell>
  );
}
