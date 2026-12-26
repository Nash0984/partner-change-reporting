// The hours a month the SNAP time limit and the Medicaid work requirement ask for, from the shared rules.
import {
  MissingSharedFigure,
  activeVersions,
} from '../eligibility/shared-rule-figures.js';

const thisMonth = () => new Date().toISOString().slice(0, 7);

// The figure in effect in a month. The federal Medicaid hours are recorded from July 31, 2026, and some jurisdictions
// start the requirement before that, so an earlier month takes the first figure there is.
function figureInMonth(id, month) {
  const versions = activeVersions(id);
  const version =
    versions.findLast(({effective}) => effective.from.slice(0, 7) <= month) ??
    versions[0];
  if (!version)
    throw new MissingSharedFigure(`The shared rules have no ${id}.`);
  return version.value;
}

export const monthlyHoursNeeded = (program, month = thisMonth()) =>
  program === 'medicaid'
    ? figureInMonth(
        'drive.parameters-json.medicaid-community-engagement-hours.us',
        month,
      ).hours
    : figureInMonth('snap.abawd.hours-per-month', month);

/** Monthly income that meets the Medicaid requirement: the federal minimum wage times the hours (42 CFR 435.552(a)(6)). */
export const medicaidMonthlyIncomeNeeded = month =>
  (figureInMonth('drive.parameters-json.flsa-minimum-wage-hourly.us', month) *
    monthlyHoursNeeded('medicaid', month)) /
  100;
