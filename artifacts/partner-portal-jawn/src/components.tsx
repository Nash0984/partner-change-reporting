import {
  cloneElement,
  Fragment,
  type HTMLAttributes,
  type InputHTMLAttributes,
  isValidElement,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import {Link} from 'wouter';
import {useLocation} from 'wouter';
import {
  Activity,
  Award,
  BookOpen,
  Building2,
  Calculator,
  ClipboardList,
  FileCheck2,
  FileClock,
  FilePlus2,
  Fingerprint,
  KeyRound,
  LogOut,
  Scale,
  ShieldCheck,
  Users,
  FileCode2,
  Mail,
  Menu,
  X,
} from 'lucide-react';
import {getDesignTheme} from '@workspace/design-tokens';
import {
  api,
  formatStaffRole,
  staffHasVitaAccess,
  type InstanceScope,
  type StaffUser,
} from './api';
import {formatDate, formatDateTime, safeText} from './useRemote';

/** The USWDS basic header: brand on the left, the children (status, sign-out, menu button) on the right. */
export function Masthead({
  homeHref,
  mark,
  title,
  subtitle,
  children,
}: {
  homeHref?: string;
  mark: string;
  title: string;
  subtitle: string;
  children?: ReactNode;
}) {
  const brand = (
    <>
      <span className="app-brand__mark" aria-hidden="true">
        {mark}
      </span>
      <span className="app-brand__text">
        <span className="app-brand__title">{title}</span>
        <span className="app-brand__subtitle">{subtitle}</span>
      </span>
    </>
  );
  return (
    <header className="usa-header usa-header--basic app-header">
      <div className="usa-nav-container app-header__inner">
        <div className="usa-navbar app-navbar">
          <div className="usa-logo app-logo">
            {homeHref ? (
              <Link
                href={homeHref}
                className="app-brand"
                data-testid="link-home"
              >
                {brand}
              </Link>
            ) : (
              <div className="app-brand">{brand}</div>
            )}
          </div>
        </div>
        <div className="app-header__actions">{children}</div>
      </div>
    </header>
  );
}

export function Shell({
  children,
  user,
  onSignOut,
}: {
  children: ReactNode;
  user: StaffUser | null;
  onSignOut: () => void;
}) {
  const [location] = useLocation();
  const [serviceStatus, setServiceStatus] = useState<
    'checking' | 'available' | 'unavailable'
  >('checking');
  const [instanceScope, setInstanceScope] = useState<InstanceScope | null>(
    null,
  );
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => {
    let active = true;
    api
      .health()
      .then(result => {
        if (!active) return;
        setServiceStatus(result.success ? 'available' : 'unavailable');
        if (result.success)
          api
            .eligibilityPrograms()
            .then(catalog => {
              if (active && catalog.instanceScope)
                setInstanceScope(catalog.instanceScope);
            })
            .catch(() => {});
      })
      .catch(() => {
        if (active) setServiceStatus('unavailable');
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    if (!instanceScope?.themeId) {
      delete root.dataset.agencyTheme;
      return;
    }
    const theme = getDesignTheme(instanceScope.themeId);
    const values: Record<string, string> = {
      '--ink': theme.colors.ink,
      '--muted': theme.colors.muted,
      '--line': theme.colors.line,
      '--paper': theme.colors.surface,
      '--wash': theme.colors.bg,
      '--navy': theme.colors.chrome,
      '--chrome-text': theme.colors.chromeText,
      '--chrome-subtle': theme.colors.chromeSubtle,
      '--teal': theme.colors.accent,
      '--teal-dark': theme.colors.accent,
      '--accent-soft': theme.colors.accentSoft,
      '--accent-ink': theme.colors.accentInk,
      '--gold': theme.colors.warm,
      '--warm-bg': theme.colors.warmBg,
      '--warm-ink': theme.colors.warmInk,
      '--error': theme.colors.urgent,
      '--urgent-bg': theme.colors.urgentBg,
      '--success': theme.colors.good,
      '--good-bg': theme.colors.goodBg,
      '--focus': theme.colors.focus,
      '--focus-halo': `${theme.colors.focus}55`,
      '--card-radius': `${theme.radii.card}px`,
      '--button-radius': `${theme.radii.button}px`,
      '--tag-radius': `${theme.radii.tag}px`,
      '--input-radius': `${theme.radii.input}px`,
      '--banner-border-width': `${theme.typography.bannerBorderWidth}px`,
      '--card-border-top-width': `${theme.typography.cardBorderTopWidth}px`,
      '--font-display':
        theme.typography.headingStyle === 'serif'
          ? 'Georgia, "Times New Roman", serif'
          : 'system-ui, -apple-system, "Segoe UI", sans-serif',
    };
    for (const [name, value] of Object.entries(values))
      root.style.setProperty(name, value);
    root.dataset.agencyTheme = theme.id;
    return () => {
      delete root.dataset.agencyTheme;
      for (const name of Object.keys(values)) root.style.removeProperty(name);
    };
  }, [instanceScope?.themeId]);
  useEffect(() => {
    document.getElementById('main')?.focus();
    setNavOpen(false);
  }, [location, user?.username, user?.mustChangePassword]);
  const agencyLinks = [
    {
      href: '/apply',
      label: 'Apply for benefits',
      icon: FilePlus2,
      admin: false,
      publicRoute: true,
    },
    {
      href: '/staff/queue',
      label: 'Review reports',
      icon: ClipboardList,
      admin: false,
      roles: ['admin', 'platform_admin', 'platform_operator'],
      publicRoute: false,
    },
    {
      href: '/staff/ledger',
      label: 'Case ledger',
      icon: Activity,
      admin: false,
      publicRoute: false,
    },
    {
      href: '/staff/monthly-results',
      label: 'Monthly results',
      icon: BookOpen,
      admin: false,
      publicRoute: false,
    },
    {
      href: '/staff/correspondence',
      label: 'Case correspondence',
      icon: Mail,
      admin: false,
      publicRoute: false,
      requiresBenefitProgram: true,
    },
    {
      href: '/staff/eligibility',
      label: 'Eligibility screening',
      icon: Scale,
      admin: false,
      publicRoute: false,
    },
    {
      href: '/staff/ex-parte',
      label: 'Ex parte renewals',
      icon: FileCheck2,
      admin: false,
      publicRoute: false,
    },
    {
      href: '/staff/tax-rules',
      label: 'Tax & policy rules',
      icon: ShieldCheck,
      admin: false,
      roles: ['admin', 'vita_site_coordinator'],
      publicRoute: false,
    },
    {
      href: '/staff/vita-efile',
      label: 'VITA e-file',
      icon: FileCode2,
      admin: false,
      publicRoute: false,
      vita: true,
    },
    {
      href: '/staff/consents',
      label: 'Consents and codes',
      icon: Fingerprint,
      admin: false,
      publicRoute: false,
    },
    {
      href: '/staff/vita/returns',
      label: 'VITA tax returns',
      icon: Calculator,
      admin: false,
      publicRoute: false,
      vita: true,
    },
    {
      href: '/staff/vita/certifications',
      label: 'IRS certifications',
      icon: Award,
      admin: false,
      publicRoute: false,
      vita: true,
    },
    {
      href: '/staff/audit',
      label: 'Audit log',
      icon: FileClock,
      admin: true,
      publicRoute: false,
    },
    {
      href: '/staff/partners',
      label: 'Partners and keys',
      icon: KeyRound,
      admin: true,
      publicRoute: false,
    },
    {
      href: '/staff/security',
      label: 'Sign-in security',
      icon: ShieldCheck,
      admin: false,
      publicRoute: false,
    },
    {
      href: '/staff/accounts',
      label: 'Staff accounts',
      icon: Users,
      admin: true,
      publicRoute: false,
    },
    {
      href: '/developer/api',
      label: 'API directory',
      icon: ShieldCheck,
      admin: false,
      publicRoute: true,
    },
  ];
  const platformLinks = [
    {
      href: '/staff/platform-health',
      label: 'Platform health',
      icon: Activity,
      admin: false,
      roles: ['admin', 'platform_admin', 'platform_operator'],
      publicRoute: false,
    },
    {
      href: '/staff/platform-health/accounts',
      label: 'Platform accounts',
      icon: Users,
      admin: false,
      roles: ['admin', 'platform_admin'],
      publicRoute: false,
    },
    {
      href: '/staff/platform-health/audit',
      label: 'Platform audit',
      icon: FileClock,
      admin: false,
      roles: ['admin', 'platform_admin'],
      publicRoute: false,
    },
    {
      href: '/staff/platform-health/agencies',
      label: 'Agencies',
      icon: Building2,
      admin: false,
      roles: ['admin', 'platform_admin'],
      publicRoute: false,
    },
  ];
  const links = [...agencyLinks, ...platformLinks].filter(item => {
    if (item.publicRoute) return true;
    if ('roles' in item && Array.isArray(item.roles))
      return Boolean(user && item.roles.includes(user.role));
    if (item.admin) return user?.role === 'admin';
    if ('vita' in item && item.vita)
      return Boolean(user && staffHasVitaAccess(user));
    if ('requiresBenefitProgram' in item && item.requiresBenefitProgram) {
      return Boolean(
        user &&
        (user.role === 'admin' ||
          user.programs.some(
            program => program === 'snap' || program === 'medicaid',
          )),
      );
    }
    return item.publicRoute || Boolean(user);
  });
  return (
    <div className="app-frame">
      <a className="usa-skipnav" href="#main">
        Skip to main content
      </a>
      <Masthead
        homeHref={
          user?.role === 'platform_admin' || user?.role === 'platform_operator'
            ? '/staff/platform-health'
            : '/staff/queue'
        }
        mark={(instanceScope?.agencyName || 'B').charAt(0).toUpperCase()}
        title={instanceScope?.agencyName || 'Community partner reporting'}
        subtitle={
          instanceScope?.locked && instanceScope.jurisdictionName
            ? `${instanceScope.jurisdictionName} (${instanceScope.jurisdictionCode}) · secure service`
            : 'Benefits agency · secure service'
        }
      >
        <span
          className={`app-service-state ${serviceStatus}`}
          role="status"
          aria-live="polite"
          data-testid="status-service"
        >
          <i className={`app-state-dot ${serviceStatus}`} aria-hidden="true" />{' '}
          {serviceStatus === 'checking'
            ? 'Checking service'
            : `Service ${serviceStatus}`}
        </span>
        {user && (
          <button
            className="usa-button usa-button--outline usa-button--inverse margin-0"
            type="button"
            onClick={onSignOut}
            data-testid="button-sign-out"
          >
            <LogOut size={14} aria-hidden="true" /> Sign out
          </button>
        )}
        <button
          type="button"
          className="usa-menu-btn app-menu-btn"
          aria-expanded={navOpen}
          aria-controls="staff-navigation"
          onClick={() => setNavOpen(open => !open)}
        >
          {navOpen ? (
            <X size={16} aria-hidden="true" />
          ) : (
            <Menu size={16} aria-hidden="true" />
          )}{' '}
          Menu
        </button>
      </Masthead>
      <div className="grid-container-widescreen desktop:display-flex">
        <aside
          id="staff-navigation"
          className={`app-sidebar desktop:display-block${navOpen ? '' : ' display-none'}`}
          aria-label="Staff navigation"
        >
          <p className="app-nav-caption">Workspace</p>
          <nav aria-label="Workspace">
            <ul className="usa-sidenav">
              {links.map(({href, label, icon: Icon}) => {
                const current =
                  location === href ||
                  (href === '/apply' && location.startsWith('/apply/'));
                return (
                  <li key={href} className="usa-sidenav__item">
                    <Link
                      href={href}
                      className={current ? 'usa-current' : undefined}
                      aria-current={current ? 'page' : undefined}
                      data-testid={`link-nav-${href.split('/').pop()}`}
                    >
                      <Icon
                        className="app-nav-icon"
                        size={17}
                        aria-hidden="true"
                      />
                      <span>{label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="app-sidebar__foot">
            {user ? (
              <>
                <strong>{user.displayName}</strong>
                <br />
                {formatStaffRole(user.role)}
                {user.role === 'platform_admin' ||
                user.role === 'platform_operator'
                  ? ' · Platform access'
                  : ` · ${user.programs.map(x => x.toUpperCase()).join(', ') || 'No programs'}`}
              </>
            ) : (
              'Access is limited to authorized users.'
            )}
          </div>
        </aside>
        <main
          id="main"
          className="app-main padding-y-4 padding-x-2 tablet:padding-x-4"
          tabIndex={-1}
        >
          <div className="maxw-desktop-lg margin-x-auto">{children}</div>
        </main>
      </div>
    </div>
  );
}

export function PageIntro({
  eyebrow,
  title,
  children,
  actions,
}: {
  eyebrow: string;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="page-intro">
      <div>
        <p className="app-eyebrow">{eyebrow}</p>
        <h1 data-testid="heading-page">{title}</h1>
        {children && <p>{children}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}
export function Panel({
  title,
  subtitle,
  children,
  action,
  testId,
}: {
  title?: string;
  subtitle?: string;
  children: ReactNode;
  action?: ReactNode;
  testId?: string;
}) {
  return (
    <section className="usa-card app-panel" data-testid={testId}>
      <div className="usa-card__container">
        {(title || subtitle || action) && (
          <div className="usa-card__header">
            <div className="app-panel__head">
              <div>
                {title && <h2 className="usa-card__heading">{title}</h2>}
                {subtitle && <p>{subtitle}</p>}
              </div>
              {action}
            </div>
          </div>
        )}
        <div className="usa-card__body">{children}</div>
      </div>
    </section>
  );
}
/** A USWDS card for one record in a list: the article is the item, its content is the card body. */
export function Card({
  children,
  ...article
}: {children: ReactNode} & Omit<HTMLAttributes<HTMLElement>, 'className'>) {
  return (
    <article className="usa-card app-card" {...article}>
      <div className="usa-card__container">
        <div className="usa-card__body">{children}</div>
      </div>
    </article>
  );
}
export function Notice({
  children,
  tone = 'info',
  testId,
  silent = false,
}: {
  children: ReactNode;
  tone?: 'info' | 'success' | 'error' | 'warning';
  testId?: string;
  /** A fixed note on the page, not a message that appears after an action: no live-region role. */
  silent?: boolean;
}) {
  return (
    <div
      className={`usa-alert usa-alert--${tone} usa-alert--slim`}
      role={silent ? undefined : tone === 'error' ? 'alert' : 'status'}
      aria-live={silent ? undefined : tone === 'error' ? 'assertive' : 'polite'}
      data-testid={testId}
    >
      <div className="usa-alert__body">
        <div className="usa-alert__text">{children}</div>
      </div>
    </div>
  );
}
export function Loading({label = 'Loading records'}: {label?: string}) {
  return (
    <div
      role="status"
      aria-label={label}
      aria-busy="true"
      data-testid="state-loading"
    >
      <div className="app-skeleton wide" />
      <div className="app-skeleton wide" />
      <div className="app-skeleton short" />
    </div>
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="usa-summary-box" data-testid="state-empty">
      <div className="usa-summary-box__body">
        <p className="usa-summary-box__heading">{title}</p>
        {children && <div className="usa-summary-box__text">{children}</div>}
      </div>
    </div>
  );
}

const CONTROL_CLASS: Record<string, string> = {
  input: 'usa-input',
  select: 'usa-select',
  textarea: 'usa-textarea',
};
const NON_TEXT_INPUT = new Set(['checkbox', 'radio', 'file', 'range']);

export function Field({
  label,
  hint,
  children,
  wide,
  error,
  errorId,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  wide?: boolean;
  /** An error for this field, shown under the control with the given id. */
  error?: string;
  errorId?: string;
}) {
  const generated = useId();
  const own = isValidElement<{id?: string}>(children)
    ? children.props.id
    : undefined;
  const id = own || generated;
  return (
    <div className={`usa-form-group app-field${wide ? ' wide' : ''}`}>
      <label className="usa-label" htmlFor={id}>
        {label}
      </label>
      {hint && (
        <div className="usa-hint" id={`${id}-hint`}>
          {hint}
        </div>
      )}
      {childrenWithId(children, id, hint ? `${id}-hint` : undefined)}
      {error && (
        <span className="usa-error-message" id={errorId} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
function childrenWithId(children: ReactNode, id: string, describedBy?: string) {
  if (
    !isValidElement<{
      id?: string;
      className?: string;
      type?: string;
      'aria-describedby'?: string;
    }>(children)
  )
    return children;
  const control =
    typeof children.type === 'string' &&
    !NON_TEXT_INPUT.has(children.props.type ?? '')
      ? CONTROL_CLASS[children.type]
      : undefined;
  return cloneElement(children, {
    id: children.props.id || id,
    className:
      [control, 'maxw-full', children.props.className]
        .filter(Boolean)
        .join(' ') || undefined,
    'aria-describedby':
      [children.props['aria-describedby'], describedBy]
        .filter(Boolean)
        .join(' ') || undefined,
  });
}

/** A USWDS checkbox or radio: the input, then its label, joined by a generated id. */
export function Check({
  children,
  type = 'checkbox',
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'className'> & {
  children: ReactNode;
}) {
  const id = useId();
  const block = type === 'radio' ? 'usa-radio' : 'usa-checkbox';
  return (
    <div className={block}>
      <input className={`${block}__input`} id={id} type={type} {...input} />
      <label className={`${block}__label`} htmlFor={id}>
        {children}
      </label>
    </div>
  );
}

const TAG_TONE: Record<string, string> = {
  pending: 'bg-warning text-ink',
  warning: 'bg-warning text-ink',
  approved: 'bg-success-darker',
  active: 'bg-success-darker',
  ok: 'bg-success-darker',
  returned: 'bg-error-dark',
  suspended: 'bg-error-dark',
  inactive: 'bg-error-dark',
  bad: 'bg-error-dark',
};
/** The USWDS tag class for a status word such as active, pending or returned. */
export function tagClass(tone?: string): string {
  return ['usa-tag', TAG_TONE[tone ?? '']].filter(Boolean).join(' ');
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
  danger = true,
  confirmDisabled = false,
  children,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  danger?: boolean;
  /** Keeps the confirm button off until the form inside is filled in. */
  confirmDisabled?: boolean;
  /** Fields the person fills in before confirming, such as a reason. */
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    ref.current
      ?.querySelector<HTMLElement>('textarea, input, select, button')
      ?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);
  return (
    <div className="usa-modal-wrapper is-visible">
      <div
        className="usa-modal-overlay"
        onMouseDown={e => {
          if (e.target === e.currentTarget) onCancel();
        }}
      >
        <section
          className="usa-modal"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
          aria-describedby="confirm-description"
          tabIndex={-1}
          ref={ref}
          onKeyDown={e => {
            if (e.key === 'Escape') onCancel();
            if (e.key === 'Tab' && ref.current) {
              const controls = Array.from(
                ref.current.querySelectorAll<HTMLElement>(
                  'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled])',
                ),
              );
              const first = controls[0];
              const last = controls[controls.length - 1];
              if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last?.focus();
              } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first?.focus();
              }
            }
          }}
          data-testid="dialog-confirm"
        >
          <div className="usa-modal__content">
            <div className="usa-modal__main">
              <h2 className="usa-modal__heading" id="confirm-title">
                {title}
              </h2>
              <p id="confirm-description">{description}</p>
              {children}
              <div className="usa-modal__footer">
                <ul className="usa-button-group">
                  <li className="usa-button-group__item">
                    <button
                      className="usa-button usa-button--outline"
                      onClick={onCancel}
                      type="button"
                      data-testid="button-cancel-confirm"
                    >
                      Cancel
                    </button>
                  </li>
                  <li className="usa-button-group__item">
                    <button
                      className={`usa-button${danger ? ' usa-button--secondary' : ''}`}
                      onClick={onConfirm}
                      type="button"
                      disabled={confirmDisabled}
                      data-testid="button-confirm"
                    >
                      {confirmLabel}
                    </button>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
export function ErrorState({
  message,
  retry,
}: {
  message: string;
  retry: () => void;
}) {
  return (
    <Notice tone="error">
      <span>{message}</span>{' '}
      <button
        type="button"
        className="usa-button usa-button--unstyled"
        onClick={retry}
        data-testid="button-retry"
      >
        Try again
      </button>
    </Notice>
  );
}
export function DateText({value}: {value?: string | null}) {
  if (!value) return <>Not recorded</>;
  return <time dateTime={value}>{formatDate(value)}</time>;
}

/**
 * Text such as a username, actor or action code with a line-break opportunity after each separator, so a narrow
 * column wraps it between its parts instead of inside a word.
 */
export function breakAfter(text: string, separators: string) {
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (separators.includes(text[i])) {
      parts.push(text.slice(start, i + 1));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part, i) => (
    <Fragment key={i}>
      {part}
      {i < parts.length - 1 && <wbr />}
    </Fragment>
  ));
}

/**
 * Audit entries as a table that fits its panel: the time and actor share a column, the action carries its details,
 * and the entry hash wraps. On phones each entry stacks into labeled lines.
 */
export function AuditEntriesTable({
  entries,
  detailsLabel,
  testId,
}: {
  entries: Array<Record<string, unknown>>;
  detailsLabel: string;
  testId?: string;
}) {
  return (
    <div className="usa-table-container--scrollable" tabIndex={0}>
      <table
        className="usa-table usa-table--borderless usa-table--stacked audit-table"
        data-testid={testId}
      >
        <thead>
          <tr>
            <th>Time and actor</th>
            <th>Action</th>
            <th>Entry hash</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry, index) => {
            const id = safeText(entry.id, String(index));
            const at = safeText(entry.at, '');
            return (
              <tr key={id} data-testid={testId ? `row-audit-${id}` : undefined}>
                <td data-label="Time and actor">
                  {at ? (
                    <time dateTime={at}>{formatDateTime(at)}</time>
                  ) : (
                    'Not recorded'
                  )}
                  <br />
                  <span className="mono parts text-base-dark">
                    {breakAfter(safeText(entry.actor), ':.')}
                  </span>
                </td>
                <td data-label="Action">
                  <span className="mono parts">
                    {breakAfter(safeText(entry.action), '_')}
                  </span>
                  <details className="audit-detail">
                    <summary>{detailsLabel}</summary>
                    <pre className="mono">
                      {JSON.stringify(entry.detail ?? entry, null, 2)}
                    </pre>
                  </details>
                </td>
                <td data-label="Entry hash" className="mono audit-hash">
                  {safeText(entry.entryHash)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
