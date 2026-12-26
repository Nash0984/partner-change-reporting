// Apply for benefits, one question at a time: start, questions, check your answers, results, and, at a real agency,
// the steps that send the application. The page address holds the step, so the browser's Back button works. Answers
// stay in this page's memory only: closing or reloading the page clears them.
import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {Link, useLocation, useSearch} from 'wouter';
import {
  api,
  type EligibilityProgram,
  type PublicScreenResponse,
  type PublicScreenResult,
  type SubmittedBenefitApplication,
} from '../api';
import {
  NO_ANSWERS,
  answerInWords,
  firstUnanswered,
  problemsWith,
  profileFrom,
  questionsFor,
  sectionOf,
  sectionsFor,
  whoToCount,
  type AnswerProblem,
  type ApplyAnswers,
  type ApplyContext,
  type HealthAnswer,
  type QuestionId,
  type SectionId,
  type YesNo,
} from '../applyQuestions';
import {Check, DateText, ErrorState, Loading, Notice} from '../components';
import {useCatalog, usePageTitle} from '../components/PublicPage';
import {programWords} from '../programWords';
import {responseError} from '../useRemote';
import {ExpeditedSnapNote, ExpeditedSnapNotice} from './ExpeditedSnap';
import {ExpeditedSnapQuestions, Group} from './ExpeditedSnapQuestions';

const SECTION_WORDS: Record<SectionId, string> = {
  household: 'Your household',
  money: 'Money',
  home: 'Home and bills',
  local: 'Philadelphia programs',
  check: 'Check your answers',
};

const QUESTION_WORDS: Record<QuestionId, string> = {
  place: 'Where do you live?',
  people: 'How many people are in your household?',
  age: 'How old are you?',
  children: 'Is anyone in your household under 18?',
  'tax-children': 'How many children count on your taxes?',
  pregnant: 'Is anyone in your household pregnant?',
  health: 'Does anyone in your household have any of these?',
  pay: 'How much does your household get paid each month?',
  'other-money': 'How much other money does your household get each month?',
  savings: 'How much money does your household have now?',
  rent: 'How much is your rent or mortgage each month?',
  bills: 'Which of these bills does your household pay?',
  'farm-work':
    'Does anyone in your household do migrant or seasonal farm work?',
  philadelphia: 'A few questions for Philadelphia programs',
};

const HINTS: Partial<Record<QuestionId, string>> = {
  'tax-children':
    'Count the children you can claim on a tax return. Enter 0 if you have none.',
  pay: 'Add up pay from every job before taxes are taken out, and money from self-employment. Your best guess is fine. If no one works, enter 0.',
  'other-money':
    'This is money that is not from work, such as Social Security, unemployment, child support or a pension. If there is none, enter 0.',
  savings: 'Count cash and money in bank accounts. If there is none, enter 0.',
  rent: 'Include property tax and home insurance if you pay them. Leave out other bills, because we ask about those next. If you split the rent, enter only your household\u2019s part. If you pay nothing, enter 0.',
};

const HEALTH_CHOICES: {code: HealthAnswer; label: string}[] = [
  {code: 'disability', label: 'A disability'},
  {code: 'medicare', label: 'Medicare'},
  {code: 'ssi', label: 'Supplemental Security Income (SSI)'},
];

function matchesPlace(place: string, programScope: string): boolean {
  if (!programScope || programScope === 'US') return true;
  return place === programScope || place.startsWith(`${programScope}-`);
}

type ContactMethod = 'email' | 'phone' | 'mail' | 'none';
type Person = {
  name: string;
  method: ContactMethod;
  contact: string;
  agreed: boolean;
  signature: string;
};
const NOBODY: Person = {
  name: '',
  method: 'email',
  contact: '',
  agreed: false,
  signature: '',
};
const CONTACT_WORDS: Record<
  Exclude<ContactMethod, 'none'>,
  {label: string; autoComplete: string; type: string}
> = {
  email: {label: 'Email address', autoComplete: 'email', type: 'email'},
  phone: {label: 'Phone number', autoComplete: 'tel', type: 'tel'},
  mail: {
    label: 'Mailing address',
    autoComplete: 'street-address',
    type: 'text',
  },
};

export function ApplyPage({initialProgramCode}: {initialProgramCode?: string}) {
  const catalog = useCatalog();
  const code = initialProgramCode
    ? decodeURIComponent(initialProgramCode).trim().toUpperCase()
    : null;
  const programs = catalog.data?.programs ?? [];
  const program = code
    ? (programs.find(p => p.code === code || p.key.toUpperCase() === code) ??
      null)
    : null;
  if (catalog.loading)
    return (
      <Screen title="Apply for benefits">
        <Loading label="Loading the programs you can check here" />
      </Screen>
    );
  if (catalog.error)
    return (
      <Screen title="Apply for benefits" heading="We could not load this page">
        <ErrorState message={catalog.error} retry={catalog.reload} />
      </Screen>
    );
  if (!catalog.data?.instanceScope?.agencyKey)
    return (
      <Screen
        title="Apply for benefits"
        heading="You cannot apply here yet"
        testId="status-public-apply-unavailable"
      >
        <p>
          No benefits agency uses this site yet, so it does not ask for or save
          your information. To find help now, go to{' '}
          <a href="https://www.usa.gov/benefits">USA.gov benefits</a>.
        </p>
      </Screen>
    );
  if (code && !program)
    return (
      <Screen
        title="Program not found"
        heading="We could not find that program"
        testId="status-unknown-program"
      >
        <p>The link may be old, or this agency may not offer the program.</p>
        <Link className="usa-button" href="/apply">
          See the programs you can check
        </Link>
      </Screen>
    );
  // A new key for each program clears the answers when a visitor moves from one program to another.
  return <Application key={program?.code ?? 'all'} program={program} />;
}

