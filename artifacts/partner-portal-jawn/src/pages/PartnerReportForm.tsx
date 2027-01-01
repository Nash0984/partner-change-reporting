// One report typed by a community partner: the questions, a page to check the answers, and what happens next.
import {useState, type ReactNode} from 'react';
import {Link} from 'wouter';
import {
  api,
  type ApiError,
  type ExamplePartner,
  type PartnerReport,
  type PartnerReportChoices,
  type Program,
} from '../api';
import type {AnswerProblem} from '../applyQuestions';
import {usePageTitle} from '../catalog';
import {Check, ErrorState, Loading, Notice} from '../components';
import {AnswerField} from '../components/AnswerField';
import {
  BackLink,
  ErrorSummary,
  useScreenHeading,
} from '../components/QuestionParts';
import {
  EMPTY_ANSWERS,
  activityWords,
  needsContact,
  needsStatement,
  reasonWords,
  refusalWords,
  reportProblems,
  reportRecord,
  type ReportAnswers,
} from '../partnerReport';
import {PROGRAM_NAMES, dayInWords} from '../residentWords';
import {responseError, useRemote} from '../useRemote';

const HOME = '/partner';
const PROGRAMS: Program[] = ['snap', 'medicaid'];

type FormProps = {
  /** The name on the account. It goes on every report. */
  person: string;
  /** Set for the made-up organization, where nothing is sent. */
  example: ExamplePartner | null;
  onSent: (report: PartnerReport) => void;
  onSessionEnded: () => void;
};

export function PartnerReportForm(props: FormProps) {
  const {example} = props;
  const remote = useRemote(
    () =>
      example
        ? Promise.resolve({programs: example.programs})
        : api.partnerReportChoices(),
    [Boolean(example)],
  );
  if (!remote.data)
    return (
      <div className="apply">
        <BackLink to={HOME} />
        <h1 data-testid="heading-page">Send a report</h1>
        {remote.error ? (
          <ErrorState message={remote.error} retry={remote.reload} />
        ) : (
          <Loading label="Loading the form" />
        )}
      </div>
    );
  return <ReportSteps {...props} choices={remote.data.programs} />;
}

function ReportSteps({
  person,
  example,
  choices,
  onSent,
  onSessionEnded,
}: FormProps & {choices: PartnerReportChoices}) {
  const activities = PROGRAMS.some(
    program => choices[program].activities.length,
  );
  const [answers, setAnswers] = useState<ReportAnswers>({
    ...EMPTY_ANSWERS,
    kind: activities ? 'activity' : 'exemption',
  });
  const [step, setStep] = useState<'ask' | 'check' | 'sent'>('ask');
  const [receipt, setReceipt] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    setError('');
    try {
      let id = `S-${12 + (example?.reports.length ?? 0)}`;
      if (!example)
        ({id} = await api.sendPartnerReport(
          answers.kind,
          reportRecord(answers),
        ));
      setReceipt(id);
      onSent({
        id,
        kind: answers.kind,
        program: answers.program || 'snap',
        clientCaseId: answers.caseId.trim(),
        hours: answers.kind === 'activity' ? Number(answers.hours) : null,
        from: answers.from,
        status: 'pending',
        typedBy: person,
        receivedAt: example
          ? `${example.today}T16:00:00.000Z`
          : new Date().toISOString(),
        reviewedAt: null,
      });
      setStep('sent');
    } catch (e) {
      const {status, code} = e as ApiError;
      if (status === 401) onSessionEnded();
      else setError(refusalWords(code, responseError(e)));
    } finally {
      setBusy(false);
    }
  }

  if (step === 'sent')
    return (
      <ReportSent
        receipt={receipt}
        answers={answers}
        example={Boolean(example)}
        onAnother={() => {
          // The next person is often at the same place in the same month, so only the case and the hours are cleared.
          setAnswers({...answers, caseId: '', hours: '', proof: ''});
          setStep('ask');
        }}
      />
    );
  if (step === 'check')
    return (
      <CheckReport
        answers={answers}
        choices={choices}
        person={person}
        error={error}
        busy={busy}
        onSend={() => void send()}
        onChange={() => {
          setError('');
          setStep('ask');
        }}
      />
    );
  return (
    <ReportQuestions
      answers={answers}
      choices={choices}
      onDone={done => {
        setAnswers(done);
        setStep('check');
      }}
    />
  );
}

