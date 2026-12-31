import {
  Fragment,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {Field, Notice} from '../components';
import {
  formatAmount,
  parseAmount,
  sentence,
  setNumber,
  type Definition,
  type Field as RuleField,
  type Part,
  type Value,
} from '../ruleDefinition';

type NumberPart = Extract<Part, {value: number}>;

type Case = {
  id: number;
  name: string;
  facts: Record<string, string>;
  expected: Record<string, string>;
};

const show = (value: Value | undefined, field: RuleField) =>
  value === undefined
    ? ''
    : field.type === 'integer'
      ? formatAmount(value as number, field.unit)
      : String(value);

const texts = (values: Record<string, Value>, fields: RuleField[]) =>
  Object.fromEntries(
    fields.map(field => [field.name, show(values[field.name], field)]),
  );

const unitWords = (unit: string, min?: number) =>
  unit === 'USD_CENTS'
    ? 'dollars, such as 2510 or 2510.50'
    : min === undefined
      ? 'a whole number'
      : `a whole number of ${min} or more`;

/** What a bare number means. Counts, choices and yes/no need no unit. */
const unitName = (unit: string) =>
  ({USD_CENTS: 'dollars', COUNT: '', BOOLEAN: '', ENUM: ''})[unit] ??
  {
    USD_DOLLARS: 'whole dollars',
    BASIS_POINTS: 'basis points (300 means 3%)',
    YEAR: 'year',
  }[unit] ??
  unit.toLowerCase().split('_').join(' ');

const unitHint = (field: RuleField) =>
  unitName(field.unit) ? `In ${unitName(field.unit)}.` : undefined;

/** Every number in every formula, keyed by where it sits. */
function numbers(definition: Definition) {
  return definition.outputs.map(output => {
    let count = 0;
    const parts = sentence(
      definition.expressions[output.name],
      definition.facts,
    ).map(part => {
      if ('text' in part) return part;
      count += 1;
      return {
        ...part,
        key: `${output.name}/${part.path.join('/')}`,
        label: `${output.description || output.name}: amount ${count}`,
      };
    });
    return {output, parts};
  });
}

/** The same sentences with nothing to change, for whoever reads before publishing. */
export function RuleReading({definition}: {definition: Definition}) {
  return (
    <div data-testid="rule-reading">
      <p>
        In effect from {definition.effectiveFrom}
        {definition.effectiveTo
          ? ` to ${definition.effectiveTo}.`
          : ' with no end date.'}
      </p>
      {numbers(definition).map(({output, parts}) => (
        <div key={output.name}>
          <h4>{output.description || output.name}</h4>
          <p>
            {parts.map((part, index) => (
              <Fragment key={index}>
                {'text' in part
                  ? part.text
                  : `${part.unit === 'USD_CENTS' ? '$' : ''}${formatAmount(part.value, part.unit)}${
                      part.unit !== 'USD_CENTS' && unitName(part.unit)
                        ? ` ${unitName(part.unit)}`
                        : ''
                    }`}
              </Fragment>
            ))}
          </p>
        </div>
      ))}
    </div>
  );
}

export function RuleFiguresForm({
  initial,
  takenVersions,
  busy,
  submitLabel,
  precedenceNote,
  onDirty,
  onSave,
}: {
  initial: Definition;
  takenVersions: string[];
  busy: boolean;
  submitLabel: string;
  precedenceNote?: string;
  /** Says whether the screen differs from what was last saved. */
  onDirty?: (dirty: boolean) => void;
  /** Returns what the server refused. An empty list means it saved. */
  onSave: (definition: Definition) => Promise<string[]>;
}) {
  const formulas = numbers(initial);
  const [head, setHead] = useState({
    name: initial.name,
    version: initial.version,
    effectiveFrom: initial.effectiveFrom,
    effectiveTo: initial.effectiveTo ?? '',
    precedence: String(initial.precedence),
  });
  const [amounts, setAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      formulas.flatMap(({parts}) =>
        parts.flatMap(part =>
          'key' in part
            ? [[part.key, formatAmount(part.value, part.unit)]]
            : [],
        ),
      ),
    ),
  );
  const [cases, setCases] = useState<Case[]>(() =>
    initial.examples.map((example, id) => ({
      id,
      name: example.name,
      facts: texts(example.facts, initial.facts),
      expected: texts(example.expectedOutputs, initial.outputs),
    })),
  );
  const [problems, setProblems] = useState<string[]>([]);
  const typed = JSON.stringify([head, amounts, cases]);
  const [saved, setSaved] = useState(typed);
  useEffect(() => {
    onDirty?.(typed !== saved);
    return () => onDirty?.(false);
  }, [typed, saved, onDirty]);

  const editCase = (id: number, change: (old: Case) => Case) =>
    setCases(all => all.map(one => (one.id === id ? change(one) : one)));

  function build(): {definition: Definition; errors: string[]} {
    const errors: string[] = [];
    let definition: Definition = structuredClone(initial);
    const version = head.version.trim();
    if (!version) errors.push('Enter a version.');
    else if (takenVersions.includes(version))
      errors.push('That version already exists.');
    if (!head.effectiveFrom) errors.push('Enter a start date.');
    const precedence = parseAmount(head.precedence, 'COUNT');
    if (precedence === null) errors.push('Precedence must be a whole number.');

    for (const {output, parts} of formulas)
      for (const part of parts) {
        if (!('key' in part)) continue;
        const number = part as NumberPart & {key: string; label: string};
        const value = parseAmount(amounts[number.key], number.unit);
        if (value === null || (number.min !== undefined && value < number.min))
          errors.push(
            `${number.label} must be ${unitWords(number.unit, number.min)}.`,
          );
        else
          definition = setNumber(definition, output.name, number.path, value);
      }

    const read = (
      entries: Record<string, string>,
      fields: RuleField[],
      where: string,
    ) =>
      Object.fromEntries(
        fields.map(field => {
          const text = entries[field.name] ?? '';
          let value: Value | null = text || null;
          if (field.type === 'integer') value = parseAmount(text, field.unit);
          if (field.type === 'boolean') value = text ? text === 'true' : null;
          if (value === null)
            errors.push(
              `${where}: fill in ${field.description || field.name}.`,
            );
          return [field.name, value as Value];
        }),
      );
    if (!cases.length) errors.push('Add at least one test case.');
    const examples = cases.map((one, index) => {
      const where = `Test case ${index + 1}`;
      if (!one.name.trim()) errors.push(`${where}: enter a name.`);
      return {
        name: one.name,
        facts: read(one.facts, initial.facts, where),
        expectedOutputs: read(one.expected, initial.outputs, where),
      };
    });

    return {
      errors,
      definition: {
        ...definition,
        name: head.name,
        version,
        effectiveFrom: head.effectiveFrom,
        effectiveTo: head.effectiveTo || null,
        precedence: precedence ?? initial.precedence,
        examples,
      },
    };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    // A half-typed date reads as blank, which would mean "no end".
    const dates = [
      ...(event.currentTarget as HTMLFormElement).querySelectorAll('input'),
    ].filter(input => input.type === 'date');
    const partial = ['Start date', 'End date'].filter(
      (_, index) => dates[index]?.validity.badInput,
    );
    const {definition, errors} = build();
    errors.unshift(...partial.map(label => `${label} is incomplete.`));
    setProblems(errors);
    if (errors.length) return;
    const refused = await onSave(definition);
    setProblems(refused);
    if (!refused.length) setSaved(typed);
  }

  const control = (
    field: RuleField,
    value: string,
    change: (next: string) => void,
  ): ReactNode =>
    field.type === 'integer' ? (
      <input
        className="usa-input"
        inputMode="decimal"
        value={value}
        onChange={event => change(event.target.value)}
      />
    ) : (
      <select
        className="usa-select"
        value={value}
        onChange={event => change(event.target.value)}
      >
        <option value="">Choose</option>
        {(field.type === 'boolean'
          ? ['true', 'false']
          : (field.values ?? [])
        ).map(option => (
          <option key={option} value={option}>
            {field.type === 'boolean'
              ? option === 'true'
                ? 'Yes'
                : 'No'
              : option}
          </option>
        ))}
      </select>
    );

  const headInput = (
    label: string,
    key: keyof typeof head,
    kind = 'text',
    hint?: string,
  ) => (
    <Field label={label} hint={hint}>
      <input
        className="usa-input"
        type={kind}
        value={head[key]}
        onChange={event => setHead({...head, [key]: event.target.value})}
      />
    </Field>
  );

  return (
    <form
      onSubmit={event => void submit(event)}
      className="stack"
      noValidate
      data-testid="form-rule-figures"
    >
      {problems.length > 0 && (
        <Notice tone="error" testId="status-rule-figures">
          <ul className="usa-list">
            {problems.map(problem => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </Notice>
      )}
      <p>
        {initial.packageKey} · {initial.family} · {initial.programCode} ·{' '}
        {initial.jurisdictionCode}
      </p>
      {headInput('Name', 'name')}
      {headInput('Version', 'version')}
      {headInput('Start date', 'effectiveFrom', 'date')}
      {headInput('End date', 'effectiveTo', 'date', 'Leave blank for no end.')}
      {headInput(
        'Precedence',
        'precedence',
        'text',
        `When two published rules cover the same date, the higher number wins.${precedenceNote ? ` ${precedenceNote}` : ''}`,
      )}

      {formulas.map(({output, parts}) => (
        <fieldset className="usa-fieldset" key={output.name}>
          <legend className="usa-legend">
            {output.description || output.name}
          </legend>
          <p>
            {parts.map((part, index) =>
              'key' in part ? (
                <Fragment key={part.key}>
                  {part.unit === 'USD_CENTS' && <span>$</span>}
                  <input
                    className="usa-input display-inline-block width-card"
                    inputMode="decimal"
                    aria-label={`${part.label} (${unitWords(part.unit, part.min)})`}
                    value={amounts[part.key]}
                    onChange={event =>
                      setAmounts({...amounts, [part.key]: event.target.value})
                    }
                  />
                  {part.unit !== 'USD_CENTS' && unitName(part.unit) && (
                    <span> {unitName(part.unit)}</span>
                  )}
                </Fragment>
              ) : (
                <span key={index}>{'text' in part && part.text}</span>
              ),
            )}
          </p>
        </fieldset>
      ))}

      {cases.map((one, index) => (
        <fieldset className="usa-fieldset" key={one.id}>
          <legend className="usa-legend">Test case {index + 1}</legend>
          <Field label="Test case name">
            <input
              className="usa-input"
              value={one.name}
              onChange={event =>
                editCase(one.id, old => ({...old, name: event.target.value}))
              }
            />
          </Field>
          {initial.facts.map(field => (
            <Field
              key={field.name}
              label={field.description || field.name}
              hint={unitHint(field)}
            >
              {control(field, one.facts[field.name] ?? '', next =>
                editCase(one.id, old => ({
                  ...old,
                  facts: {...old.facts, [field.name]: next},
                })),
              )}
            </Field>
          ))}
          {initial.outputs.map(field => (
            <Field
              key={field.name}
              label={`Expected: ${field.description || field.name}`}
              hint={unitHint(field)}
            >
              {control(field, one.expected[field.name] ?? '', next =>
                editCase(one.id, old => ({
                  ...old,
                  expected: {...old.expected, [field.name]: next},
                })),
              )}
            </Field>
          ))}
          <button
            type="button"
            className="usa-button usa-button--unstyled"
            onClick={() =>
              setCases(all => all.filter(other => other.id !== one.id))
            }
          >
            Remove test case {index + 1}
          </button>
        </fieldset>
      ))}
      <div className="decision-actions">
        <button
          type="button"
          className="usa-button usa-button--outline"
          onClick={() =>
            setCases(all => [
              ...all,
              {
                id: Math.max(-1, ...all.map(one => one.id)) + 1,
                name: '',
                facts: {},
                expected: {},
              },
            ])
          }
        >
          Add test case
        </button>
        <button type="submit" className="usa-button" disabled={busy}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
