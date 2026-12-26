// Where applicants and staff see that SNAP benefits are due within 7 days (7 CFR 273.2(i)). Identity is the only proof
// that can hold them up (273.2(i)(4)), and 273.2(f)(1)(vii) lists what can show it.
import type {
  ExpeditedServiceCheck,
  PublicScreenResult,
  SubmittedBenefitApplication,
} from '../api';
import {DateText, Notice, tagClass} from '../components';
import {expeditedSnapDueDate} from '../expeditedSnap';

/** On the SNAP result, before the application is sent. */
export function ExpeditedSnapNote({result}: {result: PublicScreenResult}) {
  if (!result.expeditedService) return null;
  const {days, authority} = result.expeditedService;
  return (
    <p data-testid="text-expedited-snap">
      <strong>You may get SNAP faster.</strong> If you qualify, the agency must
      make your benefits available within {days} days of your application (
      {authority}).
    </p>
  );
}

/** On the applicant's receipt. */
export function ExpeditedSnapNotice({
  application,
  demonstration,
}: {
  application: SubmittedBenefitApplication;
  demonstration: boolean;
}) {
  const due = expeditedSnapDueDate(application);
  if (!due) return null;
  return (
    <div style={{marginTop: 16}}>
      <Notice tone="info" testId="status-expedited-snap">
        {demonstration ? (
          <>
            <strong>This household may get SNAP faster.</strong> At a real
            agency, staff would see that benefits are due by{' '}
            <DateText value={due} /> if it qualifies.
          </>
        ) : (
          <>
            <strong>You may get SNAP faster.</strong> If you qualify, your
            benefits must be available by <DateText value={due} />. The agency
            only has to confirm who you are first. A driver’s license, a work or
            school ID, a health card or a birth certificate can work. Other
            missing papers cannot hold this up.
          </>
        )}
      </Notice>
    </div>
  );
}

const CHECKS: Record<ExpeditedServiceCheck, string> = {
  no_rule:
    'Check the 7 day test by hand. The portal has no rule for this date.',
  farm_work: 'Ask about migrant or seasonal farm work.',
  utility_bills: 'Ask which utility bills the household pays.',
  utility_allowance:
    'Look up the utility allowance for this household. The portal has no amount for it.',
  utility_area:
    'Ask where the household lives. The utility allowance there decides this.',
};

/** In the staff list of incoming applications. */
export function ExpeditedSnapDeadline({
  application,
}: {
  application: SubmittedBenefitApplication;
}) {
  const due = expeditedSnapDueDate(application);
  if (due) {
    return (
      <span className={tagClass('returned')}>
        Benefits due by <DateText value={due} />
      </span>
    );
  }
  const check = application.screeningResults.flatMap(
    result => result.expeditedServiceCheck ?? [],
  );
  if (check.length) {
    return (
      <>
        <span className={tagClass('pending')}>Check today</span>{' '}
        {check.map(item => CHECKS[item]).join(' ')}
      </>
    );
  }
  // Staff see only their own programs, so this cannot say the application leaves SNAP out.
  return application.selectedPrograms.includes('SNAP') ? (
    <>Not shown by the answers</>
  ) : (
    <>No SNAP listed</>
  );
}
