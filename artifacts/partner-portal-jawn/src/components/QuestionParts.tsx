// Parts of a one-question-a-screen page, shared by Apply and the resident pages.
import {useEffect, useRef} from 'react';
import {Link} from 'wouter';
import type {AnswerProblem} from '../applyQuestions';

/** Starts a new screen at its top, with the heading read out first. */
export function useScreenHeading() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({preventScroll: true});
  }, []);
  return heading;
}

export function BackLink({to}: {to: string}) {
  return (
    <Link className="apply-back" href={to} data-testid="link-apply-back">
      Back
    </Link>
  );
}

/** What went wrong, at the top of the screen, with a link to each field. */
export function ErrorSummary({problems}: {problems: AnswerProblem[]}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (problems.length) box.current?.focus();
  }, [problems]);
  if (!problems.length) return null;
  return (
    <div
      className="usa-alert usa-alert--error apply-errors margin-bottom-3"
      role="alert"
      tabIndex={-1}
      ref={box}
      data-testid="status-public-apply-error"
    >
      <div className="usa-alert__body">
        <h2 className="usa-alert__heading margin-top-0">
          Check your answer to continue
        </h2>
        <ul className="usa-list margin-0">
          {problems.map(({field, message}) => (
            <li key={field}>
              <a
                href={`#${field}`}
                onClick={event => {
                  event.preventDefault();
                  document.getElementById(field)?.focus();
                }}
              >
                {message}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function TextAnswer({
  id,
  label,
  hint,
  value,
  onChange,
  problem,
  testId,
  ...input
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  /** What is wrong with the answer, shown above the box. */
  problem?: string;
  testId: string;
} & Pick<
  React.InputHTMLAttributes<HTMLInputElement>,
  | 'autoCapitalize'
  | 'autoComplete'
  | 'maxLength'
  | 'required'
  | 'spellCheck'
  | 'type'
>) {
  const described = [hint && `${id}-hint`, problem && `${id}-error`]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={`usa-form-group${problem ? ' usa-form-group--error' : ''}`}>
      <label className="usa-label text-bold" htmlFor={id}>
        {label}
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
      <input
        type="text"
        {...input}
        className="usa-input"
        id={id}
        value={value}
        onChange={e => onChange(e.target.value)}
        aria-invalid={problem ? true : undefined}
        aria-describedby={described || undefined}
        data-testid={testId}
      />
    </div>
  );
}
