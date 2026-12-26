// The resident pages behind a one-time code: what to do and by when, sharing choices, and the right to a hearing. This
// file holds the session and the calls to the API. The screens are in PersonScreens.tsx and SharingChoices.tsx.
import {useCallback, useEffect, useRef, useState, type ReactNode} from 'react';
import {Link, useLocation, useSearch} from 'wouter';
import {
  api,
  type ExampleCase,
  type PersonConsent,
  type PersonConsents,
  type PersonVerificationStatusResponse,
} from '../api';
import type {AnswerProblem} from '../applyQuestions';
import {ConfirmDialog, ErrorState, Loading, Notice} from '../components';
import {HearingRights} from '../components/HearingRights';
import {useCatalog, usePageTitle} from '../components/PublicPage';
import {
  BackLink,
  ErrorSummary,
  TextAnswer,
  useScreenHeading,
} from '../components/QuestionParts';
import {dayInWords, daysBetween, todayHere} from '../residentWords';
import {caseIdValid, formatDate, responseError} from '../useRemote';
import {
  HowToAnswer,
  MonthsScreen,
  PersonHome,
  PersonScreen,
  ReceivedScreen,
  TaxHelpScreen,
  personLink,
} from './PersonScreens';
import {CheckChoice, PickOne, SharingList, isSharing} from './SharingChoices';

const LENGTHS = [
  {value: 3, label: '3 months'},
  {value: 6, label: '6 months'},
  {value: 12, label: '1 year'},
];
function datePlus(months: number) {
  const now = new Date();
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const target = new Date(start);
  const targetDay = target.getUTCDate();
  target.setUTCDate(1);
  target.setUTCMonth(target.getUTCMonth() + months);
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(targetDay, last));
  const latest = new Date(start);
  latest.setUTCDate(latest.getUTCDate() + 365);
  if (target > latest) target.setTime(latest.getTime());
  return target.toISOString().slice(0, 10);
}

// The server ends a session 15 minutes after the last request and 60 minutes after sign-in.
const MINUTE = 60_000;
const IDLE_LIMIT = 15 * MINUTE;
const TOTAL_LIMIT = 60 * MINUTE;
const WARN_BEFORE = 2 * MINUTE;
const KEEP_ALIVE_AFTER = 4 * MINUTE;

/** The same count of months from the day the example case is set on. */
function datePlusInExample(today: string, months: number) {
  const day = new Date(`${today}T00:00:00Z`);
  day.setUTCMonth(day.getUTCMonth() + months);
  return day.toISOString().slice(0, 10);
}

const SESSION_ENDED =
  'You were signed out to keep your case private. To sign in again, ask the agency for a new code.';
const signedOut = (error: unknown) =>
  (error as {status?: number}).status === 401;

