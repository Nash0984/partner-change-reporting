// Audit entries in words. The server keeps a short code, who did it and a few named values. Staff read a sentence.
import {formatDate} from '../useRemote.ts';

export type AuditEntry = Record<string, unknown>;
type Detail = Record<string, unknown>;

const detailOf = (entry: AuditEntry): Detail =>
  entry.detail && typeof entry.detail === 'object'
    ? (entry.detail as Detail)
    : {};

const words = (code: string) => {
  const text = code.replace(/_/g, ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const REFUSED_BECAUSE: Record<string, string> = {
  'no program access': 'the account does not cover that program',
  'no access to this program': 'the account does not cover that program',
  'no vita access': 'the account does not cover free tax help',
  'admin role needed': 'only an administrator can do it',
  'second factor needed': 'the second sign-in step was not done',
};
const KINDS_OF_RECORD: Record<string, string> = {
  hours: 'Hours',
  exemption: 'A reason the hours do not apply',
};

/** What happened, by code. Each gets a function that reads one value of the entry as text. */
const SENTENCES: Record<string, (value: (name: string) => string) => string> = {
  // Partners
  PARTNER_ADDED: value => `${value('name')} was added as a partner.`,
  PARTNER_APPROVED: value => `Partner ${value('partnerId')} was approved.`,
  PARTNER_SUSPENDED: value => `Partner ${value('partnerId')} was suspended.`,
  PARTNER_TYPE_SET: value =>
    `The kind of partner was set for partner ${value('partnerId')}.`,
  PARTNER_KEY_ADDED: value =>
    `A key was added for partner ${value('partnerId')}.`,
  PARTNER_KEY_REVOKED: value =>
    `A key was revoked for partner ${value('partnerId')}.`,
  PARTNER_USER_CREATED: value =>
    `An account for ${value('username')} was added at partner ${value('partnerId')}.`,
  PARTNER_USER_TURNED_OFF: value =>
    `The partner account ${value('username')} was turned off.`,
  PARTNER_USER_TURNED_ON: value =>
    `The partner account ${value('username')} was turned on.`,
  PARTNER_USER_SIGNED_OUT: () => 'Signed out of the partner app.',
  PARTNER_SIGNATURE_REFUSED: () =>
    'A request was refused because its signature could not be confirmed.',
  PARTNER_STANDING_REFUSED: () =>
    'A request was refused because the partner may not send reports right now.',
  DSA_REFUSED: () =>
    'A request was refused because the partner has no data sharing agreement on file.',
  CONSENT_REFUSED: value =>
    `A report about case ${value('caseId')} was refused because the person has not agreed to sharing.`,
  SOCIAL_SECURITY_NUMBER_REFUSED: () =>
    'Something was refused because it held a Social Security number.',
  // Reports and case records
  ACTIVITY_REPORTED: value =>
    `Hours were reported for case ${value('caseId')}.`,
  EXEMPTION_CLAIMED: value =>
    `A reason the hours do not apply was reported for case ${value('caseId')}.`,
  REPORT_APPROVED: value =>
    `Report ${value('id')} for case ${value('caseId')} was approved.`,
  REPORT_RETURNED: value =>
    `Report ${value('id')} for case ${value('caseId')} was returned.`,
  PARTNER_REPORT_SUPERSEDED_BY_STAFF: value =>
    `Approved report ${value('id')} for case ${value('caseId')} was set aside.`,
  AGENCY_RECORD_ADDED: value =>
    `${KINDS_OF_RECORD[value('kind')] ?? 'A record'} from the agency’s records ${value('kind') === 'hours' ? 'were' : 'was'} added to case ${value('caseId')}.`,
  AGENCY_MONTHLY_RECORD_SUPERSEDED: value =>
    `An agency record on case ${value('caseId')} was set aside.`,
  AGENCY_ELIGIBILITY_FACT_RECORDED: value =>
    `A fact was recorded on case ${value('caseId')}.`,
  AGENCY_ELIGIBILITY_FACT_SUPERSEDED: value =>
    `A fact on case ${value('caseId')} was set aside.`,
  CASE_RECORD_EXPORTED: value =>
    `The record of case ${value('caseId')} was downloaded.`,
  CASE_PROGRAM_STATUS_UPDATED: value =>
    `The program status of case ${value('caseId')} was changed.`,
  ELIGIBILITY_PROFILE_UPDATED: value =>
    `The household facts of case ${value('caseId')} were changed.`,
  ELIGIBILITY_PROFILE_VERSION_RECORDED: value =>
    `New household facts came in for case ${value('caseId')} and wait for review.`,
  ELIGIBILITY_PROFILE_VERSION_SUPERSEDED: value =>
    `Some household facts of case ${value('caseId')} were set aside.`,
  APPLICANT_ANSWERS_CONFIRMED: value =>
    `The applicant’s answers on case ${value('caseId')} were checked and kept.`,
  PUBLIC_APPLICATION_SUBMITTED: value =>
    `An application was sent. It is case ${value('caseId')}.`,
  EX_PARTE_DETERMINATION_RUN: value =>
    `A renewal from agency records was worked out for case ${value('caseId')}.`,
  SHARED_RULE_EVALUATED: () => 'A shared rule was checked.',
  CASE_REFERRAL_CREATED: value =>
    `Case ${value('caseId')} was referred to another service.`,
  CASE_REFERRAL_UPDATED: value =>
    `The referral on case ${value('caseId')} was updated.`,
  // Notices, mail and answers
  CLIENT_NOTICE_SENT: value =>
    `A notice was sent to the person on case ${value('caseId')}.`,
  NOTICE_DELIVERY_EVENT: value =>
    `News came in about delivery of notice ${value('noticeId')}.`,
  NOTICE_DELIVERY_UPDATED: value =>
    `Delivery of notice ${value('noticeId')} changed.`,
  CONTACT_PREFERENCES_UPDATED: value =>
    `How to reach the person on case ${value('caseId')} was changed.`,
  SMS_OPT_OUT_RECEIVED: () => 'A person asked to stop getting text messages.',
  ANSWER_DEADLINE_RECORDED: value =>
    `The last day to answer was recorded for case ${value('caseId')}.`,
  ANSWER_DEADLINE_CORRECTED: value =>
    `The last day to answer was corrected for case ${value('caseId')}.`,
  ANSWER_DEADLINE_WITHDRAWN: value =>
    `The last day to answer was withdrawn for case ${value('caseId')}.`,
  CASE_CORRESPONDENCE_RECEIVED: value =>
    `A message came in for case ${value('caseId')}.`,
  CASE_CORRESPONDENCE_PROGRAMS_ASSIGNED: value =>
    `A message on case ${value('caseId')} was given to a program.`,
  CASE_CORRESPONDENCE_REVIEWED: value =>
    `A message on case ${value('caseId')} was marked as read.`,
  CASE_CORRESPONDENCE_DELETED: value =>
    `A message on case ${value('caseId')} was deleted.`,
  // The person's own page
  PERSON_CODE_ISSUED: value =>
    `A code was made for the person on case ${value('caseId')}.`,
  PERSON_SIGNED_IN: () => 'Opened their own page.',
  PERSON_SIGNED_OUT: () => 'Signed out of their own page.',
  PERSON_SIGN_IN_REFUSED: () =>
    'Someone tried to open a person’s page and was refused.',
  CONSENT_GIVEN: value =>
    `Partner ${value('partnerId')} was allowed to share about the person.`,
  CONSENT_STOPPED: value =>
    `Sharing by partner ${value('partnerId')} was stopped.`,
  // Staff and sign-in
  OWNER_CREATED: value =>
    `The first account, ${value('username')}, was created.`,
  STAFF_CREATED: value => `An account for ${value('username')} was added.`,
  STAFF_TURNED_OFF: value => `The account ${value('username')} was turned off.`,
  STAFF_TURNED_ON: value => `The account ${value('username')} was turned on.`,
  STAFF_SECOND_FACTOR_RESET: value =>
    `The second sign-in step of ${value('username')} was reset.`,
  STAFF_SIGNED_OUT: () => 'Signed out.',
  PROGRAM_ACCESS_CHANGED: value =>
    `The programs of ${value('username')} were changed.`,
  STAFF_ACCESS_REFUSED: () =>
    'A staff page was refused to someone who was not signed in.',
  ACCESS_REFUSED: value => {
    const because = REFUSED_BECAUSE[value('reason')];
    const what = value('caseId')
      ? `Something on case ${value('caseId')}`
      : value('area')
        ? 'The tax rules page'
        : 'A request';
    return `${what} was refused${because ? ` because ${because}` : ''}.`;
  },
  INSTANCE_SCOPE_UPDATED: () =>
    'The jurisdiction or agency name of the portal was changed.',
  DEMO_RESET: () => 'The starting records were loaded.',
  // Free tax help
  VITA_CERTIFICATION_RECORDED: value =>
    `A volunteer certification was recorded for ${value('username')}.`,
  VITA_CERT_REFUSED: () =>
    'Work on a tax return was refused because of the volunteer’s certification.',
  VITA_QR_CERT_REFUSED: () =>
    'A quality review was refused because of the volunteer’s certification.',
  VITA_SOD_VIOLATION_DENIED: () =>
    'A quality review was refused because the same person prepared the return.',
  VITA_RETURN_CREATED: value =>
    `A tax return for ${value('taxYear')} was started.`,
  VITA_RETURN_CALCULATED: value =>
    `A tax return for ${value('taxYear')} was worked out.`,
  VITA_RETURN_CALCULATION_UNRESOLVED: value =>
    `A tax return for ${value('taxYear')} could not be worked out.`,
  VITA_QUALITY_REVIEW_APPROVED: value =>
    `A tax return prepared by ${value('preparedBy')} passed quality review.`,
  VITA_RETURN_QUEUED_EFILE: value =>
    `A tax return for ${value('taxYear')} was made ready to e-file.`,
  VITA_MEF_XML_GENERATED: value =>
    `The e-file for a ${value('taxYear')} tax return was drafted.`,
  VITA_EFILE_TRANSMITTED: value =>
    `A tax return for ${value('taxYear')} was recorded as sent.`,
  VITA_EFILE_ACKNOWLEDGED: value =>
    `An answer about a ${value('taxYear')} tax return was recorded.`,
  VITA_EFILE_REPEAT_TRANSMISSION_REFUSED: () =>
    'Sending a tax return a second time was refused.',
  VITA_EFILE_REPEAT_ACKNOWLEDGEMENT_REFUSED: () =>
    'A second answer about the same tax return was refused.',
  VITA_SEASON_TAX_DATA_DELETED: value =>
    `The tax data for ${value('taxYear')} was deleted at the end of the season.`,
  POLICY_PACKAGE_DRAFT_CREATED: value =>
    `Tax rules ${value('packageId')} were started.`,
  POLICY_PACKAGE_DRAFT_UPDATED: value =>
    `Tax rules ${value('packageId')} were changed.`,
  POLICY_SOURCE_ADDED: value =>
    `A source was added to tax rules ${value('packageId')}.`,
  POLICY_SOURCE_REVIEWED: value =>
    `A source for tax rules ${value('packageId')} was reviewed.`,
  POLICY_PACKAGE_VALIDATED: value =>
    `Tax rules ${value('packageId')} were tested.`,
  POLICY_PACKAGE_APPROVED: value =>
    `Tax rules ${value('packageId')} were approved.`,
  POLICY_PACKAGE_PUBLISHED: value =>
    `Tax rules ${value('packageId')} were put to use.`,
  POLICY_PACKAGE_WITHDRAWN: value =>
    `Tax rules ${value('packageId')} were withdrawn.`,
  // The platform
  AGENCY_CREATED: value => `The agency ${value('agencyKey')} was added.`,
  AGENCY_CONFIGURATION_UPDATED: value =>
    `The settings of the agency ${value('agencyKey')} were changed.`,
  AGENCY_PAUSED: value => `The agency ${value('agencyKey')} was paused.`,
  AGENCY_ACTIVATED: value =>
    `The agency ${value('agencyKey')} was turned back on.`,
  AGENCY_DOMAIN_ADDED: value =>
    `The web address ${value('hostname')} was added for the agency ${value('agencyKey')}.`,
  AGENCY_DOMAIN_VERIFIED: value =>
    `The web address ${value('hostname')} was confirmed for the agency ${value('agencyKey')}.`,
  PLATFORM_DEPLOYMENT_REGISTERED: value =>
    `The site ${value('deploymentId')} was added to service health.`,
  PLATFORM_DEPLOYMENT_ENABLED: value =>
    `Checks from the site ${value('deploymentId')} were turned on.`,
  PLATFORM_DEPLOYMENT_DISABLED: value =>
    `Checks from the site ${value('deploymentId')} were turned off.`,
  PLATFORM_RETENTION_SCHEDULE_UPDATED: value =>
    `How long to keep ${value('programCode')} check records at ${value('deploymentId')} was changed.`,
  PLATFORM_RETENTION_PERIOD_UPDATED: value =>
    `The period ${value('periodKey')} for ${value('programCode')} at ${value('deploymentId')} was changed.`,
  PLATFORM_HEALTH_SETTINGS_CHANGED: () =>
    'When service health raises a problem was changed.',
  PLATFORM_ALERT_ACKNOWLEDGED: value =>
    `A problem at ${value('deploymentId') || 'every site'} was marked as being looked at.`,
  PLATFORM_PASSWORD_MINIMUM_LENGTH_CHANGED: value =>
    `The shortest password allowed was changed from ${value('oldValue')} to ${value('newValue')} characters.`,
};

export function auditSentence(entry: AuditEntry): string {
  const detail = detailOf(entry);
  const action = typeof entry.action === 'string' ? entry.action : '';
  const value = (name: string) => {
    const found = detail[name];
    return typeof found === 'string' || typeof found === 'number'
      ? String(found)
      : '';
  };
  return SENTENCES[action]?.(value) ?? `${words(action || 'Not recorded')}.`;
}

/** Who did it. The server writes "staff:rivera", "partner:Eastside Workforce Center" or "person:" and a case number. */
export function auditActor(actor: unknown): string {
  const text = typeof actor === 'string' ? actor : '';
  const [kind, ...rest] = text.split(':');
  const name = rest.join(':');
  if (name === 'unknown') return 'Someone who was not signed in';
  switch (kind) {
    case 'staff':
      return `${name}, staff`;
    case 'partner':
      return `${name}, partner`;
    case 'partner-user':
      return `${name.split(':').slice(1).join(':')}, partner ${name.split(':')[0]}`;
    case 'person':
      return `The person on case ${name}`;
    case 'applicant':
      return 'An applicant';
    case 'platform-user':
      return `Account number ${name}`;
    case 'system':
      return 'The portal';
    case 'webhook':
      return 'The message delivery service';
    default:
      return text || 'Not recorded';
  }
}

const LABELS: Record<string, string> = {
  id: 'Record',
  caseId: 'Case',
  ip: 'Internet address',
  path: 'Page or address asked for',
  from: 'Before',
  to: 'After',
  oldValue: 'Before',
  newValue: 'After',
  lastDayBefore: 'Last day before',
  inviteSent: 'Invitation emailed',
  fingerprint: 'Key fingerprint',
  z3Verified: 'Second check agreed',
  contentDigest: 'Fingerprint of the rules',
  excerptDigest: 'Fingerprint of the source text',
  deletedMefPayloads: 'E-files deleted',
  schemaVersion: 'IRS file version',
  authProvider: 'Sign-in service',
  deploymentId: 'Site',
  programCode: 'Program',
  programCodes: 'Programs',
  periodKey: 'Period',
  scopeConfirmed: 'Records covered are confirmed',
  holdActive: 'Legal hold',
  holdReasonCode: 'Reason for the hold',
  agencyKey: 'Agency',
  hostname: 'Web address',
  themeId: 'Colors',
  factCode: 'Fact',
  errorRatePercent: 'Failed checks that raise a problem (%)',
  errorWindowMinutes: 'Minutes looked at',
  staleAfterMinutes: 'Minutes without a check that raise a problem',
};
// Values with no meaning for the reader, such as the name of the sign-in software.
const LEFT_OUT = new Set(['authProvider']);

const labelFor = (name: string) =>
  LABELS[name] ?? words(name.replace(/([a-z])([A-Z])/g, '$1_$2'));

function valueInWords(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'None';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value))
    return value.length ? value.map(valueInWords).join(', ') : 'None';
  if (typeof value === 'object')
    return Object.entries(value)
      .map(([name, item]) => `${labelFor(name)}: ${valueInWords(item)}`)
      .join('; ');
  const text = value as string;
  if (/^\d{4}-\d{2}-\d{2}(T|$)/.test(text)) return formatDate(text);
  // Codes such as "wrong_or_used" lose the underscores. Program codes, which are capitals, stay as they are.
  return /^[a-z0-9]+(_[a-z0-9]+)+$/.test(text) ? words(text) : text;
}

/** The values kept with an entry, named in words. */
export const auditFacts = (entry: AuditEntry) =>
  Object.entries(detailOf(entry))
    .filter(([name]) => !LEFT_OUT.has(name))
    .map(([name, value]) => ({
      label: labelFor(name),
      value: valueInWords(value),
    }));
