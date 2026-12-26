// One case, on several pages. The case number is in the address, so it is typed once and every page about the case
// opens on the same one.
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {Link, useLocation, useSearch} from 'wouter';
import type {StaffUser} from '../api';
import {PageIntro} from '../components';
import {getCasePages} from '../navigation';
import {caseIdValid} from '../useRemote';
import {TextAnswer} from './QuestionParts';

export const caseLink = (href: string, caseId: string) =>
  `${href}?caseId=${encodeURIComponent(caseId)}`;

export function CasePage({
  title,
  intro,
  user,
  actions,
  children,
}: {
  /** What this page shows about the case, such as "Hours and notices". */
  title: string;
  intro?: ReactNode;
  user: StaffUser;
  actions?: (caseId: string) => ReactNode;
  /** Drawn afresh for each case, so nothing from one case stays on the screen for the next. */
  children: (caseId: string) => ReactNode;
}) {
  const [location, setLocation] = useLocation();
  const asked = new URLSearchParams(useSearch()).get('caseId')?.trim() ?? '';
  const caseId = caseIdValid(asked) ? asked : '';
  const pages = getCasePages(user);
  if (!caseId)
    return (
      <>
        <PageIntro title="Find a case">
          Enter the case number from the notice or the application. You can then
          open everything you may see about that case.
        </PageIntro>
        <FindCase
          problem={
            asked
              ? 'A case number has 3 to 64 letters, numbers or dashes.'
              : undefined
          }
          onFind={found => setLocation(caseLink(location, found))}
        />
      </>
    );
  return (
    <>
      <div className="case-head">
        <p>
          Case <strong data-testid="text-open-case">{caseId}</strong>
        </p>
        <Link href={location} data-testid="link-another-case">
          Open another case
        </Link>
      </div>
      <nav className="case-tabs" aria-label={`Case ${caseId}`}>
        <ul>
          {pages.map(({href, label}) => (
            <li key={href}>
              <Link
                href={caseLink(href, caseId)}
                aria-current={href === location ? 'page' : undefined}
                data-testid={`link-case-${href.split('/').pop()}`}
              >
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <PageIntro title={title} actions={actions?.(caseId)}>
        {intro}
      </PageIntro>
      <div key={caseId}>{children(caseId)}</div>
    </>
  );
}

function FindCase({
  problem: first,
  onFind,
}: {
  problem?: string;
  onFind: (caseId: string) => void;
}) {
  const [entry, setEntry] = useState('');
  const [problem, setProblem] = useState(first);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (problem) form.current?.querySelector('input')?.focus();
  }, [problem]);
  function submit(event: FormEvent) {
    event.preventDefault();
    const value = entry.trim();
    if (caseIdValid(value)) onFind(value);
    else
      setProblem(
        'Enter a case number with 3 to 64 letters, numbers or dashes.',
      );
  }
  return (
    <form ref={form} noValidate onSubmit={submit} data-testid="form-find-case">
      <TextAnswer
        id="case-number"
        label="Case number"
        value={entry}
        onChange={setEntry}
        problem={problem}
        autoComplete="off"
        spellCheck={false}
        maxLength={64}
        testId="input-case-number"
      />
      <button
        type="submit"
        className="usa-button margin-top-2"
        data-testid="button-open-case"
      >
        Open case
      </button>
    </form>
  );
}
