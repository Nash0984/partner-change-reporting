import {useEffect, useMemo, useState} from 'react';
import {Link} from 'wouter';
import {
  api,
  formatStaffRole,
  staffHasProgramAccess,
  type ActiveAdminExclusion,
  type AgencyFactFieldSchema,
  type AgencyFactSchema,
  type EligibilityDetermination,
  type EligibilityPathway,
  type FactVerificationStatus,
  type StaffUser,
} from '../api';
import {
  DateText,
  Empty,
  ErrorState,
  Field,
  Loading,
  Notice,
  PageIntro,
  Panel,
  Check,
  tagClass,
} from '../components';
import {caseIdValid, responseError, useRemote} from '../useRemote';
import {
  AgencyFactValueFields,
  type AgencyFactValueMap,
} from '../components/AgencyFactValueFields';
import {DeterminationCard} from './EligibilityShared';

const VERIFICATION_STATUS_OPTIONS: Array<{
  value: FactVerificationStatus;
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

function initialCaseFromSearch(): string {
  const raw =
    new URLSearchParams(window.location.search).get('caseId')?.trim() || '';
  return caseIdValid(raw) ? raw : '';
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

function humanizeFactField(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/^./, letter => letter.toUpperCase());
}

function displayFactValue(field: AgencyFactFieldSchema | undefined, value: unknown) {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') {
    if (field?.unit === 'cents' || field?.unit === 'dollars') {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
      }).format(field.unit === 'cents' ? value / 100 : value);
    }
    if (field?.unit === 'basis_points') {
      return `${(value / 100).toLocaleString('en-US', {maximumFractionDigits: 2})}%`;
    }
    return value.toLocaleString('en-US');
  }
  return typeof value === 'string' ? value : 'Recorded';
}

