// Expedited SNAP service: benefits by the seventh calendar day after filing (7 CFR 273.2(i)).
import {MissingSharedFigure, sharedFiguresOn} from './shared-rule-figures.js';

const cents = dollars => Math.round((Number(dollars) || 0) * 100);

/**
 * The deadline that applies when a household's answers show it is entitled to expedited service, or null. The form does
 * not ask about migrant or seasonal farm work or the kind of utilities paid, so staff still check those.
 */
export function expeditedSnapService(profile, day) {
  const figures = sharedFiguresOn(day);
  try {
    const entitled = figures.value('snap.exp.entitled', {
      'hh.monthly_gross_income':
        cents(profile.monthlyEarnedIncome) +
        cents(profile.monthlyUnearnedIncome),
      liquid_resources: cents(profile.countableResources),
      'hh.monthly_rent_or_mortgage_and_utilities': cents(profile.shelterCosts),
      'hh.migrant_or_seasonal_farmworker_destitute': false,
    });
    return entitled
      ? {
          days: figures.value('snap.exp.issue-days'),
          authority: '7 CFR 273.2(i)',
        }
      : null;
  } catch (error) {
    // Only a day before the rule's first version has no figure, and no application can be filed on one.
    if (error instanceof MissingSharedFigure) return null;
    throw error;
  }
}
