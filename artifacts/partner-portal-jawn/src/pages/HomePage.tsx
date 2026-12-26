// The front page for visitors: what the portal helps with, and one clear way in for each kind of person.
import {Link} from 'wouter';
import {ErrorState, Loading} from '../components';
import {useCatalog, usePageTitle} from '../components/PublicPage';
import {programWords} from '../programWords';

const PROGRAMS_SHOWN = 9;

export function HomePage() {
  const catalog = useCatalog();
  const scope = catalog.data?.instanceScope ?? null;
  const demonstration = Boolean(scope?.demonstration);
  const programs = catalog.data?.programs ?? [];
  const shown = programs.slice(0, PROGRAMS_SHOWN);
  usePageTitle('Home');
  return (
    <>
      <section className="public-hero">
        <div className="public-width">
          <h1 data-testid="heading-page">
            Find help with food, health care and bills
          </h1>
          <p>
            Answer a few questions once. See which programs may help your
            household, and why.
          </p>
          <Link
            className="public-hero__start"
            href="/apply"
            data-testid="link-start-apply"
          >
            {demonstration ? 'Try it with made-up answers' : 'Start'}
          </Link>
          <p className="public-hero__note">
            You do not need an account to start.
          </p>
        </div>
      </section>

      <section className="public-width public-section">
        <h2>What you can check</h2>
        {catalog.error ? (
          <ErrorState message={catalog.error} retry={catalog.reload} />
        ) : catalog.loading ? (
          <Loading label="Loading programs" />
        ) : (
          <>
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
          </>
        )}
      </section>

      <section className="public-section public-section--wash">
        <div className="public-width">
          <h2>More you can do here</h2>
          <ul className="public-doors">
            <li>
              <h3>
                <Link href="/consent">Choose who can share about you</Link>
              </h3>
              <p>
                An employer, school or community group can tell the agency about
                your work or activities, but only if you say yes. You can stop
                it at any time.
              </p>
            </li>
            <li>
              <h3>
                <Link href="/developer/api">Report for people you help</Link>
              </h3>
              <p>
                Community partners can send signed reports of work, training and
                volunteer hours. People then have less paperwork to send in.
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
