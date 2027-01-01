// One case: the household facts on record, and what each program's rules say about them.
import {useEffect, useRef, useState} from 'react';
import {Link} from 'wouter';
import {
  api,
  type EligibilityProfile,
  type JurisdictionOption,
  type StaffUser,
} from '../api';
import {
  ConfirmDialog,
  ErrorState,
  Facts,
  Loading,
  Notice,
  Panel,
} from '../components';
import {CasePage, caseLink} from '../components/CasePage';
import {
  PHILADELPHIA_FIELDS,
  PROFILE_GROUPS,
  PROFILE_LABELS,
  personInWords,
  profileValueInWords,
  type ProfileField,
} from '../components/eligibilityWords';
import {StatusMessage, type Status} from '../components/StatusMessage';
import {formatDate, responseError, useRemote} from '../useRemote';
import {EligibilityProfileForm, factsOnRecord} from './EligibilityProfileForm';
import {
  DeterminationCard,
  newestForEachProgram,
  outcomeInWords,
} from './EligibilityShared';
import {ProgramCatalogDetails} from './ProgramCatalogDetails';
import {
  ProgramCheck,
  programName,
  useProgramChoice,
  type CheckResult,
} from './ProgramCheck';

export function EligibilityPage({user}: {user: StaffUser}) {
  return (
    <CasePage
      title="Eligibility"
      intro="The household facts on record, and what each program’s rules say about them."
      user={user}
    >
      {caseId => <CaseEligibility caseId={caseId} user={user} />}
    </CasePage>
  );
}

