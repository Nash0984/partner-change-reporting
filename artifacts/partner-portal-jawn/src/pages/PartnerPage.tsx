// For community groups that help people who get benefits: how reporting works, sign-in, a form to send hours or a reason
// the hours do not apply, and what happened to each report. The form does what a signed report from a computer system does.
import {useEffect, useState, type ReactNode} from 'react';
import {Link, useLocation} from 'wouter';
import {api, type ExamplePartner, type PartnerReport} from '../api';
import {authClient} from '../auth-client';
import {useCatalog, usePageTitle} from '../catalog';
import {
  Empty,
  ErrorState,
  Loading,
  Notice,
  PageIntro,
  TableFrame,
  tagClass,
} from '../components';
import {BackLink, TextAnswer} from '../components/QuestionParts';
import {PROGRAM_NAMES, dayInWords} from '../residentWords';
import {formatDate, responseError, useRemote} from '../useRemote';
import {PartnerReportForm} from './PartnerReportForm';

const HOME = '/partner';
const SIGN_IN = '/partner/sign-in';
const SEND = '/partner/send';

type Account = {displayName: string; organization: string};

export function PartnerPage() {
  const [location, setLocation] = useLocation();
  const catalog = useCatalog();
  const demonstration = Boolean(catalog.data?.instanceScope?.demonstration);
  const [account, setAccount] = useState<Account | null>(null);
  const [example, setExample] = useState<ExamplePartner | null>(null);
  const [checking, setChecking] = useState(true);
  const [message, setMessage] = useState('');

  useEffect(() => {
    // The made-up agency has no accounts, so there is no session to ask about.
    if (catalog.loading) return;
    if (demonstration) {
      setChecking(false);
      return;
    }
    let alive = true;
    api
      .partnerSession()
      .then(({user}) => alive && setAccount(user))
      .catch(() => undefined)
      .finally(() => alive && setChecking(false));
    return () => {
      alive = false;
    };
  }, [catalog.loading, demonstration]);

  const signedIn = example
    ? {displayName: example.person, organization: example.organization}
    : account;

  async function signOut() {
    if (!example)
      try {
        await api.partnerSignOut();
        setMessage('You are signed out.');
      } catch {
        setMessage(
          'We could not reach the agency to sign you out. Close this browser window before you leave this device.',
        );
      }
    setExample(null);
    setAccount(null);
    setLocation(HOME);
  }

  if (checking || catalog.loading)
    return (
      <div className="apply">
        <h1 data-testid="heading-page">Community partners</h1>
        <Loading label="Checking if you are signed in" />
      </div>
    );
  if (!signedIn) {
    if (location === SIGN_IN || location === SEND)
      return (
        <PartnerSignIn
          demonstration={demonstration}
          onSignedIn={user => {
            setMessage('');
            setAccount(user);
            setLocation(location === SEND ? SEND : HOME);
          }}
        />
      );
    return (
      <AboutReporting
        demonstration={demonstration}
        message={message}
        onExample={found => {
          setMessage('');
          setExample(found);
        }}
      />
    );
  }

  const ended = () => {
    setAccount(null);
    setMessage('Your session ended. Sign in again to go on.');
    setLocation(HOME);
  };
  return (
    <>
      <div className="case-bar">
        <div className="site-width">
          {example ? (
            <span>
              <strong>Example organization.</strong> It is set on{' '}
              {dayInWords(example.today)}.
            </span>
          ) : (
            <span data-testid="text-partner-signed-in">
              {signedIn.displayName}, {signedIn.organization}
            </span>
          )}
          <button
            type="button"
            className="usa-button usa-button--unstyled"
            onClick={() => void signOut()}
            data-testid="button-partner-sign-out"
          >
            {example ? 'Leave the example' : 'Sign out'}
          </button>
        </div>
      </div>
      {location === SEND ? (
        <PartnerReportForm
          person={signedIn.displayName}
          example={example}
          onSent={report =>
            example &&
            setExample({...example, reports: [report, ...example.reports]})
          }
          onSessionEnded={ended}
        />
      ) : (
        <PartnerHome organization={signedIn.organization} example={example} />
      )}
    </>
  );
}

const REPORT_STATUS: Record<string, {words: string; tone?: string}> = {
  pending: {words: 'Waiting for staff', tone: 'pending'},
  approved: {words: 'Approved', tone: 'approved'},
  returned: {words: 'Returned', tone: 'returned'},
  superseded: {words: 'Replaced by a newer report'},
};

