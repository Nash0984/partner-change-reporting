// The two questions that decide whether SNAP is due within 7 days: utility bills (7 CFR 273.9(d)(6)) and farm work
// (7 CFR 273.10(e)(3)).
import type {ReactNode} from 'react';
import type {FarmWork, FarmWorkQuestion, UtilityBill} from '../api';
import {BILL_WORDS} from '../applyQuestions';
import {Check} from '../components';

const BILLS = Object.keys(BILL_WORDS) as UtilityBill[];

export type ExpeditedSnapAnswers = {
  /** Null until the applicant checks something. An empty list means none of them. */
  utilityBills: UtilityBill[] | null;
  billsNotSure?: boolean;
  utilityCosts: string;
  farmWork: FarmWork | null;
  farmWorkNotSure?: boolean;
};

const paysBills = (bills: UtilityBill[] | null) =>
  Boolean(bills?.some(bill => bill !== 'energy_assistance'));

export function ExpeditedSnapQuestions({
  answers,
  farmWorkQuestion,
  onChange,
  show = 'both',
  problems = {},
  headingRef,
}: {
  answers: ExpeditedSnapAnswers;
  farmWorkQuestion: FarmWorkQuestion | null;
  onChange: (change: Partial<ExpeditedSnapAnswers>) => void;
  show?: 'both' | 'bills' | 'farm-work';
  /** What is wrong with an answer, by field name. */
  problems?: Record<string, string>;
  headingRef?: React.Ref<HTMLHeadingElement>;
}) {
  const {utilityBills, utilityCosts, farmWork} = answers;
  const toggle = (bill: UtilityBill) => {
    const bills = utilityBills ?? [];
    const next = bills.includes(bill)
      ? bills.filter(other => other !== bill)
      : [...bills, bill];
    onChange({utilityBills: next.length ? next : null, billsNotSure: false});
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
      {show !== 'farm-work' && (
        <Group
          field="utilityBills"
          heading="Which of these bills does your household pay?"
          hint="Leave out bills that are part of your rent. Your answer can help you get SNAP faster."
          problem={problems.utilityBills}
          headingRef={headingRef}
          testId="fieldset-public-utility-bills"
        >
          {BILLS.map((code, index) => (
            <Check
              key={code}
              tile
              id={index === 0 ? 'utilityBills' : undefined}
              checked={Boolean(utilityBills?.includes(code))}
              onChange={() => toggle(code)}
              data-testid={`checkbox-public-bill-${code}`}
            >
              {BILL_WORDS[code]}
            </Check>
          ))}
          <Check
            tile
            checked={utilityBills?.length === 0}
            onChange={e =>
              onChange({
                utilityBills: e.target.checked ? [] : null,
                billsNotSure: false,
              })
            }
            data-testid="checkbox-public-bill-none"
          >
            None of these
          </Check>
          <Check
            tile
            checked={Boolean(answers.billsNotSure)}
            onChange={e =>
              onChange({utilityBills: null, billsNotSure: e.target.checked})
            }
            data-testid="checkbox-public-bills-not-sure"
          >
            I am not sure
          </Check>
        </Group>
      )}
      {show !== 'farm-work' && paysBills(utilityBills) && (
        <div
          className={`usa-form-group${problems.utilityCosts ? ' usa-form-group--error' : ''}`}
        >
          <label className="usa-label" htmlFor="utilityCosts">
            About how much do you pay for those bills each month?
          </label>
          <div className="usa-hint" id="utilityCosts-hint">
            Your best guess is fine. If you split bills with others, enter only
            your household&rsquo;s part.
          </div>
          {problems.utilityCosts && (
            <span className="usa-error-message" id="utilityCosts-error">
              {problems.utilityCosts}
            </span>
          )}
          <div className="apply-money">
            <span aria-hidden="true">$</span>
            <input
              className="usa-input"
              id="utilityCosts"
              inputMode="decimal"
              autoComplete="off"
              value={utilityCosts}
              onChange={e => onChange({utilityCosts: e.target.value})}
              aria-invalid={problems.utilityCosts ? true : undefined}
              aria-describedby={`utilityCosts-hint${problems.utilityCosts ? ' utilityCosts-error' : ''}`}
              data-testid="input-public-utility-costs"
            />
          </div>
        </div>
      )}
      {show !== 'bills' && (
        <Group
          field="farmWork"
          heading="Does anyone in your household do migrant or seasonal farm work?"
          hint="Migrant means moving to do farm work. Seasonal means farm work for part of the year."
          problem={problems.farmWork}
          headingRef={headingRef}
          testId="fieldset-public-farm-work"
        >
          {farmWorkOptions.map(({code, label}, index) => (
            <Check
              key={code}
              tile
              type="radio"
              name="farm-work"
              id={index === 0 ? 'farmWork' : undefined}
              checked={farmWork === code}
              onChange={() =>
                onChange({farmWork: code, farmWorkNotSure: false})
              }
              data-testid={`radio-public-farm-work-${code}`}
            >
              {label}
            </Check>
          ))}
          <Check
            tile
            type="radio"
            name="farm-work"
            checked={Boolean(answers.farmWorkNotSure)}
            onChange={() => onChange({farmWork: null, farmWorkNotSure: true})}
            data-testid="radio-public-farmwork-not-sure"
          >
            I am not sure
          </Check>
        </Group>
      )}
    </>
  );
}

/** A question with several choices: the question is the page heading and names the group for screen readers. */
export function Group({
  field,
  heading,
  hint,
  problem,
  headingRef,
  testId,
  children,
}: {
  field: string;
  heading: string;
  hint?: string;
  problem?: string;
  headingRef?: React.Ref<HTMLHeadingElement>;
  testId?: string;
  children: ReactNode;
}) {
  const described = [hint && `${field}-hint`, problem && `${field}-error`]
    .filter(Boolean)
    .join(' ');
  return (
    <fieldset
      className={`usa-fieldset${problem ? ' usa-form-group usa-form-group--error' : ''}`}
      aria-describedby={described || undefined}
      data-testid={testId}
    >
      <legend>
        <h1 ref={headingRef} tabIndex={-1} data-testid="heading-page">
          {heading}
        </h1>
      </legend>
      {hint && (
        <div className="usa-hint" id={`${field}-hint`}>
          {hint}
        </div>
      )}
      {problem && (
        <span className="usa-error-message" id={`${field}-error`}>
          {problem}
        </span>
      )}
      {children}
    </fieldset>
  );
}
