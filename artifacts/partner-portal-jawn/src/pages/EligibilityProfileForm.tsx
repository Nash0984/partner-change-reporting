// Adds or changes the household facts on a case. A new form starts empty, so nothing is saved that no one entered.
import {useEffect, useRef, useState, type FormEvent} from 'react';
import type {
  EligibilityPathway,
  EligibilityProfile,
  JurisdictionOption,
  MedicaidCategory,
} from '../api';
import type {AnswerProblem} from '../applyQuestions';
import {Check} from '../components';
import {AnswerField, plainNumber} from '../components/AnswerField';
import {
  MEDICAID_GROUPS,
  PATHWAYS,
  PROFILE_LABELS,
} from '../components/eligibilityWords';
import {ErrorSummary} from '../components/QuestionParts';

const NUMBERS = [
  'householdSize',
  'applicantAge',
  'qualifyingChildren',
  'monthlyEarnedIncome',
  'monthlyUnearnedIncome',
  'investmentIncomeAnnual',
  'countableResources',
  'shelterCosts',
  'dependentCareExpenses',
  'medicalExpenses',
] as const;
const FLAGS = [
  'hasMinorChild',
  'isPregnant',
  'hasDisability',
  'medicareEnrolled',
  'ssiRecipient',
  'mandatoryGroup',
  'categoricallyEligible',
  'ssnVerified',
  'guardianConsentPresent',
] as const;
const PHILADELPHIA_ANSWERS = [
  'isPhiladelphiaResident',
  'isOwnerOccupied',
  'isPhiladelphiaBusiness',
] as const;

type NumberName = (typeof NUMBERS)[number];
type FlagName = (typeof FLAGS)[number];
type PhiladelphiaName = (typeof PHILADELPHIA_ANSWERS)[number];
type ProfileForm = {
  jurisdictionCode: string;
  pathway: EligibilityPathway | '';
  medicaidCategory: MedicaidCategory | '';
  businessGrossReceiptsAnnual: string;
} & Record<NumberName, string> &
  Record<FlagName, boolean> &
  Record<PhiladelphiaName, '' | 'yes' | 'no'>;

const formOf = <Name extends string, Value>(
  names: readonly Name[],
  value: (name: Name) => Value,
) =>
  Object.fromEntries(names.map(name => [name, value(name)])) as Record<
    Name,
    Value
  >;

const emptyForm = (jurisdictions: JurisdictionOption[]): ProfileForm => ({
  jurisdictionCode: jurisdictions.length === 1 ? jurisdictions[0].code : '',
  pathway: '',
  medicaidCategory: '',
  businessGrossReceiptsAnnual: '',
  ...formOf(NUMBERS, () => ''),
  ...formOf(FLAGS, () => false),
  ...formOf(PHILADELPHIA_ANSWERS, () => '' as const),
});

const formFrom = (profile: EligibilityProfile): ProfileForm => ({
  jurisdictionCode: profile.jurisdictionCode,
  pathway: profile.pathway,
  medicaidCategory: profile.medicaidCategory,
  businessGrossReceiptsAnnual: String(
    profile.businessGrossReceiptsAnnual ?? '',
  ),
  ...formOf(NUMBERS, name => String(profile[name])),
  ...formOf(FLAGS, name => profile[name]),
  ...formOf(PHILADELPHIA_ANSWERS, name =>
    typeof profile[name] === 'boolean' ? (profile[name] ? 'yes' : 'no') : '',
  ),
});

const COUNTS: Partial<
  Record<NumberName, {what: string; from: number; to: number}>
> = {
  householdSize: {
    what: 'how many people are in the household',
    from: 1,
    to: 20,
  },
  applicantAge: {what: 'the applicant’s age', from: 0, to: 130},
  qualifyingChildren: {
    what: 'how many qualifying children there are',
    from: 0,
    to: 20,
  },
};
const AMOUNTS: Partial<Record<NumberName, string>> = {
  monthlyEarnedIncome: 'the pay each month',
  monthlyUnearnedIncome: 'the other income each month',
  investmentIncomeAnnual: 'the investment income each year',
  countableResources: 'the resources that count',
  shelterCosts: 'what the household pays for housing and utilities each month',
  dependentCareExpenses: 'what the household pays for care each month',
  medicalExpenses: 'the medical costs each month',
};
const HINTS: Partial<Record<NumberName, string>> = {
  applicantAge: 'In years. Enter 0 for a baby.',
  qualifyingChildren: 'Children the household can claim on a tax return.',
  monthlyEarnedIncome: 'For the whole household, before taxes.',
  monthlyUnearnedIncome:
    'Such as unemployment, Social Security or child support.',
  countableResources: 'Such as cash and money in the bank.',
};

