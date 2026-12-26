// Plain words for the monthly hours rule on the resident pages. The keys are the codes in the API's rules file, and a
// test fails when a code there has no words here. The words name things people do, not the terms in the regulations.
import type {Program} from './api';

export const PROGRAM_NAMES: Record<Program, string> = {
  snap: 'SNAP',
  medicaid: 'Medicaid',
};

/** What counts toward the monthly hours. SNAP: 7 CFR 273.24(a)(1). Medicaid: 42 CFR 435.552(a) and (b). */
export const HOURS_THAT_COUNT: Record<Program, Record<string, string>> = {
  snap: {
    WEX: 'Work for pay, for goods or services, or without pay',
    CSR: 'Community service',
    OJT: 'Training on the job',
    VTR: 'Job skills classes',
    WKF: 'Workfare, if the agency signed you up for it',
    EDU: 'School or classes the agency approves',
    JSS: 'Looking for work with the agency’s help, for less than half of your hours',
  },
  medicaid: {
    work: 'Work for pay, for goods or services, or without pay',
    community_service:
      'Community service with a public or nonprofit group that tracks your hours',
    work_program: 'A work program, such as SNAP job training',
    educational_program: 'School, if you go less than half time',
  },
};

/** Why the hours may not apply. SNAP: 7 U.S.C. 2015(o)(3); 7 CFR 273.7(b)(1). Medicaid: 42 CFR 435.552(a)(4); 435.554(c). */
export const REASONS_HOURS_MAY_NOT_APPLY: Record<
  Program,
  Record<string, string>
> = {
  snap: {
    unfit: 'A health problem keeps you from working',
    pregnant: 'You are pregnant',
    child_under_14: 'You take care of a child under 14 in your household',
    work_rule_exempt:
      'You get unemployment, work at least 30 hours a week, go to school at least half time, are in a drug or alcohol treatment program, or care for someone who cannot care for themselves',
    indian:
      'You are an Indian, Urban Indian or California Indian under federal law',
  },
  medicaid: {
    half_time_education: 'You go to school at least half time',
    pregnant_or_postpartum:
      'You are pregnant, or have Medicaid because you had a baby',
    parent_or_caretaker:
      'You care for a child 13 or younger, or for a person with a disability',
    medically_frail:
      'You have a serious health problem or special medical needs',
    treatment_program: 'You are in a drug or alcohol treatment program',
    veteran_total_disability:
      'You are a veteran with a disability rated 100 percent',
    former_foster_youth: 'You aged out of foster care',
    complying_with_tanf_work_requirements:
      'You already meet the work rules for cash help (TANF)',
    indian:
      'You are an Indian under federal law, or can get care from the Indian Health Service',
  },
};

const utc = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    ...options,
  });
/** "2027-09-04" as "September 4, 2027". */
export const dayInWords = (day: string) => utc(day, {dateStyle: 'long'});
/** "2027-08" as "August 2027". */
export const monthInWords = (month: string) =>
  utc(`${month}-01`, {month: 'long', year: 'numeric'});

export function monthsInWords(months: string[]): string {
  const words = months.map(monthInWords);
  const last = words.pop() ?? '';
  if (!words.length) return last;
  return `${words.join(', ')}${words.length > 1 ? ',' : ''} and ${last}`;
}

export function daysLeftInWords(daysLeft: number): string {
  if (daysLeft < 0) return 'This day has passed';
  if (daysLeft === 0) return 'Today is the last day';
  return daysLeft === 1 ? 'Tomorrow is the last day' : `${daysLeft} days left`;
}

/** Today where the reader is, as "2027-09-04". A last day lasts until their own midnight. */
export function todayHere(): string {
  const now = new Date();
  const two = (part: number) => String(part).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export const daysBetween = (from: string, to: string) =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  );
