// Eligibility determinations in words, shared by the Eligibility and Renewal pages.
import {Link} from 'wouter';
import type {
  ActiveAdminExclusion,
  EligibilityDetermination,
  EligibilityPathway,
  EligibilityProgram,
  JurisdictionOption,
  MissingInformationItem,
} from '../api';
import {Card, DateText, Facts, tagClass, type Fact} from '../components';
import {caseLink} from '../components/CasePage';
import {
  PATHWAYS,
  inDollars,
  jurisdictionName,
  personInWords,
} from '../components/eligibilityWords';
import {nameInWords} from '../components/RecordDetails';

type Outcome = {label: string; tone: string; next: string};
const FINISH =
  'Follow your agency’s steps to finish the case and tell the person.';
const OUTCOMES: Record<string, Outcome> = {
  eligible: {
    label: 'Eligible',
    tone: 'approved',
    next: `No facts are missing. ${FINISH}`,
  },
  ex_parte_renewed: {
    label: 'Renewed from records on file',
    tone: 'approved',
    next: `The person does not have to send anything. ${FINISH}`,
  },
  excluded: {
    label: 'Renewed, and monthly hours do not apply',
    tone: 'approved',
    next: `The person does not have to send anything or report hours. ${FINISH}`,
  },
  ineligible: {
    label: 'Not eligible',
    tone: 'returned',
    next: 'Make sure the facts on record are right. If one is wrong, change it and run the check again. Follow your agency’s steps before any benefit is denied or ended.',
  },
  additional_info_needed: {
    label: 'More information needed',
    tone: 'pending',
    next: 'Settle what is missing. Then run the check again.',
  },
  manual_review_required: {
    label: 'Staff must decide',
    tone: 'pending',
    next: 'The rules could not settle this case, so a person has to decide it.',
  },
};
const outcomeOf = (outcome: string): Outcome =>
  OUTCOMES[outcome] ?? {
    label: nameInWords(outcome),
    tone: 'pending',
    next: 'Read the reason, then decide what the case needs.',
  };

export const outcomeInWords = (outcome: string) => outcomeOf(outcome).label;

/** Saved summaries name the program that checked the rules. Staff need the reason without it. */
export function reasonInWords(summary: string): string {
  return summary
    .replace(
      /^Z3 (?:solver )?could not (?:produce a unique proof for|prove one(?: state EITC)? result for) (.+); routed to staff review\.$/,
      'The rules did not give one clear answer for $1.',
    )
    .replace(/ \(Z3-proved[^)]*\)/g, '')
    .replace(/ex parte renewed/g, 'renewed from records on file')
    .replace(/ <= /g, ', limit ');
}

const MISSING_REASONS: Record<string, string> = {
  missing: 'Missing',
  unverified: 'Not verified',
  conflicting: 'Records do not match',
  stale: 'Out of date',
};

function MissingItem({
  item,
  caseId,
  onRenewalPage,
}: {
  item: MissingInformationItem;
  caseId: string;
  onRenewalPage: boolean;
}) {
  const eligibility = onRenewalPage && (
    <Link
      href={caseLink('/staff/eligibility', caseId)}
      data-testid="link-check-answers"
    >
      {item.reason === 'missing'
        ? 'Add the household facts'
        : 'Check the answers'}
    </Link>
  );
  if (item.item === 'applicant_answers')
    return (
      <li>
        {item.detail} {eligibility}
      </li>
    );
  if (item.item === 'case_eligibility_profile')
    return item.reason === 'missing' ? (
      <li>The household facts are not on this case yet. {eligibility}</li>
    ) : (
      <li>
        There is more than one version of the household facts.{' '}
        {onRenewalPage ? (
          'Choose which one to use.'
        ) : (
          <Link href={caseLink('/staff/ex-parte', caseId)}>
            Choose which one to use
          </Link>
        )}
      </li>
    );
  return (
    <li>
      <strong>
        {MISSING_REASONS[item.reason] ?? nameInWords(item.reason)}:
      </strong>{' '}
      {item.detail}
    </li>
  );
}

const inCheckedModel = (name: string, value: unknown): Fact | null => {
  if (name === 'outcome_code' || value === null || typeof value === 'object')
    return null;
  const [, stem, unit] = /^(.*?)(?:_(dollars|cents))?$/.exec(name) ?? [];
  const words =
    typeof value === 'boolean'
      ? value
        ? 'Yes'
        : 'No'
      : typeof value === 'number' && unit
        ? inDollars(unit === 'cents' ? value / 100 : value)
        : String(value);
  return {label: nameInWords(stem ?? name), value: words};
};