function CaseEligibility({caseId, user}: {caseId: string; user: StaffUser}) {
  const catalog = useRemote(signal => api.eligibilityPrograms(signal), []);
  const facts = useRemote(
    signal => api.eligibilityProfile(caseId, signal),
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
  const newest = newestForEachProgram(determinations.data?.determinations ?? []);
  const jurisdictions = catalog.data?.jurisdictions ?? [];

  if (!catalog.data)
    return catalog.error ? (
      <ErrorState message={catalog.error} retry={catalog.reload} />
    ) : (
      <Loading label="Loading programs" />
    );
  return (
    <div className="stack">
      {facts.data ? (
        <HouseholdFacts
          caseId={caseId}
          profile={facts.data.profile}
          versionsWaiting={
            (facts.data.versions ?? []).filter(
              version => version.status !== 'superseded',
            ).length > 1
          }
          jurisdictions={jurisdictions}
          onChanged={facts.reload}
        />
      ) : facts.error ? (
        <ErrorState message={facts.error} retry={facts.reload} />
      ) : (
        <Loading label="Loading the household facts" />
      )}
      {facts.data?.profile && (
        <Panel
          title="Check a program"
          subtitle="The check reads the facts above and the agency’s records first, then approved partner reports."
          testId="panel-run-screen"
        >
          <StatusMessage status={status} testId="status-screening" />
          <ProgramCheck
            caseId={caseId}
            catalog={catalog.data}
            programs={programs}
            programCode={programCode}
            onChoose={choose}
            asking={asking}
            onAsk={setAsking}
            onSaved={result => {
              setLatest(result);
              setStatus({
                tone: 'success',
                text: `The ${programName(programs, programCode)} determination is saved: ${outcomeInWords(result.determination.outcome)}.`,
              });
              determinations.reload();
            }}
            onFailed={text => setStatus({tone: 'error', text})}
          />
        </Panel>
      )}
      <section aria-labelledby="newest-determinations">
        <h2 id="newest-determinations">Newest determination for each program</h2>
        {determinations.error ? (
          <ErrorState
            message={determinations.error}
            retry={determinations.reload}
          />
        ) : !determinations.data ? (
          <Loading label="Loading determinations" />
        ) : newest.length === 0 ? (
          <p data-testid="text-no-determinations">
            No program has been checked for this case.
          </p>
        ) : (
          <div className="list-cards" data-testid="list-determinations">
            {newest.map(determination => (
              <DeterminationCard
                key={determination.id}
                determination={determination}
                adminExclusions={
                  latest?.determination.id === determination.id
                    ? latest.adminExclusions
                    : []
                }
                programs={catalog.data?.programs ?? []}
                jurisdictions={jurisdictions}
              />
            ))}
          </div>
        )}
      </section>
      <ProgramCatalogDetails
        catalog={catalog.data}
        user={user}
        onRefresh={catalog.reload}
        onCheck={
          facts.data?.profile
            ? code => {
                choose(code);
                setAsking(true);
              }
            : undefined
        }
      />
    </div>
  );
}

function HouseholdFacts({
  caseId,
  profile,
  versionsWaiting,
  jurisdictions,
  onChanged,
}: {
  caseId: string;
  profile: EligibilityProfile | null;
  /** Staff changed the facts, and no one has chosen between the versions. */
  versionsWaiting: boolean;
  jurisdictions: JurisdictionOption[];
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const change = useRef<HTMLButtonElement>(null);
  const cancelled = useRef(false);
  useEffect(() => {
    if (!editing && cancelled.current) {
      cancelled.current = false;
      change.current?.focus();
    }
  }, [editing]);

  async function save(facts: Partial<EligibilityProfile>, done: string) {
    setBusy(true);
    try {
      const result = await api.saveEligibilityProfile(caseId, facts);
      setStatus({
        tone: 'success',
        text: result.profileConflict
          ? 'Your change is saved as a new version. The facts below stay in use until someone chooses a version.'
          : done,
      });
      setEditing(false);
      onChanged();
    } catch (e) {
      setStatus({tone: 'error', text: responseError(e)});
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  const inWords = (name: ProfileField) => {
    // The Apply form saves this as checked, though no one has checked it.
    if (name === 'ssnVerified' && profile?.selfReported && profile.ssnVerified)
      return 'Not checked by staff yet';
    return profileValueInWords(name, profile?.[name], jurisdictions);
  };
  const groups = [
    ...PROFILE_GROUPS,
    ...(PHILADELPHIA_FIELDS.some(name => typeof profile?.[name] !== 'object')
      ? [{title: 'Philadelphia programs', fields: PHILADELPHIA_FIELDS}]
      : []),
  ];

  return (
    <Panel
      title={
        !editing
          ? 'Household facts'
          : profile
            ? 'Change the household facts'
            : 'Add the household facts'
      }
      subtitle={
        profile && !editing
          ? `Last saved by ${personInWords(profile.updatedBy)} on ${formatDate(profile.updatedAt)}.`
          : undefined
      }
      action={
        profile && !editing ? (
          <button
            ref={change}
            type="button"
            className="usa-button usa-button--outline"
            onClick={() => {
              setStatus(null);
              setEditing(true);
            }}
            data-testid="button-change-profile"
          >
            Change
          </button>
        ) : undefined
      }
      testId="panel-eligibility-profile"
    >
      <StatusMessage status={status} testId="status-eligibility" />
      {editing ? (
        <EligibilityProfileForm
          profile={profile}
          jurisdictions={jurisdictions}
          busy={busy}
          onSave={facts =>
            void save(facts, 'The household facts are saved.')
          }
          onCancel={() => {
            cancelled.current = true;
            setStatus(null);
            setEditing(false);
          }}
        />
      ) : !profile ? (
        <>
          <p data-testid="status-profile-missing">
            There are no household facts on this case yet. A program can be
            checked once they are here.
          </p>
          <button
            ref={change}
            type="button"
            className="usa-button"
            onClick={() => {
              setStatus(null);
              setEditing(true);
            }}
            data-testid="button-add-profile"
          >
            Add the household facts
          </button>
        </>
      ) : (
        <>
          {versionsWaiting ? (
            <Notice
              tone="warning"
              silent
              testId="status-eligibility-pending-review"
            >
              <strong>
                There is more than one version of these facts.
              </strong>{' '}
              No program can be settled until someone chooses one.{' '}
              <Link
                href={caseLink('/staff/ex-parte', caseId)}
                data-testid="link-resolve-profile-conflict"
              >
                Choose a version
              </Link>
            </Notice>
          ) : (
            profile.selfReported && (
              <div className="self-reported">
                <Notice tone="warning" silent testId="status-self-reported">
                  <strong>
                    These are the applicant’s own answers. No one has checked
                    them yet.
                  </strong>{' '}
                  Programs that need proof cannot be approved on them alone. If
                  an answer is wrong, change it.
                </Notice>
                <button
                  type="button"
                  className="usa-button"
                  onClick={() => {
                    setStatus(null);
                    setConfirming(true);
                  }}
                  data-testid="button-confirm-answers"
                >
                  I checked these answers
                </button>
              </div>
            )
          )}
          <div className="fact-groups">
            {groups.map(group => (
              <section key={group.title}>
                <h3>{group.title}</h3>
                <Facts
                  facts={group.fields.map(name => ({
                    label: PROFILE_LABELS[name],
                    value: inWords(name),
                  }))}
                />
              </section>
            ))}
          </div>
        </>
      )}
      {confirming && profile && (
        <ConfirmDialog
          title="Did you check these answers?"
          description={`They become the agency’s own record on case ${caseId}, and decisions can then rest on them. The case history shows your name.${
            profile.ssnVerified
              ? ' This also records the Social Security number as verified. If it is not, cancel and change it first.'
              : ''
          }`}
          confirmLabel={busy ? 'Saving…' : 'Yes, I checked them'}
          danger={false}
          confirmDisabled={busy}
          onCancel={() => {
            if (!busy) setConfirming(false);
          }}
          onConfirm={() =>
            void save(
              factsOnRecord(profile),
              'The answers are saved as checked by you.',
            )
          }
        />
      )}
    </Panel>
  );
}
