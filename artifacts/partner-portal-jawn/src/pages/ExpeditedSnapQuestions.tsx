// The two questions that decide whether SNAP is due within 7 days: utility bills (7 CFR 273.9(d)(6)) and farm work
// (7 CFR 273.10(e)(3)).
import type {FarmWork, FarmWorkQuestion, UtilityBill} from '../api';
import {Check, Field} from '../components';

const BILLS: {code: UtilityBill; label: string}[] = [
  {code: 'heating', label: 'Heating'},
  {code: 'cooling', label: 'Air conditioning'},
  {code: 'electricity', label: 'Electricity for lights and appliances'},
  {code: 'gas', label: 'Cooking gas or other fuel'},
  {code: 'water', label: 'Water'},
  {code: 'sewer', label: 'Sewer'},
  {code: 'trash', label: 'Trash pickup'},
  {code: 'phone', label: 'Phone'},
];

export type ExpeditedSnapAnswers = {
  /** Null until the applicant checks something. An empty list means none of them. */
  utilityBills: UtilityBill[] | null;
  utilityCosts: string;
  farmWork: FarmWork | null;
};

export const NO_EXPEDITED_SNAP_ANSWERS: ExpeditedSnapAnswers = {
  utilityBills: null,
  utilityCosts: '0',
  farmWork: null,
};

const paysBills = (bills: UtilityBill[] | null) =>
  Boolean(bills?.some(bill => bill !== 'energy_assistance'));

/** What the applicant pays for utilities. An amount typed before the bills were unchecked does not count. */
export function utilityCostsOf(answers: ExpeditedSnapAnswers): string {
  return paysBills(answers.utilityBills) ? answers.utilityCosts : '0';
}

export function ExpeditedSnapQuestions({
  answers,
  farmWorkQuestion,
  onChange,
}: {
  answers: ExpeditedSnapAnswers;
  farmWorkQuestion: FarmWorkQuestion | null;
  onChange: (change: Partial<ExpeditedSnapAnswers>) => void;
}) {
  const {utilityBills, utilityCosts, farmWork} = answers;
  const toggle = (bill: UtilityBill) => {
    const bills = utilityBills ?? [];
    const next = bills.includes(bill)
      ? bills.filter(other => other !== bill)
      : [...bills, bill];
    onChange({utilityBills: next.length ? next : null});
  };
  const farmWorkOptions: {code: FarmWork; label: string}[] = [
    {code: 'no', label: 'No'},
    {
      code: 'pay_ended_or_not_started',
      label: farmWorkQuestion
        ? `Yes, and our only income this month is from a job that ended, or from a new job that paid $${farmWorkQuestion.newJobPay} or less in the last ${farmWorkQuestion.daysBefore} days and will pay $${farmWorkQuestion.newJobPay} or less in the next ${farmWorkQuestion.daysAfter} days`
        : 'Yes, and our only income this month is from a job that ended or a new job that has not paid us yet',
    },
    {code: 'other_income', label: 'Yes, and we have other income this month'},
  ];
  return (
    <>
      <fieldset
        className="usa-fieldset app-field wide"
        data-testid="fieldset-public-utility-bills"
      >
        <legend className="usa-legend">
          Which of these bills does your household pay?
        </legend>
        <div className="usa-hint">
          Leave out bills that are included in your rent. Your answer can help
          you get SNAP faster.
        </div>
        <div className="form-grid" style={{marginTop: 6}}>
          {BILLS.map(({code, label}) => (
            <Check
              key={code}
              checked={Boolean(utilityBills?.includes(code))}
              onChange={() => toggle(code)}
              data-testid={`checkbox-public-bill-${code}`}
            >
              {label}
            </Check>
          ))}
          <Check
            checked={Boolean(utilityBills?.includes('energy_assistance'))}
            onChange={() => toggle('energy_assistance')}
            data-testid="checkbox-public-bill-energy_assistance"
          >
            We got help with energy bills in the last 12 months, such as LIHEAP
          </Check>
          <Check
            checked={utilityBills?.length === 0}
            onChange={e =>
              onChange({utilityBills: e.target.checked ? [] : null})
            }
            data-testid="checkbox-public-bill-none"
          >
            None of these
          </Check>
        </div>
      </fieldset>
      {paysBills(utilityBills) && (
        <Field
          label="Total you pay for those bills each month ($)"
          hint="Your best guess is fine."
        >
          <input
            type="number"
            min="0"
            step="0.01"
            value={utilityCosts}
            onChange={e => onChange({utilityCosts: e.target.value})}
            required
            data-testid="input-public-utility-costs"
          />
        </Field>
      )}
      <fieldset
        className="usa-fieldset app-field wide"
        data-testid="fieldset-public-farm-work"
      >
        <legend className="usa-legend">
          Does anyone in your household do migrant or seasonal farm work?
        </legend>
        <div className="usa-hint">
          Migrant means moving to do farm work. Seasonal means farm work for
          part of the year.
        </div>
        {farmWorkOptions.map(({code, label}) => (
          <Check
            key={code}
            type="radio"
            name="farm-work"
            checked={farmWork === code}
            onChange={() => onChange({farmWork: code})}
            data-testid={`radio-public-farm-work-${code}`}
          >
            {label}
          </Check>
        ))}
      </fieldset>
    </>
  );
}