export function PersonPage() {
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(useSearch());
  const view = params.get('view') ?? '';
  const catalog = useCatalog();
  const demonstration = Boolean(catalog.data?.instanceScope?.demonstration);

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PersonConsents | null>(null);
  const [status, setStatus] = useState<PersonVerificationStatusResponse | null>(
    null,
  );
  const [statusError, setStatusError] = useState('');
  // Set while a visitor looks at the demonstration agency's made-up case. Nothing is sent or saved.
  const [example, setExample] = useState<ExampleCase | null>(null);
  const [partnerId, setPartnerId] = useState<number | null>(null);
  const [length, setLength] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [stopping, setStopping] = useState<PersonConsent | null>(null);
  const [busy, setBusy] = useState(false);
  const [ending, setEnding] = useState<'idle' | 'hour' | null>(null);
  const lastRequest = useRef(Date.now());
  const signedInAt = useRef(Date.now());
  const toldHourIsUp = useRef(false);
  const today = example?.today ?? new Date().toISOString().slice(0, 10);
  const signedIn = data !== null;

  // Goes up at each sign-out, so an answer that comes late cannot put a case back on the screen.
  const visit = useRef(0);
  const [loadError, setLoadError] = useState('');

  const loadCase = useCallback(async () => {
    const started = visit.current;
    const [consents, results] = await Promise.allSettled([
      api.personConsents(),
      api.personVerificationStatus(),
    ]);
    if (started !== visit.current) return;
    if (consents.status === 'rejected') throw consents.reason;
    lastRequest.current = Date.now();
    setData(consents.value);
    setStatus(results.status === 'fulfilled' ? results.value : null);
    setStatusError(
      results.status === 'fulfilled' ? '' : responseError(results.reason),
    );
  }, []);
  // A message belongs to the screen it was written for.
  const shown = useRef(view);
  useEffect(() => {
    if (shown.current === view) return;
    shown.current = view;
    setMessage('');
    setError('');
  }, [view]);
  const leave = useCallback(
    (note = '') => {
      visit.current += 1;
      shown.current = '';
      setLoadError('');
      setData(null);
      setStatus(null);
      setStatusError('');
      setExample(null);
      setPartnerId(null);
      setLength(null);
      setStopping(null);
      setEnding(null);
      setError('');
      setMessage(note);
      setLocation(personLink(), {replace: true});
    },
    [setLocation],
  );

  /** Loads the case of a person who is signed in. Their code is used up, so a failure offers to try this part again. */
  const openCase = useCallback(async () => {
    setLoadError('');
    try {
      await loadCase();
    } catch (e) {
      if (signedOut(e)) leave(SESSION_ENDED);
      else setLoadError(responseError(e));
    }
  }, [leave, loadCase]);

  // The demonstration agency has no cases, so there is no session to look for.
  const mayHaveSession = !catalog.loading && !demonstration;
  useEffect(() => {
    if (!mayHaveSession) return;
    let open = true;
    api
      .personSession()
      .then(({secondsLeft}) => {
        if (!open) return;
        signedInAt.current = Date.now() + secondsLeft * 1000 - TOTAL_LIMIT;
        return openCase();
      })
      .catch(() => undefined)
      .finally(() => {
        if (open) setLoading(false);
      });
    return () => {
      open = false;
    };
  }, [mayHaveSession, openCase]);

  useEffect(() => {
    if (!signedIn || example) return;
    const keepAlive = () => {
      if (ending || Date.now() - lastRequest.current < KEEP_ALIVE_AFTER) return;
      lastRequest.current = Date.now();
      void api.personSession().catch(e => {
        if (signedOut(e)) leave(SESSION_ENDED);
      });
    };
    const events = ['pointerdown', 'keydown'] as const;
    for (const name of events) window.addEventListener(name, keepAlive);
    const timer = window.setInterval(() => {
      const now = Date.now();
      const idle = now - lastRequest.current;
      const total = now - signedInAt.current;
      if (idle >= IDLE_LIMIT || total >= TOTAL_LIMIT) {
        void api.personSignOut().catch(() => undefined);
        leave(SESSION_ENDED);
      } else if (total >= TOTAL_LIMIT - WARN_BEFORE) {
        if (!toldHourIsUp.current) setEnding('hour');
        toldHourIsUp.current = true;
      } else if (idle >= IDLE_LIMIT - WARN_BEFORE) setEnding('idle');
    }, 5_000);
    return () => {
      for (const name of events) window.removeEventListener(name, keepAlive);
      window.clearInterval(timer);
    };
  }, [signedIn, example, ending, leave]);

  /** Runs one change, then shows its result on the given screen. */
  async function change(
    run: () => Promise<string>,
    showOn: string,
    inExample: () => string,
  ): Promise<boolean> {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      let done: string;
      if (example) done = inExample();
      else {
        done = await run();
        await loadCase();
      }
      shown.current = showOn;
      setLocation(personLink(showOn), {replace: true});
      setMessage(done);
      return true;
    } catch (e) {
      if (signedOut(e)) leave(SESSION_ENDED);
      else setError(responseError(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const partner = data?.partners.find(({id}) => id === partnerId);
  const endsOn =
    length === null
      ? null
      : example
        ? datePlusInExample(example.today, length)
        : datePlus(length);
  const giveConsent = () => {
    if (!partner || !endsOn) return;
    const done = `${partner.name} can share about you until ${formatDate(endsOn)}.`;
    void change(
      async () => {
        await api.giveConsent(partner.id, endsOn);
        return done;
      },
      'share',
      () => {
        setData(
          data && {
            ...data,
            consents: [
              {
                id: Date.now(),
                partnerId: partner.id,
                partner: partner.name,
                status: 'active',
                startsOn: today,
                endsOn,
              },
              ...data.consents,
            ],
          },
        );
        return done;
      },
    ).then(saved => {
      if (!saved) return;
      setPartnerId(null);
      setLength(null);
    });
  };
  const stopSharing = (choice: PersonConsent) => {
    setStopping(null);
    const done = `You stopped sharing with ${choice.partner}.`;
    void change(
      async () => {
        await api.personRevoke(choice.partnerId);
        return done;
      },
      'share',
      () => {
        setData(
          data && {
            ...data,
            consents: data.consents.map(item =>
              item.id === choice.id
                ? {...item, status: 'inactive', stoppedAt: today}
                : item,
            ),
          },
        );
        return done;
      },
    );
  };
  async function signOut() {
    if (example) {
      leave();
      return;
    }
    setBusy(true);
    try {
      await api.personSignOut();
      leave('You are signed out.');
    } catch (e) {
      leave(
        signedOut(e)
          ? 'You are signed out.'
          : 'We could not reach the agency to sign you out. Close this browser window before you leave this device.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (catalog.loading || (loading && !demonstration))
    return (
      <div className="apply">
        <h1 data-testid="heading-page">Your case</h1>
        <Loading label="Checking if you are signed in" />
      </div>
    );
  const dayHere = example?.today ?? todayHere();
  const answers = (status?.overview?.answerDeadlines ?? []).map(item => ({
    ...item,
    daysLeft: item.lastDay ? daysBetween(dayHere, item.lastDay) : null,
  }));
  const rights =
    status?.overview?.rules.hearingRights ?? catalog.data?.hearingRights;
  // Anyone can read this, with or without a code.
  const hearing = (
    <PersonScreen title="Your right to a hearing">
      {rights ? (
        <HearingRights rights={rights} notices={answers} />
      ) : (
        <ErrorState
          message="We could not load this page."
          retry={catalog.reload}
        />
      )}
    </PersonScreen>
  );
  if (!data && view === 'hearing') return hearing;
  if (!data && loadError)
    return (
      <PersonScreen title="We could not load your case" backTo={null}>
        <p>You are signed in. You do not need a new code.</p>
        <ErrorState message={loadError} retry={() => void openCase()} />
        <div className="apply-actions">
          <button
            type="button"
            className="usa-button usa-button--outline"
            onClick={() => void signOut()}
          >
            Sign out
          </button>
        </div>
      </PersonScreen>
    );
  if (!data)
    return (
      <SignIn
        demonstration={demonstration}
        note={message}
        onSignedIn={async () => {
          signedInAt.current = Date.now();
          toldHourIsUp.current = false;
          setMessage('');
          await openCase();
        }}
        onExample={found => {
          setExample(found);
          setData(found.consents);
          setStatus(found.status);
          setMessage('');
        }}
      />
    );

  const stay = () => {
    const before = lastRequest.current;
    setEnding(null);
    lastRequest.current = Date.now();
    void api.personSession().catch(e => {
      if (signedOut(e)) leave(SESSION_ENDED);
      // The agency did not hear this, so the time is still running out and the question comes back.
      else lastRequest.current = before;
    });
  };
  const overview = status?.overview ?? null;
  const months = status?.months ?? [];
  const answering = answers[Number(params.get('item')) - 1];
  const sharingNow = data.consents.filter(choice => isSharing(choice, today));
  const choices = data.partners.filter(
    ({id}) => !sharingNow.some(choice => choice.partnerId === id),
  );

  let screen: ReactNode = null;
  if (view === 'answer' && answering && overview)
    screen = (
      <HowToAnswer item={answering} months={months} rules={overview.rules} />
    );
  else if (view === 'months' && status)
    screen = (
      <MonthsScreen
        months={months}
        today={today}
        testId="panel-person-verification-status"
      />
    );
  else if (view === 'received' && overview)
    screen = <ReceivedScreen overview={overview} />;
  else if (view === 'hearing') screen = hearing;
  else if (view === 'taxes' && overview)
    screen = (
      <TaxHelpScreen
        referrals={overview.referrals}
        busy={busy}
        error={error}
        message={message}
        onAsk={note =>
          change(
            async () => {
              await api.personCreateVitaReferral(note || undefined);
              return 'Your request was sent. No tax details were shared.';
            },
            'taxes',
            () => 'At a real agency, your request would now be sent.',
          )
        }
        onCancel={id =>
          void change(
            async () => {
              await api.personCancelReferral(id);
              return 'You cancelled your request.';
            },
            'taxes',
            () => 'You cancelled your request.',
          )
        }
      />
    );
  else if (view === 'share')
    screen = (
      <SharingList
        data={data}
        today={today}
        busy={busy}
        error={error}
        message={message}
        onStop={setStopping}
      />
    );
  else if (view === 'share-who')
    screen = (
      <ShareStep key={view} title="Which organization?" backTo="share">
        <PickOne
          title="Which organization can share about you?"
          choices={choices.map(({id, name}) => ({value: id, label: name}))}
          value={partnerId}
          missing="Choose an organization."
          testId="person-partner"
          onPick={setPartnerId}
          onContinue={() => setLocation(personLink('share-length'))}
        />
      </ShareStep>
    );
  else if (view === 'share-length' && partner)
    screen = (
      <ShareStep key={view} title="For how long?" backTo="share-who">
        <PickOne
          title={`For how long can ${partner.name} share about you?`}
          hint="You can stop it sooner at any time."
          choices={LENGTHS}
          value={length}
          missing="Choose how long."
          testId="person-length"
          onPick={setLength}
          onContinue={() => setLocation(personLink('share-check'))}
        />
      </ShareStep>
    );
  else if (view === 'share-check' && partner && endsOn)
    screen = (
      <CheckChoice
        partner={partner.name}
        endsOn={endsOn}
        notice={data.notice}
        busy={busy}
        error={error}
        onYes={giveConsent}
      />
    );
  else
    screen = (
      <PersonHome
        overview={overview && {...overview, answerDeadlines: answers}}
        months={months}
        problem={overview ? '' : statusError || 'Try again in a moment.'}
        onRetry={() =>
          void loadCase().catch(e =>
            signedOut(e) ? leave(SESSION_ENDED) : setError(responseError(e)),
          )
        }
        sharingWith={sharingNow.length}
        message={message}
        error={error}
      />
    );

  return (
    <>
      <div className="case-bar">
        <div className="public-width">
          <span>
            {example ? (
              <>
                <strong>Example case.</strong> It is set on{' '}
                {dayInWords(example.today)}.
              </>
            ) : (
              <>
                Your case: <strong>{data.caseId}</strong>
              </>
            )}
          </span>
          <button
            type="button"
            className="usa-button usa-button--unstyled"
            disabled={busy}
            onClick={() => void signOut()}
            data-testid="button-person-sign-out"
          >
            {example ? 'Leave the example' : 'Sign out'}
          </button>
        </div>
      </div>
      {screen}
      {stopping && (
        <ConfirmDialog
          title={`Stop sharing with ${stopping.partner}?`}
          description="It will not be able to send the agency anything new about you. What it already sent stays on your case. You can say yes again later."
          confirmLabel="Stop sharing"
          cancelLabel="Keep sharing"
          onCancel={() => setStopping(null)}
          onConfirm={() => stopSharing(stopping)}
        />
      )}
      {ending && (
        <ConfirmDialog
          title={
            ending === 'idle' ? 'Do you need more time?' : 'Time is almost up'
          }
          description={
            ending === 'idle'
              ? 'We will sign you out in about 2 minutes to keep your case private.'
              : 'You have been signed in for almost an hour. We will sign you out in about 2 minutes. To sign in again, ask the agency for a new code.'
          }
          confirmLabel={ending === 'idle' ? 'Stay signed in' : 'Keep reading'}
          cancelLabel="Sign out now"
          danger={false}
          onCancel={() => void signOut()}
          onDismiss={stay}
          onConfirm={stay}
        />
      )}
    </>
  );
}

function ShareStep({
  title,
  backTo,
  children,
}: {
  title: string;
  backTo: string;
  children: ReactNode;
}) {
  usePageTitle(title);
  return (
    <div className="apply">
      <BackLink to={personLink(backTo)} />
      {children}
    </div>
  );
}

function SignIn({
  demonstration,
  note,
  onSignedIn,
  onExample,
}: {
  demonstration: boolean;
  /** Why the person is back here, such as after the time ran out. */
  note: string;
  onSignedIn: () => Promise<void>;
  onExample: (found: ExampleCase) => void;
}) {
  const heading = useScreenHeading();
  const [caseId, setCaseId] = useState('');
  const [code, setCode] = useState('');
  const [problems, setProblems] = useState<AnswerProblem[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  usePageTitle('See your case');
  const problem = Object.fromEntries(
    problems.map(({field, message}) => [field, message]),
  );
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(responseError(e));
      setBusy(false);
    }
  }
  function submit(event: React.FormEvent) {
    event.preventDefault();
    const found: AnswerProblem[] = [];
    if (!caseIdValid(caseId))
      found.push({
        field: 'case-number',
        message: 'Enter the case number from your notice.',
      });
    if (!code.trim())
      found.push({
        field: 'one-time-code',
        message: 'Enter the code the agency gave you.',
      });
    setProblems(found);
    if (found.length || busy) return;
    void run(async () => {
      try {
        await api.personSignIn(caseId.trim(), code);
      } catch (e) {
        setCode('');
        throw e;
      }
      await onSignedIn();
    });
  }
  return (
    <div className="apply">
      <ErrorSummary problems={problems} />
      <h1 ref={heading} tabIndex={-1} data-testid="heading-page">
        See your case
      </h1>
      {note && (
        <Notice tone="info" testId="status-person-message">
          {note}
        </Notice>
      )}
      <p className="usa-intro">
        If you already get SNAP or Medicaid, you can see here:
      </p>
      <ul className="apply-list">
        <li>what the agency needs from you, and the last day to answer</li>
        <li>the hours it counted for you each month</li>
        <li>who can share about you, and how to stop it</li>
      </ul>
      {demonstration ? (
        <>
          <p>
            This agency is made up, so no one can sign in here. You can look at
            an example case. Nothing you press is saved.
          </p>
          <div className="apply-actions">
            <button
              type="button"
              className="usa-button"
              disabled={busy}
              onClick={() =>
                void run(async () => onExample(await api.exampleCase()))
              }
              data-testid="button-person-example"
            >
              {busy ? 'Opening…' : 'Look at an example case'}
            </button>
          </div>
          {error && <ErrorState message={error} retry={() => setError('')} />}
        </>
      ) : (
        <form noValidate onSubmit={submit} data-testid="form-person-sign-in">
          <TextAnswer
            id="case-number"
            label="Your case number"
            hint="It is on your notice from the agency."
            value={caseId}
            onChange={setCaseId}
            problem={problem['case-number']}
            autoComplete="off"
            spellCheck={false}
            maxLength={64}
            testId="input-person-case"
          />
          <TextAnswer
            id="one-time-code"
            label="Your one-time code"
            hint="It has 12 letters and numbers, such as ABCD-EFGH-JKMN. It works once, for 24 hours."
            value={code}
            onChange={setCode}
            problem={problem['one-time-code']}
            autoComplete="one-time-code"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={32}
            testId="input-person-code"
          />
          <div aria-live="assertive">
            {error && (
              <div className="margin-top-3">
                <Notice tone="error" silent testId="status-person-error">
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
              data-testid="button-person-sign-in"
            >
              {busy ? 'Checking…' : 'Sign in'}
            </button>
          </div>
          <h2>If you do not have a code</h2>
          <p>
            Call or visit the agency. A staff member checks who you are and
            gives you one.
          </p>
          <h2>If you want to apply</h2>
          <p>
            You do not need a code. <Link href="/apply">Start here</Link>.
          </p>
          <p className="usa-hint">
            To keep your case private, this page signs you out after 15 minutes
            with nothing pressed, or after 1 hour. If you share this device,
            sign out when you finish.
          </p>
        </form>
      )}
      <h2>If you do not agree with the agency</h2>
      <p>
        You have a right to a hearing.{' '}
        <Link href={personLink('hearing')} data-testid="link-person-hearing">
          See how to ask for one
        </Link>
        .
      </p>
    </div>
  );
}
