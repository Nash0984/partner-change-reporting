// The frame around every page for signed-in staff: agency name, who is signed in, and a menu that puts the work first.
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {Link, useLocation, useSearch} from 'wouter';
import {formatStaffRole, type StaffUser} from '../api';
import {CatalogContext, useLoadedCatalog} from '../catalog';
import {DEFAULT_PRODUCT_NAME} from '../brand';
import {JawnWordmark} from '../JawnWordmark';
import {getCasePages, getStaffMenu} from '../navigation';

export function StaffFrame({
  children,
  user,
  onSignOut,
  menu = true,
}: {
  children: ReactNode;
  user: StaffUser;
  onSignOut: () => void;
  /** Off until the second sign-in step is done, because no page opens before that. */
  menu?: boolean;
}) {
  const [location] = useLocation();
  const search = useSearch();
  const catalog = useLoadedCatalog();
  const scope = catalog.data?.instanceScope ?? null;
  const [open, setOpen] = useState(false);
  // Moving to another page starts at its top and tells a screen reader. The first page needs neither.
  const place = `${location}?${search}`;
  const shown = useRef(place);
  useEffect(() => {
    if (shown.current === place) return;
    shown.current = place;
    setOpen(false);
    window.scrollTo(0, 0);
    document.getElementById('main')?.focus({preventScroll: true});
  }, [place]);
  const onCasePage = getCasePages(user).some(({href}) => href === location);
  return (
    <CatalogContext.Provider value={catalog}>
      <div className="staff-frame">
        <a className="usa-skipnav" href="#main">
          Skip to main content
        </a>
        <header className="staff-header">
          {scope?.demonstration && (
            <p className="public-demonstration">
              <strong>Demonstration.</strong> The public pages of this site show
              a made-up agency.
            </p>
          )}
          <div className="staff-header__inner">
            <div className="staff-header__brand">
              <Link
                href="/staff"
                className="staff-header__name"
                data-testid="link-staff-home"
              >
                {scope?.agencyName ?? DEFAULT_PRODUCT_NAME} <span>Staff</span>
              </Link>
              <JawnWordmark productName="Partner" />
            </div>
            <div className="staff-header__person">
              <span data-testid="text-signed-in-as">
                {user.displayName}, {formatStaffRole(user.role).toLowerCase()}
              </span>
              <button
                className="usa-button usa-button--unstyled"
                type="button"
                onClick={onSignOut}
                data-testid="button-sign-out"
              >
                Sign out
              </button>
              {menu && (
                <button
                  type="button"
                  className="usa-button staff-menu-button"
                  aria-expanded={open}
                  aria-controls="staff-menu"
                  onClick={() => setOpen(!open)}
                  data-testid="button-staff-menu"
                >
                  Menu
                </button>
              )}
            </div>
          </div>
        </header>
        <div className="staff-body">
          {menu && (
            <nav
              id="staff-menu"
              className={open ? 'staff-menu staff-menu--open' : 'staff-menu'}
              aria-label="Staff"
            >
              {getStaffMenu(user).map(({title, items}) => (
                <div key={title}>
                  <h2>{title}</h2>
                  <ul>
                    {items.map(({href, label}) => {
                      const current =
                        location === href ||
                        (label === 'Find a case' && onCasePage);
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
                </div>
              ))}
            </nav>
          )}
          <main id="main" className="staff-main" tabIndex={-1}>
            {children}
          </main>
        </div>
      </div>
    </CatalogContext.Provider>
  );
}
