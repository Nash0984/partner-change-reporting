import {Link, useLocation} from 'wouter';
import type {ActiveAdminExclusion, EligibilityDetermination} from '../api';
import {DateText, Notice, tagClass, Card} from '../components';
import {RecordDetails} from '../components/RecordDetails';

export function outcomeBadgeClass(outcome: string): string {
  if (
    outcome === 'eligible' ||
    outcome === 'ex_parte_renewed' ||
    outcome === 'excluded'
  ) {
    return 'approved';
  }
  if (outcome === 'ineligible') {
    return 'returned';
  }
  return 'pending';
}

export function formatOutcomeLabel(outcome: string): string {
  const labels: Record<string, string> = {
    eligible: 'Eligible',
    ex_parte_renewed: 'Ex parte renewed',
    excluded: 'Administratively excluded',
    ineligible: 'Ineligible',
    additional_info_needed: 'Additional info needed',
    manual_review_required: 'Manual review required',
  };
  return labels[outcome] || outcome.replace(/_/g, ' ');
}

export function DeterminationCard({
  determination,
  adminExclusions,
}: {
  determination: EligibilityDetermination;
  adminExclusions?: ActiveAdminExclusion[];
}) {
  const sources = Array.isArray(determination.sourcesChecked)
    ? determination.sourcesChecked
    : [];
  const missing = Array.isArray(determination.missingInformation)
    ? determination.missingInformation
    : [];
  const proof = determination.z3Proof;
  const [location] = useLocation();

  return (
    <Card data-testid={`card-determination-${determination.id}`}>
      <div className="report-top">
        <div>
          <h3>{determination.programCode}</h3>
          <div className="report-meta">
            <span className="mono">{determination.id}</span>
            <span>Jurisdiction {determination.jurisdictionCode}</span>
            <span>Pathway {determination.pathway}</span>
            <span className="mono">{determination.rulePackageVersion}</span>
          </div>
        </div>
        <span
          className={tagClass(outcomeBadgeClass(determination.outcome))}
          data-testid={`status-determination-${determination.id}`}
        >
          {formatOutcomeLabel(determination.outcome)}
        </span>
      </div>

      <p>{determination.summary}</p>

      <div className="report-meta">
        <span>Authority: {determination.controllingAuthority}</span>
        <span>Determined by {determination.determinedBy}</span>
        <span>
          <DateText value={determination.determinedAt} />
        </span>
      </div>

      {adminExclusions && adminExclusions.length > 0 && (
        <div
          className="callout"
          style={{marginTop: 12}}
          data-testid={`callout-exclusions-${determination.id}`}
        >
          <strong>Active administrative exclusions</strong>
          <ul style={{margin: '6px 0 0', paddingLeft: 20}}>
            {adminExclusions.map(ex => (
              <li key={ex.code}>
                <strong>{ex.label}</strong> ({ex.citation}) — {ex.source}
              </li>
            ))}
          </ul>
        </div>
      )}

      {missing.length > 0 && (
        <div style={{marginTop: 12}}>
          <Notice tone="warning" testId={`alert-missing-${determination.id}`}>
            <strong>Verification items to resolve ({missing.length}):</strong>
            <ul className="margin-y-05 padding-left-3">
              {missing.map(item => (
                <li key={`${item.item} ${item.detail}`}>
                  {item.detail}
                  {item.item === 'applicant_answers' &&
                    location !== '/staff/eligibility' && (
                      <>
                        {' '}
                        <Link
                          href={`/staff/eligibility?caseId=${encodeURIComponent(determination.caseId)}`}
                          data-testid={`link-check-answers-${determination.id}`}
                        >
                          Check the answers
                        </Link>
                      </>
                    )}
                </li>
              ))}
            </ul>
          </Notice>
        </div>
      )}

      <div className="report-detail">
        <h4>Sources checked in order</h4>
        {sources.length > 0 ? (
          <ol className="trail">
            {sources.map(entry => (
              <li key={entry.order}>
                <strong>{entry.source}</strong> — {entry.found}{' '}
                {entry.found === 1 ? 'record' : 'records'} found
                {entry.ids && entry.ids.length > 0
                  ? ` (${entry.ids.join(', ')})`
                  : ''}
                . {entry.citation || ''}
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-base-dark font-sans-3xs">
            No source trail was returned.
          </p>
        )}
      </div>

      {proof && (
        <details className="report-detail">
          <summary>
            Z3 formal verification proof ·{' '}
            {proof.proofVerified
              ? 'Unique proof verified'
              : `Status: ${proof.status}`}
          </summary>
          <div className="report-meta" style={{marginTop: 10}}>
            <span>Solver: {proof.solverVersion || 'Z3'}</span>
            <span>Status: {proof.status}</span>
            <span>Uniqueness: {proof.uniqueness || 'Not recorded'}</span>
            <span>Verified: {proof.proofVerified ? 'Yes' : 'No'}</span>
          </div>
          {proof.model && (
            <>
              <p
                className="text-base-dark font-sans-3xs"
                style={{marginBottom: 6}}
              >
                Figures the check worked out
              </p>
              <RecordDetails record={proof.model} />
            </>
          )}
        </details>
      )}
    </Card>
  );
}
