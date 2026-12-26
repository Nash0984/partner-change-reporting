// Program-scoped operations and administrative verification reporting across tracked cases.
//
// Aggregates monthly work-requirement verification outcomes for the staff member's assigned programs.
// Strictly separate from eligibility worker benefit determinations.
import {KEEP_PASSED_DAYS} from './answer-deadlines.js';
import {monthResult, visibleRecords} from './monthly-results.js';
import {jurisdictionsOfCases} from '../eligibility/medicaid-work-requirement.js';
import {programOf} from './rules.js';

const json = (status, body) => ({status, body});
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const RESOLVED = new Set(['met', 'exempt', 'excluded']);

function monthOf(date) {
  return typeof date === 'string' ? date.slice(0, 7) : null;
}

function classifyReason(result) {
  if (result.status === 'unknown') return 'not_applicable';
  if (result.status === 'short') return 'shortfall';
  if (result.decidedBy === 'agency income') return 'agency_income';
  if (result.decidedBy === 'agency hours') return 'agency_hours';
  if (result.decidedBy === 'agency and partner hours')
    return 'agency_and_partner_hours';
  if (typeof result.decidedBy === 'string' && result.decidedBy.startsWith('A-'))
    return 'agency_exemption';
  if (typeof result.decidedBy === 'string' && result.decidedBy.startsWith('S-'))
    return 'partner_exemption';
  return 'other';
}

export async function getOperationsReport(q, staff, requestedMonth) {
  const month = requestedMonth || new Date().toISOString().slice(0, 7);
  if (!MONTH.test(month)) {
    return json(422, {
      success: false,
      error: 'The month is written like 2027-03.',
    });
  }

  const programs = staff.programs;
  const trackedCases = await q(
    'select case_id, jurisdiction from tracked_cases order by case_id',
  );
  const caseIds = trackedCases.map(c => c.case_id);

  const agencyRows = caseIds.length
    ? await q(
        'select * from agency_records where case_id = any($1) order by case_id, month, id',
        [caseIds],
      )
    : [];
  const partnerRows =
    caseIds.length && programs.length
      ? await q(
          `select s.id, s.kind, s.case_id, s.body, s.status, s.hours, s.created_at, s.reviewed_at,
                p.name as partner_name
         from submissions s join partners p on p.id = s.partner_id
         where s.case_id = any($1) and coalesce(s.body->>'program', 'snap') = any($2)
         order by s.case_id, s.id`,
          [caseIds, programs],
        )
      : [];

  const jurisdictions = await jurisdictionsOfCases(q, caseIds);
  const byCase = new Map();
  for (const c of trackedCases) {
    byCase.set(c.case_id, {
      jurisdictionCode: jurisdictions.get(c.case_id),
      agency: agencyRows.filter(r => r.case_id === c.case_id),
      partner: partnerRows.filter(r => r.case_id === c.case_id),
    });
  }

  const byProgram = [];
  const caseStatus = new Map();

  for (const program of programs) {
    const resolution = {
      agencyOnly: 0,
      agencyAndPartner: 0,
      actionNeeded: 0,
      unknown: 0,
    };
    const byReason = {
      agency_exemption: 0,
      agency_income: 0,
      agency_hours: 0,
      partner_exemption: 0,
      agency_and_partner_hours: 0,
      shortfall: 0,
      not_applicable: 0,
    };
    const pendingReviewImpact = {
      pendingReports: 0,
      wouldResolveShortfall: 0,
      redundantWithAgency: 0,
      alreadyResolvedByPartner: 0,
      shortfallRemains: 0,
    };

    for (const c of trackedCases) {
      const records = visibleRecords(byCase.get(c.case_id), [program]);
      const agencyOnly = monthResult(program, month, {
        ...records,
        partner: [],
      });
      const current = monthResult(program, month, records);

      caseStatus.set(`${program} ${c.case_id}`, current.status);

      if (current.status === 'unknown') {
        resolution.unknown += 1;
      } else if (RESOLVED.has(agencyOnly.status)) {
        resolution.agencyOnly += 1;
      } else if (RESOLVED.has(current.status)) {
        resolution.agencyAndPartner += 1;
      } else {
        resolution.actionNeeded += 1;
      }

      const reasonKey = classifyReason(current);
      byReason[reasonKey] = (byReason[reasonKey] || 0) + 1;

      const pendingForCase = records.partner.filter(
        r => r.status === 'pending' && programOf(r.body) === program,
      );
      for (const submission of pendingForCase) {
        const subMonth = monthOf(
          submission.kind === 'activity'
            ? submission.body.activityStartDate
            : submission.body.appliesFrom,
        );
        if (!subMonth) continue;
        pendingReviewImpact.pendingReports += 1;
        const subAgencyOnly = monthResult(program, subMonth, {
          ...records,
          partner: [],
        });
        const subCurrent = monthResult(program, subMonth, records);
        const subAfter = monthResult(program, subMonth, {
          ...records,
          partner: records.partner.map(r =>
            r.id === submission.id ? {...r, status: 'approved'} : r,
          ),
        });
        if (RESOLVED.has(subAgencyOnly.status))
          pendingReviewImpact.redundantWithAgency += 1;
        else if (RESOLVED.has(subCurrent.status))
          pendingReviewImpact.alreadyResolvedByPartner += 1;
        else if (RESOLVED.has(subAfter.status))
          pendingReviewImpact.wouldResolveShortfall += 1;
        else if (subCurrent.status === 'short')
          pendingReviewImpact.shortfallRemains += 1;
      }
    }

    const applicable = trackedCases.length - resolution.unknown;
    const administrativelyVerified =
      resolution.agencyOnly + resolution.agencyAndPartner;
    const administrativeVerificationRate =
      applicable > 0
        ? Math.round((administrativelyVerified / applicable) * 1000) / 10
        : null;

    byProgram.push({
      program,
      trackedCases: trackedCases.length,
      applicableCases: applicable,
      administrativeVerificationRate,
      resolution,
      byReason,
      pendingReviewImpact,
    });
  }

  // A last day stays on the list for a while after it passes, so staff can still see who did not answer.
  const deadlines = await q(
    `select case_id, program, notice_date::text as notice_date, last_day::text as last_day,
            last_day - current_date as days_remaining
     from answer_deadlines
     where withdrawn_at is null and program = any($1) and last_day >= current_date - $2::int
     order by last_day, id limit 500`,
    [programs, KEEP_PASSED_DAYS],
  );
  const upcomingDeadlines = deadlines.map(d => ({
    caseId: d.case_id,
    program: d.program,
    noticeDate: d.notice_date,
    responseDue: d.last_day,
    daysRemaining: Number(d.days_remaining),
    monthlyStatus: caseStatus.get(`${d.program} ${d.case_id}`) || 'unknown',
  }));

  return json(200, {
    success: true,
    month,
    programs,
    trackedCaseCount: trackedCases.length,
    scope: 'monthly_work_requirement_verification',
    note: 'Counts reflect monthly work-requirement verification across tracked cases for your assigned programs. Official benefit eligibility decisions are made by an eligibility worker.',
    byProgram,
    upcomingDeadlines,
  });
}