export function ExPartePage({user}: {user: StaffUser}) {
  const catalog = useRemote(signal => api.eligibilityPrograms(signal), []);
  const initialCase = useMemo(() => initialCaseFromSearch(), []);
  const [entry, setEntry] = useState(initialCase);
  const [caseId, setCaseId] = useState(initialCase);
  const [validation, setValidation] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Ex parte renewal runner state
  const [programCode, setProgramCode] = useState('');
  const [pathwayOverride, setPathwayOverride] = useState<
    '' | EligibilityPathway
  >('');
  const [jurisdictionOverride, setJurisdictionOverride] = useState('');
  const [effectiveOn, setEffectiveOn] = useState(todayIso);
  const [running, setRunning] = useState(false);
  const [latestResult, setLatestResult] = useState<{
    determination: EligibilityDetermination;
    adminExclusions: ActiveAdminExclusion[];
  } | null>(null);

  // Record agency fact form state
  const [factMode, setFactMode] = useState<'admin_exclusion' | 'rule_fact'>(
    'admin_exclusion',
  );
  const [factProgramCode, setFactProgramCode] = useState('');
  const [factCode, setFactCode] = useState('');
  const [factSchemaId, setFactSchemaId] = useState('');
  const [factValues, setFactValues] = useState<AgencyFactValueMap>({});
  const [factFieldErrors, setFactFieldErrors] = useState<
    Record<string, string | undefined>
  >({});
  const [sourceName, setSourceName] = useState('');
  const [verificationStatus, setVerificationStatus] =
    useState<FactVerificationStatus>('verified');
  const [reliable, setReliable] = useState(true);
  const [observedOn, setObservedOn] = useState(todayIso);
  const [citation, setCitation] = useState('');
  const [savingFact, setSavingFact] = useState(false);

  const factsRemote = useRemote(
    signal =>
      caseId ? api.agencyFacts(caseId, signal) : Promise.resolve(null),
    [caseId],
  );
  const determinationsRemote = useRemote(
    signal =>
      caseId ? api.determinations(caseId, signal) : Promise.resolve(null),
    [caseId],
  );

  const programs = useMemo(
    () => catalog.data?.programs ?? [],
    [catalog.data?.programs],
  );
  const jurisdictions = useMemo(
    () => catalog.data?.jurisdictions ?? [],
    [catalog.data?.jurisdictions],
  );
  const adminExclusions = useMemo(
    () => catalog.data?.agencyAdminExclusions ?? [],
    [catalog.data?.agencyAdminExclusions],
  );
  const accessiblePrograms = useMemo(
    () => programs.filter(p => staffHasProgramAccess(user, p.key)),
    [programs, user],
  );
  const availableFactSchemas = useMemo(() => {
    if (!factProgramCode) return catalog.data?.agencyWideFactSchemas || [];
    return (
      accessiblePrograms.find(program => program.code === factProgramCode)
        ?.agencyFactSchemas || []
    );
  }, [accessiblePrograms, catalog.data?.agencyWideFactSchemas, factProgramCode]);
  const selectedFactSchema =
    availableFactSchemas.find(schema => schema.id === factSchemaId) ||
    availableFactSchemas[0];

  useEffect(() => {
    if (!programCode && accessiblePrograms.length > 0) {
      const preferred =
        accessiblePrograms.find(p => p.code === 'MEDICAID') ||
        accessiblePrograms.find(p => p.code === 'SNAP') ||
        accessiblePrograms[0];
      setProgramCode(preferred.code);
    } else if (
      programCode &&
      accessiblePrograms.length > 0 &&
      !accessiblePrograms.some(p => p.code === programCode)
    ) {
      setProgramCode(accessiblePrograms[0].code);
    }
  }, [accessiblePrograms, programCode]);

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

  function findCase(e: React.FormEvent) {
    e.preventDefault();
    const value = entry.trim();
    if (!caseIdValid(value)) {
      setValidation(
        'Enter a case number using 3 to 64 letters, numbers or dashes.',
      );
      return;
    }
    setValidation('');
    setMessage('');
    setError('');
    setLatestResult(null);
    setCaseId(value);
  }

  async function runExParte(e: React.FormEvent) {
    e.preventDefault();
    if (!caseId || !programCode) return;
    setError('');
    setMessage('');
    setRunning(true);
    try {
      const res = await api.runExParteRenewal(caseId, {
        programCode,
        ...(pathwayOverride ? {pathway: pathwayOverride} : {}),
        ...(jurisdictionOverride
          ? {jurisdictionCode: jurisdictionOverride}
          : {}),
        ...(effectiveOn ? {effectiveOn} : {}),
      });
      setLatestResult({
        determination: res.determination,
        adminExclusions: res.adminExclusions || [],
      });
      setMessage(
        `Ex parte determination ${res.determination.id} recorded for ${res.determination.programCode}.`,
      );
      determinationsRemote.reload();
    } catch (err) {
      setError(responseError(err));
    } finally {
      setRunning(false);
    }
  }

  async function submitFact(e: React.FormEvent) {
    e.preventDefault();
    if (!caseId) return;
    setError('');
    setMessage('');
    setFactFieldErrors({});
    const schema = factMode === 'rule_fact' ? selectedFactSchema : undefined;
    const code = schema?.factCode || factCode.trim();
    const src = sourceName.trim();
    if (!code) {
      setError('Choose a fact or rule-defined field group.');
      return;
    }
    if (factMode === 'rule_fact' && !schema) {
      setError(
        'No rule-defined agency facts are available for this scope. Use the eligibility profile for household facts.',
      );
      return;
    }
    if (!src) {
      setError('Enter the authoritative agency data source.');
      return;
    }
    if (
      factProgramCode &&
      !accessiblePrograms.some(p => p.code === factProgramCode)
    ) {
      setError(
        'Choose an agency-wide scope or a program assigned to your account.',
      );
      return;
    }
    const factValue = schema
      ? validateFactValues(schema, factValues)
      : undefined;
    if (factValue && Object.keys(factValue.errors).length > 0) {
      setFactFieldErrors(factValue.errors);
      setError('Complete the highlighted eligibility values.');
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
      setMessage(
        `Agency eligibility fact ${res.fact.id} recorded for case ${caseId}.`,
      );
      setFactCode('');
      setFactValues({});
      setFactFieldErrors({});
      setSourceName('');
      setCitation('');
      factsRemote.reload();
    } catch (err) {
      setError(responseError(err));
    } finally {
      setSavingFact(false);
    }
  }

  const facts = factsRemote.data?.facts || [];
  const determinations = determinationsRemote.data?.determinations || [];

  return (
    <>
      <PageIntro
        eyebrow="Agency-first renewal workflow"
        title="Ex parte renewals"
        actions={
          caseId ? (
            <Link
              className="usa-button usa-button--outline"
              href={`/staff/eligibility?caseId=${encodeURIComponent(caseId)}`}
              data-testid="link-ex-parte-to-eligibility"
            >
              Edit eligibility profile
            </Link>
          ) : undefined
        }
      >
        Verify eligibility using agency-held records and administrative
        exclusions first (42 CFR 435.916, 435.557(b), 435.948) before reviewing
        partner submissions. Signed in as{' '}
        {formatStaffRole(user.role).toLowerCase()}.
      </PageIntro>

      {message && (
        <Notice tone="success" testId="status-ex-parte-success">
          {message}
        </Notice>
      )}
      {error && (
        <Notice tone="error" testId="status-ex-parte-error">
          {error}
        </Notice>
      )}

      <Panel
        title="Find a case"
        subtitle="Enter the case number to review agency facts, run an ex parte renewal, and inspect past determinations."
      >
        <form
          className="toolbar"
          onSubmit={findCase}
          data-testid="form-ex-parte-case-search"
        >
          <Field label="Case number">
            <input
              id="ex-parte-case"
              value={entry}
              onChange={e => setEntry(e.target.value)}
              autoComplete="off"
              maxLength={64}
              required
              data-testid="input-ex-parte-case"
            />
          </Field>
          <button
            className="usa-button"
            type="submit"
            data-testid="button-ex-parte-search"
          >
            Open case
          </button>
        </form>
        {validation && <Notice tone="error">{validation}</Notice>}
      </Panel>

      {caseId && (
        <div className="stack" style={{marginTop: 18}}>
          <Panel
            title={`Run ex parte renewal · ${caseId}`}
            subtitle="Checks the case profile, agency-held facts and exclusions, agency monthly records, and approved partner records in statutory order."
            testId="panel-run-ex-parte"
          >
            {catalog.loading ? (
              <Loading label="Loading program options" />
            ) : catalog.error ? (
              <ErrorState message={catalog.error} retry={catalog.reload} />
            ) : accessiblePrograms.length === 0 ? (
              <Notice tone="warning" testId="status-ex-parte-no-programs">
                Your account has no assigned programs. Ask an administrator to
                assign program access before running ex parte determinations.
              </Notice>
            ) : (
              <form
                onSubmit={runExParte}
                className="form-grid"
                data-testid="form-run-ex-parte"
              >
                <Field
                  label="Program"
                  hint={
                    user.role === 'admin'
                      ? 'Administrators can run determinations for any catalog program.'
                      : 'Only programs assigned to your account are available.'
                  }
                >
                  <select
                    value={programCode}
                    onChange={e => {
                      const nextProgram = e.target.value;
                      setProgramCode(nextProgram);
                      setFactProgramCode(nextProgram);
                      setFactMode('rule_fact');
                      setFactSchemaId('');
                      setFactValues({});
                      setFactFieldErrors({});
                    }}
                    data-testid="select-ex-parte-program"
                  >
                    {accessiblePrograms.map(p => (
                      <option key={p.code} value={p.code}>
                        {p.code} — {p.fullName}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field
                  label="Pathway override (optional)"
                  hint="Leave blank to use the saved case profile."
                >
                  <select
                    value={pathwayOverride}
                    onChange={e =>
                      setPathwayOverride(
                        e.target.value as '' | EligibilityPathway,
                      )
                    }
                    data-testid="select-ex-parte-pathway"
                  >
                    <option value="">Use case profile pathway</option>
                    <option value="magi">MAGI</option>
                    <option value="non_magi">
                      Non-MAGI (Aged, Blind, Disabled)
                    </option>
                  </select>
                </Field>

                <Field
                  label="Jurisdiction override (optional)"
                  hint="Leave blank to use the saved case profile."
                >
                  <select
                    value={jurisdictionOverride}
                    onChange={e => setJurisdictionOverride(e.target.value)}
                    data-testid="select-ex-parte-jurisdiction"
                  >
                    <option value="">Use case profile jurisdiction</option>
                    {jurisdictions.map(j => (
                      <option key={j.code} value={j.code}>
                        {j.name} ({j.code})
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Effective date">
                  <input
                    type="date"
                    value={effectiveOn}
                    onChange={e => setEffectiveOn(e.target.value)}
                    data-testid="input-ex-parte-effective-on"
                  />
                </Field>

                <div className="wide">
                  <button
                    type="submit"
                    className="usa-button"
                    disabled={running || !programCode}
                    data-testid="button-run-ex-parte"
                  >
                    {running
                      ? 'Running ex parte check…'
                      : 'Run ex parte renewal'}
                  </button>
                </div>
              </form>
            )}

            {latestResult && (
              <div style={{marginTop: 16}}>
                <DeterminationCard
                  determination={latestResult.determination}
                  adminExclusions={latestResult.adminExclusions}
                />
              </div>
            )}
          </Panel>

          <Panel
            title={`Agency-held eligibility facts · ${caseId}`}
            subtitle="This list includes agency-wide facts and programs available to your staff account."
            action={
              <button
                type="button"
                className="usa-button usa-button--outline"
                onClick={factsRemote.reload}
                data-testid="button-refresh-facts"
              >
                Refresh
              </button>
            }
            testId="panel-agency-facts"
          >
            {factsRemote.loading ? (
              <Loading label="Loading agency facts" />
            ) : factsRemote.error ? (
              <ErrorState
                message={factsRemote.error}
                retry={factsRemote.reload}
              />
            ) : facts.length === 0 ? (
              <Empty title="No agency eligibility facts recorded">
                Record an authoritative agency fact or administrative exclusion
                below when verified in agency systems.
              </Empty>
            ) : (
              <div className="usa-table-container--scrollable" tabIndex={0}>
                <table
                  className="usa-table usa-table--borderless"
                  data-testid="table-agency-facts"
                >
                  <caption>
                    Agency-held eligibility facts for {caseId}, newest first
                  </caption>
                  <thead>
                    <tr>
                      <th>Fact</th>
                      <th>Program</th>
                      <th>Kind</th>
                      <th>Code</th>
                      <th>Values</th>
                      <th>Status</th>
                      <th>Source</th>
                      <th>Observed</th>
                      <th>Citation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {facts.map(fact => {
                      const factSchemas = fact.programCode
                        ? (programs.find(
                            program => program.code === fact.programCode,
                          )?.agencyFactSchemas ?? [])
                        : (catalog.data?.agencyWideFactSchemas ?? []);
                      const schema = factSchemas.find(
                        item => item.factCode === fact.factCode,
                      );
                      return (
                        <tr
                          key={fact.id}
                          data-testid={`row-agency-fact-${fact.id}`}
                        >
                          <td className="mono">{fact.id}</td>
                          <td>
                            {fact.programCode
                              ? fact.programCode.toUpperCase()
                              : 'Agency-wide'}
                          </td>
                          <td>{fact.factKind.replace(/_/g, ' ')}</td>
                          <td className="mono">{fact.factCode}</td>
                          <td>
                            {Object.entries(fact.factValue || {}).length > 0 ? (
                              Object.entries(fact.factValue || {}).map(
                                ([name, value]) => (
                                  <div key={name}>
                                    <strong>
                                      {schema?.fields.find(
                                        field => field.name === name,
                                      )?.label || humanizeFactField(name)}
                                      :
                                    </strong>{' '}
                                    {displayFactValue(
                                      schema?.fields.find(
                                        field => field.name === name,
                                      ),
                                      value,
                                    )}
                                  </div>
                                ),
                              )
                            ) : (
                              <span className="text-base-dark">
                                No values recorded
                              </span>
                            )}
                          </td>
                          <td>
                            <span
                              className={tagClass(
                                fact.verificationStatus === 'verified' &&
                                  fact.reliable
                                  ? 'approved'
                                  : fact.verificationStatus === 'conflicting'
                                    ? 'returned'
                                    : 'pending',
                              )}
                            >
                              {fact.verificationStatus}
                              {!fact.reliable ? ' · unreliable' : ''}
                            </span>
                          </td>
                          <td>
                            {fact.sourceName}
                            <div className="text-base-dark font-sans-3xs">
                              {fact.recordedBy}
                            </div>
                          </td>
                          <td>
                            <DateText value={fact.observedOn} />
                          </td>
                          <td>{fact.citation}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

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
                    const next = e.target.value as
                      | 'admin_exclusion'
                      | 'rule_fact';
                    setFactMode(next);
                    setFactCode('');
                    setFactValues({});
                    setFactFieldErrors({});
                  }}
                  data-testid="select-fact-mode"
                >
                  <option value="admin_exclusion">
                    Administrative exclusion
                  </option>
                  <option value="rule_fact">
                    Rule-defined eligibility fact
                  </option>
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
                          setFactValues(current => ({
                            ...current,
                            [name]: value,
                          }));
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
                        The active rules do not define separate agency facts
                        for this scope. Enter household details in the
                        eligibility profile instead.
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
                      e.target.value as FactVerificationStatus,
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

          <Panel
            title={`Determination history · ${caseId}`}
            subtitle="Program-isolated determinations returned by the service, newest first."
            action={
              <button
                type="button"
                className="usa-button usa-button--outline"
                onClick={determinationsRemote.reload}
                data-testid="button-refresh-determinations"
              >
                Refresh
              </button>
            }
            testId="panel-determinations"
          >
            {determinationsRemote.loading ? (
              <Loading label="Loading determination history" />
            ) : determinationsRemote.error ? (
              <ErrorState
                message={determinationsRemote.error}
                retry={determinationsRemote.reload}
              />
            ) : determinations.length === 0 ? (
              <Empty title="No determinations recorded">
                Run an ex parte renewal above to record a Z3-verified
                determination for this case.
              </Empty>
            ) : (
              <div className="list-cards" data-testid="list-determinations">
                {determinations.map(det => (
                  <DeterminationCard key={det.id} determination={det} />
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}
