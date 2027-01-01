// The frame around every page that needs no staff account: header, demonstration strip, main column and footer.
import {useEffect, useRef, type ReactNode} from 'react';
import {Link, useLocation} from 'wouter';
import {CatalogContext, useLoadedCatalog} from '../catalog';
import {DEFAULT_PRODUCT_NAME} from '../brand';
import {JawnWordmark} from '../JawnWordmark';

const LINKS = [
  {href: '/apply', label: 'Apply'},
  {href: '/consent', label: 'Your case'},
  {href: '/developer/api', label: 'Community partners'},
  {href: '/staff', label: 'Staff sign in'},
];

export function PublicPage({children}: {children: ReactNode}) {
  const [location] = useLocation();
  const catalog = useLoadedCatalog();
  const scope = catalog.data?.instanceScope ?? null;
  // Moving to another page starts at its top and tells a screen reader. The first page needs neither.
  const shown = useRef(location);
  useEffect(() => {
    if (shown.current === location) return;
    shown.current = location;
    window.scrollTo(0, 0);
    document.getElementById('main')?.focus({preventScroll: true});
  }, [location]);
  const name = scope?.agencyName || DEFAULT_PRODUCT_NAME;
  return (
    <CatalogContext.Provider value={catalog}>
      <div className="public-frame">
        <a className="usa-skipnav" href="#main">
          Skip to main content
        </a>
        <header className="public-header">
          {scope?.demonstration && (
            <p
              className="public-demonstration"
              data-testid="strip-demonstration"
            >
              <strong>Demonstration.</strong> This agency is made up. Nothing
              you enter is saved.
            </p>
          )}
          <div className="public-width public-header__inner">
            <div className="public-header__brand">
              <Link
                href="/"
                className="public-header__name"
                data-testid="link-home"
              >
                {name ?? <span className="usa-sr-only">Home</span>}
              </Link>
              <JawnWordmark productName="Partner" />
            </div>
            <nav aria-label="Main">
              <ul className="public-nav">
                {LINKS.map(({href, label}) => {
                  const current =
                    location === href || location.startsWith(`${href}/`);
                  return (
                    <li key={href}>
                      <Link
                        href={href}
                        aria-current={current ? 'page' : undefined}
                        data-testid={`link-nav-${href.split('/').pop()}`}
                      >
                        {label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </div>
        </header>
        <main id="main" className="public-main" tabIndex={-1}>
          {children}
        </main>
        <footer className="public-footer">
          <div className="public-width">
            {scope?.demonstration ? (
              <p>
                This site shows how a benefits agency could use the portal. To
                apply for real, go to{' '}
                <a href="https://www.usa.gov/benefits">USA.gov benefits</a>.
              </p>
            ) : (
              <p>
                You have the right to apply for any program, even if you are not
                sure you qualify.
              </p>
            )}
          </div>
        </footer>
      </div>
    </CatalogContext.Provider>
  );
}
