// Renewing a case from the records the agency already has, before asking the person for anything (42 CFR 435.916).
import {useState} from 'react';
import {api, type StaffUser} from '../api';
import {ErrorState, Loading, Panel} from '../components';
import {AddAgencyFact} from '../components/AddAgencyFact';
import {CasePage} from '../components/CasePage';
import {
  CaseRecords,
  ChooseVersion,
  versionsToChoose,
} from '../components/CaseRecords';
import {exemptionLabels} from '../components/eligibilityWords';
import {StatusMessage, type Status} from '../components/StatusMessage';
import {useRemote} from '../useRemote';
import {DeterminationCard, outcomeInWords} from './EligibilityShared';
import {
  ProgramCheck,
  programName,
  useProgramChoice,
  type CheckResult,
} from './ProgramCheck';

const DETERMINATIONS_SHOWN = 5;

export function ExPartePage({user}: {user: StaffUser}) {
  return (
    <CasePage
      title="Renewal"
      intro="Check whether the records the agency already has are enough to renew. Ask the person only for what is still missing."
      user={user}
    >
      {caseId => <Renewal caseId={caseId} user={user} />}
    </CasePage>
  );
}

function Renewal({caseId, user}: {caseId: string; user: StaffUser}) {
  const catalog = useRemote(signal => api.eligibilityPrograms(signal), []);
  const reference = useRemote(signal => api.reference(signal), []);
  const sources = useRemote(
    signal => api.eligibilitySources(caseId, signal),
    [caseId],
  );
  const determinations = useRemote(
    signal => api.determinations(caseId, signal),
    [caseId],
  );
  const {programs, programCode, choose} = useProgramChoice(catalog.data, user);
  const [asking, setAsking] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [latest, setLatest] = useState<CheckResult | null>(null);
  const [showAll, setShowAll] = useState(false);

  if (!catalog.data)
    return catalog.error ? (
      <ErrorState message={catalog.error} retry={catalog.reload} />
    ) : (
      <Loading label="Loading programs" />
    );
  const {programs: allPrograms, jurisdictions} = catalog.data;
  const versions = sources.data ? versionsToChoose(sources.data) : [];
  const saved = (text: string) => {
    setStatus({tone: 'success', text});
    sources.reload();
  };
  const history = determinations.data?.determinations ?? [];
  const card = (determination: (typeof history)[number]) => (
    <DeterminationCard
      key={determination.id}
      determination={determination}
      adminExclusions={
        latest?.determination.id === determination.id
          ? latest.adminExclusions
          : []
      }
      programs={allPrograms}
      jurisdictions={jurisdictions}
      onRenewalPage
    />
  );
  return (
    <div className="stack">
      <StatusMessage status={status} testId="status-ex-parte" />
      {versions.length > 0 && (
        <ChooseVersion
          caseId={caseId}
          versions={versions}
          jurisdictions={jurisdictions}
          onSaved={saved}
          onFailed={sources.reload}
        />
      )}
      <Panel title="Check for renewal" testId="panel-run-ex-parte">
        <ProgramCheck
          caseId={caseId}
          catalog={catalog.data}
          programs={programs}
          programCode={programCode}
          onChoose={choose}
          asking={asking}
          onAsk={setAsking}
          renewal
          onSaved={result => {
            setLatest(result);
            setStatus({
              tone: 'success',
              text: `The ${programName(programs, programCode)} renewal check is saved: ${outcomeInWords(result.determination.outcome)}.`,
            });
            determinations.reload();
          }}
          onFailed={text => setStatus({tone: 'error', text})}
        />
      </Panel>
      <section aria-labelledby="determinations-heading">
        <h2 id="determinations-heading">Determinations, newest first</h2>
        {determinations.error ? (
          <ErrorState
            message={determinations.error}
            retry={determinations.reload}
          />
        ) : !determinations.data ? (
          <Loading label="Loading determinations" />
        ) : history.length === 0 ? (
          <p data-testid="text-no-determinations">
            No program has been checked for this case.
          </p>
        ) : (
          <>
            <div className="list-cards" data-testid="list-determinations">
              {(showAll ? history : history.slice(0, DETERMINATIONS_SHOWN)).map(
                card,
              )}
            </div>
            {!showAll && history.length > DETERMINATIONS_SHOWN && (
              <button
                type="button"
                className="usa-button usa-button--outline margin-top-2"
                onClick={() => setShowAll(true)}
                data-testid="button-all-determinations"
              >
                Show all {history.length} determinations
              </button>
            )}
          </>
        )}
      </section>
      {sources.data ? (
        <CaseRecords
          sources={sources.data}
          catalog={catalog.data}
          labels={exemptionLabels(reference.data)}
          onSaved={saved}
        />
      ) : sources.error ? (
        <ErrorState message={sources.error} retry={sources.reload} />
      ) : (
        <Loading label="Loading the records on this case" />
      )}
      <details data-testid="panel-add-agency-fact">
        <summary>Add a fact the agency already has</summary>
        <AddAgencyFact
          caseId={caseId}
          catalog={catalog.data}
          programs={programs}
          programCode={programCode}
          onSaved={sources.reload}
        />
      </details>
    </div>
  );
}
