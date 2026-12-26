import type {SubmittedBenefitApplication} from './api';

type Filed = {
  submittedAt: string;
  screeningResults: Pick<
    SubmittedBenefitApplication['screeningResults'][number],
    'expeditedService'
  >[];
};

/**
 * The last day SNAP benefits can be made available when the answers show the household is entitled to expedited service
 * (7 CFR 273.2(i)), or null. Day one is the calendar day after filing.
 */
export function expeditedSnapDueDate(application: Filed): string | null {
  const days = application.screeningResults.find(r => r.expeditedService)
    ?.expeditedService?.days;
  if (days === undefined) return null;
  const filed = new Date(application.submittedAt);
  const due = new Date(
    filed.getFullYear(),
    filed.getMonth(),
    filed.getDate() + days,
  );
  const two = (n: number) => String(n).padStart(2, '0');
  return `${due.getFullYear()}-${two(due.getMonth() + 1)}-${two(due.getDate())}`;
}