export function DeterminationCard({
  determination,
  adminExclusions = [],
  programs,
  jurisdictions,
  onRenewalPage = false,
}: {
  determination: EligibilityDetermination;
  /** Known only for a check that was just run. */
  adminExclusions?: ActiveAdminExclusion[];
  programs: EligibilityProgram[];
  jurisdictions: JurisdictionOption[];
  onRenewalPage?: boolean;
}) {
  const {id, caseId, programCode, z3Proof: proof} = determination;
  const outcome = outcomeOf(determination.outcome);
  const missing = determination.missingInformation ?? [];
  const sources = determination.sourcesChecked ?? [];
  const program = programs.find(({code}) => code === programCode);
  const figures = Object.entries(proof?.model ?? {})
    .map(([name, value]) => inCheckedModel(name, value))
    .filter(fact => fact !== null);
  return (
    <Card data-testid={`card-determination-${id}`}>
      <div className="report-top">
        <h3>{program?.label ?? nameInWords(programCode)}</h3>
        <span
          className={tagClass(outcome.tone)}
          data-testid={`status-determination-${id}`}
        >
          {outcome.label}
        </span>
      </div>
      <p>{reasonInWords(determination.summary)}</p>
      {missing.length > 0 && (
        <div data-testid={`alert-missing-${id}`}>
          <p className="margin-bottom-0">
            <strong>What is missing</strong>
          </p>
          <ul className="usa-list">
            {missing.map((item, index) => (
              <MissingItem
                key={index}
                item={item}
                caseId={caseId}
                onRenewalPage={onRenewalPage}
              />
            ))}
          </ul>
        </div>
      )}
      {adminExclusions.length > 0 && (
        <div data-testid={`callout-exclusions-${id}`}>
          <p className="margin-bottom-0">
            <strong>Why monthly hours do not apply</strong>
          </p>
          <ul className="usa-list">
            {adminExclusions.map(item => (
              <li key={item.code}>
                {item.label} ({item.citation}). From: {item.source}.
              </li>
            ))}
          </ul>
        </div>
      )}
      <p>
        <strong>What to do next:</strong> {outcome.next}
      </p>
      <p className="usa-hint">
        Checked by {personInWords(determination.determinedBy)} on{' '}
        <DateText value={determination.determinedAt} />
      </p>
      <details>
        <summary>
          Reason and rule
          <span className="usa-sr-only">
            {' '}
            for {program?.label ?? programCode}
          </span>
        </summary>
        <Facts
          facts={[
            {label: 'Rule', value: determination.controllingAuthority},
            {label: 'Rules version', value: determination.rulePackageVersion},
            {
              label: 'Jurisdiction',
              value: jurisdictionName(
                determination.jurisdictionCode,
                jurisdictions,
              ),
            },
            {
              label: 'Income rules',
              value:
                PATHWAYS[determination.pathway as EligibilityPathway] ??
                nameInWords(determination.pathway),
            },
            ...(proof
              ? [
                  {
                    label: 'Second check',
                    value: proof.proofVerified
                      ? 'The rules allow only this result.'
                      : 'The rules did not give one clear result.',
                  },
                ]
              : []),
            {label: 'Determination number', value: id},
          ]}
        />
        {figures.length > 0 && (
          <>
            <h4>Figures the check worked out</h4>
            <Facts facts={figures} />
          </>
        )}
        <h4>Records checked, in order</h4>
        {sources.length > 0 ? (
          <ol>
            {sources.map(source => (
              <li key={source.order}>
                {source.source}: {source.found} found. {source.citation}
                {source.ids && source.ids.length > 0 && (
                  <span className="staff-table__under source-ids">
                    {source.ids.join(', ')}
                  </span>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <p>No records are listed for this check.</p>
        )}
      </details>
    </Card>
  );
}

/** The newest determination for each program. The API sends them newest first. */
export function newestForEachProgram(
  determinations: EligibilityDetermination[],
): EligibilityDetermination[] {
  const seen = new Set<string>();
  return determinations.filter(({programCode}) => {
    if (seen.has(programCode)) return false;
    seen.add(programCode);
    return true;
  });
}
