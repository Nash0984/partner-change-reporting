import {useEffect, useMemo, useState} from 'react';
import {
  api,
  type AgencyAdminExclusionOption,
  type AgencyFactSchema,
  type EligibilityProgram,
  type FactVerificationStatus,
} from '../api';
import {Check, Field, Notice, Panel} from '../components';
import {responseError} from '../useRemote';
import {
  AgencyFactValueFields,
  type AgencyFactValueMap,
} from './AgencyFactValueFields';

const VERIFICATION_STATUS_OPTIONS: Array<{
  value: Exclude<FactVerificationStatus, 'superseded'>;
  label: string;
}> = [
  {value: 'verified', label: 'Verified'},
  {value: 'unverified', label: 'Unverified'},
  {value: 'conflicting', label: 'Conflicting (requires resolution)'},
  {value: 'stale', label: 'Stale'},
  {value: 'missing', label: 'Missing'},
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function validateFactValues(
  schema: AgencyFactSchema,
  values: AgencyFactValueMap,
): {
  value?: Record<string, unknown>;
  errors: Record<string, string>;
} {
  const value: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const field of schema.fields) {
    const raw = values[field.name];
    if (raw === undefined || raw === '') {
      errors[field.name] = 'Enter or choose a value.';
      continue;
    }
    if (field.type === 'boolean') {
      if (typeof raw !== 'boolean') errors[field.name] = 'Choose Yes or No.';
      else value[field.name] = raw;
      continue;
    }
    if (field.type === 'number') {
      const numeric = Number(raw);
      const multiplier =
        field.unit === 'cents' || field.unit === 'basis_points' ? 100 : 1;
      const stored = numeric * multiplier;
      if (
        !Number.isFinite(numeric) ||
        numeric < (field.min ?? 0) ||
        (field.max !== undefined && numeric > field.max) ||
        !Number.isSafeInteger(stored)
      ) {
        errors[field.name] = 'Enter a valid nonnegative amount.';
      } else {
        value[field.name] = stored;
      }
      continue;
    }
    if (
      typeof raw !== 'string' ||
      !raw.trim() ||
      (field.options && !field.options.includes(raw))
    ) {
      errors[field.name] = 'Choose an available option.';
    } else {
      value[field.name] = raw;
    }
  }
  return {
    ...(Object.keys(errors).length === 0 ? {value} : {}),
    errors,
  };
}

type Props = {
  caseId: string;
  selectedProgramCode: string;
  accessiblePrograms: EligibilityProgram[];
  agencyWideFactSchemas: AgencyFactSchema[];
  adminExclusions: AgencyAdminExclusionOption[];
  onRecorded: (summaryMessage: string) => void;
  onError: (message: string) => void;
};

