// Adds one fact the agency already verified in its own systems, or a reason the monthly hours do not apply.
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {
  api,
  type AgencyFactFieldSchema,
  type AgencyFactSchema,
  type EligibilityCatalogResponse,
  type EligibilityProgram,
  type FactVerificationStatus,
} from '../api';
import {Check, Notice} from '../components';
import {todayHere} from '../residentWords';
import {responseError} from '../useRemote';
import {AnswerField, plainNumber} from './AnswerField';
import {ActionMessage} from './ActionMessage';

const STATES: Array<[Exclude<FactVerificationStatus, 'superseded'>, string]> = [
  ['verified', 'Verified'],
  ['unverified', 'Not verified'],
  ['conflicting', 'Does not match another record'],
  ['stale', 'Out of date'],
  ['missing', 'Missing'],
];

type Answers = Record<string, string>;
type Problems = Record<string, string>;
const fieldKey = (field: AgencyFactFieldSchema) => `fact-${field.name}`;

/** The answers as the API stores them, and what is wrong with the others. */
function readValues(schema: AgencyFactSchema, answers: Answers) {
  const values: Record<string, unknown> = {};
  const problems: Problems = {};
  for (const field of schema.fields) {
    const key = fieldKey(field);
    const answer = answers[key] ?? '';
    if (!answer.trim()) problems[key] = `Answer “${field.label}”`;
    else if (field.type === 'boolean') values[field.name] = answer === 'yes';
    else if (field.type === 'number') {
      const amount = plainNumber(answer);
      const stored =
        amount === null
          ? NaN
          : field.unit === 'cents' || field.unit === 'basis_points'
            ? Math.round(amount * 100)
            : amount;
      if (
        amount === null ||
        !Number.isSafeInteger(stored) ||
        amount < (field.min ?? 0) ||
        (field.max !== undefined && amount > field.max)
      )
        problems[key] =
          field.max === undefined
            ? `Enter a number of ${field.min ?? 0} or more, like 250`
            : `Enter a number from ${field.min ?? 0} to ${field.max}`;
      else values[field.name] = stored;
    } else values[field.name] = answer.trim();
  }
  return {values, problems};
}

