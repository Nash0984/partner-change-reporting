import {
  cloneElement,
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
} from 'lucide-react';
import {getDesignTheme} from '@workspace/design-tokens';
import {
  api,
  formatStaffRole,
  staffHasVitaAccess,
  type InstanceScope,
  type StaffUser,
} from './api';
import {formatDate} from './useRemote';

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
  const [centralMode, setCentralMode] = useState(false);
  useEffect(() => {
    let active = true;
    api
      .health()
      .then(result => {
        if (!active) return;
        const isCentral = result.mode === 'central';
        setServiceStatus(result.success ? 'available' : 'unavailable');
        setCentralMode(isCentral);
        if (result.success && !isCentral)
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
    if (centralMode || !instanceScope?.themeId) {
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
  }, [centralMode, instanceScope?.themeId]);
  useEffect(() => {
    document.getElementById('main')?.focus();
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
      publicRoute: false,
    },
    {
      href: '/staff/platform-health/accounts',
      label: 'Platform accounts',
      icon: Users,
      admin: true,
      publicRoute: false,
    },
    {
      href: '/staff/platform-health/audit',
      label: 'Platform audit',
      icon: FileClock,
      admin: true,
      publicRoute: false,
    },
    {
      href: '/staff/platform-health/agencies',
      label: 'Agencies',
      icon: Building2,
      admin: true,
      publicRoute: false,
    },
  ];
  const links = (centralMode ? platformLinks : agencyLinks).filter(item => {
    if (centralMode)
      return (
        item.publicRoute ||
        Boolean(user && (!item.admin || user.role === 'platform_admin'))
      );
    if (item.admin) return user?.role === 'admin';
    if ('roles' in item && Array.isArray(item.roles))
      return Boolean(user && item.roles.includes(user.role));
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
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <header className="masthead">
        <Link
          href="/staff/queue"
          className="brand-lockup"
          data-testid="link-home"
        >
          <span className="brand-mark" aria-hidden="true">
            {(centralMode ? 'P' : instanceScope?.agencyName || 'B')
              .charAt(0)
              .toUpperCase()}
          </span>
          <span>
            <span className="brand-title">
              {centralMode
                ? 'Partner Change Reporting'
                : instanceScope?.agencyName || 'Community partner reporting'}
            </span>
            <span className="brand-subtitle">
              {centralMode
                ? 'Central platform · secure operations'
                : instanceScope?.locked && instanceScope.jurisdictionName
                  ? `${instanceScope.jurisdictionName} (${instanceScope.jurisdictionCode}) · secure service`
                  : 'Benefits agency · secure service'}
            </span>
          </span>
        </Link>
        <div className="mast-actions">
          <span
            className={`service-state ${serviceStatus}`}
            role="status"
            aria-live="polite"
            data-testid="status-service"
          >
            <i className={`state-dot ${serviceStatus}`} aria-hidden="true" />{' '}
            {serviceStatus === 'checking'
              ? `Checking ${centralMode ? 'platform' : 'agency'} service`
              : `${centralMode ? 'Platform' : 'Agency'} service ${serviceStatus}`}
          </span>
          {user && (
            <button
              className="user-button"
              type="button"
              onClick={onSignOut}
              data-testid="button-sign-out"
            >
              <LogOut size={14} aria-hidden="true" /> Sign out
            </button>
          )}
        </div>
      </header>
      <div className="workspace">
        <aside className="sidebar" aria-label="Staff navigation">
          <p className="nav-caption">
            {centralMode ? 'Central platform' : 'Workspace'}
          </p>
          <nav className="nav-list">
            {links.map(({href, label, icon: Icon}) => (
              <Link
                key={href}
                href={href}
                className="nav-link"
                aria-current={
                  location === href ||
                  (href === '/apply' && location.startsWith('/apply/'))
                    ? 'page'
                    : undefined
                }
                data-testid={`link-nav-${href.split('/').pop()}`}
              >
                <Icon className="nav-icon" size={17} aria-hidden="true" />
                <span>{label}</span>
              </Link>
            ))}
          </nav>
          <div className="sidebar-foot">
            {user ? (
              <>
                <strong>{user.displayName}</strong>
                <br />
                {formatStaffRole(user.role)}
                {centralMode
                  ? ' · Central access'
                  : ` · ${user.programs.map(x => x.toUpperCase()).join(', ') || 'No programs'}`}
              </>
            ) : (
              `Access is limited to authorized ${centralMode ? 'platform' : 'agency'} users.`
            )}
          </div>
        </aside>
        <main id="main" className="content" tabIndex={-1}>
          <div className="content-inner">{children}</div>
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
        <p className="eyebrow">{eyebrow}</p>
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
    <section className="panel" data-testid={testId}>
      {(title || subtitle || action) && (
        <div className="panel-head">
          <div>
            {title && <h2>{title}</h2>}
            {subtitle && <p>{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
export function Notice({
  children,
  tone = 'info',
  testId,
}: {
  children: ReactNode;
  tone?: 'info' | 'success' | 'error' | 'warning';
  testId?: string;
}) {
  return (
    <div
      className={`status ${tone}`}
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      data-testid={testId}
    >
      {children}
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
      <div className="skeleton wide" />
      <div className="skeleton wide" />
      <div className="skeleton short" />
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
    <div className="empty-state" data-testid="state-empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}
export function Field({
  label,
  hint,
  children,
  wide,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const id = useId();
  return (
    <div className={`field${wide ? ' wide' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {hint && <small id={`${id}-hint`}>{hint}</small>}
      {childrenWithId(children, id, hint ? `${id}-hint` : undefined)}
    </div>
  );
}
function childrenWithId(children: ReactNode, id: string, describedBy?: string) {
  if (!isValidElement<{id?: string; 'aria-describedby'?: string}>(children))
    return children;
  return cloneElement(children, {
    id: children.props.id || id,
    'aria-describedby':
      [children.props['aria-describedby'], describedBy]
        .filter(Boolean)
        .join(' ') || undefined,
  });
}
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
  danger = true,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  danger?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <section
        className="dialog"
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
                'button:not([disabled])',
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
        <h2 id="confirm-title">{title}</h2>
        <p id="confirm-description">{description}</p>
        <div className="dialog-actions">
          <button
            className="button secondary"
            onClick={onCancel}
            type="button"
            data-testid="button-cancel-confirm"
          >
            Cancel
          </button>
          <button
            className={`button${danger ? ' danger' : ''}`}
            onClick={onConfirm}
            type="button"
            data-testid="button-confirm"
          >
            {confirmLabel}
          </button>
        </div>
      </section>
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
        className="button-link"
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
