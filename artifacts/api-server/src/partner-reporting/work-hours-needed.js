// The hours a month the SNAP time limit and the Medicaid work requirement ask for, from the shared rules.
// The federal Medicaid hours are recorded from July 31, 2026. Some jurisdictions start before that.
import {sharedFigureInMonth} from '../eligibility/shared-rule-figures.js';

const thisMonth = () => new Date().toISOString().slice(0, 7);

export const monthlyHoursNeeded = (program, month = thisMonth()) =>
  program === 'medicaid'
    ? sharedFigureInMonth(
        'drive.parameters-json.medicaid-community-engagement-hours.us',
        month,
      ).hours
    : sharedFigureInMonth('snap.abawd.hours-per-month', month);

/** Monthly income that meets the Medicaid requirement: the federal minimum wage times the hours (42 CFR 435.552(a)(6)). */
export const medicaidMonthlyIncomeNeeded = month =>
  (sharedFigureInMonth(
    'drive.parameters-json.flsa-minimum-wage-hourly.us',
    month,
  ) *
    monthlyHoursNeeded('medicaid', month)) /
  100;
