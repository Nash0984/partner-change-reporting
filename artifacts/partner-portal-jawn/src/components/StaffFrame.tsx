// The frame around every page for signed-in staff: agency name, who is signed in, and a menu that puts the work first.
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {Link, useLocation, useSearch} from 'wouter';
import {formatStaffRole, type StaffUser} from '../api';
import {CatalogContext, useLoadedCatalog} from '../catalog';
import {DEFAULT_PRODUCT_NAME} from '../brand';
import {getCasePages, getStaffMenu} from '../navigation';
import {SiteHeader} from './SiteHeader';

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
      <div className="site-frame site-frame--staff">
        <SiteHeader
          name={scope?.agencyName ?? DEFAULT_PRODUCT_NAME}
          home="/staff"
          homeTestId="link-staff-home"
          demonstration={
            scope?.demonstration
              ? 'The public pages of this site show a made-up agency.'
              : undefined
          }
          menu={
            menu
              ? {
                  id: 'staff-menu',
                  open,
                  toggle: () => setOpen(!open),
                  testId: 'button-staff-menu',
                }
              : undefined
          }
        >
          <div className="site-header__person">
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
          </div>
        </SiteHeader>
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
