// The last day a person has to answer a notice that asks about their work or activity hours, and their right to a
// hearing.
//
// Every date comes from a notice the agency really sent and staff recorded here. With no recorded notice the person is
// told so, and no date is worked out for them. The day counts come from the shared rules.
//
// Medicaid: the person has 30 calendar days from the day they get the notice, that day included, and is taken to get it
// 5 days after its date unless they show they did not (42 CFR 435.558(a)(2), (c)(4)). SNAP has no single count for this
// notice, so staff record the last day the notice itself gives (7 CFR 273.2(f)).
import {medicaidNoticeResponse} from '../eligibility/notice-and-hearing-days.js';
import {audit} from './audit-log.js';
import {jurisdictionOf} from './monthly-results.js';
import {isDate, isStorableText} from './rules.js';

// This replaces tracked_cases.noncompliance_notice_date, which no screen or API call could ever set.
export const ANSWER_DEADLINES_SCHEMA = [
  `create table answer_deadlines (
     id serial primary key,
     agency_key text not null default nullif(current_setting('app.agency_key', true), '')
       references agency_tenants(agency_key) on delete restrict,
     case_id text not null,
     program text not null check (program in ('snap','medicaid')),
     months text[] not null check (cardinality(months) between 1 and 12),
     notice_date date not null,
     date_on_notice date,
     received_on date,
     received_on_reason text,
     last_day date not null check (last_day > notice_date),
     hearing_by date check (hearing_by > notice_date),
     recorded_at timestamptz not null default now(),
     recorded_by text not null,
     withdrawn_at timestamptz,
     withdrawn_by text,
     withdrawn_reason text,
     check ((received_on is null) = (received_on_reason is null)),
     check ((withdrawn_at is null) = (withdrawn_reason is null)))`,
  'create index answer_deadlines_case on answer_deadlines (case_id, program) where withdrawn_at is null',
  'alter table answer_deadlines enable row level security',
  'alter table answer_deadlines force row level security',
  `create policy answer_deadlines_agency_isolation on answer_deadlines
     using (agency_key = nullif(current_setting('app.agency_key', true), ''))
     with check (agency_key = nullif(current_setting('app.agency_key', true), ''))`,
  'grant select, insert, update on answer_deadlines to agency_tenant_runtime',
  'grant usage, select on sequence answer_deadlines_id_seq to agency_tenant_runtime',
];

const json = (status, body) => ({status, body});
const refuse = (status, error) => json(status, {success: false, error});
const CASE_ID = /^[A-Za-z0-9-]{3,64}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY_MS = 86_400_000;
// A last day that passed longer ago than this is no longer shown.
export const KEEP_PASSED_DAYS = 90;
const SETTLED = new Set(['met', 'exempt', 'excluded']);

const dayOf = value =>
  value instanceof Date ? value.toISOString().slice(0, 10) : (value ?? null);
const addDays = (day, count) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS)
    .toISOString()
    .slice(0, 10);
const daysBetween = (from, to) =>
  Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS,
  );
const latest = (...days) => days.filter(Boolean).sort().at(-1);

/** The last day the Medicaid rule allows. A later day on the notice itself stands, because the notice is official. */
export function medicaidLastDay({
  noticeDate,
  receivedOn = null,
  dateOnNotice = null,
  jurisdictionCode,
}) {
  const {receivedAfterDays, answerWithinDays} =
    medicaidNoticeResponse(jurisdictionCode);
  const countedFrom = receivedOn ?? addDays(noticeDate, receivedAfterDays);
  return latest(addDays(countedFrom, answerWithinDays - 1), dateOnNotice);
}

function forStaff(row, today) {
  const lastDay = dayOf(row.last_day);
  return {
    id: 'D-' + row.id,
    program: row.program,
    months: row.months,
    noticeDate: dayOf(row.notice_date),
    dateOnNotice: dayOf(row.date_on_notice),
    receivedOn: dayOf(row.received_on),
    receivedOnReason: row.received_on_reason,
    lastDay,
    daysLeft: daysBetween(today, lastDay),
    hearingBy: dayOf(row.hearing_by),
    recordedAt: row.recorded_at,
    recordedBy: row.recorded_by,
    withdrawnAt: row.withdrawn_at,
    withdrawnBy: row.withdrawn_by,
    withdrawnReason: row.withdrawn_reason,
  };
}

const todayOf = async q =>
  (await q('select current_date::text as today'))[0].today;

export async function listAnswerDeadlines(q, staff, caseId) {
  if (!CASE_ID.test(caseId))
    return refuse(422, 'The case number is 3 to 64 letters, digits or dashes.');
  const rows = await q(
    `select * from answer_deadlines where case_id = $1 and program = any($2)
     order by withdrawn_at is not null, last_day desc, id desc limit 100`,
    [caseId, staff.programs],
  );
  const today = await todayOf(q);
  return json(200, {
    success: true,
    caseId,
    deadlines: rows.map(row => forStaff(row, today)),
  });
}

