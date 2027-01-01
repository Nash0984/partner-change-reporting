// What a signed-in resident sees: what to do and by when, how to answer, what the agency counted, and free tax help.
import {useEffect, useState, type ReactNode} from 'react';
import {Link} from 'wouter';
import type {
  AnswerDeadline,
  CaseReferral,
  PersonRules,
  PersonVerificationMonth,
  PersonVerificationOverview,
  Program,
} from '../api';
import {ConfirmDialog, Notice, tagClass} from '../components';
import {usePageTitle} from '../catalog';
import {
  BackLink,
  TextAnswer,
  useScreenHeading,
} from '../components/QuestionParts';
import {
  HOURS_THAT_COUNT,
  PROGRAM_NAMES,
  REASONS_HOURS_MAY_NOT_APPLY,
  dayInWords,
  daysLeftInWords,
  monthInWords,
  monthsInWords,
} from '../residentWords';
import {formatDate} from '../useRemote';

export const personLink = (view?: string) =>
  view ? `/consent?view=${view}` : '/consent';

export function PersonScreen({
  title,
  backTo = personLink(),
  message,
  children,
  testId,
}: {
  title: string;
  /** Null on the first screen, which has nothing to go back to. */
  backTo?: string | null;
  /** What just happened, such as a choice that was saved. */
  message?: string;
  children: ReactNode;
  testId?: string;
}) {
  const heading = useScreenHeading();
  usePageTitle(title);
  // The control that was pressed may be gone now, so focus goes back to the top of the screen.
  useEffect(() => {
    if (message) heading.current?.focus();
  }, [message, heading]);
  return (
    <div className="apply" data-testid={testId}>
      {backTo && <BackLink to={backTo} />}
      <h1 ref={heading} tabIndex={-1} data-testid="heading-page">
        {title}
      </h1>
      {message && (
        <Notice tone="success" testId="status-person-message">
          {message}
        </Notice>
      )}
      {children}
    </div>
  );
}

const showHoursFor = (program: Program) =>
  `Show your hours for ${PROGRAM_NAMES[program]}`;

function AnswerBy({item}: {item: AnswerDeadline}) {
  if (!item.lastDay || item.daysLeft === null)
    return (
      <p className="answer-by" data-testid={`answer-by-${item.program}`}>
        <strong>Look for the last day on your notice</strong>
        <span>
          We do not have a date here. If you got a notice about this, answer it
          by the day it gives.
        </span>
      </p>
    );
  return (
    <p
      className={`answer-by${item.daysLeft <= 7 ? ' answer-by--soon' : ''}`}
      data-testid={`answer-by-${item.program}`}
    >
      <strong>
        Answer by{' '}
        <time dateTime={item.lastDay}>{dayInWords(item.lastDay)}</time>
      </strong>
      <span>{daysLeftInWords(item.daysLeft)}</span>
    </p>
  );
}

function HoursFound({
  item,
  months,
}: {
  item: AnswerDeadline;
  months: PersonVerificationMonth[];
}) {
  return item.months.map(month => {
    const result = months
      .find(entry => entry.month === month)
      ?.results.find(({program}) => program === item.program);
    return result && result.hoursCounted !== null ? (
      <p key={month}>
        For {monthInWords(month)}, the agency has {result.hoursCounted} of the{' '}
        {result.hoursNeeded} hours you need. {result.note}
      </p>
    ) : (
      <p key={month}>The agency is asking about {monthInWords(month)}.</p>
    );
  });
}

