// One report that a community partner types: the answers on the form, what is wrong with them, and the record that is
// sent. The agency checks the record again with the same rules as a signed report (api-server rules.js).
import type {PartnerReportChoices, Program} from './api';
import type {AnswerProblem} from './applyQuestions';
import {HOURS_THAT_COUNT} from './residentWords';

export type ReportAnswers = {
  kind: 'activity' | 'exemption';
  caseId: string;
  program: Program | '';
  activity: string;
  hours: string;
  from: string;
  to: string;
  contact: string;
  proof: string;
  reason: string;
  statement: boolean;
  jobTitle: string;
};

export const EMPTY_ANSWERS: ReportAnswers = {
  kind: 'activity',
  caseId: '',
  program: '',
  activity: '',
  hours: '',
  from: '',
  to: '',
  contact: '',
  proof: '',
  reason: '',
  statement: false,
  jobTitle: '',
};

/** Why the hours may not apply to the person the partner helps. The keys are the codes in the API's rules file. */
export const REASON_WORDS: Record<string, string> = {
  unfit: 'A health problem keeps them from working',
  pregnant: 'They are pregnant',
  child_under_14: 'They take care of a child under 14 in their household',
  work_rule_exempt:
    'They get unemployment, work at least 30 hours a week, go to school at least half time, are in a drug or alcohol treatment program, or care for someone who cannot care for themselves',
  indian:
    'They are an Indian, Urban Indian or California Indian under federal law',
  half_time_education: 'They go to school at least half time',
  pregnant_or_postpartum:
    'They are pregnant, or have Medicaid because they had a baby',
  parent_or_caretaker:
    'They care for a child 13 or younger, or for a person with a disability',
  medically_frail:
    'They have a serious health problem or special medical needs',
  treatment_program: 'They are in a drug or alcohol treatment program',
  veteran_total_disability:
    'They are a veteran with a disability rated 100 percent',
  former_foster_youth: 'They aged out of foster care',
  complying_with_tanf_work_requirements:
    'They already meet the work rules for cash help (TANF)',
};
export const reasonWords = (id: string, label = id) =>
  REASON_WORDS[id] ?? label;

/** What the person did, where the words for residents say "you". */
const ACTIVITY_WORDS: Record<string, string> = {
  JSS: 'Looking for work with our help, for less than half of their hours',
  WKF: 'Workfare, if the agency signed them up for it',
  educational_program: 'School, if they go less than half time',
  community_service:
    'Community service with a public or nonprofit group that tracks the hours',
};
export const activityWords = (
  program: Program | '',
  code: string,
  label = code,
) =>
  ACTIVITY_WORDS[code] ??
  ((program && HOURS_THAT_COUNT[program][code]) || label);

const SOCIAL_SECURITY_NUMBER = /\b\d{3}[- ]?\d{2}[- ]?\d{4}\b/;

/** Medicaid asks for a person who can confirm community service (42 CFR 435.552(b)). */
export const needsContact = ({kind, program, activity}: ReportAnswers) =>
  kind === 'activity' &&
  program === 'medicaid' &&
  activity === 'community_service';

export const needsStatement = (
  {kind, program, reason}: ReportAnswers,
  choices: PartnerReportChoices,
) =>
  kind === 'exemption' &&
  program !== '' &&
  Boolean(
    choices[program].reasons.find(({id}) => id === reason)?.needsStatement,
  );

export function reportProblems(
  answers: ReportAnswers,
  choices: PartnerReportChoices,
): AnswerProblem[] {
  const problems: AnswerProblem[] = [];
  const need = (field: string, wrong: boolean, message: string) => {
    if (wrong) problems.push({field, message});
  };
  need('report-case', !answers.caseId.trim(), 'Enter the case number.');
  need('report-program-snap', !answers.program, 'Choose SNAP or Medicaid.');
  if (answers.kind === 'activity') {
    const hours = Number(answers.hours);
    need(
      'report-activity',
      Boolean(answers.program) && !answers.activity,
      'Choose what the person did.',
    );
    need(
      'report-hours',
      !(hours > 0 && hours <= 744),
      'Enter the hours as a number, such as 40. One month has at most 744.',
    );
    need('report-from', !answers.from, 'Enter the first day.');
    need('report-to', !answers.to, 'Enter the last day.');
    if (answers.from && answers.to) {
      if (answers.to < answers.from)
        need('report-to', true, 'The last day must be on or after the first.');
      else
        need(
          'report-to',
          answers.from.slice(0, 7) !== answers.to.slice(0, 7),
          'Both days must be in the same month. Send one report for each month.',
        );
    }
    need(
      'report-contact',
      needsContact(answers) && !answers.contact.trim(),
      'Enter a person who can confirm the hours, and their phone or email.',
    );
  } else {
    need(
      'report-reason',
      Boolean(answers.program) && !answers.reason,
      'Choose the reason.',
    );
    need('report-from', !answers.from, 'Enter the day the reason started.');
    need(
      'report-to',
      Boolean(answers.from && answers.to && answers.to < answers.from),
      'The last day must be on or after the first.',
    );
    need(
      'report-statement',
      needsStatement(answers, choices) && !answers.statement,
      'This reason needs a statement from a medical or social work provider. Check the box when you have it.',
    );
  }
  need('report-job', !answers.jobTitle.trim(), 'Enter your job title.');
  for (const [field, text] of [
    ['report-case', answers.caseId],
    ['report-contact', answers.contact],
    ['report-proof', answers.proof],
    ['report-job', answers.jobTitle],
  ])
    need(
      field,
      SOCIAL_SECURITY_NUMBER.test(text),
      'This looks like a Social Security number. Take it out.',
    );
  return problems;
}

/** The record the agency stores. The server adds the name on the account. */
export function reportRecord(answers: ReportAnswers) {
  const shared = {
    clientCaseId: answers.caseId.trim(),
    program: answers.program,
    certifyingOfficialTitle: answers.jobTitle.trim(),
  };
  if (answers.kind === 'exemption')
    return {
      ...shared,
      exemptionBasis: answers.reason,
      appliesFrom: answers.from,
      ...(answers.to ? {appliesThrough: answers.to} : {}),
      ...(answers.statement ? {providerStatementAttached: true} : {}),
    };
  return {
    ...shared,
    activityTypeCode: answers.activity,
    hoursCertified: Number(answers.hours),
    activityStartDate: answers.from,
    activityEndDate: answers.to,
    ...(answers.contact.trim()
      ? {confirmingContact: answers.contact.trim()}
      : {}),
    ...(answers.proof.trim() ? {supportingEvidence: answers.proof.trim()} : {}),
  };
}

const REFUSALS: Record<string, string> = {
  CONSENT_REQUIRED:
    'This person has not said yes to your organization, or their yes has ended. Ask them to choose you on their own page, under Your case. Then send the report again.',
  DUPLICATE_REPORT:
    'Your organization already sent this report. You do not need to send it again.',
  DSA_REQUIRED:
    'Your organization needs a signed data sharing agreement first. Call the agency.',
  PARTNER_SUSPENDED:
    'The agency has paused reports from your organization. Call the agency.',
  PARTNER_NOT_APPROVED:
    'The agency has not approved your organization yet. Call the agency.',
  PARTNER_TYPE_NOT_ALLOWED:
    'Your kind of organization cannot send this. Call the agency if you think that is wrong.',
  SOCIAL_SECURITY_NUMBER:
    'One of your answers looks like a Social Security number. Take it out and send the report again.',
};
/** Why the agency refused the report, in words about the form. */
export const refusalWords = (code: unknown, message: string) =>
  REFUSALS[String(code)] ?? message;