function problemsIn(form: ProfileForm): AnswerProblem[] {
  const problems: AnswerProblem[] = [];
  const add = (field: keyof ProfileForm, message: string) =>
    problems.push({field: `profile-${field}`, message});
  if (!form.jurisdictionCode)
    add('jurisdictionCode', 'Choose the jurisdiction.');
  for (const name of NUMBERS) {
    const value = plainNumber(form[name]);
    const count = COUNTS[name];
    if (count) {
      if (
        value === null ||
        !Number.isInteger(value) ||
        value < count.from ||
        value > count.to
      )
        add(name, `Enter ${count.what}, from ${count.from} to ${count.to}.`);
    } else if (value === null) {
      add(
        name,
        form[name].trim()
          ? `Enter ${AMOUNTS[name]} as a number, such as 1200.`
          : `Enter ${AMOUNTS[name]}. If there is none, enter 0.`,
      );
    }
  }
  if (!form.pathway) add('pathway', 'Choose the Medicaid income rules.');
  if (!form.medicaidCategory)
    add('medicaidCategory', 'Choose the Medicaid group.');
  if (
    form.businessGrossReceiptsAnnual.trim() &&
    plainNumber(form.businessGrossReceiptsAnnual) === null
  )
    add(
      'businessGrossReceiptsAnnual',
      'Enter the business receipts as a number, or leave the box empty.',
    );
  return problems;
}

function factsIn(form: ProfileForm): Partial<EligibilityProfile> {
  return {
    jurisdictionCode: form.jurisdictionCode,
    pathway: form.pathway || undefined,
    medicaidCategory: form.medicaidCategory || undefined,
    ...formOf(NUMBERS, name => plainNumber(form[name]) ?? undefined),
    ...formOf(FLAGS, name => form[name]),
    ...formOf(PHILADELPHIA_ANSWERS, name =>
      form[name] ? form[name] === 'yes' : null,
    ),
    businessGrossReceiptsAnnual: plainNumber(form.businessGrossReceiptsAnnual),
  };
}

/** The facts on record, in the shape the API saves them. */
export const factsOnRecord = (profile: EligibilityProfile) =>
  factsIn(formFrom(profile));