function reasonProblem(reason, what) {
  return typeof reason !== 'string' ||
    !reason.trim() ||
    reason.length > 300 ||
    !isStorableText(reason)
    ? `Say ${what}, in 300 characters or fewer.`
    : null;
}

export async function recordAnswerDeadline(q, req, staff, caseId) {
  if (!CASE_ID.test(caseId))
    return refuse(422, 'The case number is 3 to 64 letters, digits or dashes.');
  const body = req.body || {};
  const {program, noticeDate} = body;
  const dateOnNotice = body.dateOnNotice || null;
  const hearingBy = body.hearingBy || null;
  if (!['snap', 'medicaid'].includes(program))
    return refuse(422, 'Choose SNAP or Medicaid.');
  if (!staff.programs.includes(program))
    return refuse(
      403,
      'You do not have access to this program. Ask an administrator.',
    );
  const months = Array.isArray(body.months) ? [...new Set(body.months)] : [];
  if (
    !months.length ||
    months.length > 12 ||
    !months.every(month => typeof month === 'string' && MONTH.test(month))
  )
    return refuse(422, 'Choose the months the notice asks about, 1 to 12.');
  const today = await todayOf(q);
  // The database counts days in UTC. Guam and the Northern Mariana Islands reach a new day before it does.
  if (!isDate(noticeDate) || noticeDate > addDays(today, 1))
    return refuse(
      422,
      'Enter the date printed on the notice. It cannot be after today.',
    );
  if (dateOnNotice && (!isDate(dateOnNotice) || dateOnNotice <= noticeDate))
    return refuse(
      422,
      'The last day on the notice has to be after the date of the notice.',
    );
  if (hearingBy && (!isDate(hearingBy) || hearingBy <= noticeDate))
    return refuse(
      422,
      'The last day to ask for a hearing has to be after the date of the notice.',
    );
  const farthest = addDays(noticeDate, 366);
  if (dateOnNotice > farthest || hearingBy > farthest)
    return refuse(
      422,
      'That day is more than a year after the notice. Check the year.',
    );
  let lastDay = dateOnNotice;
  if (program === 'medicaid') {
    const jurisdictionCode = await jurisdictionOf(q, caseId);
    const allowed = medicaidLastDay({noticeDate, jurisdictionCode});
    if (dateOnNotice && dateOnNotice < allowed)
      return refuse(
        422,
        `That day is too early. For a notice dated ${noticeDate}, Medicaid rules give the person until ${allowed}. Check the notice (${medicaidNoticeResponse(jurisdictionCode).citation}).`,
      );
    lastDay = medicaidLastDay({noticeDate, dateOnNotice, jurisdictionCode});
  }
  if (!lastDay)
    return refuse(422, 'Enter the last day to answer that the notice gives.');
  const [row] = await q(
    `insert into answer_deadlines
       (case_id, program, months, notice_date, date_on_notice, last_day, hearing_by, recorded_by)
     values ($1, $2, $3::text[], $4, $5, $6, $7, $8) returning *`,
    [
      caseId,
      program,
      months.sort(),
      noticeDate,
      dateOnNotice,
      lastDay,
      hearingBy,
      'staff:' + staff.username,
    ],
  );
  await audit(q, 'staff:' + staff.username, 'ANSWER_DEADLINE_RECORDED', {
    id: 'D-' + row.id,
    caseId,
    program,
    noticeDate,
    lastDay,
  });
  return json(201, {success: true, deadline: forStaff(row, today)});
}

async function openDeadline(q, staff, caseId, idText) {
  const id = /^(?:D-)?(\d{1,9})$/.exec(idText)?.[1];
  const [row] =
    id && CASE_ID.test(caseId)
      ? await q(
          `select * from answer_deadlines
           where id = $1 and case_id = $2 and program = any($3) and withdrawn_at is null`,
          [Number(id), caseId, staff.programs],
        )
      : [];
  return row ?? null;
}