export function AddAgencyFact({
  caseId,
  catalog,
  programs,
  programCode,
  onSaved,
}: {
  caseId: string;
  catalog: EligibilityCatalogResponse;
  /** The programs this staff member may work on. */
  programs: EligibilityProgram[];
  programCode: string;
  onSaved: () => void;
}) {
  const [kind, setKind] = useState<'admin_exclusion' | 'rule_fact'>(
    'admin_exclusion',
  );
  const [scope, setScope] = useState(programCode);
  const [answers, setAnswers] = useState<Answers>({});
  const [schemaId, setSchemaId] = useState('');
  const [state, setState] = useState(STATES[0][0]);
  const [reliable, setReliable] = useState(true);
  const [observedOn, setObservedOn] = useState(todayHere);
  const [problems, setProblems] = useState<Problems>({});
  const [done, setDone] = useState('');
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (Object.keys(problems).length > 0)
      form.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [problems]);

  const schemas = scope
    ? (programs.find(({code}) => code === scope)?.agencyFactSchemas ?? [])
    : catalog.agencyWideFactSchemas;
  const schema = schemas.find(({id}) => id === schemaId) ?? schemas[0];
  const answer = (key: string) => ({
    value: answers[key] ?? '',
    onChange: (event: {target: {value: string}}) =>
      setAnswers(before => ({...before, [key]: event.target.value})),
  });

  async function save(event: FormEvent) {
    event.preventDefault();
    setDone('');
    setFailed('');
    const exclusion = kind === 'admin_exclusion';
    const read =
      !exclusion && schema
        ? readValues(schema, answers)
        : {values: undefined, problems: {} as Problems};
    const found: Problems = {...read.problems};
    if (exclusion && !answers.exclusion)
      found.exclusion = 'Choose why the hours do not apply';
    if (!answers.source?.trim())
      found.source = 'Enter the agency system or office this came from';
    if (!observedOn) found.observed = 'Enter the date the agency saw this';
    setProblems(found);
    if (Object.keys(found).length > 0 || (!exclusion && !schema)) return;
    setBusy(true);
    try {
      await api.addAgencyFact(caseId, {
        factKind: exclusion ? 'admin_exclusion' : schema?.factKind,
        factCode: exclusion ? answers.exclusion : schema?.factCode,
        sourceName: answers.source.trim(),
        verificationStatus: state,
        reliable,
        observedOn,
        ...(scope ? {programCode: scope} : {}),
        ...(answers.citation?.trim()
          ? {citation: answers.citation.trim()}
          : {}),
        ...(read.values ? {factValue: read.values} : {}),
      });
      setAnswers({});
      setDone('The fact is saved on this case.');
      onSaved();
    } catch (e) {
      setFailed(responseError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ActionMessage done={done} problem={failed} testId="status-agency-fact" />
      <form
        ref={form}
        noValidate
        onSubmit={save}
        data-testid="form-add-agency-fact"
      >
        <div className="answer-grid">
          <AnswerField id="fact-kind" label="What are you adding?">
            <select
              value={kind}
              onChange={e => {
                setKind(e.target.value as typeof kind);
                setProblems({});
              }}
              data-testid="select-fact-mode"
            >
              <option value="admin_exclusion">
                A reason the monthly hours do not apply
              </option>
              <option value="rule_fact">
                A fact a program’s rules ask for
              </option>
            </select>
          </AnswerField>
          <AnswerField id="fact-program" label="Which program is it for?">
            <select
              value={scope}
              onChange={e => {
                setScope(e.target.value);
                setSchemaId('');
                setProblems({});
              }}
              data-testid="select-fact-program"
            >
              <option value="">All programs</option>
              {programs.map(program => (
                <option key={program.code} value={program.code}>
                  {program.label}
                </option>
              ))}
            </select>
          </AnswerField>
        </div>
        {kind === 'admin_exclusion' ? (
          <AnswerField
            id="fact-exclusion"
            label="Reason the hours do not apply"
            problem={problems.exclusion}
          >
            <select
              {...answer('exclusion')}
              data-testid="select-fact-exclusion-code"
            >
              <option value="">Choose a reason</option>
              {catalog.agencyAdminExclusions.map(({code, label, citation}) => (
                <option key={code} value={code}>
                  {label} ({citation})
                </option>
              ))}
            </select>
          </AnswerField>
        ) : schema ? (
          <>
            {schemas.length > 1 && (
              <AnswerField id="fact-schema" label="Fact">
                <select
                  value={schema.id}
                  onChange={e => {
                    setSchemaId(e.target.value);
                    setProblems({});
                  }}
                  data-testid="select-fact-schema"
                >
                  {schemas.map(({id, label}) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </AnswerField>
            )}
            <fieldset className="usa-fieldset fact-fields">
              <legend className="usa-legend">{schema.label}</legend>
              <div className="answer-grid">
                {schema.fields.map(field => (
                  <FactAnswer
                    key={`${schema.id} ${field.name}`}
                    field={field}
                    answer={answer(fieldKey(field))}
                    problem={problems[fieldKey(field)]}
                  />
                ))}
              </div>
            </fieldset>
          </>
        ) : (
          <Notice tone="info" silent testId="status-no-rule-fact-schema">
            This program’s rules do not ask for a separate agency fact. Put
            household details on the Eligibility page.
          </Notice>
        )}
        <div className="answer-grid">
          <AnswerField
            id="fact-source"
            label="Where the agency saw it"
            hint="The agency system or office, such as the wage match."
            problem={problems.source}
          >
            <input
              {...answer('source')}
              maxLength={200}
              autoComplete="off"
              data-testid="input-fact-source"
            />
          </AnswerField>
          <AnswerField
            id="fact-observed"
            label="Date the agency saw it"
            problem={problems.observed}
          >
            <input
              type="date"
              value={observedOn}
              onChange={e => setObservedOn(e.target.value)}
              data-testid="input-fact-observed-on"
            />
          </AnswerField>
          <AnswerField id="fact-state" label="Is it verified?">
            <select
              value={state}
              onChange={e => setState(e.target.value as typeof state)}
              data-testid="select-fact-status"
            >
              {STATES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </AnswerField>
          <AnswerField
            id="fact-citation"
            label="Rule"
            optional
            hint="Leave blank to use the rule for this fact."
          >
            <input
              {...answer('citation')}
              maxLength={200}
              autoComplete="off"
              data-testid="input-fact-citation"
            />
          </AnswerField>
        </div>
        <Check
          checked={reliable}
          onChange={e => setReliable(e.target.checked)}
          data-testid="checkbox-fact-reliable"
        >
          This source is reliable enough to renew someone without asking them
        </Check>
        <button
          type="submit"
          className="usa-button margin-top-2"
          disabled={busy || (kind === 'rule_fact' && !schema)}
          data-testid="button-add-agency-fact"
        >
          {busy ? 'Saving…' : 'Add this fact'}
        </button>
      </form>
    </>
  );
}

function FactAnswer({
  field,
  answer,
  problem,
}: {
  field: AgencyFactFieldSchema;
  answer: {value: string; onChange: (e: {target: {value: string}}) => void};
  problem?: string;
}) {
  const options =
    field.type === 'boolean'
      ? [
          ['yes', 'Yes'],
          ['no', 'No'],
        ]
      : field.options?.map(option => [option, option]);
  return (
    <AnswerField
      id={fieldKey(field)}
      label={field.label}
      hint={
        field.unit === 'basis_points' ? 'A percentage, like 5.5.' : undefined
      }
      money={field.unit === 'dollars' || field.unit === 'cents'}
      problem={problem}
    >
      {options ? (
        <select
          {...answer}
          data-testid={`select-agency-fact-value-${field.name}`}
        >
          <option value="">Choose an answer</option>
          {options.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      ) : (
        <input
          {...answer}
          inputMode={field.type === 'number' ? 'decimal' : undefined}
          autoComplete="off"
          data-testid={`input-agency-fact-value-${field.name}`}
        />
      )}
    </AnswerField>
  );
}
