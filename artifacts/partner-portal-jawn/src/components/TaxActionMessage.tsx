// What the last press on a tax help page did, or why it was refused and what to do about it.
import {Link} from 'wouter';
import type {ApiError} from '../api';
import {responseError} from '../useRemote';
import {ActionMessage} from './ActionMessage';

// The server's own words name its rule packages and checks. These say what stands in the way.
const IN_WORDS: Record<string, string> = {
  RULE_PACKAGE_UNAVAILABLE:
    'The tax rules for this jurisdiction and year are not published here yet, so the portal cannot work out this return.',
  VERIFIED_RULE_PROOF_REQUIRED:
    'This return’s figures do not come from published tax rules, so it cannot be reviewed yet.',
};
const WHAT_TO_DO: Record<string, string> = {
  SEPARATION_OF_DUTIES_VIOLATION:
    'Ask someone who did not prepare this return to review it.',
  QUALITY_REVIEW_REQUIRED:
    'Someone who did not prepare it has to record a quality review first.',
  CONSENT_AND_SIGNATURE_REQUIRED:
    'Record the taxpayer’s consent and signature name first.',
  RULE_PACKAGE_UNAVAILABLE: 'Ask an administrator to publish them.',
  VERIFIED_RULE_PROOF_REQUIRED: 'Calculate it again first.',
  VITA_SEASON_CLOSED:
    'That filing season is closed, so nothing new can be added to it.',
};

export function TaxActionMessage({
  done,
  error,
}: {
  done: string;
  error: unknown;
}) {
  const code = (error as ApiError | null)?.code ?? '';
  return (
    <ActionMessage
      done={done}
      testId="status-vita"
      problem={
        error ? (
          <>
            {IN_WORDS[code] ?? responseError(error)} {WHAT_TO_DO[code]}
            {code === 'IRS_CERT_REQUIRED' && (
              <Link href="/staff/vita/certifications">
                See your IRS certifications
              </Link>
            )}
          </>
        ) : undefined
      }
    />
  );
}
