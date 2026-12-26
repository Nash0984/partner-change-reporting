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
} from 'react';
import {usePageTitle} from './catalog';
import {formatDate, formatDateTime, safeText} from './useRemote';

export function PageIntro({
  title,
  children,
  actions,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  usePageTitle(title);
  return (
    <div className="page-intro">
      <div>
        <h1 data-testid="heading-page">{title}</h1>
        {children && <p>{children}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export type Fact = {label: string; value: ReactNode};
/** Names and values of one record, such as a report. */
export function Facts({facts}: {facts: Fact[]}) {
  return (
    <dl className="facts">
      {facts.map(({label, value}) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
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
  tile = false,
  id: ownId,
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'className'> & {
  children: ReactNode;
  /** A bordered box around the choice, which is easier to press on a phone. */
  tile?: boolean;
}) {
  const generated = useId();
  const id = ownId ?? generated;
  const block = type === 'radio' ? 'usa-radio' : 'usa-checkbox';
  return (
    <div className={block}>
      <input
        className={`${block}__input${tile ? ` ${block}__input--tile` : ''}`}
        id={id}
        type={type}
        {...input}
      />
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
  onDismiss = onCancel,
  cancelLabel = 'Cancel',
  danger = true,
  confirmDisabled = false,
  children,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** What Escape or a press outside the box does, when that is not the same as the cancel button. */
  onDismiss?: () => void;
  cancelLabel?: string;
  /** The confirm button loses something. It is red, and the box opens on the cancel button instead. */
  danger?: boolean;
  /** Keeps the confirm button off until the form inside is filled in. */
  confirmDisabled?: boolean;
  /** Fields the person fills in before confirming, such as a reason. */
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    const box = ref.current;
    (
      box?.querySelector<HTMLElement>('textarea, input, select') ??
      box?.querySelectorAll<HTMLElement>('button')[danger ? 0 : 1]
    )?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
    // Focus moves once, when the box opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="usa-modal-wrapper is-visible">
      <div
        className="usa-modal-overlay"
        onMouseDown={e => {
          if (e.target === e.currentTarget) onDismiss();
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
            if (e.key === 'Escape') onDismiss();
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
                      {cancelLabel}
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
