// The front page for visitors: what the portal helps with, and one clear way in for each kind of person.
import {Link} from 'wouter';
import {ErrorState, Loading} from '../components';
import {useCatalog, usePageTitle} from '../components/PublicPage';
import {PUBLIC_BENEFITS_URL} from '../brand';
import {programWords} from '../programWords';

const PROGRAMS_SHOWN = 9;

export function HomePage() {
  const catalog = useCatalog();
  const scope = catalog.data?.instanceScope ?? null;
  const demonstration = Boolean(scope?.demonstration);
  const applicationAvailable =
    Boolean(scope?.agencyKey) && !catalog.loading && !catalog.error;
  const programs = catalog.data?.programs ?? [];
  const shown = programs.slice(0, PROGRAMS_SHOWN);
  const availabilityMessage = catalog.loading
    ? 'Checking whether this portal can take applications. For help now, visit USA.gov benefits.'
    : catalog.error
      ? 'We could not check whether this portal accepts applications. For help now, visit USA.gov benefits.'
      : 'No benefits agency uses this site yet, so it does not ask for or save your information. To find help now, visit USA.gov benefits.';
  usePageTitle('Home');
  return (
    <>
      <section className="public-hero">
        <div className="public-width">
          <h1 data-testid="heading-page">
            Find help with food, health care and bills
          </h1>
          {demonstration && (
            <p className="public-hero__demo-label">Demonstration</p>
          )}
          <p>
            {applicationAvailable
              ? 'Answer a few questions once. See which programs may help your household, and why.'
              : availabilityMessage}
          </p>
          {applicationAvailable ? (
            <Link
              className="public-hero__start"
              href="/apply"
              data-testid="link-start-apply"
            >
              {demonstration ? 'Try it with made-up answers' : 'Start'}
            </Link>
          ) : (
            <a
              className="public-hero__start"
              href={PUBLIC_BENEFITS_URL}
              data-testid="link-find-benefits"
            >
              Find benefits on USA.gov
            </a>
          )}
          {applicationAvailable && (
            <p className="public-hero__note">
              You do not need an account to start.
            </p>
          )}
          <Link className="public-hero__partner-link" href="/developer/api">
            Community organizations: reporting guide
          </Link>
        </div>
      </section>

      <section
        className="public-section public-section--wash public-section--partner-reporting"
        aria-labelledby="community-partner-heading"
      >
        <div className="public-width">
          <h2 id="community-partner-heading">Community partner reporting</h2>
          <p>
            Agency-approved organizations send signed work-activity
            certifications and exemption claims from their own system. The
            person must give consent, and agency staff review each report.
          </p>
          <p>
            Partner account holders sign in and check report status in the
            Partner tab of the Benefits Companion mobile app. Reports are sent
            from the organization’s system, not through a form on this site.
          </p>
          <p>
            <Link href="/developer/api">
              Read the community partner reporting guide
            </Link>
          </p>
        </div>
      </section>

      {catalog.error ? (
        <section className="public-width public-section">
          <h2>Program information is unavailable</h2>
          <ErrorState message={catalog.error} retry={catalog.reload} />
        </section>
      ) : catalog.loading ? (
        <section className="public-width public-section">
          <Loading label="Loading programs" />
        </section>
      ) : applicationAvailable ? (
        <section className="public-width public-section">
          <h2>What you can check</h2>
          <ul className="program-tiles" data-testid="list-home-programs">
            {shown.map(program => {
              const words = programWords(program);
              return (
                <li key={program.code}>
                  <Link href={`/apply/${encodeURIComponent(program.code)}`}>
                    <strong>{words.name}</strong>
                    <span>{words.helps}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {programs.length > shown.length && (
            <p>
              <Link href="/apply">See all {programs.length} programs</Link>
            </p>
          )}
        </section>
      ) : null}

      <section className="public-section public-section--wash">
        <div className="public-width">
          <h2>For residents and agency staff</h2>
          <ul className="public-doors">
            <li>
              <h3>
                <Link href="/consent">See your case</Link>
              </h3>
              <p>
                If you get SNAP or Medicaid, see what the agency needs from you
                and the last day to answer. You also choose who can share about
                you.
              </p>
            </li>
            <li>
              <h3>
                <Link href="/staff">Sign in as staff</Link>
              </h3>
              <p>Review reports, renewals and applications for your agency.</p>
            </li>
          </ul>
        </div>
      </section>
    </>
  );
}
