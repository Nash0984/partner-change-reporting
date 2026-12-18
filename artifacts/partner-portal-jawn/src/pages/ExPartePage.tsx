import {useEffect, useMemo, useState} from 'react';
import {Link} from 'wouter';
import {
  api,
  formatStaffRole,
  staffHasProgramAccess,
  type ActiveAdminExclusion,
  type EligibilityDetermination,
  type EligibilityPathway,
  type StaffUser,
} from '../api';
import {
  Empty,
  ErrorState,
  Field,
  Loading,
  Notice,
  PageIntro,
  Panel,
} from '../components';
import {EligibilityConflictReviewPanel} from '../components/EligibilityConflictReviewPanel';
import {RecordAgencyFactPanel} from '../components/RecordAgencyFactPanel';
import {caseIdValid, responseError, useRemote} from '../useRemote';
import {DeterminationCard} from './EligibilityShared';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function initialCaseFromSearch(): string {
  const raw =
    new URLSearchParams(window.location.search).get('caseId')?.trim() || '';
  return caseIdValid(raw) ? raw : '';
}

export function ExPartePage({user}: {user: StaffUser}) {
  const catalog = useRemote(signal => api.eligibilityPrograms(signal), []);
  const initialCase = useMemo(() => initialCaseFromSearch(), []);
  const [entry, setEntry] = useState(initialCase);
  const [caseId, setCaseId] = useState(initialCase);
  const [validation, setValidation] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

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

  const sourcesRemote = useRemote(
    signal =>
      caseId ? api.eligibilitySources(caseId, signal) : Promise.resolve(null),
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
        subtitle="Enter the case number to review eligibility sources, resolve conflicts, run an ex parte renewal, and inspect past determinations."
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
                    onChange={e => setProgramCode(e.target.value)}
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

          <EligibilityConflictReviewPanel
            caseId={caseId}
            programs={programs}
            agencyWideFactSchemas={catalog.data?.agencyWideFactSchemas ?? []}
            loading={sourcesRemote.loading}
            error={sourcesRemote.error}
            sources={sourcesRemote.data}
            onReload={sourcesRemote.reload}
            onResolved={text => {
              setError('');
              setMessage(text);
            }}
            onError={text => {
              setMessage('');
              setError(text);
            }}
          />

          <RecordAgencyFactPanel
            caseId={caseId}
            selectedProgramCode={programCode}
            accessiblePrograms={accessiblePrograms}
            agencyWideFactSchemas={catalog.data?.agencyWideFactSchemas ?? []}
            adminExclusions={adminExclusions}
            onRecorded={text => {
              setError('');
              setMessage(text);
              sourcesRemote.reload();
            }}
            onError={text => {
              setMessage('');
              setError(text);
            }}
          />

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