function ReportQuestions({
  answers: saved,
  choices,
  onDone,
}: {
  answers: ReportAnswers;
  choices: PartnerReportChoices;
  onDone: (answers: ReportAnswers) => void;
}) {
  const heading = useScreenHeading();
  usePageTitle('Send a report');
  const [answers, setAnswers] = useState(saved);
  const [problems, setProblems] = useState<AnswerProblem[]>([]);
  const wrong = Object.fromEntries(
    problems.map(({field, message}) => [field, message]),
  );
  const set = (change: Partial<ReportAnswers>) =>
    setAnswers(now => ({...now, ...change}));
  const has = (list: 'activities' | 'reasons') =>
    PROGRAMS.some(program => choices[program][list].length);
  const list = answers.kind === 'activity' ? 'activities' : 'reasons';
  const offered = answers.program ? choices[answers.program] : null;

  return (
    <div className="apply">
      <BackLink to={HOME} />
      <ErrorSummary problems={problems} />
      <h1 ref={heading} tabIndex={-1} data-testid="heading-page">
        Send a report
      </h1>
      <p className="usa-intro">
        One report covers one person and one month. Do not type a Social
        Security number.
      </p>
      <form
        noValidate
        onSubmit={event => {
          event.preventDefault();
          const found = reportProblems(answers, choices);
          setProblems(found);
          if (!found.length) onDone(answers);
        }}
        data-testid="form-partner-report"
      >
        {has('activities') && has('reasons') && (
          <fieldset className="usa-fieldset fact-fields">
            <legend className="usa-legend">
              What do you want to tell the agency?
            </legend>
            <Check
              tile
              type="radio"
              name="report-kind"
              checked={answers.kind === 'activity'}
              onChange={() => set({kind: 'activity', reason: ''})}
              data-testid="radio-partner-hours"
            >
              The hours this person did
            </Check>
            <Check
              tile
              type="radio"
              name="report-kind"
              checked={answers.kind === 'exemption'}
              onChange={() => set({kind: 'exemption', activity: ''})}
              data-testid="radio-partner-reason"
            >
              Why this person may not have to do the hours
            </Check>
          </fieldset>
        )}
        <div className="stack">
          <AnswerField
            id="report-case"
            label="Case number"
            hint="The person can find it on their notice from the agency."
            problem={wrong['report-case']}
          >
            <input
              value={answers.caseId}
              onChange={e => set({caseId: e.target.value})}
              autoComplete="off"
              spellCheck={false}
              maxLength={100}
              data-testid="input-partner-case"
            />
          </AnswerField>
          <ChoiceList
            legend="Which program is it for?"
            hint="Ask the person, or look at their notice. If it is for both, send one report for each."
            problem={wrong['report-program-snap']}
            errorId="report-program-error"
          >
            {PROGRAMS.filter(program => choices[program][list].length).map(
              program => (
                <Check
                  tile
                  type="radio"
                  key={program}
                  id={`report-program-${program}`}
                  name="report-program"
                  checked={answers.program === program}
                  onChange={() => set({program, activity: '', reason: ''})}
                  data-testid={`radio-partner-${program}`}
                >
                  {PROGRAM_NAMES[program]}
                </Check>
              ),
            )}
          </ChoiceList>
          {offered && answers.kind === 'activity' && (
            <ChoiceList
              legend="What did the person do?"
              problem={wrong['report-activity']}
              errorId="report-activity-error"
            >
              {offered.activities.map(({code, label}, index) => (
                <Check
                  tile
                  type="radio"
                  key={code}
                  id={index ? `report-activity-${code}` : 'report-activity'}
                  name="report-activity"
                  checked={answers.activity === code}
                  onChange={() => set({activity: code})}
                  data-testid={`radio-partner-activity-${code}`}
                >
                  {activityWords(answers.program, code, label)}
                </Check>
              ))}
            </ChoiceList>
          )}
          {offered && answers.kind === 'exemption' && (
            <ChoiceList
              legend="What is the reason?"
              problem={wrong['report-reason']}
              errorId="report-reason-error"
            >
              {offered.reasons.map(({id, label}, index) => (
                <Check
                  tile
                  type="radio"
                  key={id}
                  id={index ? `report-reason-${id}` : 'report-reason'}
                  name="report-reason"
                  checked={answers.reason === id}
                  onChange={() => set({reason: id, statement: false})}
                  data-testid={`radio-partner-reason-${id}`}
                >
                  {reasonWords(id, label)}
                </Check>
              ))}
            </ChoiceList>
          )}
          {answers.kind === 'activity' && (
            <AnswerField
              id="report-hours"
              label="How many hours in the month"
              problem={wrong['report-hours']}
            >
              <input
                value={answers.hours}
                onChange={e => set({hours: e.target.value})}
                inputMode="decimal"
                autoComplete="off"
                maxLength={6}
                data-testid="input-partner-hours"
              />
            </AnswerField>
          )}
          <AnswerField
            id="report-from"
            label={
              answers.kind === 'activity' ? 'First day' : 'When did it start?'
            }
            problem={wrong['report-from']}
          >
            <input
              type="date"
              value={answers.from}
              onChange={e => set({from: e.target.value})}
              data-testid="input-partner-from"
            />
          </AnswerField>
          <AnswerField
            id="report-to"
            label={
              answers.kind === 'activity' ? 'Last day' : 'When does it end?'
            }
            hint={
              answers.kind === 'activity'
                ? 'In the same month as the first day.'
                : 'Leave it empty if you do not know.'
            }
            optional={answers.kind === 'exemption'}
            problem={wrong['report-to']}
          >
            <input
              type="date"
              value={answers.to}
              onChange={e => set({to: e.target.value})}
              data-testid="input-partner-to"
            />
          </AnswerField>
          {needsContact(answers) && (
            <AnswerField
              id="report-contact"
              label="Who can confirm the hours"
              hint="A name, and a phone number or email."
              problem={wrong['report-contact']}
            >
              <input
                value={answers.contact}
                onChange={e => set({contact: e.target.value})}
                maxLength={200}
                data-testid="input-partner-contact"
              />
            </AnswerField>
          )}
          {needsStatement(answers, choices) && (
            <ChoiceList
              legend="Statement from a provider"
              problem={wrong['report-statement']}
              errorId="report-statement-error"
            >
              <Check
                tile
                id="report-statement"
                checked={answers.statement}
                onChange={e => set({statement: e.target.checked})}
                data-testid="checkbox-partner-statement"
              >
                We have a statement from a medical or social work provider. We
                will show it if the agency asks.
              </Check>
            </ChoiceList>
          )}
          {answers.kind === 'activity' && (
            <AnswerField
              id="report-proof"
              label="What shows the hours"
              hint="Such as time sheets, a class list or a sign-in sheet. Keep it in case the agency asks."
              optional
              problem={wrong['report-proof']}
            >
              <input
                value={answers.proof}
                onChange={e => set({proof: e.target.value})}
                maxLength={2000}
                data-testid="input-partner-proof"
              />
            </AnswerField>
          )}
          <AnswerField
            id="report-job"
            label="Your job title"
            problem={wrong['report-job']}
          >
            <input
              value={answers.jobTitle}
              onChange={e => set({jobTitle: e.target.value})}
              autoComplete="organization-title"
              maxLength={200}
              data-testid="input-partner-job"
            />
          </AnswerField>
        </div>
        <div className="apply-actions">
          <button
            type="submit"
            className="usa-button"
            data-testid="button-partner-check"
          >
            Check my answers
          </button>
        </div>
      </form>
    </div>
  );
}

