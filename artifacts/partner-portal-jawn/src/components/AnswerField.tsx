// One question on a staff form. It says in words when an answer is required, and shows what is wrong above the box.
import {cloneElement, type ReactElement, type ReactNode} from 'react';

type ControlProps = {
  id?: string;
  className?: string;
  required?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
};
const CONTROL_CLASS: Record<string, string> = {
  input: 'usa-input',
  select: 'usa-select',
  textarea: 'usa-textarea',
};

export function AnswerField({
  id,
  label,
  hint,
  problem,
  optional = false,
  money = false,
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  problem?: string;
  optional?: boolean;
  /** Puts a dollar sign before the box. */
  money?: boolean;
  /** The input, select or textarea. */
  children: ReactElement<ControlProps>;
}) {
  const control = cloneElement(children, {
    id,
    className: `${CONTROL_CLASS[String(children.type)] ?? ''} maxw-full`,
    required: !optional,
    'aria-invalid': problem ? true : undefined,
    'aria-describedby':
      [hint && `${id}-hint`, problem && `${id}-error`]
        .filter(Boolean)
        .join(' ') || undefined,
  });
  return (
    <div
      className={`usa-form-group app-field${problem ? ' usa-form-group--error' : ''}`}
    >
      <label className="usa-label" htmlFor={id}>
        {label} {optional ? '(optional)' : '(required)'}
      </label>
      {hint && (
        <div className="usa-hint" id={`${id}-hint`}>
          {hint}
        </div>
      )}
      {problem && (
        <span className="usa-error-message" id={`${id}-error`}>
          {problem}
        </span>
      )}
      {money ? (
        <div className="apply-money">
          <span aria-hidden="true">$</span>
          {control}
        </div>
      ) : (
        control
      )}
    </div>
  );
}

/** "$1,200.50" as 1200.5. Null when it is not a plain amount of zero or more. */
export function plainNumber(raw: string): number | null {
  const text = raw.replace(/[$,\s]/g, '');
  return /^\d+(\.\d*)?$|^\.\d+$/.test(text) ? Number(text) : null;
}