/** The person showed that a Medicaid notice came later than the rule assumes, so their days start later. */
export async function correctReceiptDay(q, req, staff, caseId, idText) {
  const row = await openDeadline(q, staff, caseId, idText);
  if (!row) return refuse(404, 'That notice is not on this case.');
  if (row.program !== 'medicaid')
    return refuse(
      422,
      'Only Medicaid counts the days from when the person gets the notice.',
    );
  const {receivedOn, reason} = req.body || {};
  const today = await todayOf(q);
  const noticeDate = dayOf(row.notice_date);
  const jurisdictionCode = await jurisdictionOf(q, caseId);
  const {receivedAfterDays} = medicaidNoticeResponse(jurisdictionCode);
  const assumed = addDays(noticeDate, receivedAfterDays);
  if (
    !isDate(receivedOn) ||
    receivedOn <= assumed ||
    receivedOn > addDays(today, 1)
  )
    return refuse(
      422,
      `Enter a day after ${assumed} and not after today. The rule already counts the notice as received on ${assumed}.`,
    );
  const problem = reasonProblem(reason, 'how the person showed this');
  if (problem) return refuse(422, problem);
  const lastDay = medicaidLastDay({
    noticeDate,
    receivedOn,
    dateOnNotice: dayOf(row.date_on_notice),
    jurisdictionCode,
  });
  const [changed] = await q(
    `update answer_deadlines set received_on = $2, received_on_reason = $3, last_day = $4
     where id = $1 and withdrawn_at is null returning *`,
    [row.id, receivedOn, reason.trim(), lastDay],
  );
  if (!changed) return refuse(404, 'That notice is not on this case.');
  await audit(q, 'staff:' + staff.username, 'ANSWER_DEADLINE_CORRECTED', {
    id: 'D-' + row.id,
    caseId,
    receivedOn,
    lastDay,
    lastDayBefore: dayOf(row.last_day),
  });
  return json(200, {success: true, deadline: forStaff(changed, today)});
}

/** A notice recorded by mistake. The row stays for the record, and the person stops seeing its date. */
export async function withdrawAnswerDeadline(q, req, staff, caseId, idText) {
  const row = await openDeadline(q, staff, caseId, idText);
  if (!row) return refuse(404, 'That notice is not on this case.');
  const reason = req.body?.reason;
  const problem = reasonProblem(reason, 'why this notice should come off');
  if (problem) return refuse(422, problem);
  await q(
    'update answer_deadlines set withdrawn_at = now(), withdrawn_by = $2, withdrawn_reason = $3 where id = $1',
    [row.id, 'staff:' + staff.username, reason.trim()],
  );
  await audit(q, 'staff:' + staff.username, 'ANSWER_DEADLINE_WITHDRAWN', {
    id: 'D-' + row.id,
    caseId,
  });
  return json(200, {success: true});
}

/**
 * What the person sees: one item for each program that still needs an answer, soonest first. `months` holds each month's
 * results as the person's page shows them. A month that has since been settled drops out. A month this portal has no rule
 * for does not, because the notice is the agency's and the person still has to answer it.
 */
export function answersNeeded(rows, months, today) {
  const needed = new Map([
    ['snap', new Set()],
    ['medicaid', new Set()],
  ]);
  const settled = new Set();
  for (const {month, results} of months) {
    for (const {program, status} of results) {
      if (status === 'short') {
        // Without a notice, a month that is not over yet asks nothing of the person.
        if (month < today.slice(0, 7)) needed.get(program)?.add(month);
      }
      if (SETTLED.has(status)) settled.add(`${program} ${month}`);
    }
  }
  const items = [];
  for (const row of rows) {
    const open = row.months.filter(
      month => !settled.has(`${row.program} ${month}`),
    );
    for (const month of open) needed.get(row.program).delete(month);
    const lastDay = dayOf(row.last_day);
    if (!open.length || daysBetween(today, lastDay) < -KEEP_PASSED_DAYS)
      continue;
    items.push({
      program: row.program,
      months: open,
      noticeDate: dayOf(row.notice_date),
      countedAsReceivedOn: row.program === 'medicaid' ? receivedDay(row) : null,
      lastDay,
      daysLeft: daysBetween(today, lastDay),
      hearingBy: dayOf(row.hearing_by),
    });
  }
  for (const [program, left] of needed) {
    if (left.size)
      items.push({
        program,
        months: [...left].sort(),
        noticeDate: null,
        countedAsReceivedOn: null,
        lastDay: null,
        daysLeft: null,
        hearingBy: null,
      });
  }
  // What can still be answered in time comes first, soonest first. Days that have passed come last, newest first.
  const passed = item => item.daysLeft !== null && item.daysLeft < 0;
  return items.sort(
    (a, b) =>
      passed(a) - passed(b) ||
      (passed(a) ? -1 : 1) *
        (a.lastDay ?? '9999').localeCompare(b.lastDay ?? '9999'),
  );
}

export async function personAnswerDeadlines(q, caseId, months) {
  const rows = await q(
    'select * from answer_deadlines where case_id = $1 and withdrawn_at is null order by last_day, id',
    [caseId],
  );
  return answersNeeded(rows, months, await todayOf(q));
}

const receivedDay = row =>
  dayOf(row.received_on) ??
  addDays(dayOf(row.notice_date), medicaidNoticeResponse().receivedAfterDays);