function ChoiceList({
  legend,
  hint,
  problem,
  errorId,
  children,
}: {
  legend: string;
  hint?: string;
  problem?: string;
  errorId: string;
  children: ReactNode;
}) {
  return (
    <fieldset
      className={`usa-fieldset usa-form-group app-field${problem ? ' usa-form-group--error' : ''}`}
      aria-describedby={problem ? errorId : undefined}
    >
      <legend className="usa-legend margin-top-0">{legend} (required)</legend>
      {hint && <div className="usa-hint">{hint}</div>}
      {problem && (
        <span className="usa-error-message" id={errorId}>
          {problem}
        </span>
      )}
      {children}
    </fieldset>
  );
}

function CheckReport({
  answers,
  choices,
  person,
  error,
  busy,
  onSend,
  onChange,
}: {
  answers: ReportAnswers;
  choices: PartnerReportChoices;
  person: string;
  error: string;
  busy: boolean;
  onSend: () => void;
  onChange: () => void;
}) {
  const heading = useScreenHeading();
  usePageTitle('Check your report');
  const program = answers.program || 'snap';
  const reason = choices[program].reasons.find(({id}) => id === answers.reason);
  const rows = [
    ['Case number', answers.caseId.trim()],
    ['Program', PROGRAM_NAMES[program]],
    ...(answers.kind === 'activity'
      ? [
          [
            'What the person did',
            activityWords(
              program,
              answers.activity,
              choices[program].activities.find(
                ({code}) => code === answers.activity,
              )?.label,
            ),
          ],
          ['Hours', answers.hours],
          ['Days', `${dayInWords(answers.from)} to ${dayInWords(answers.to)}`],
          ['Who can confirm the hours', answers.contact.trim()],
          ['What shows the hours', answers.proof.trim()],
        ]
      : [
          ['Reason', reasonWords(answers.reason, reason?.label)],
          ['Started', dayInWords(answers.from)],
          ['Ends', answers.to ? dayInWords(answers.to) : 'Not known'],
          [
            'Statement from a provider',
            answers.statement ? 'Yes, we have it' : '',
          ],
        ]),
    ['Your name and job', `${person}, ${answers.jobTitle.trim()}`],
  ].filter(([, value]) => value);
  return (
    <div className="apply">
      <h1 ref={heading} tabIndex={-1} data-testid="heading-page">
        Check your report
      </h1>
      <dl className="facts" data-testid="list-partner-answers">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p>
        Send it only if it is true and matches your records. Your name goes on
        the report.
      </p>
      <div aria-live="assertive">
        {error && (
          <Notice tone="error" silent testId="status-partner-report-error">
            {error}
          </Notice>
        )}
      </div>
      <div className="apply-actions">
        <button
          type="button"
          className="usa-button"
          disabled={busy}
          onClick={onSend}
          data-testid="button-partner-send"
        >
          {busy ? 'Sending…' : 'Send to the agency'}
        </button>
        <button
          type="button"
          className="usa-button usa-button--unstyled"
          onClick={onChange}
          data-testid="button-partner-change"
        >
          Change my answers
        </button>
      </div>
    </div>
  );
}

