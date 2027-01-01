import {Suspense, lazy, useEffect, useState, type ReactNode} from 'react';
import {Link, Redirect, Route, Switch, useLocation} from 'wouter';
import {api, formatStaffRole, type StaffUser} from './api';
import {Loading, PageIntro} from './components';
import {StaffFrame} from './components/StaffFrame';
import {homeFor, mayOpen} from './navigation';
import {responseError} from './useRemote';
import {PublicPage} from './components/PublicPage';
import {usePageTitle} from './catalog';
import {ApplyPage} from './pages/ApplyPage';
import {HomePage} from './pages/HomePage';
import {secondFactorPending} from './secondFactor';
import {ProductBrandingProvider} from './ProductBrandingContext';

// Visitors download the front page and Apply. Every other page loads when it is opened, so a phone on a slow
// connection does not wait for the staff tools.
const QueuePage = lazy(() =>
  import('./pages/QueuePage').then(page => ({default: page.QueuePage})),
);
const ApplicationsPage = lazy(() =>
  import('./pages/ApplicationsPage').then(page => ({
    default: page.ApplicationsPage,
  })),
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
  import('./pages/AuditPages').then(page => ({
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
const PartnerPage = lazy(() =>
  import('./pages/PartnerPage').then(page => ({default: page.PartnerPage})),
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

const isConsentPath = (pathname: string) =>
  pathname === '/consent.html' || pathname === '/consent';

export default function App() {
  return (
    <ProductBrandingProvider>
      <AppContent />
    </ProductBrandingProvider>
  );
}

function AppContent() {
  const [location] = useLocation();
  const personRoute = isConsentPath(location);
  if (location === '/staff' || location.startsWith('/staff/'))
    return <StaffApp />;
  return (
    <PublicPage>
      <Suspense
        fallback={
          <div className="apply">
            <Loading label="Loading the page" />
          </div>
        }
      >
        <Switch>
          {personRoute && (
            <Route>
              <PersonPage />
            </Route>
          )}
          <Route path="/">
            <HomePage />
          </Route>
          <Route path="/apply">{() => <ApplyPage />}</Route>
          <Route path="/apply/:programCode">
            {params => <ApplyPage initialProgramCode={params.programCode} />}
          </Route>
          <Route path="/partner/*?">{() => <PartnerPage />}</Route>
          <Route path="/developer/api">
            <ApiPage />
          </Route>
          <Route>
            <PageNotFound />
          </Route>
        </Switch>
      </Suspense>
    </PublicPage>
  );
}

function PageNotFound() {
  usePageTitle('Page not found');
  return (
    <div className="apply">
      <h1 data-testid="heading-page">We could not find that page</h1>
      <p>The address may be old, or the page may have moved.</p>
      <Link className="usa-button" href="/">
        Go to the front page
      </Link>
    </div>
  );
}

type StaffPageProps = {user: StaffUser};
const STAFF_PAGES: Record<string, (props: StaffPageProps) => ReactNode> = {
  '/staff/queue': ({user}) => <QueuePage user={user} />,
  '/staff/applications': () => <ApplicationsPage />,
  '/staff/monthly-results': ({user}) => <MonthlyPage user={user} />,
  '/staff/eligibility': ({user}) => <EligibilityPage user={user} />,
  '/staff/ex-parte': ({user}) => <ExPartePage user={user} />,
  '/staff/correspondence': ({user}) => <CorrespondencePage user={user} />,
  '/staff/ledger': ({user}) => <LedgerPage user={user} />,
  '/staff/consents': ({user}) => <ConsentsPage user={user} />,
  '/staff/vita/returns': ({user}) => <VitaReturnsPage user={user} />,
  '/staff/vita/certifications': ({user}) => (
    <VitaCertificationsPage user={user} />
  ),
  '/staff/vita-efile': ({user}) => <VitaEfilePage user={user} />,
  '/staff/tax-rules': () => <TaxRulesPage />,
  '/staff/partners': () => <PartnersPage />,
  '/staff/accounts': ({user}) => (
    <AccountsPage currentUsername={user.username} />
  ),
  '/staff/audit': () => <AuditPage />,
  '/staff/platform-health': ({user}) => <PlatformHealthPage user={user} />,
  '/staff/platform-health/agencies': () => <AgencyTenancyPage />,
  '/staff/platform-health/accounts': ({user}) => (
    <PlatformAccountsPage user={user} />
  ),
  '/staff/platform-health/audit': () => <PlatformAuditPage />,
  '/staff/security': ({user}) => <SecondFactorSettings user={user} />,
};

/** The staff page at an address, or why it does not open. */
function StaffPage({user}: StaffPageProps) {
  const [location] = useLocation();
  if (location === '/staff') return <Redirect replace to={homeFor(user)} />;
  const allowed = mayOpen(user, location);
  if (allowed && STAFF_PAGES[location])
    return <div key={user.username}>{STAFF_PAGES[location]({user})}</div>;
  return (
    <>
      <PageIntro
        title={
          allowed === null
            ? 'We could not find that page'
            : 'Your account does not open this page'
        }
      >
        {allowed === null
          ? 'The address may be old, or the page may have moved.'
          : `You are signed in as ${formatStaffRole(user.role).toLowerCase()}. If your work needs this page, ask an administrator.`}
      </PageIntro>
      <Link
        className="usa-button"
        href={homeFor(user)}
        data-testid="link-return-queue"
      >
        Go to your work
      </Link>
    </>
  );
}

function StaffApp() {
  const [location, setLocation] = useLocation();
  const [user, setUser] = useState<StaffUser | null>(null);
  const [state, setState] = useState<'checking' | 'ready' | 'unavailable'>(
    'checking',
  );
  // Why the person has to sign in, or sign in again.
  const [reason, setReason] = useState('');
  useEffect(() => {
    let alive = true;
    async function check() {
      try {
        const health = await api.health();
        if (
          !health.success ||
          /unavailable|disconnected|offline|error/i.test(health.database || '')
        ) {
          if (alive) setState('unavailable');
          return;
        }
      } catch {
        if (alive) setState('unavailable');
        return;
      }
      try {
        const session = await api.staffSession();
        if (alive) setUser(session.user);
      } catch (e) {
        if (alive && (e as {status?: number}).status !== 401)
          setReason(responseError(e));
      }
      if (alive) setState('ready');
    }
    void check();
    const expired = () => {
      setUser(null);
      setReason('Your session ended. Sign in again to go on.');
    };
    window.addEventListener('agency-session-expired', expired);
    return () => {
      alive = false;
      window.removeEventListener('agency-session-expired', expired);
    };
  }, []);

  async function signOut() {
    try {
      // This session opens records, so end it first. Its answer decides what the person is told.
      await api.signOut();
      await import('./auth-client')
        .then(({authClient}) => authClient.signOut())
        .catch(() => undefined);
      setReason('You are signed out.');
    } catch (e) {
      setReason(
        (e as {status?: number}).status === 401
          ? 'Your session had already ended.'
          : 'We could not confirm that you are signed out. Close this browser window before you leave this device.',
      );
    } finally {
      setUser(null);
      setLocation('/staff');
    }
  }
  const signedIn = (next: StaffUser) => {
    setReason('');
    setUser(next);
  };
  const loadingPage = (
    <div className="apply">
      <Loading label="Loading the page" />
    </div>
  );

  // Setting up the first account has its own address and needs no session.
  if (state !== 'ready' || !user || location === '/staff/owner-setup')
    return (
      <PublicPage>
        <Suspense fallback={loadingPage}>
          {state === 'checking' ? (
            loadingPage
          ) : state === 'unavailable' ? (
            <Unavailable />
          ) : location === '/staff/owner-setup' ? (
            <OwnerSetupPage
              onComplete={owner => {
                signedIn(owner);
                setLocation(homeFor(owner));
              }}
            />
          ) : (
            <SignInPage reason={reason} onSuccess={signedIn} />
          )}
        </Suspense>
      </PublicPage>
    );
  // A session with no second factor yet reaches only this screen: the server refuses it everywhere else.
  if (secondFactorPending(user))
    return (
      <StaffFrame user={user} onSignOut={() => void signOut()} menu={false}>
        <Suspense fallback={<Loading label="Loading the page" />}>
          <SecondFactorGate user={user} onVerified={signedIn} />
        </Suspense>
      </StaffFrame>
    );
  return (
    <StaffFrame user={user} onSignOut={() => void signOut()}>
      <Suspense fallback={<Loading label="Loading the page" />}>
        <StaffPage user={user} />
      </Suspense>
    </StaffFrame>
  );
}

function Unavailable() {
  usePageTitle('Staff pages are not available');
  return (
    <div className="apply">
      <h1 data-testid="heading-page">Staff pages are not available</h1>
      <p>
        The portal cannot reach its records right now. Nothing you saved is
        lost.
      </p>
      <button
        type="button"
        className="usa-button"
        onClick={() => window.location.reload()}
      >
        Try again
      </button>
    </div>
  );
}