function Screen({
  title,
  heading,
  testId,
  children,
}: {
  title: string;
  heading?: string;
  testId?: string;
  children: ReactNode;
}) {
  usePageTitle(title);
  return (
    <div className="apply" data-testid={testId}>
      <h1 data-testid="heading-page">{heading ?? title}</h1>
      {children}
    </div>
  );
}

function Application({program}: {program: EligibilityProgram | null}) {
  const {data} = useCatalog();
  const scope = data?.instanceScope ?? null;
  const demonstration = Boolean(scope?.demonstration);
  const jurisdictions = useMemo(
    () => data?.jurisdictions ?? [],
    [data?.jurisdictions],
  );
  const asksPlace = !(scope?.locked && jurisdictions.length <= 1);
  const [answers, setAnswers] = useState<ApplyAnswers>(() => ({
    ...NO_ANSWERS,
    jurisdictionCode: !asksPlace
      ? (scope?.jurisdictionCode ?? '')
      : program && program.jurisdictionScope !== 'US'
        ? program.jurisdictionScope
        : '',
  }));
  const offered = useMemo(
    () =>
      (data?.programs ?? []).filter(
        p =>
          !answers.jurisdictionCode ||
          matchesPlace(answers.jurisdictionCode, p.jurisdictionScope),
      ),
    [data?.programs, answers.jurisdictionCode],
  );
  const context: ApplyContext = {
    programs: program ? [program] : offered,
    oneProgram: Boolean(program),
    demonstration,
    asksPlace,
  };
  const base = program
    ? `/apply/${encodeURIComponent(program.code)}`
    : '/apply';
  const [, setLocation] = useLocation();
  const search = new URLSearchParams(useSearch());
  const step = search.get('step') ?? 'start';
  const changing = search.has('change');
  const to = (next: string, extra = '') =>
    next === 'start' ? base : `${base}?step=${next}${extra}`;
  const [results, setResults] = useState<PublicScreenResponse | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [person, setPerson] = useState<Person>(NOBODY);
  const [submitted, setSubmitted] =
    useState<SubmittedBenefitApplication | null>(null);

  const questions = questionsFor(context, answers);
  const missing = firstUnanswered(context, answers);
  const question = questions.find(id => id === step) ?? null;
  // A link to a later step, or a reload, can arrive without the answers that step needs.
  const allowed =
    step === 'start' ||
    (question !== null &&
      (missing === null ||
        questions.indexOf(question) <= questions.indexOf(missing))) ||
    (step === 'check' && missing === null) ||
    (step === 'results' && results !== null) ||
    (!demonstration &&
      results !== null &&
      (step === 'programs' ||
        ((step === 'contact' || step === 'sign') && selected.length > 0))) ||
    (step === 'sent' && submitted !== null);
  // Send them to the first thing still missing, and to the start only when they have answered nothing.
  const instead = to(
    missing === null ? 'check' : missing === questions[0] ? 'start' : missing,
  );
  useEffect(() => {
    if (!allowed) setLocation(instead, {replace: true});
  }, [allowed, instead, setLocation]);
  if (!allowed) return null;

  function change(next: Partial<ApplyAnswers>) {
    setAnswers(before => ({...before, ...next}));
    setResults(null);
  }
  /** The next person at a shared computer must not see these answers. */
  function forgetAnswers() {
    setAnswers(before => ({
      ...NO_ANSWERS,
      jurisdictionCode: asksPlace ? '' : before.jurisdictionCode,
    }));
    setPerson(NOBODY);
    setResults(null);
    setSelected([]);
  }
  function startOver() {
    forgetAnswers();
    setSubmitted(null);
    setLocation(base);
  }

  if (question) {
    const index = questions.indexOf(question);
    return (
      <Question
        key={question}
        context={context}
        question={question}
        answers={answers}
        change={change}
        progress={
          <Progress
            sections={sectionsFor(context, answers.jurisdictionCode)}
            current={sectionOf(question)}
          />
        }
        backTo={changing ? to('check') : to(questions[index - 1] ?? 'start')}
        onContinue={() => {
          // An answer can add or remove later questions, so work out the next one from the answers as they are now.
          const now = questionsFor(context, answers);
          const next = changing
            ? firstUnanswered(context, answers)
            : now[now.indexOf(question) + 1];
          setLocation(to(next ?? 'check', changing && next ? '&change=1' : ''));
        }}
      />
    );
  }
  if (step === 'check')
    return (
      <CheckAnswers
        context={context}
        answers={answers}
        changeLink={id => to(id, '&change=1')}
        backTo={to(questions[questions.length - 1] ?? 'start')}
        onResults={found => {
          setResults(found);
          const likely = found.results
            .filter(
              r =>
                r.outcome === 'eligible' ||
                r.outcome === 'additional_info_needed',
            )
            .map(r => r.programCode);
          setSelected(program ? [program.code] : likely);
          setLocation(to('results'));
        }}
      />
    );
  if (step === 'results' && results)
    return (
      <Results
        response={results}
        demonstration={demonstration}
        changeTo={to('check')}
        applyTo={to('programs')}
        onStartOver={startOver}
      />
    );
  if (step === 'programs' && results)
    return (
      <ChoosePrograms
        results={results.results}
        selected={selected}
        onChange={setSelected}
        backTo={to('results')}
        onContinue={() => setLocation(to('contact'))}
      />
    );
  if (step === 'contact' || step === 'sign')
    return (
      <ContactAndSign
        step={step}
        person={person}
        onChange={next => setPerson(before => ({...before, ...next}))}
        contactTo={to('contact')}
        programsTo={to('programs')}
        onContact={() => setLocation(to('sign'))}
        send={async () => {
          const {application} = await api.submitPublicApplication({
            applicationKind:
              program && selected.length === 1
                ? 'single_program'
                : 'multi_benefit',
            selectedPrograms: selected,
            profile: profileFrom(context, answers),
            applicantName: person.name.trim(),
            preferredContactMethod: person.method,
            ...(person.method !== 'none'
              ? {contactValue: person.contact.trim()}
              : {}),
            attestationAccepted: true,
            attestationSignedBy: person.signature.trim(),
          });
          setSubmitted(application);
          forgetAnswers();
          setLocation(to('sent'), {replace: true});
        }}
      />
    );
  if (step === 'sent' && submitted)
    return <Sent submitted={submitted} onStartOver={startOver} />;
  return (
    <Start
      program={program}
      programs={offered}
      demonstration={demonstration}
      agencyName={scope?.agencyName ?? 'the agency'}
      jurisdictionName={scope?.jurisdictionName ?? 'This place'}
      firstTo={to(questions[0] ?? 'check')}
      asksAboutBills={questions.includes('bills')}
      asksAboutSavings={questions.includes('savings')}
    />
  );
}