export function PersonHome({
  overview,
  months,
  problem,
  onRetry,
  sharingWith,
  message,
  error,
}: {
  overview: PersonVerificationOverview | null;
  months: PersonVerificationMonth[];
  /** Set when the case could not be loaded, so the page never says there is nothing to do by mistake. */
  problem: string;
  onRetry: () => void;
  sharingWith: number;
  message?: string;
  error?: string;
}) {
  const answers = overview?.answerDeadlines ?? [];
  const items = overview?.missingItems ?? [];
  const returned = items.filter(({id}) => id.startsWith('returned-app-'));
  const waiting = items.filter(
    ({id}) => !id.startsWith('returned-app-') && !id.startsWith('month-'),
  );
  const count = answers.length + returned.length;
  return (
    <PersonScreen title="What you need to do" backTo={null} message={message}>
      {error && (
        <Notice tone="error" testId="status-person-error">
          {error}
        </Notice>
      )}
      {problem ? (
        <Notice tone="error" testId="status-person-verification-error">
          We could not load your case, so something may be missing here.{' '}
          {problem}{' '}
          <button
            type="button"
            className="usa-button usa-button--unstyled"
            onClick={onRetry}
            data-testid="button-retry"
          >
            Try again
          </button>
        </Notice>
      ) : count === 0 ? (
        <p className="usa-intro" data-testid="text-person-nothing-to-do">
          We do not see anything you need to do. If you got a notice from the
          agency, answer it by the day it gives.
        </p>
      ) : (
        <ul className="to-do" data-testid="list-person-to-do">
          {answers.map((item, index) => (
            <li key={`${item.program}-${item.lastDay}-${item.months[0]}`}>
              <h2>{showHoursFor(item.program)}</h2>
              <AnswerBy item={item} />
              <HoursFound item={item} months={months} />
              <Link
                className="usa-button"
                href={personLink(`answer&item=${index + 1}`)}
                data-testid={`link-person-answer-${item.program}`}
              >
                See how to answer
                <span className="usa-sr-only">
                  {' '}
                  for {PROGRAM_NAMES[item.program]}
                </span>
              </Link>
            </li>
          ))}
          {returned.map(item => (
            <li key={item.id} data-testid={`row-person-missing-${item.id}`}>
              <h2>{item.title}</h2>
              <p>{item.detail}</p>
              <p>{item.nextStep}</p>
            </li>
          ))}
        </ul>
      )}
      {waiting.length > 0 && (
        <section>
          <h2>What the agency is working on</h2>
          <ul className="apply-list">
            {waiting.map(item => (
              <li key={item.id} data-testid={`row-person-missing-${item.id}`}>
                {item.title}. {item.nextStep}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>More about your case</h2>
        <ul className="case-links">
          <li>
            <Link href={personLink('share')} data-testid="link-person-sharing">
              Who can share about you
            </Link>
            <span>
              {sharingWith === 0
                ? 'No organization can share about you now.'
                : sharingWith === 1
                  ? '1 organization can share about you now.'
                  : `${sharingWith} organizations can share about you now.`}
            </span>
          </li>
          <li>
            <Link href={personLink('months')} data-testid="link-person-months">
              Your hours, month by month
            </Link>
            <span>What the agency counted, and where it looked.</span>
          </li>
          <li>
            <Link
              href={personLink('received')}
              data-testid="link-person-received"
            >
              What the agency has from you
            </Link>
            <span>Reports, records and applications on your case.</span>
          </li>
          <li>
            <Link
              href={personLink('hearing')}
              data-testid="link-person-hearing"
            >
              Your right to a hearing
            </Link>
            <span>What to do if you do not agree with the agency.</span>
          </li>
          <li>
            <Link href={personLink('taxes')} data-testid="link-person-taxes">
              Free help with your taxes
            </Link>
            <span>Ask a volunteer tax site to contact you.</span>
          </li>
        </ul>
      </section>
    </PersonScreen>
  );
}

/** How to answer one notice: what happened, what to do, and who acts next. */
export function HowToAnswer({
  item,
  months,
  rules,
}: {
  item: AnswerDeadline;
  months: PersonVerificationMonth[];
  rules: PersonRules;
}) {
  const {program} = item;
  const name = PROGRAM_NAMES[program];
  const asked = monthsInWords(item.months);
  const passed = item.daysLeft !== null && item.daysLeft < 0;
  return (
    <PersonScreen title={showHoursFor(program)} testId="panel-person-answer">
      <AnswerBy item={item} />
      {passed && (
        <p>
          Send your proof anyway, and ask the agency what happens now. You can
          apply again at any time.
        </p>
      )}
      <h2>What happened</h2>
      {item.noticeDate && (
        <p>
          The agency sent you a notice dated {dayInWords(item.noticeDate)}. It
          asks about {asked}.
        </p>
      )}
      <HoursFound item={item} months={months} />
      {item.countedAsReceivedOn && (
        <p>
          Your time to answer starts on the day you got the notice. The agency
          counts that day as {dayInWords(item.countedAsReceivedOn)}. If it came
          later, tell the agency. You may get more time.
        </p>
      )}
      {!item.lastDay && (
        <p>
          The last day to answer is on the notice the agency sent you. If you do
          not have a notice, call the agency and ask.
        </p>
      )}

      <h2>What to do</h2>
      <p>Do one of these.</p>
      <h3>Show more hours</h3>
      <p>
        Your hours for the month must add up to {rules.hoursNeeded[program]}.
        You can add these together:
      </p>
      <ul className="apply-list">
        {Object.values(HOURS_THAT_COUNT[program]).map(words => (
          <li key={words}>{words}</li>
        ))}
      </ul>
      {program === 'medicaid' && (
        <p>
          Or show that you were paid at least $
          {rules.medicaidMonthlyPay.toLocaleString('en-US')} that month before
          taxes. Then you do not need to count hours.
        </p>
      )}
      <h3>Or say why the hours should not apply to you</h3>
      <p>Tell the agency if any of these is true:</p>
      <ul className="apply-list">
        {Object.values(REASONS_HOURS_MAY_NOT_APPLY[program]).map(words => (
          <li key={words}>{words}</li>
        ))}
      </ul>
      <p>
        There may be other reasons, such as your age. If you are not sure, ask
        the agency.
      </p>

      <h2>How to send proof</h2>
      <p>
        You cannot send papers from this page. Your notice says where they go.
      </p>
      <ul className="apply-list">
        <li>
          {program === 'snap'
            ? 'You can send proof by mail, by fax, or on the website your notice names, or bring it in. You do not have to go in person.'
            : 'You can answer by phone, by mail, in person, or on the website your notice names.'}
        </li>
        <li>
          Use proof that covers {asked}, such as pay stubs, a time sheet, or a
          letter from your job, school or volunteer site.
        </li>
        <li>Send copies or photos, and keep the papers you have.</li>
        <li>
          {program === 'snap'
            ? 'If you cannot get a paper, tell the agency. It must help you get proof.'
            : 'If you cannot get a paper, tell the agency what you know. It can use other information.'}
        </li>
      </ul>
      <p>
        An employer, school or community group can also send your hours for you.{' '}
        <Link href={personLink('share')}>Choose who can share about you</Link>
      </p>

      <h2>What happens next</h2>
      <ol className="apply-list">
        <li>The agency checks what you sent.</li>
        <li>It tells you its decision in writing.</li>
        {program === 'medicaid' && (
          <li>
            <strong>
              If you have Medicaid now, you keep it until the agency makes that
              decision.
            </strong>
          </li>
        )}
        <li>
          If you do not agree,{' '}
          <Link href={personLink('hearing')}>you can ask for a hearing</Link>.
        </li>
        <li>If your {name} ends, you can apply again at any time.</li>
      </ol>
    </PersonScreen>
  );
}

const MONTH_WORDS: Record<string, {tag: string; tone: string; words: string}> =
  {
    met: {
      tag: 'Done',
      tone: 'active',
      words: 'You had enough hours or pay.',
    },
    exempt: {
      tag: 'Done',
      tone: 'active',
      words: 'The hours did not apply to you.',
    },
    excluded: {
      tag: 'Done',
      tone: 'active',
      words: 'The hours did not apply to you.',
    },
    short: {
      tag: 'More proof needed',
      tone: 'warning',
      words: 'The agency does not have enough hours yet.',
    },
    unknown: {
      tag: 'Nothing to do',
      tone: 'inactive',
      words: 'You did not have to show hours for this month.',
    },
  };

const MONTH_NOT_OVER = {
  tag: 'So far',
  tone: 'inactive',
  words: 'This month is not over.',
};

export function MonthsScreen({
  months,
  today,
  testId,
}: {
  months: PersonVerificationMonth[];
  today: string;
  testId: string;
}) {
  return (
    <PersonScreen title="Your hours, month by month" testId={testId}>
      <p>
        The agency looks in its own records first. Then it adds reports from
        organizations you said yes to. An eligibility worker decides about your
        benefits.
      </p>
      {months.length === 0 && (
        <p>There are no months to show yet. They appear here once checked.</p>
      )}
      {months.map(({month, results}) => (
        <section key={month} data-testid={`row-person-month-${month}`}>
          <h2>{monthInWords(month)}</h2>
          <dl className="answer-list">
            {results.map(result => {
              const words =
                result.status === 'short' && month >= today.slice(0, 7)
                  ? MONTH_NOT_OVER
                  : (MONTH_WORDS[result.status] ?? MONTH_WORDS.unknown);
              return (
                <div
                  key={result.program}
                  data-testid={`row-person-verification-${month}-${result.program}`}
                >
                  <dt>
                    {PROGRAM_NAMES[result.program]}{' '}
                    <span className={tagClass(words.tone)}>{words.tag}</span>
                  </dt>
                  <dd className="answer-list__wide">
                    {result.status === 'unknown' && result.note
                      ? result.note
                      : words.words}
                    {result.hoursCounted !== null &&
                      ` Counted: ${result.hoursCounted} hours. Needed: ${result.hoursNeeded}.`}
                    {result.status !== 'unknown' && result.note && (
                      <> {result.note}</>
                    )}
                    {result.sourcesChecked.length > 0 && (
                      <details>
                        <summary>
                          Where the agency looked
                          <span className="usa-sr-only">
                            {' '}
                            for {PROGRAM_NAMES[result.program]},{' '}
                            {monthInWords(month)}
                          </span>
                        </summary>
                        <ul className="apply-list">
                          {result.sourcesChecked.map(source => (
                            <li key={source.order}>
                              {source.source}:{' '}
                              {source.found === 0
                                ? 'nothing found'
                                : `${source.found} found`}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      ))}
    </PersonScreen>
  );
}

export function ReceivedScreen({
  overview,
}: {
  overview: PersonVerificationOverview;
}) {
  const {receivedItems} = overview;
  return (
    <PersonScreen title="What the agency has from you">
      {receivedItems.length === 0 ? (
        <p>There is nothing on your case yet.</p>
      ) : (
        <dl className="answer-list">
          {receivedItems.map(item => (
            <div key={item.id} data-testid={`row-person-received-${item.id}`}>
              <dt>{item.title}</dt>
              <dd className="answer-list__wide">
                {item.status}. For {item.programs.join(' and ')}. From{' '}
                {item.source}, {formatDate(item.receivedAt)}.
              </dd>
            </div>
          ))}
        </dl>
      )}
      <p className="margin-top-3">
        If something is missing or wrong, tell the agency.
      </p>
    </PersonScreen>
  );
}

const REFERRAL_WORDS: Record<CaseReferral['status'], string> = {
  requested: 'Sent. The tax site has not contacted you yet.',
  contacted: 'The tax site has contacted you.',
  completed: 'Done.',
  declined: 'The tax site could not help this time.',
  cancelled: 'You cancelled this.',
};

export function TaxHelpScreen({
  referrals,
  busy,
  error,
  message,
  onAsk,
  onCancel,
}: {
  referrals: CaseReferral[];
  busy: boolean;
  error: string;
  message?: string;
  /** False when the request could not be sent, so what the person wrote stays. */
  onAsk: (note: string) => Promise<boolean>;
  onCancel: (id: number) => void;
}) {
  const [note, setNote] = useState('');
  const [cancelling, setCancelling] = useState<number | null>(null);
  return (
    <PersonScreen
      title="Free help with your taxes"
      message={message}
      testId="panel-person-referrals"
    >
      <p>
        Trained volunteers do taxes for free through a program called VITA. We
        can ask a VITA site to contact you. No tax details are shared with your
        benefits agency unless you agree in writing.
      </p>
      {error && (
        <Notice tone="error" testId="status-person-error">
          {error}
        </Notice>
      )}
      {referrals.length > 0 && (
        <section>
          <h2>Your requests</h2>
          <dl className="answer-list">
            {referrals.map(ref => (
              <div key={ref.id} data-testid={`row-person-referral-${ref.id}`}>
                <dt>
                  {ref.direction === 'benefits_to_vita'
                    ? 'Free tax help'
                    : `Help to apply for ${ref.targetPrograms.join(', ')}`}
                </dt>
                <dd>
                  {REFERRAL_WORDS[ref.status]} Asked on{' '}
                  {formatDate(ref.createdAt)}.
                  {ref.contactNote && <> You wrote: {ref.contactNote}</>}
                </dd>
                {(ref.status === 'requested' || ref.status === 'contacted') && (
                  <dd className="answer-list__change">
                    <button
                      type="button"
                      className="usa-button usa-button--unstyled"
                      disabled={busy}
                      onClick={() => setCancelling(ref.id)}
                      data-testid={`button-person-cancel-referral-${ref.id}`}
                    >
                      Cancel request
                    </button>
                  </dd>
                )}
              </div>
            ))}
          </dl>
        </section>
      )}
      <form
        onSubmit={event => {
          event.preventDefault();
          void onAsk(note.trim()).then(sent => sent && setNote(''));
        }}
        data-testid="form-person-vita-referral"
      >
        <TextAnswer
          id="vita-note"
          label="How and when should they contact you? (optional)"
          hint="For example, a phone number and a good time to call."
          value={note}
          onChange={setNote}
          maxLength={300}
          testId="input-person-vita-note"
        />
        <div className="apply-actions">
          <button
            type="submit"
            className="usa-button"
            disabled={busy}
            data-testid="button-person-request-vita"
          >
            {busy ? 'Sending…' : 'Ask for free tax help'}
          </button>
        </div>
      </form>
      {cancelling !== null && (
        <ConfirmDialog
          title="Cancel this request?"
          description="The request will be marked as cancelled. You can ask again later."
          confirmLabel="Cancel request"
          cancelLabel="Keep request"
          onCancel={() => setCancelling(null)}
          onConfirm={() => {
            setCancelling(null);
            onCancel(cancelling);
          }}
        />
      )}
    </PersonScreen>
  );
}