export function EligibilityProfileForm({
  profile,
  jurisdictions,
  busy,
  onSave,
  onCancel,
}: {
  profile: EligibilityProfile | null;
  jurisdictions: JurisdictionOption[];
  busy: boolean;
  onSave: (facts: Partial<EligibilityProfile>) => void;
  onCancel: () => void;
}) {
  const [start] = useState(() =>
    profile ? formFrom(profile) : emptyForm(jurisdictions),
  );
  const [form, setForm] = useState(start);
  const [problems, setProblems] = useState<AnswerProblem[]>([]);
  const element = useRef<HTMLFormElement>(null);
  useEffect(() => {
    element.current?.querySelector<HTMLElement>('select, input')?.focus();
  }, []);

  const set = (change: Partial<ProfileForm>) =>
    setForm(current => ({...current, ...change}));
  const problem = (name: keyof ProfileForm) =>
    problems.find(({field}) => field === `profile-${name}`)?.message;
  const number = (name: NumberName, testId: string) => (
    <AnswerField
      id={`profile-${name}`}
      label={PROFILE_LABELS[name]}
      hint={HINTS[name]}
      problem={problem(name)}
      money={name in AMOUNTS}
    >
      <input
        inputMode={name in AMOUNTS ? 'decimal' : 'numeric'}
        autoComplete="off"
        value={form[name]}
        onChange={e => set({[name]: e.target.value})}
        data-testid={testId}
      />
    </AnswerField>
  );
  const flag = (
    name: FlagName,
    testId: string,
    label = PROFILE_LABELS[name],
  ) => (
    <Check
      checked={form[name]}
      onChange={e => set({[name]: e.target.checked})}
      data-testid={testId}
    >
      {label}
    </Check>
  );
  const yesOrNo = (name: PhiladelphiaName, testId: string) => (
    <AnswerField id={`profile-${name}`} label={PROFILE_LABELS[name]} optional>
      <select
        value={form[name]}
        onChange={e => set({[name]: e.target.value as '' | 'yes' | 'no'})}
        data-testid={testId}
      >
        <option value="">Not recorded</option>
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </select>
    </AnswerField>
  );
  const places = jurisdictions.some(({code}) => code === form.jurisdictionCode)
    ? jurisdictions
    : [
        ...jurisdictions,
        ...(form.jurisdictionCode
          ? [{code: form.jurisdictionCode, name: form.jurisdictionCode}]
          : []),
      ];

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = problemsIn(form);
    // The API reads an unchanged save as "staff checked the applicant's answers". That has its own button.
    if (
      !found.length &&
      profile &&
      JSON.stringify(factsIn(form)) === JSON.stringify(factsIn(start))
    )
      found.push({
        field: 'profile-jurisdictionCode',
        message: 'You have not changed anything. Change a fact, or cancel.',
      });
    setProblems(found);
    if (!found.length) onSave(factsIn(form));
  }

  return (
    <form
      ref={element}
      noValidate
      onSubmit={submit}
      data-testid="form-eligibility-profile"
    >
      <ErrorSummary problems={problems} />
      <fieldset className="usa-fieldset fact-fields">
        <legend className="usa-legend">Household</legend>
        <div className="answer-grid">
          <AnswerField
            id="profile-jurisdictionCode"
            label={PROFILE_LABELS.jurisdictionCode}
            hint="Whose rules apply to this household."
            problem={problem('jurisdictionCode')}
          >
            <select
              value={form.jurisdictionCode}
              onChange={e => set({jurisdictionCode: e.target.value})}
              data-testid="select-profile-jurisdiction"
            >
              <option value="">Choose one</option>
              {places.map(place => (
                <option key={place.code} value={place.code}>
                  {place.name}
                </option>
              ))}
            </select>
          </AnswerField>
          {number('householdSize', 'input-profile-household-size')}
          {number('applicantAge', 'input-profile-age')}
          {number('qualifyingChildren', 'input-profile-children')}
        </div>
        {flag('hasMinorChild', 'checkbox-profile-minor-child')}
      </fieldset>
      <fieldset className="usa-fieldset fact-fields">
        <legend className="usa-legend">Money</legend>
        <div className="answer-grid">
          {number('monthlyEarnedIncome', 'input-profile-earned-income')}
          {number('monthlyUnearnedIncome', 'input-profile-unearned-income')}
          {number('investmentIncomeAnnual', 'input-profile-investment')}
          {number('countableResources', 'input-profile-resources')}
        </div>
      </fieldset>
      <fieldset className="usa-fieldset fact-fields">
        <legend className="usa-legend">Home and other costs</legend>
        <div className="answer-grid">
          {number('shelterCosts', 'input-profile-shelter')}
          {number('dependentCareExpenses', 'input-profile-dependent-care')}
          {number('medicalExpenses', 'input-profile-medical')}
        </div>
      </fieldset>
      <fieldset className="usa-fieldset fact-fields">
        <legend className="usa-legend">Health and special groups</legend>
        <div className="answer-grid">
          <AnswerField
            id="profile-pathway"
            label={PROFILE_LABELS.pathway}
            problem={problem('pathway')}
          >
            <select
              value={form.pathway}
              onChange={e =>
                set({pathway: e.target.value as EligibilityPathway | ''})
              }
              data-testid="select-profile-pathway"
            >
              <option value="">Choose one</option>
              {Object.entries(PATHWAYS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </AnswerField>
          <AnswerField
            id="profile-medicaidCategory"
            label={PROFILE_LABELS.medicaidCategory}
            problem={problem('medicaidCategory')}
          >
            <select
              value={form.medicaidCategory}
              onChange={e =>
                set({medicaidCategory: e.target.value as MedicaidCategory | ''})
              }
              data-testid="select-profile-category"
            >
              <option value="">Choose one</option>
              {Object.entries(MEDICAID_GROUPS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </AnswerField>
        </div>
        <p className="usa-hint">
          Tick what is true. An empty box is saved as “No”.
        </p>
        {flag('isPregnant', 'checkbox-profile-pregnant')}
        {flag(
          'hasDisability',
          'checkbox-profile-disability',
          'Has a disability that the agency verified',
        )}
        {flag('medicareEnrolled', 'checkbox-profile-medicare')}
        {flag('ssiRecipient', 'checkbox-profile-ssi')}
        {flag('mandatoryGroup', 'checkbox-profile-mandatory')}
        {flag('categoricallyEligible', 'checkbox-profile-categorical')}
      </fieldset>
      <fieldset className="usa-fieldset fact-fields">
        <legend className="usa-legend">Verified items</legend>
        <p className="usa-hint">Tick only what someone has checked.</p>
        {flag('ssnVerified', 'checkbox-profile-ssn')}
        {flag('guardianConsentPresent', 'checkbox-profile-guardian')}
      </fieldset>
      <details
        open={Boolean(problem('businessGrossReceiptsAnnual')) || undefined}
      >
        <summary>Facts for Philadelphia programs (optional)</summary>
        <div className="answer-grid">
          {yesOrNo('isPhiladelphiaResident', 'select-profile-phl-resident')}
          {yesOrNo('isOwnerOccupied', 'select-profile-owner-occupied')}
          {yesOrNo('isPhiladelphiaBusiness', 'select-profile-phl-business')}
          <AnswerField
            id="profile-businessGrossReceiptsAnnual"
            label={PROFILE_LABELS.businessGrossReceiptsAnnual}
            problem={problem('businessGrossReceiptsAnnual')}
            optional
            money
          >
            <input
              inputMode="decimal"
              autoComplete="off"
              value={form.businessGrossReceiptsAnnual}
              onChange={e => set({businessGrossReceiptsAnnual: e.target.value})}
              data-testid="input-profile-business-receipts"
            />
          </AnswerField>
        </div>
      </details>
      {profile && (
        <p className="usa-hint">
          The facts in use now stay in use until someone chooses this version on
          the Renewal page.
        </p>
      )}
      <div className="page-actions margin-top-2">
        <button
          type="submit"
          className="usa-button"
          disabled={busy}
          data-testid="button-save-profile"
        >
          {busy
            ? 'Saving…'
            : profile
              ? 'Save as a new version'
              : 'Save these facts'}
        </button>
        <button
          type="button"
          className="usa-button usa-button--outline"
          onClick={onCancel}
          disabled={busy}
          data-testid="button-cancel-profile"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
