// The front page for visitors: what the portal helps with, and one clear way in for each kind of person.
import {Link} from 'wouter';
import {ErrorState, Loading} from '../components';
import {useCatalog, usePageTitle} from '../catalog';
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
        <div className="site-width">
          <h1 data-testid="heading-page">
            Find help with food, health care and bills
          </h1>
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
        </div>
      </section>

      {catalog.error ? (
        <section className="site-width public-section">
          <h2>Program information is unavailable</h2>
          <ErrorState message={catalog.error} retry={catalog.reload} />
        </section>
      ) : catalog.loading ? (
        <section className="site-width public-section">
          <Loading label="Loading programs" />
        </section>
      ) : applicationAvailable ? (
        <section className="site-width public-section">
          <h2>What you can check</h2>
          <ul className="link-cards" data-testid="list-home-programs">
            {shown.map(program => {
              const words = programWords(program);
              return (
                <li key={program.code}>
                  <Link href={`/apply/${encodeURIComponent(program.code)}`}>
                    {words.name}
                  </Link>
                  <p>{words.helps}</p>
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
        <div className="site-width">
          <h2>Already working with the agency?</h2>
          <ul className="link-cards">
            <li>
              <Link href="/consent">See your case</Link>
              <p>
                If you get SNAP or Medicaid, see what the agency needs from you
                and the last day to answer.
              </p>
            </li>
            <li>
              <Link href="/partner">Community partners</Link>
              <p>
                Send the hours of a person you help, or learn how to become a
                partner.
              </p>
            </li>
            <li>
              <Link href="/staff">Staff sign in</Link>
              <p>Review reports, renewals and applications.</p>
            </li>
          </ul>
        </div>
      </section>
    </>
  );
}