function PartnerHome({
  organization,
  example,
}: {
  organization: string;
  example: ExamplePartner | null;
}) {
  const remote = useRemote(
    () =>
      example
        ? Promise.resolve({reports: example.reports})
        : api.partnerReports(),
    [example?.reports.length],
  );
  const reports = remote.data?.reports;
  return (
    <div className="apply">
      <PageIntro
        title="Your reports"
        actions={
          <Link
            className="usa-button"
            href={SEND}
            data-testid="link-partner-send"
          >
            Send a report
          </Link>
        }
      >
        What {organization} told the agency, and what staff decided.
      </PageIntro>
      {remote.error ? (
        <ErrorState message={remote.error} retry={remote.reload} />
      ) : !reports ? (
        <Loading label="Loading your reports" />
      ) : reports.length === 0 ? (
        <Empty title="No reports yet">
          When you send hours for a person, the report shows here.
        </Empty>
      ) : (
        <TableFrame label="Your reports">
          <table
            className="usa-table usa-table--borderless"
            data-testid="table-partner-reports"
          >
            <thead>
              <tr>
                {['Report', 'Program', 'Sent', 'Status'].map(name => (
                  <th scope="col" key={name}>
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {reports.map(report => (
                <tr key={report.id}>
                  <th scope="row">
                    <strong>{reportWords(report)}</strong>
                    <span className="staff-table__under">
                      Case {report.clientCaseId}, report {report.id}
                    </span>
                  </th>
                  <td>{PROGRAM_NAMES[report.program]}</td>
                  <td>
                    <span>{formatDate(report.receivedAt)}</span>
                    <span className="staff-table__under">
                      {report.typedBy
                        ? `by ${report.typedBy}`
                        : 'by your computer system'}
                    </span>
                  </td>
                  <td>
                    <span
                      className={tagClass(REPORT_STATUS[report.status]?.tone)}
                    >
                      {REPORT_STATUS[report.status]?.words ?? report.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      )}
      <h2>What the status means</h2>
      <ul className="apply-list">
        <li>
          <strong>Approved:</strong> the hours or the reason count for the
          month.
        </li>
        <li>
          <strong>Returned:</strong> staff could not use the report. Call the
          agency, fix it, and send a new one.
        </li>
      </ul>
      <p>
        You see only people who let your organization share about them today.
        You do not see which benefits they get.
      </p>
    </div>
  );
}

const reportWords = ({kind, hours}: PartnerReport) =>
  kind === 'activity'
    ? `${hours ?? 0} hours`
    : 'A reason the hours do not apply';

function AboutReporting({
  demonstration,
  message,
  onExample,
}: {
  demonstration: boolean;
  message: string;
  onExample: (found: ExamplePartner) => void;
}) {
  usePageTitle('Community partners');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function open() {
    setBusy(true);
    setError('');
    try {
      onExample(await api.examplePartner());
    } catch (e) {
      setError(responseError(e));
      setBusy(false);
    }
  }
  return (
    <div className="apply">
      <h1 data-testid="heading-page">Community partners</h1>
      {message && (
        <Notice tone="info" testId="status-partner-message">
          {message}
        </Notice>
      )}
      <p className="usa-intro">
        Some people must show hours of work, school or community service to keep
        SNAP or Medicaid. If they spend those hours with you, you can tell the
        agency for them.
      </p>
      {demonstration ? (
        <>
          <p>
            This agency is made up, so no one can sign in here. You can try the
            form as an example school. Nothing you type is saved.
          </p>
          <div className="apply-actions">
            <button
              type="button"
              className="usa-button"
              disabled={busy}
              onClick={() => void open()}
              data-testid="button-partner-example"
            >
              {busy ? 'Opening…' : 'Try an example organization'}
            </button>
          </div>
          {error && <ErrorState message={error} retry={() => void open()} />}
        </>
      ) : (
        <div className="apply-actions">
          <Link
            className="usa-button"
            href={SIGN_IN}
            data-testid="link-partner-sign-in"
          >
            Sign in to send a report
          </Link>
        </div>
      )}
      <h2>How it works</h2>
      <ol className="apply-list">
        <li>
          <strong>The agency approves your organization.</strong> You sign a
          data sharing agreement with it.
        </li>
        <li>
          <strong>The person says yes.</strong> They choose you on{' '}
          <Link href="/consent">their own page</Link>, and can stop at any time.
        </li>
        <li>
          <strong>You send a report.</strong> Say what the person did, on which
          days, and for how many hours.
        </li>
        <li>
          <strong>Agency staff check it.</strong> You see if they approved it.
        </li>
      </ol>
      <h2>Who can be a partner</h2>
      <p>
        Employers, schools, job training programs, volunteer sites, clinics,
        treatment programs, case managers and tribal offices.
      </p>
      <h2>How to join</h2>
      <p>
        Call the agency and ask to become a partner. It checks who you are,
        signs the agreement with you, and makes an account for each person who
        will send reports.
      </p>
      <h2>If you are not a partner yet</h2>
      <p>
        You can still help. Write a letter with the person’s name, the days, the
        hours and what they did. Add your name, your job and a phone number, and
        sign it. The person sends it to the agency before the last day on their
        notice.
      </p>
      <h2>If you have a computer system that tracks hours</h2>
      <p>
        It can send the reports for you.{' '}
        <Link href="/developer/api" data-testid="link-partner-api">
          Read the guide for the person who runs it
        </Link>
        .
      </p>
    </div>
  );
}

function PartnerSignIn({
  demonstration,
  onSignedIn,
}: {
  demonstration: boolean;
  onSignedIn: (account: Account) => void;
}) {
  const [first, setFirst] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const address = email.trim().toLowerCase();

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
    } catch (e) {
      setError(responseError(e));
    } finally {
      setBusy(false);
    }
  }
  const fail = (answer: {error?: {message?: string} | null}) => {
    if (answer.error)
      throw new Error(
        answer.error.message || 'That did not work. Try again in a minute.',
      );
  };
  const submit = () =>
    run(async () => {
      fail(
        first
          ? await authClient.signUp.email({
              email: address,
              name: name.trim(),
              password,
            })
          : await authClient.signIn.email({email: address, password}),
      );
      const {user} = await api.partnerSession().catch(() => {
        throw new Error(
          'This account is not a partner account. Agency staff sign in on the staff page.',
        );
      });
      onSignedIn(user);
    });
  const mailLink = () =>
    run(async () => {
      if (!address.includes('@'))
        throw new Error('Enter your email address first.');
      fail(
        await authClient.signIn.magicLink({email: address, callbackURL: HOME}),
      );
      setNotice(`Check ${address} for your one-time sign-in link.`);
    });

  let body: ReactNode = (
    <form
      onSubmit={event => {
        event.preventDefault();
        void submit();
      }}
      data-testid="form-partner-sign-in"
    >
      {first && (
        <TextAnswer
          id="partner-name"
          label="Your name"
          hint="The agency sees it on each report you send."
          value={name}
          onChange={setName}
          autoComplete="name"
          maxLength={100}
          required
          testId="input-partner-name"
        />
      )}
      <TextAnswer
        id="partner-email"
        label="Email"
        hint={first ? 'Use the address you gave the agency.' : undefined}
        type="email"
        value={email}
        onChange={setEmail}
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        required
        testId="input-partner-email"
      />
      <TextAnswer
        id="partner-password"
        label={first ? 'Make a password' : 'Password'}
        type={show ? 'text' : 'password'}
        value={password}
        onChange={setPassword}
        autoComplete={first ? 'new-password' : 'current-password'}
        maxLength={200}
        required
        testId="input-partner-password"
      />
      <button
        className="usa-button usa-button--unstyled apply-back"
        type="button"
        aria-pressed={show}
        onClick={() => setShow(!show)}
      >
        {show ? 'Hide password' : 'Show password'}
      </button>
      {notice && (
        <Notice tone="success" testId="status-partner-sign-in-notice">
          {notice}
        </Notice>
      )}
      {error && (
        <Notice tone="error" testId="status-partner-sign-in-error">
          {error}
        </Notice>
      )}
      <div className="apply-actions">
        <button
          type="submit"
          className="usa-button"
          disabled={busy}
          data-testid="button-partner-sign-in"
        >
          {busy ? 'One moment…' : first ? 'Make my account' : 'Sign in'}
        </button>
      </div>
      <h2>Other ways to sign in</h2>
      <ul className="case-links">
        <li>
          <button
            type="button"
            className="usa-button usa-button--unstyled"
            disabled={busy}
            onClick={() => void mailLink()}
            data-testid="button-partner-magic-link"
          >
            Email me a link
          </button>
          <span>Enter your email address above first.</span>
        </li>
        <li>
          <button
            type="button"
            className="usa-button usa-button--unstyled"
            onClick={() => {
              setFirst(!first);
              setError('');
            }}
            data-testid="button-partner-first-time"
          >
            {first ? 'I already have a password' : 'This is my first time here'}
          </button>
          <span>
            {first
              ? 'Go back to signing in.'
              : 'Make a password, after the agency adds you.'}
          </span>
        </li>
      </ul>
    </form>
  );
  if (demonstration)
    body = (
      <p>
        This agency is made up, so no one can sign in here.{' '}
        <Link href={HOME}>Try an example organization</Link> instead.
      </p>
    );
  return (
    <div className="apply">
      <BackLink to={HOME} />
      <PageIntro title="Partner sign in">
        For organizations the agency has approved.
      </PageIntro>
      {body}
    </div>
  );
}