/** Moves the reader to the top of the new screen and reads its heading aloud. */
function useScreenHeading() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({preventScroll: true});
  }, []);
  return heading;
}

function Progress({
  sections,
  current,
}: {
  sections: SectionId[];
  current: SectionId;
}) {
  const at = sections.indexOf(current);
  return (
    <div className="apply-progress" data-testid="progress-apply">
      <p>
        Step {at + 1} of {sections.length}:{' '}
        <strong>{SECTION_WORDS[current]}</strong>
      </p>
      <ol aria-hidden="true">
        {sections.map((section, index) => (
          <li
            key={section}
            className={
              index < at ? 'done' : index === at ? 'current' : undefined
            }
          />
        ))}
      </ol>
    </div>
  );
}

function BackLink({to}: {to: string}) {
  return (
    <Link className="apply-back" href={to} data-testid="link-apply-back">
      Back
    </Link>
  );
}

/** What went wrong, at the top of the screen, with a link to each field. */
function ErrorSummary({problems}: {problems: AnswerProblem[]}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (problems.length) box.current?.focus();
  }, [problems]);
  if (!problems.length) return null;
  return (
    <div
      className="usa-alert usa-alert--error apply-errors margin-bottom-3"
      role="alert"
      tabIndex={-1}
      ref={box}
      data-testid="status-public-apply-error"
    >
      <div className="usa-alert__body">
        <h2 className="usa-alert__heading margin-top-0">
          Check your answer to continue
        </h2>
        <ul className="usa-list margin-0">
          {problems.map(({field, message}) => (
            <li key={field}>
              <a
                href={`#${field}`}
                onClick={event => {
                  event.preventDefault();
                  document.getElementById(field)?.focus();
                }}
              >
                {message}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Start({
  program,
  programs,
  demonstration,
  agencyName,
  jurisdictionName,
  firstTo,
  asksAboutBills,
  asksAboutSavings,
}: {
  program: EligibilityProgram | null;
  programs: EligibilityProgram[];
  demonstration: boolean;
  agencyName: string;
  jurisdictionName: string;
  firstTo: string;
  asksAboutBills: boolean;
  asksAboutSavings: boolean;
}) {
  const heading = useScreenHeading();
  const [filter, setFilter] = useState('');
  const what = program ? programWords(program).name : 'benefits';
  const title = demonstration
    ? `Try applying for ${what}`
    : `Apply for ${what}`;
  usePageTitle(title);
  const wanted = filter.trim().toLowerCase();
  const shown = programs.filter(item => {
    const words = programWords(item);
    return `${item.code} ${item.fullName} ${words.name} ${words.helps}`
      .toLowerCase()
      .includes(wanted);
  });
  return (
    <div className="apply">
      <h1 ref={heading} tabIndex={-1} data-testid="heading-page">
        {title}
      </h1>
      <p className="usa-intro">
        {program
          ? `${programWords(program).helps}. Answer a few questions to see if your household may qualify, and why.`
          : 'Answer each question once. We check every program at the same time and show you the reason for each result.'}
      </p>
      {demonstration && (
        <Notice
          tone="warning"
          silent
          testId="status-public-apply-demonstration"
        >
          <strong>
            This is a demonstration, so you cannot apply for benefits here.
          </strong>{' '}
          {jurisdictionName} and its agency are made up. Use made-up answers.
          Nothing you enter is saved or sent to an agency. To apply for real, go
          to <a href="https://www.usa.gov/benefits">USA.gov benefits</a>.
        </Notice>
      )}
      <h2>Before you start</h2>
      <ul className="apply-list">
        <li>You do not need an account or any papers.</li>
        <li>
          Have a rough idea of your monthly pay
          {asksAboutSavings ? ', the money you have in the bank' : ''}
          {asksAboutBills ? ', and what you pay for housing and bills' : ''}.
          Your best guess is fine.
        </li>
        <li>
          We use your answers to check the rules, and we do not keep them
          {demonstration
            ? ''
            : ` unless you sign and send them to the ${agencyName.replace(/^the /i, '')}`}
          . If you close or reload the page, you start again.
        </li>
      </ul>
      <div className="apply-actions">
        <Link
          className="usa-button usa-button--big"
          href={firstTo}
          data-testid="button-apply-start"
        >
          Start
        </Link>
        {program && (
          <Link href="/apply" data-testid="link-switch-multi-benefit">
            Check every program at once
          </Link>
        )}
      </div>
      {!program && (
        <section data-testid="panel-individual-program-workflows">
          <h2>Or check one program</h2>
          {programs.length > 9 && (
            <div className="usa-form-group">
              <label className="usa-label" htmlFor="public-program-search">
                Find a program
              </label>
              <input
                className="usa-input"
                id="public-program-search"
                value={filter}
                onChange={e => setFilter(e.target.value)}
                autoComplete="off"
                data-testid="input-public-program-search"
              />
              <p className="usa-hint" role="status">
                {shown.length} {shown.length === 1 ? 'program' : 'programs'}
              </p>
            </div>
          )}
          <ul
            className="program-tiles"
            data-testid="table-public-program-workflows"
          >
            {shown.map(item => {
              const words = programWords(item);
              return (
                <li key={item.code}>
                  <Link
                    href={`/apply/${encodeURIComponent(item.code)}`}
                    data-testid={`link-apply-program-${item.code}`}
                  >
                    <strong>{words.name}</strong>
                    <span>{words.helps}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function Question({
  context,
  question,
  answers,
  change,
  progress,
  backTo,
  onContinue,
}: {
  context: ApplyContext;
  question: QuestionId;
  answers: ApplyAnswers;
  change: (next: Partial<ApplyAnswers>) => void;
  progress: ReactNode;
  backTo: string;
  onContinue: () => void;
}) {
  const heading = useScreenHeading();
  const {data} = useCatalog();
  const [problems, setProblems] = useState<AnswerProblem[]>([]);
  const words = QUESTION_WORDS[question];
  usePageTitle(problems.length ? `Error: ${words}` : words);
  const problem = Object.fromEntries(
    problems.map(({field, message}) => [field, message]),
  );
  // California counts assets again for some Medicaid groups, so people there need to know the limits (Jan 1, 2026).
  const hint =
    question === 'savings' && answers.jurisdictionCode === 'US-CA'
      ? `${HINTS.savings} For some Medi-Cal groups, California counts assets over $130,000 for one person or $195,000 for two.`
      : question === 'people'
        ? whoToCount(context)
        : HINTS[question];

  const text = (
    field: keyof ApplyAnswers & string,
    testId: string,
    options: {money?: boolean; heading?: boolean; label?: string} = {},
  ) => (
    <TextQuestion
      field={field}
      label={options.label ?? words}
      hint={options.label ? undefined : hint}
      money={options.money}
      headingRef={options.label ? undefined : heading}
      problem={problem[field]}
      value={String(answers[field] ?? '')}
      onChange={value => change({[field]: value})}
      testId={testId}
    />
  );
  const yesOrNo = (
    field:
      | 'children'
      | 'pregnant'
      | 'philadelphiaResident'
      | 'ownerOccupied'
      | 'philadelphiaBusiness',
    testId: string,
  ) =>
    (['yes', 'no'] as YesNo[]).map((value, index) => (
      <Check
        key={value}
        tile
        type="radio"
        name={field}
        id={index === 0 ? field : undefined}
        checked={answers[field] === value}
        onChange={() => change({[field]: value})}
        data-testid={`${testId}-${value}`}
      >
        {value === 'yes' ? 'Yes' : 'No'}
      </Check>
    ));

  return (
    <div className="apply">
      <BackLink to={backTo} />
      {progress}
      <ErrorSummary problems={problems} />
      <form
        className="apply-question"
        noValidate
        onSubmit={event => {
          event.preventDefault();
          const found = problemsWith(question, answers);
          setProblems(found);
          if (!found.length) onContinue();
        }}
        data-testid={`form-apply-${question}`}
      >
        {question === 'place' && (
          <div
            className={`usa-form-group margin-top-0${problem.jurisdictionCode ? ' usa-form-group--error' : ''}`}
          >
            <h1 ref={heading} tabIndex={-1} data-testid="heading-page">
              <label htmlFor="jurisdictionCode">{words}</label>
            </h1>
            {problem.jurisdictionCode && (
              <span className="usa-error-message" id="jurisdictionCode-error">
                {problem.jurisdictionCode}
              </span>
            )}
            <select
              className="usa-select"
              id="jurisdictionCode"
              value={answers.jurisdictionCode}
              onChange={e => change({jurisdictionCode: e.target.value})}
              aria-invalid={problem.jurisdictionCode ? true : undefined}
              aria-describedby={
                problem.jurisdictionCode ? 'jurisdictionCode-error' : undefined
              }
              data-testid="select-public-jurisdiction"
            >
              <option value="">Choose a place</option>
              {(data?.jurisdictions ?? []).map(place => (
                <option key={place.code} value={place.code}>
                  {place.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {question === 'people' &&
          text('householdSize', 'input-public-household-size')}
        {question === 'age' && text('applicantAge', 'input-public-age')}
        {question === 'tax-children' &&
          text('taxChildren', 'input-public-children')}
        {question === 'pay' &&
          text('monthlyEarnedIncome', 'input-public-earned-income', {
            money: true,
          })}
        {question === 'other-money' &&
          text('monthlyUnearnedIncome', 'input-public-unearned-income', {
            money: true,
          })}
        {question === 'savings' &&
          text('countableResources', 'input-public-resources', {money: true})}
        {question === 'rent' &&
          text('rentOrMortgage', 'input-public-shelter', {money: true})}
        {(question === 'children' || question === 'pregnant') && (
          <Group
            field={question}
            heading={words}
            problem={problem[question]}
            headingRef={heading}
          >
            {yesOrNo(question, `radio-public-${question}`)}
          </Group>
        )}
        {question === 'health' && (
          <Group
            field="health"
            heading={words}
            hint="Choose all that apply."
            problem={problem.health}
            headingRef={heading}
          >
            {HEALTH_CHOICES.map(({code, label}, index) => (
              <Check
                key={code}
                tile
                id={index === 0 ? 'health' : undefined}
                checked={Boolean(answers.health?.includes(code))}
                onChange={() => {
                  const now = answers.health ?? [];
                  const next = now.includes(code)
                    ? now.filter(item => item !== code)
                    : [...now, code];
                  change({health: next.length ? next : null});
                }}
                data-testid={`checkbox-public-${code}`}
              >
                {label}
              </Check>
            ))}
            <Check
              tile
              checked={answers.health?.length === 0}
              onChange={e => change({health: e.target.checked ? [] : null})}
              data-testid="checkbox-public-health-none"
            >
              None of these
            </Check>
          </Group>
        )}
        {(question === 'bills' || question === 'farm-work') && (
          <ExpeditedSnapQuestions
            answers={answers}
            farmWorkQuestion={data?.farmWorkQuestion ?? null}
            onChange={change}
            show={question}
            problems={problem}
            headingRef={heading}
          />
        )}
        {question === 'philadelphia' && (
          <>
            <h1 ref={heading} tabIndex={-1} data-testid="heading-page">
              {words}
            </h1>
            <p className="usa-hint">
              You can skip any of these. Staff may ask you later.
            </p>
            {(
              [
                [
                  'philadelphiaResident',
                  'Do you live in Philadelphia?',
                  'radio-public-phl-resident',
                ],
                [
                  'ownerOccupied',
                  'Do you own the home you live in?',
                  'radio-public-owner-occupied',
                ],
                [
                  'philadelphiaBusiness',
                  'Do you run a business in Philadelphia?',
                  'radio-public-phl-business',
                ],
              ] as const
            ).map(([field, label, testId]) => (
              <fieldset className="usa-fieldset margin-top-3" key={field}>
                <legend className="usa-legend text-bold">{label}</legend>
                {yesOrNo(field, testId)}
              </fieldset>
            ))}
            {text(
              'businessGrossReceiptsAnnual',
              'input-public-business-receipts',
              {
                money: true,
                label:
                  'If you run a business, how much did it take in last year before costs?',
              },
            )}
          </>
        )}
        <div className="apply-actions">
          <button
            type="submit"
            className="usa-button"
            data-testid="button-apply-continue"
          >
            Continue
          </button>
        </div>
      </form>
    </div>
  );
}

/** One typed answer. When it is the only question on the screen, its label is the page heading. */
function TextQuestion({
  field,
  label,
  hint,
  money = false,
  headingRef,
  problem,
  value,
  onChange,
  testId,
}: {
  field: string;
  label: string;
  hint?: string;
  money?: boolean;
  headingRef?: React.Ref<HTMLHeadingElement>;
  problem?: string;
  value: string;
  onChange: (value: string) => void;
  testId: string;
}) {
  const described = [hint && `${field}-hint`, problem && `${field}-error`]
    .filter(Boolean)
    .join(' ');
  const input = (
    <input
      className={`usa-input${money ? '' : ' usa-input--short'}`}
      id={field}
      name={field}
      inputMode={money ? 'decimal' : 'numeric'}
      autoComplete="off"
      value={value}
      onChange={e => onChange(e.target.value)}
      aria-invalid={problem ? true : undefined}
      aria-describedby={described || undefined}
      data-testid={testId}
    />
  );
  return (
    <div
      className={`usa-form-group${headingRef ? ' margin-top-0' : ''}${problem ? ' usa-form-group--error' : ''}`}
    >
      {headingRef ? (
        <h1 ref={headingRef} tabIndex={-1} data-testid="heading-page">
          <label htmlFor={field}>{label}</label>
        </h1>
      ) : (
        <label className="usa-label text-bold" htmlFor={field}>
          {label}
        </label>
      )}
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
      {money ? (
        <div className="apply-money">
          <span aria-hidden="true">$</span>
          {input}
        </div>
      ) : (
        input
      )}
    </div>
  );
}

function CheckAnswers({
  context,
  answers,
  changeLink,
  backTo,
  onResults,
}: {
  context: ApplyContext;
  answers: ApplyAnswers;
  changeLink: (question: QuestionId) => string;
  backTo: string;
  onResults: (response: PublicScreenResponse) => void;
}) {
  const heading = useScreenHeading();
  const {data} = useCatalog();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  usePageTitle('Check your answers');
  const place =
    data?.jurisdictions.find(item => item.code === answers.jurisdictionCode)
      ?.name ?? '';
  async function check() {
    setError('');
    setBusy(true);
    try {
      const response = await api.publicEligibilityScreen({
        profile: profileFrom(context, answers),
        programCodes: context.oneProgram
          ? context.programs.map(item => item.code)
          : undefined,
      });
      onResults(response);
    } catch (err) {
      setError(responseError(err));
      setBusy(false);
    }
  }
  return (
    <div className="apply">
      <BackLink to={backTo} />
      <Progress
        sections={sectionsFor(context, answers.jurisdictionCode)}
        current="check"
      />
      <h1 ref={heading} tabIndex={-1} data-testid="heading-page">
        Check your answers
      </h1>
      <dl className="answer-list" data-testid="summary-carried-answers">
        {questionsFor(context, answers).map(id => (
          <div key={id}>
            <dt>{QUESTION_WORDS[id]}</dt>
            <dd>{answerInWords(id, answers, place)}</dd>
            <dd className="answer-list__change">
              <Link href={changeLink(id)} data-testid={`link-change-${id}`}>
                Change
                <span className="usa-sr-only">: {QUESTION_WORDS[id]}</span>
              </Link>
            </dd>
          </div>
        ))}
      </dl>
      <div aria-live="assertive">
        {error && (
          <div className="margin-top-3">
            <Notice tone="error" silent testId="status-public-apply-error">
              {error}
            </Notice>
          </div>
        )}
      </div>
      <div className="apply-actions">
        <button
          type="button"
          className="usa-button"
          onClick={() => {
            if (!busy) void check();
          }}
          aria-disabled={busy}
          data-testid="button-public-screen-continue"
        >
          {busy ? 'Checking the rules…' : 'See my results'}
        </button>
        <span role="status" className="usa-sr-only">
          {busy ? 'Checking the rules for each program' : ''}
        </span>
      </div>
    </div>
  );
}

const OUTCOMES = {
  likely: {
    heading: 'Your household may qualify',
    tag: 'May qualify',
    next: 'Apply for this program. The agency checks your answers and decides.',
    demonstration:
      'At a real agency, you would apply next. Staff check your answers and decide.',
  },
  more: {
    heading: 'Staff need to know more',
    tag: 'More information needed',
    next: 'You can still apply. Staff will ask you about what is missing.',
    demonstration:
      'At a real agency, you could still apply. Staff would ask about what is missing.',
  },
  unlikely: {
    heading: 'Your household may not qualify now',
    tag: 'May not qualify',
    next: 'You can still apply, and you have the right to a decision in writing. If your income, household or bills change, check again.',
    demonstration:
      'At a real agency, you could still apply and get a decision in writing. If your income, household or bills change, check again.',
  },
} as const;
type OutcomeGroup = keyof typeof OUTCOMES;

function outcomeGroup(outcome: string): OutcomeGroup {
  if (outcome === 'eligible') return 'likely';
  return outcome === 'ineligible' ? 'unlikely' : 'more';
}

function Results({
  response,
  demonstration,
  changeTo,
  applyTo,
  onStartOver,
}: {
  response: PublicScreenResponse;
  demonstration: boolean;
  changeTo: string;
  applyTo: string;
  onStartOver: () => void;
}) {
  const heading = useScreenHeading();
  usePageTitle('Your results');
  const groups = (Object.keys(OUTCOMES) as OutcomeGroup[])
    .map(group => ({
      group,
      results: response.results.filter(
        res => outcomeGroup(res.outcome) === group,
      ),
    }))
    .filter(({results}) => results.length > 0);
  const likely = response.eligibleCount;
  // What the staff side would hold, so the page can show the day SNAP would be due.
  const asSubmitted: SubmittedBenefitApplication = {
    id: 'Demonstration',
    caseId: 'Not saved',
    applicationKind: 'multi_benefit',
    selectedPrograms: response.results.map(res => res.programCode),
    jurisdictionCode: response.jurisdictionCode,
    preferredContactMethod: 'none',
    status: 'demonstration',
    screeningResults: response.results,
    submittedAt: new Date().toISOString(),
  };
  return (
    <div className="apply" data-testid="list-public-screen-results">
      <h1 ref={heading} tabIndex={-1} data-testid="heading-page">
        {likely
          ? `Your household may qualify for ${
              response.evaluatedCount === 1
                ? programWords({
                    ...response.results[0],
                    code: response.results[0].programCode,
                  }).name
                : `${likely} of the ${response.evaluatedCount} programs we checked`
            }`
          : 'Your results'}
      </h1>
      <p>
        These results use the answers you gave. They are not a decision. Only
        the agency can decide.
      </p>
      {groups.map(({group, results}) => (
        <section key={group}>
          <h2>{OUTCOMES[group].heading}</h2>
          <ul className="result-group">
            {results.map(res => {
              const words = programWords({...res, code: res.programCode});
              return (
                <li
                  key={res.programCode}
                  className={`result result--${group}`}
                  data-testid={`card-public-program-${res.programCode}`}
                >
                  <h3>
                    {words.name}
                    <span className="usa-sr-only">: {OUTCOMES[group].tag}</span>
                  </h3>
                  <p>{words.helps}</p>
                  {res.estimatedMonthlyAllotment !== undefined && (
                    <p className="result__amount">
                      About $
                      {res.estimatedMonthlyAllotment.toLocaleString('en-US')} a
                      month
                    </p>
                  )}
                  <p>
                    <strong>Why:</strong> {res.summary}
                  </p>
                  <ExpeditedSnapNote result={res} />
                  <p>
                    <strong>What to do:</strong>{' '}
                    {OUTCOMES[group][demonstration ? 'demonstration' : 'next']}
                  </p>
                  <details>
                    <summary>Rules used</summary>
                    <p>
                      {res.fullName}. {res.authority}. Run by {res.agency}.
                    </p>
                  </details>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {demonstration ? (
        <p data-testid="text-demonstration-identity">
          A real application would now ask for a name, contact details and a
          signature. This demonstration skips them.
        </p>
      ) : (
        <div className="apply-actions">
          <Link
            className="usa-button"
            href={applyTo}
            data-testid="button-continue-to-apply"
          >
            Continue to apply
          </Link>
        </div>
      )}
      {demonstration && (
        <section>
          <h2>What would happen next at a real agency</h2>
          <ol className="apply-list">
            <li>Staff get these answers, so you do not repeat them.</li>
            <li>
              Staff check the records the agency already has, then ask only for
              what is missing.
            </li>
            <li>
              You get a decision in writing. If you do not agree, you can ask
              for a hearing.
            </li>
          </ol>
          <ExpeditedSnapNotice application={asSubmitted} demonstration />
          <p
            className="margin-top-2"
            data-testid="status-demonstration-finished"
          >
            You did not apply for benefits, and nothing was saved.
          </p>
        </section>
      )}
      <div className="apply-actions">
        <Link
          className={
            demonstration ? 'usa-button usa-button--outline' : undefined
          }
          href={changeTo}
          data-testid="button-edit-screening-answers"
        >
          Change my answers
        </Link>
        <button
          type="button"
          className="usa-button usa-button--unstyled"
          onClick={() => window.print()}
        >
          Print or save
        </button>
        <button
          type="button"
          className="usa-button usa-button--unstyled"
          onClick={onStartOver}
          data-testid="button-start-another-application"
        >
          Start over
        </button>
      </div>
      <p className="usa-hint margin-top-3">
        Rules version {response.rulePackageVersion}
      </p>
    </div>
  );
}

function ChoosePrograms({
  results,
  selected,
  onChange,
  backTo,
  onContinue,
}: {
  results: PublicScreenResult[];
  selected: string[];
  onChange: (codes: string[]) => void;
  backTo: string;
  onContinue: () => void;
}) {
  const heading = useScreenHeading();
  const [problems, setProblems] = useState<AnswerProblem[]>([]);
  usePageTitle('Choose programs');
  return (
    <div className="apply">
      <BackLink to={backTo} />
      <ErrorSummary problems={problems} />
      <form
        className="apply-question"
        onSubmit={event => {
          event.preventDefault();
          if (selected.length) onContinue();
          else
            setProblems([
              {field: 'programs', message: 'Choose at least one program.'},
            ]);
        }}
      >
        <Group
          field="programs"
          heading="Which programs do you want to apply for?"
          hint={`You can apply for any program, even if you may not qualify.${selected.length ? ' We chose the likely ones for you.' : ''}`}
          problem={problems[0]?.message}
          headingRef={heading}
        >
          {results.map((res, index) => (
            <Check
              key={res.programCode}
              tile
              id={index === 0 ? 'programs' : undefined}
              checked={selected.includes(res.programCode)}
              onChange={() =>
                onChange(
                  selected.includes(res.programCode)
                    ? selected.filter(code => code !== res.programCode)
                    : [...selected, res.programCode],
                )
              }
              data-testid={`checkbox-apply-${res.programCode}`}
            >
              {programWords({...res, code: res.programCode}).name}:{' '}
              {OUTCOMES[outcomeGroup(res.outcome)].tag.toLowerCase()}
            </Check>
          ))}
        </Group>
        <div className="apply-actions">
          <button type="submit" className="usa-button">
            Continue
          </button>
        </div>
      </form>
    </div>
  );
}

function ContactAndSign({
  step,
  person,
  onChange,
  contactTo,
  programsTo,
  onContact,
  send,
}: {
  step: 'contact' | 'sign';
  person: Person;
  onChange: (next: Partial<Person>) => void;
  contactTo: string;
  programsTo: string;
  onContact: () => void;
  send: () => Promise<void>;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const {name, method, contact, agreed, signature} = person;
  const [problems, setProblems] = useState<AnswerProblem[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const title =
    step === 'contact' ? 'How can the agency reach you?' : 'Sign and send';
  usePageTitle(problems.length ? `Error: ${title}` : title);
  const [, setLocation] = useLocation();
  const nameMissing = step === 'sign' && !name.trim();
  useEffect(() => {
    if (nameMissing) setLocation(contactTo, {replace: true});
  }, [nameMissing, contactTo, setLocation]);
  useEffect(() => {
    setProblems([]);
    window.scrollTo(0, 0);
    heading.current?.focus({preventScroll: true});
  }, [step]);
  const problem = Object.fromEntries(
    problems.map(({field, message}) => [field, message]),
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    const found: AnswerProblem[] = [];
    if (step === 'contact') {
      if (!name.trim())
        found.push({field: 'applicantName', message: 'Enter your full name.'});
      if (method !== 'none' && !contact.trim())
        found.push({
          field: 'contactValue',
          message: `Enter your ${CONTACT_WORDS[method].label.toLowerCase()}.`,
        });
      setProblems(found);
      if (!found.length) onContact();
      return;
    }
    if (!agreed)
      found.push({
        field: 'agreed',
        message: 'Check the box to say your answers are true.',
      });
    if (!signature.trim())
      found.push({field: 'signature', message: 'Type your full name to sign.'});
    setProblems(found);
    if (found.length || busy) return;
    setBusy(true);
    try {
      await send();
    } catch (err) {
      setError(responseError(err));
      setBusy(false);
    }
  }

  const field = (
    id: string,
    label: string,
    value: string,
    set: (value: string) => void,
    options: {
      autoComplete: string;
      type?: string;
      max: number;
      testId: string;
    },
  ) => (
    <div
      className={`usa-form-group${problem[id] ? ' usa-form-group--error' : ''}`}
    >
      <label className="usa-label text-bold" htmlFor={id}>
        {label}
      </label>
      {problem[id] && (
        <span className="usa-error-message" id={`${id}-error`}>
          {problem[id]}
        </span>
      )}
      <input
        className="usa-input"
        id={id}
        type={options.type ?? 'text'}
        autoComplete={options.autoComplete}
        maxLength={options.max}
        value={value}
        onChange={e => set(e.target.value)}
        aria-invalid={problem[id] ? true : undefined}
        aria-describedby={problem[id] ? `${id}-error` : undefined}
        data-testid={options.testId}
      />
    </div>
  );

  return (
    <div className="apply">
      <BackLink to={step === 'contact' ? programsTo : contactTo} />
      <ErrorSummary problems={problems} />
      <form
        className="apply-question"
        noValidate
        onSubmit={event => void submit(event)}
        data-testid="form-public-application"
      >
        <h1 ref={heading} tabIndex={-1} data-testid="heading-page">
          {title}
        </h1>
        {step === 'contact' ? (
          <>
            {field(
              'applicantName',
              'Your full name',
              name,
              value => onChange({name: value}),
              {
                autoComplete: 'name',
                max: 120,
                testId: 'input-applicant-name',
              },
            )}
            <fieldset className="usa-fieldset margin-top-3">
              <legend className="usa-legend text-bold">
                What is the best way to contact you?
              </legend>
              {(
                [
                  ['email', 'Email'],
                  ['phone', 'Phone or text'],
                  ['mail', 'Mail'],
                  ['none', 'Do not contact me'],
                ] as const
              ).map(([value, label]) => (
                <Check
                  key={value}
                  tile
                  type="radio"
                  name="contact-method"
                  checked={method === value}
                  onChange={() => onChange({method: value, contact: ''})}
                  data-testid={`radio-contact-${value}`}
                >
                  {label}
                </Check>
              ))}
            </fieldset>
            {method !== 'none' &&
              field(
                'contactValue',
                CONTACT_WORDS[method].label,
                contact,
                value => onChange({contact: value}),
                {
                  autoComplete: CONTACT_WORDS[method].autoComplete,
                  type: CONTACT_WORDS[method].type,
                  max: 200,
                  testId: 'input-contact-value',
                },
              )}
          </>
        ) : (
          <>
            <p>
              The day you send this is the day your application counts from. The
              agency checks its own records first, and asks you only for what is
              missing.
            </p>
            <div
              className={
                problem.agreed
                  ? 'usa-form-group usa-form-group--error'
                  : undefined
              }
            >
              {problem.agreed && (
                <span className="usa-error-message" id="agreed-error">
                  {problem.agreed}
                </span>
              )}
              <Check
                tile
                id="agreed"
                checked={agreed}
                onChange={e => onChange({agreed: e.target.checked})}
                aria-describedby={problem.agreed ? 'agreed-error' : undefined}
                data-testid="checkbox-attestation"
              >
                I declare that the information provided in this application is
                true and complete to the best of my knowledge, and I authorize
                the agency to check agency-held records first to verify
                eligibility.
              </Check>
            </div>
            {field(
              'signature',
              'Type your full name to sign',
              signature,
              value => onChange({signature: value}),
              {
                autoComplete: 'name',
                max: 120,
                testId: 'input-attestation-signature',
              },
            )}
          </>
        )}
        <div aria-live="assertive">
          {error && (
            <div className="margin-top-3">
              <Notice
                tone="error"
                silent
                testId="status-public-apply-send-error"
              >
                {error}
              </Notice>
            </div>
          )}
        </div>
        <div className="apply-actions">
          <button
            type="submit"
            className="usa-button"
            aria-disabled={busy}
            data-testid="button-submit-public-application"
          >
            {step === 'contact'
              ? 'Continue'
              : busy
                ? 'Sending…'
                : 'Sign and send'}
          </button>
        </div>
      </form>
    </div>
  );
}

function Sent({
  submitted,
  onStartOver,
}: {
  submitted: SubmittedBenefitApplication;
  onStartOver: () => void;
}) {
  const heading = useScreenHeading();
  usePageTitle('Application sent');
  return (
    <div className="apply" data-testid="panel-public-application-receipt">
      <h1 ref={heading} tabIndex={-1} data-testid="heading-page">
        Your application was sent
      </h1>
      <Notice
        tone="success"
        silent
        testId="status-public-application-submitted"
      >
        The agency got it on <DateText value={submitted.submittedAt} />. Your
        case number is{' '}
        <strong data-testid="text-submitted-case-id">{submitted.caseId}</strong>
        . Keep this number.
      </Notice>
      <ExpeditedSnapNotice application={submitted} demonstration={false} />
      <h2>What happens next</h2>
      <ol className="apply-list">
        <li>Staff check the records the agency already has.</li>
        <li>If something is missing, they contact you and tell you what.</li>
        <li>
          You get a decision in writing. If you do not agree, you can ask for a
          hearing.
        </li>
      </ol>
      <h2>Programs you applied for</h2>
      <ul className="apply-list">
        {submitted.screeningResults.map(res => (
          <li key={res.programCode}>
            {programWords({...res, code: res.programCode}).name}
          </li>
        ))}
      </ul>
      <div className="apply-actions">
        <button
          type="button"
          className="usa-button usa-button--outline"
          onClick={() => window.print()}
        >
          Print or save
        </button>
        <button
          type="button"
          className="usa-button usa-button--unstyled"
          onClick={onStartOver}
          data-testid="button-start-another-application"
        >
          Start another application
        </button>
      </div>
    </div>
  );
}
