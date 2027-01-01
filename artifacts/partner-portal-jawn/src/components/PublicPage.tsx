// The frame around every page that needs no staff account: header, demonstration strip, main column and footer.
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {Link, useLocation} from 'wouter';
import {CatalogContext, useLoadedCatalog} from '../catalog';
import {DEFAULT_PRODUCT_NAME} from '../brand';
import {SiteHeader} from './SiteHeader';

const LINKS: {href: string; label: string; also?: string}[] = [
  {href: '/apply', label: 'Apply'},
  {href: '/consent', label: 'Your case'},
  {href: '/partner', label: 'Community partners', also: '/developer/api'},
  {href: '/staff', label: 'Staff sign in'},
];

export function PublicPage({children}: {children: ReactNode}) {
  const [location] = useLocation();
  const catalog = useLoadedCatalog();
  const scope = catalog.data?.instanceScope ?? null;
  // Moving to another page starts at its top and tells a screen reader. The first page needs neither.
  const shown = useRef(location);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (shown.current === location) return;
    shown.current = location;
    setOpen(false);
    window.scrollTo(0, 0);
    document.getElementById('main')?.focus({preventScroll: true});
  }, [location]);
  const name = scope?.agencyName || DEFAULT_PRODUCT_NAME;
  return (
    <CatalogContext.Provider value={catalog}>
      <div className="site-frame">
        <SiteHeader
          name={name}
          home="/"
          homeTestId="link-home"
          demonstration={
            scope?.demonstration
              ? 'This agency is made up. Nothing you enter is saved.'
              : undefined
          }
          menu={{
            id: 'site-menu',
            open,
            toggle: () => setOpen(!open),
            testId: 'button-site-menu',
          }}
        >
          <nav
            id="site-menu"
            className={open ? 'site-nav site-nav--open' : 'site-nav'}
            aria-label="Main"
          >
            <ul>
              {LINKS.map(({href, label, also}) => {
                const current =
                  location === href ||
                  location === also ||
                  location.startsWith(`${href}/`);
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
        </SiteHeader>
        <main id="main" className="site-main" tabIndex={-1}>
          {children}
        </main>
        <footer className="site-footer">
          <div className="site-width">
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