export function RecordAgencyFactPanel({
  caseId,
  selectedProgramCode,
  accessiblePrograms,
  agencyWideFactSchemas,
  adminExclusions,
  onRecorded,
  onError,
}: Props) {
  const [factMode, setFactMode] = useState<'admin_exclusion' | 'rule_fact'>(
    'admin_exclusion',
  );
  const [factProgramCode, setFactProgramCode] = useState(selectedProgramCode);
  const [factCode, setFactCode] = useState('');
  const [factSchemaId, setFactSchemaId] = useState('');
  const [factValues, setFactValues] = useState<AgencyFactValueMap>({});
  const [factFieldErrors, setFactFieldErrors] = useState<
    Record<string, string | undefined>
  >({});
  const [sourceName, setSourceName] = useState('');
  const [verificationStatus, setVerificationStatus] =
    useState<Exclude<FactVerificationStatus, 'superseded'>>('verified');
  const [reliable, setReliable] = useState(true);
  const [observedOn, setObservedOn] = useState(todayIso);
  const [citation, setCitation] = useState('');
  const [savingFact, setSavingFact] = useState(false);

  useEffect(() => {
    if (selectedProgramCode) {
      setFactProgramCode(selectedProgramCode);
    }
  }, [selectedProgramCode]);

  const availableFactSchemas = useMemo(() => {
    if (!factProgramCode) return agencyWideFactSchemas;
    return (
      accessiblePrograms.find(program => program.code === factProgramCode)
        ?.agencyFactSchemas || []
    );
  }, [accessiblePrograms, agencyWideFactSchemas, factProgramCode]);

  const selectedFactSchema =
    availableFactSchemas.find(schema => schema.id === factSchemaId) ||
    availableFactSchemas[0];

  useEffect(() => {
    if (
      factMode === 'rule_fact' &&
      !availableFactSchemas.some(schema => schema.id === factSchemaId)
    ) {
      setFactSchemaId(availableFactSchemas[0]?.id || '');
      setFactValues({});
      setFactFieldErrors({});
    }
  }, [availableFactSchemas, factMode, factSchemaId]);

  async function submitFact(e: React.FormEvent) {
    e.preventDefault();
    if (!caseId) return;
    onError('');
    setFactFieldErrors({});
    const schema = factMode === 'rule_fact' ? selectedFactSchema : undefined;
    const code = schema?.factCode || factCode.trim();
    const src = sourceName.trim();
    if (!code) {
      onError('Choose a fact or rule-defined field group.');
      return;
    }
    if (factMode === 'rule_fact' && !schema) {
      onError(
        'No rule-defined agency facts are available for this scope. Use the eligibility profile for household facts.',
      );
      return;
    }
    if (!src) {
      onError('Enter the authoritative agency data source.');
      return;
    }
    if (
      factProgramCode &&
      !accessiblePrograms.some(p => p.code === factProgramCode)
    ) {
      onError(
        'Choose an agency-wide scope or a program assigned to your account.',
      );
      return;
    }
    const factValue = schema
      ? validateFactValues(schema, factValues)
      : undefined;
    if (factValue && Object.keys(factValue.errors).length > 0) {
      setFactFieldErrors(factValue.errors);
      onError('Complete the highlighted eligibility values.');
      return;
    }

    setSavingFact(true);
    try {
      const body: Record<string, unknown> = {
        factKind: schema?.factKind || 'admin_exclusion',
        factCode: code,
        sourceName: src,
        verificationStatus,
        reliable,
        observedOn,
      };
      if (factProgramCode) body.programCode = factProgramCode;
      if (citation.trim()) body.citation = citation.trim();
      if (factValue?.value) body.factValue = factValue.value;

      const res = await api.addAgencyFact(caseId, body);
      setFactCode('');
      setFactValues({});
      setFactFieldErrors({});
      setSourceName('');
      setCitation('');
      onRecorded(
        `Agency eligibility fact ${res.fact.id} recorded for case ${caseId}.`,
      );
    } catch (err) {
      onError(responseError(err));
    } finally {
      setSavingFact(false);
    }
  }

  return (
    <Panel
      title="Record an agency eligibility fact"
      subtitle="Enter verified values from an authoritative agency source. Rule-defined fields use the selected program's current fact requirements."
      testId="panel-add-agency-fact"
    >
      <form
        onSubmit={submitFact}
        className="form-grid"
        data-testid="form-add-agency-fact"
      >
        <Field label="Record type">
          <select
            value={factMode}
            onChange={e => {
              const next = e.target.value as 'admin_exclusion' | 'rule_fact';
              setFactMode(next);
              setFactCode('');
              setFactValues({});
              setFactFieldErrors({});
            }}
            data-testid="select-fact-mode"
          >
            <option value="admin_exclusion">Administrative exclusion</option>
            <option value="rule_fact">Rule-defined eligibility fact</option>
          </select>
        </Field>

        <Field label="Program scope">
          <select
            value={factProgramCode}
            onChange={e => {
              setFactProgramCode(e.target.value);
              setFactSchemaId('');
              setFactValues({});
              setFactFieldErrors({});
            }}
            data-testid="select-fact-program"
          >
            <option value="">Agency-wide (all programs)</option>
            {accessiblePrograms.map(p => (
              <option key={p.code} value={p.code}>
                {p.code} — {p.label}
              </option>
            ))}
          </select>
        </Field>

        {factMode === 'admin_exclusion' ? (
          <Field label="Administrative exclusion code" wide>
            <select
              value={factCode}
              onChange={e => setFactCode(e.target.value)}
              required
              data-testid="select-fact-exclusion-code"
            >
              <option value="">Select an exclusion basis</option>
              {adminExclusions.map(ex => (
                <option key={ex.code} value={ex.code}>
                  {ex.label} ({ex.citation})
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <>
            {availableFactSchemas.length > 1 && (
              <Field label="Eligibility fact" wide>
                <select
                  value={selectedFactSchema?.id || ''}
                  onChange={e => {
                    setFactSchemaId(e.target.value);
                    setFactValues({});
                    setFactFieldErrors({});
                  }}
                  data-testid="select-fact-schema"
                >
                  <option value="">Select an eligibility fact</option>
                  {availableFactSchemas.map(schema => (
                    <option key={schema.id} value={schema.id}>
                      {schema.label}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {selectedFactSchema ? (
              <div className="wide">
                <AgencyFactValueFields
                  schema={selectedFactSchema}
                  value={factValues}
                  errors={factFieldErrors}
                  onChange={(name, value) => {
                    setFactValues(current => ({...current, [name]: value}));
                    setFactFieldErrors(current => ({
                      ...current,
                      [name]: undefined,
                    }));
                  }}
                />
              </div>
            ) : (
              <div className="wide">
                <Notice tone="info" testId="status-no-rule-fact-schema">
                  The active rules do not define separate agency facts for this
                  scope. Enter household details in the eligibility profile
                  instead.
                </Notice>
              </div>
            )}
          </>
        )}

        <Field
          label="Authoritative agency source"
          hint="Up to 200 characters."
          wide
        >
          <input
            value={sourceName}
            onChange={e => setSourceName(e.target.value)}
            maxLength={200}
            required
            data-testid="input-fact-source"
          />
        </Field>

        <Field label="Verification status">
          <select
            value={verificationStatus}
            onChange={e =>
              setVerificationStatus(
                e.target.value as Exclude<FactVerificationStatus, 'superseded'>,
              )
            }
            data-testid="select-fact-status"
          >
            {VERIFICATION_STATUS_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Observed date">
          <input
            type="date"
            value={observedOn}
            onChange={e => setObservedOn(e.target.value)}
            required
            data-testid="input-fact-observed-on"
          />
        </Field>

        <Field
          label="Citation (optional)"
          hint="Defaults to the selected rule's authority when left blank."
        >
          <input
            value={citation}
            onChange={e => setCitation(e.target.value)}
            maxLength={200}
            data-testid="input-fact-citation"
          />
        </Field>

        <div style={{alignSelf: 'end'}}>
          <Check
            checked={reliable}
            onChange={e => setReliable(e.target.checked)}
            data-testid="checkbox-fact-reliable"
          >
            Source is reliable for ex parte verification
          </Check>
        </div>

        <div className="wide">
          <button
            type="submit"
            className="usa-button"
            disabled={savingFact}
            data-testid="button-add-agency-fact"
          >
            {savingFact ? 'Saving…' : 'Record agency fact'}
          </button>
        </div>
      </form>
    </Panel>
  );
}