function ReportSent({
  receipt,
  answers,
  example,
  onAnother,
}: {
  receipt: string;
  answers: ReportAnswers;
  example: boolean;
  onAnother: () => void;
}) {
  const heading = useScreenHeading();
  usePageTitle('Report sent');
  return (
    <div className="apply">
      <h1 ref={heading} tabIndex={-1} data-testid="heading-page">
        {example ? 'This is what you would see' : 'The agency has your report'}
      </h1>
      <p className="answer-by" data-testid="text-partner-receipt">
        <strong>Report {receipt}</strong>
        <span>
          Case {answers.caseId.trim()}
          {answers.kind === 'activity' && `, ${answers.hours} hours`}
        </span>
      </p>
      {example && <p>This is an example, so nothing was sent or saved.</p>}
      <h2>What happens next</h2>
      <ol className="apply-list">
        <li>Agency staff check the report.</li>
        <li>You see their answer under Your reports.</li>
        <li>
          The person sees the hours on their own page when staff approve them.
        </li>
      </ol>
      <div className="apply-actions">
        <button
          type="button"
          className="usa-button"
          onClick={onAnother}
          data-testid="button-partner-another"
        >
          Send another report
        </button>
        <Link href={HOME} data-testid="link-partner-reports">
          See your reports
        </Link>
      </div>
    </div>
  );
}
