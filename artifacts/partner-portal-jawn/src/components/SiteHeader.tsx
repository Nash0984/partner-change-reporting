// The header on every page: the agency's name, the JAWN mark, and on a small screen the button that opens the menu.
import {type ReactNode} from 'react';
import {Link} from 'wouter';
import {JawnWordmark} from '../JawnWordmark';

export function SiteHeader({
  name,
  home,
  homeTestId,
  demonstration,
  menu,
  children,
}: {
  name: ReactNode;
  /** Where the agency's name goes. */
  home: string;
  homeTestId: string;
  /** What a visitor must know when the agency is made up. */
  demonstration?: string;
  /** The menu that the button opens, or none when there is nowhere to go yet. */
  menu?: {id: string; open: boolean; toggle: () => void; testId: string};
  /** Who is signed in, or the menu itself. */
  children?: ReactNode;
}) {
  return (
    <>
      <a className="usa-skipnav" href="#main">
        Skip to main content
      </a>
      <header className="site-header">
        {demonstration && (
          <p className="site-demonstration" data-testid="strip-demonstration">
            <strong>Demonstration.</strong> {demonstration}
          </p>
        )}
        <div className="site-width site-header__inner">
          <div className="site-header__brand">
            <Link
              href={home}
              className="site-header__name"
              data-testid={homeTestId}
            >
              {name ?? <span className="usa-sr-only">Home</span>}
            </Link>
            <JawnWordmark productName="Partner" />
          </div>
          {menu && (
            <button
              type="button"
              className="usa-button site-menu-button"
              aria-expanded={menu.open}
              aria-controls={menu.id}
              onClick={menu.toggle}
              data-testid={menu.testId}
            >
              Menu
            </button>
          )}
          {children}
        </div>
      </header>
    </>
  );
}
