// Parts shared by the pages administrators use: one change at a time with its result, a list as a table, and a
// choice of programs.
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {Link, useSearch} from 'wouter';
import {Check, Field, Notice} from '../components';
import {responseError} from '../useRemote';

type OutcomeState = {tone: 'success' | 'error'; text: string; place: string};

/** Runs one change at a time and keeps what came of it for <Outcome>, until the person opens another record. */
export function useAction() {
  const [busy, setBusy] = useState('');
  const [outcome, setOutcome] = useState<OutcomeState | null>(null);
  const search = useSearch();
  useEffect(() => {
    setOutcome(old => (old?.place === window.location.search ? old : null));
  }, [search]);
  const tell = (tone: OutcomeState['tone'], text: string) =>
    setOutcome({tone, text, place: window.location.search});
  /** `work` answers with the sentence that says what was done. True when it was. */
  async function run(name: string, work: () => Promise<string | undefined>) {
    setOutcome(null);
    setBusy(name);
    try {
      const done = await work();
      if (done) tell('success', done);
      return true;
    } catch (error) {
      tell('error', responseError(error));
      return false;
    } finally {
      setBusy('');
    }
  }
  return {
    busy,
    outcome,
    run,
    refuse: (text: string) => tell('error', text),
  };
}
export type Action = ReturnType<typeof useAction>;

/** What the last change did. It takes focus, because the button that was pressed may be gone. */
export function Outcome({action: {outcome}}: {action: Action}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (outcome) box.current?.focus();
  }, [outcome]);
  return (
    <div ref={box} tabIndex={-1} className="outcome">
      {outcome && (
        <Notice tone={outcome.tone} testId={`status-${outcome.tone}`}>
          {outcome.text}
        </Notice>
      )}
    </div>
  );
}

export function ListTable({
  label,
  columns,
  children,
  testId,
}: {
  /** Names the table for a screen reader. */
  label: string;
  columns: string[];
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div
      className="usa-table-container--scrollable"
      tabIndex={0}
      role="region"
      aria-label={label}
    >
      <table
        className="usa-table usa-table--borderless staff-table"
        data-testid={testId}
      >
        <thead>
          <tr>
            {columns.map(column => (
              <th scope="col" key={column}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function BackTo({href, children}: {href: string; children: ReactNode}) {
  return (
    <Link className="apply-back" href={href} data-testid="link-back-to-list">
      {children}
    </Link>
  );
}

export type ProgramChoice = {value: string; name: string; find?: string};
/** Above this many choices, a box to find one saves reading them all. */
const MANY_CHOICES = 12;

export function ProgramPicker({
  legend,
  choices,
  chosen,
  onChange,
  first = [],
  disabled = false,
  testId,
}: {
  legend: string;
  choices: ProgramChoice[];
  chosen: string[];
  onChange: (chosen: string[]) => void;
  /** Values shown at once. The others are behind "More programs". */
  first?: string[];
  disabled?: boolean;
  testId?: (value: string) => string;
}) {
  const [find, setFind] = useState('');
  const wanted = find.trim().toLowerCase();
  const top = choices.filter(({value}) => first.includes(value));
  const others = choices.filter(({value}) => !first.includes(value));
  const shown = others.filter(({value, name, find: more = ''}) =>
    `${value} ${name} ${more}`.toLowerCase().includes(wanted),
  );
  const othersChosen = others.filter(({value}) =>
    chosen.includes(value),
  ).length;
  const check = ({value, name}: ProgramChoice) => (
    <Check
      key={value}
      checked={chosen.includes(value)}
      disabled={disabled}
      onChange={() =>
        onChange(
          chosen.includes(value)
            ? chosen.filter(item => item !== value)
            : [...chosen, value],
        )
      }
      data-testid={testId?.(value)}
    >
      {name}
    </Check>
  );
  const list = (
    <>
      {others.length > MANY_CHOICES && (
        <Field label="Find a program">
          <input
            type="search"
            value={find}
            onChange={event => setFind(event.target.value)}
            data-testid="input-find-program"
          />
        </Field>
      )}
      <div className="program-picker" aria-live="polite">
        {shown.length ? shown.map(check) : <p>No program has that name.</p>}
      </div>
    </>
  );
  return (
    <fieldset className="usa-fieldset">
      <legend className="usa-legend">{legend}</legend>
      {top.map(check)}
      {!top.length
        ? list
        : others.length > 0 && (
            <details>
              <summary>More programs ({othersChosen} chosen)</summary>
              {list}
            </details>
          )}
    </fieldset>
  );
}

/** Program names from the server use a long dash. On screen a comma reads better. */
export const plainName = (name: string) => name.replace(' — ', ', ');
