// Runs one program's rules on a case. The API saves each check as an official determination, so staff confirm first.
import {useState, type FormEvent} from 'react';
import {
  api,
  staffHasProgramAccess,
  type ActiveAdminExclusion,
  type EligibilityCatalogResponse,
  type EligibilityDetermination,
  type EligibilityPathway,
  type EligibilityProgram,
  type StaffUser,
} from '../api';
import {ConfirmDialog, Field, Notice} from '../components';
import {PATHWAYS} from '../components/eligibilityWords';
import {todayHere} from '../residentWords';
import {responseError} from '../useRemote';

export type CheckResult = {
  determination: EligibilityDetermination;
  adminExclusions: ActiveAdminExclusion[];
};

/** The programs this staff member may check, and the one chosen: Medicaid or SNAP until they pick another. */
export function useProgramChoice(
  catalog: EligibilityCatalogResponse | null,
  user: StaffUser,
) {
  const [chosen, setChosen] = useState('');
  const programs = (catalog?.programs ?? []).filter(program =>
    staffHasProgramAccess(user, program.key),
  );
  const program =
    [chosen, 'MEDICAID', 'SNAP']
      .map(code => programs.find(item => item.code === code))
      .find(Boolean) ?? programs[0];
  return {programs, programCode: program?.code ?? '', choose: setChosen};
}

export const programName = (programs: EligibilityProgram[], code: string) =>
  programs.find(program => program.code === code)?.label ?? code;

export function ProgramCheck({
  caseId,
  catalog,
  programs,
  programCode,
  onChoose,
  asking,
  onAsk,
  renewal = false,
  onSaved,
  onFailed,
}: {
  caseId: string;
  catalog: EligibilityCatalogResponse;
  programs: EligibilityProgram[];
  programCode: string;
  onChoose: (programCode: string) => void;
  /** The confirm box is open. */
  asking: boolean;
  onAsk: (asking: boolean) => void;
  /** Adds the date, income rules and jurisdiction a renewal can be checked with. */
  renewal?: boolean;
  onSaved: (result: CheckResult) => void;
  onFailed: (message: string) => void;
}) {
  const [pathway, setPathway] = useState<'' | EligibilityPathway>('');
  const [jurisdiction, setJurisdiction] = useState('');
  const [effectiveOn, setEffectiveOn] = useState(todayHere);
  const [busy, setBusy] = useState(false);
  const page = renewal ? 'ex-parte' : 'screen';
  const name = programName(programs, programCode);

  async function run() {
    setBusy(true);
    try {
      const {determination, adminExclusions} = await api.runExParteRenewal(
        caseId,
        {
          programCode,
          ...(pathway ? {pathway} : {}),
          ...(jurisdiction ? {jurisdictionCode: jurisdiction} : {}),
          ...(renewal && effectiveOn ? {effectiveOn} : {}),
        },
      );
      onSaved({determination, adminExclusions: adminExclusions ?? []});
    } catch (e) {
      onFailed(responseError(e));
    } finally {
      setBusy(false);
      onAsk(false);
    }
  }

  if (programs.length === 0)
    return (
      <Notice tone="warning" silent testId="status-no-program-access">
        Your account has no programs, so you cannot run a check. Ask an
        administrator to add one.
      </Notice>
    );
  return (
    <>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onAsk(true);
        }}
        data-testid={
          renewal ? 'form-run-ex-parte' : 'form-run-eligibility-screen'
        }
      >
        <Field label="Program" hint="Only programs assigned to you are listed.">
          <select
            value={programCode}
            onChange={e => onChoose(e.target.value)}
            data-testid={`select-${page}-program`}
          >
            {programs.map(program => (
              <option key={program.code} value={program.code}>
                {program.label === program.fullName
                  ? program.label
                  : `${program.label}: ${program.fullName}`}
              </option>
            ))}
          </select>
        </Field>
        {renewal && (
          <details>
            <summary>Use another date, jurisdiction or income rule</summary>
            <div className="answer-grid">
              <Field label="Date the renewal starts">
                <input
                  type="date"
                  value={effectiveOn}
                  onChange={e => setEffectiveOn(e.target.value)}
                  data-testid="input-ex-parte-effective-on"
                />
              </Field>
              <Field label="Jurisdiction">
                <select
                  value={jurisdiction}
                  onChange={e => setJurisdiction(e.target.value)}
                  data-testid="select-ex-parte-jurisdiction"
                >
                  <option value="">The one on record</option>
                  {catalog.jurisdictions.map(({code, name: place}) => (
                    <option key={code} value={code}>
                      {place}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Medicaid income rules">
                <select
                  value={pathway}
                  onChange={e =>
                    setPathway(e.target.value as '' | EligibilityPathway)
                  }
                  data-testid="select-ex-parte-pathway"
                >
                  <option value="">The ones on record</option>
                  {Object.entries(PATHWAYS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </details>
        )}
        <button
          type="submit"
          className="usa-button margin-top-2"
          disabled={busy}
          data-testid={renewal ? 'button-run-ex-parte' : 'button-run-screen'}
        >
          {renewal
            ? 'Check and save a renewal determination'
            : 'Check and save a determination'}
        </button>
      </form>
      {asking && (
        <ConfirmDialog
          title={
            renewal
              ? `Check ${name} for renewal and save it?`
              : `Check ${name} and save the determination?`
          }
          description={`This saves an official ${name} determination on case ${caseId}, with your name and the time. It cannot be deleted. It uses the facts and records on the case now.`}
          confirmLabel={busy ? 'Checking…' : 'Check and save'}
          danger={false}
          confirmDisabled={busy}
          onCancel={() => {
            if (!busy) onAsk(false);
          }}
          onConfirm={() => void run()}
        />
      )}
    </>
  );
}
