import {useEffect, useRef, useState} from 'react';
import {api, type PersonVerificationStatusResponse} from '../api';
import {
  ConfirmDialog,
  Empty,
  Field,
  Loading,
  Notice,
  Panel,
  tagClass,
  Masthead,
} from '../components';
import {caseIdValid, formatDate, safeText} from '../useRemote';

type Partner = {id: number; name: string};
type Consent = {
  id: number;
  partnerId: number;
  partner: string;
  status: string;
  startsOn: string;
  endsOn: string;
  stoppedAt?: string | null;
};
type PersonData = {
  caseId: string;
  notice: string[];
  partners: Partner[];
  consents: Consent[];
};
const lengths = [
  {months: 3, label: '3 months'},
  {months: 6, label: '6 months'},
  {months: 12, label: '12 months, up to 365 days'},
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
export function PersonPage() {
  const [loading, setLoading] = useState(true);
  const [signedIn, setSignedIn] = useState(false);
  const [data, setData] = useState<PersonData | null>(null);
  const [verification, setVerification] =
    useState<PersonVerificationStatusResponse | null>(null);
  const [verificationError, setVerificationError] = useState('');
  const [caseId, setCaseId] = useState('');
  const [code, setCode] = useState('');
  const [partnerId, setPartnerId] = useState('');
  const [length, setLength] = useState(6);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState<Consent | null>(null);
  const [working, setWorking] = useState(false);
  const lastActivity = useRef(Date.now());
  const absoluteSince = useRef(Date.now());
  const mainRef = useRef<HTMLElement | null>(null);

  async function loadConsents() {
    const [response, statusResult] = await Promise.allSettled([
      api.personConsents(),
      api.personVerificationStatus(),
    ]);
    if (response.status === 'rejected') {
      throw response.reason;
    }
    setData(response.value as PersonData);
    if (statusResult.status === 'fulfilled') {
      setVerification(statusResult.value);
      setVerificationError('');
    } else {
      setVerification(null);
      setVerificationError(
        statusResult.reason instanceof Error
          ? statusResult.reason.message
          : 'Monthly verification status could not be loaded right now.',
      );
    }
    setSignedIn(true);
    setPartnerId('');
    lastActivity.current = Date.now();
  }
  function clearSession(note?: string) {
    setData(null);
    setVerification(null);
    setVerificationError('');
    setSignedIn(false);
    setCaseId('');
    setCode('');
    setPartnerId('');
    setNotice(note || '');
    setError('');
    setPending(null);
  }
  useEffect(() => {
    let alive = true;
    api
      .personSession()
      .then(() => loadConsents())
      .catch(() => {
        if (alive) setSignedIn(false);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      setData(null);
    };
  }, []);
  useEffect(() => {
    if (signedIn) mainRef.current?.focus();
  }, [signedIn]);
  useEffect(() => {
    if (!signedIn) return;
    const refresh = () => {
      lastActivity.current = Date.now();
    };
    const events = ['pointerdown', 'keydown', 'touchstart'];
    events.forEach(name =>
      window.addEventListener(name, refresh, {passive: true}),
    );
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (
        now - lastActivity.current >= 15 * 60_000 ||
        now - absoluteSince.current >= 60 * 60_000
      ) {
        void api.personSignOut().catch(() => undefined);
        clearSession(
          'You were signed out because the secure session ended. Sign in again with a new code from the agency.',
        );
      }
    }, 20_000);
    return () => {
      events.forEach(name => window.removeEventListener(name, refresh));
      window.clearInterval(timer);
    };
  }, [signedIn]);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setWorking(true);
    if (!caseIdValid(caseId)) {
      setError('Enter the case number shown on your agency notice.');
      setWorking(false);
      return;
    }
    if (!code.trim()) {
      setError('Enter the one-time code from the agency.');
      setWorking(false);
      return;
    }
    try {
      await api.personSignIn(caseId.trim(), code);
      setCode('');
      absoluteSince.current = Date.now();
      await loadConsents();
      setNotice('You are signed in. Review the sharing choices for your case.');
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Sign-in did not work. Check the case number and code.',
      );
      setCode('');
    } finally {
      setWorking(false);
    }
  }
  async function refresh(message?: string) {
    try {
      await loadConsents();
      setNotice(message || 'Your choices were updated.');
      setError('');
    } catch (e) {
      clearSession(
        e instanceof Error
          ? e.message
          : 'Your session ended. Sign in again with a new code from the agency.',
      );
    }
  }
  async function giveConsent(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!partnerId) {
      setError('Choose an organization.');
      return;
    }
    setWorking(true);
    try {
      const result = (await api.giveConsent(
        Number(partnerId),
        datePlus(length),
      )) as Record<string, unknown>;
      await refresh(
        `${safeText(result.partner, 'The organization')} may send your information until ${formatDate(safeText(result.endsOn, ''))}.`,
      );
    } catch (e) {
      if ((e as {status?: number}).status === 401)
        clearSession(
          'Your secure session ended. Sign in again with a new code from the agency.',
        );
      else
        setError(
          e instanceof Error ? e.message : 'Your choice could not be saved.',
        );
    } finally {
      setWorking(false);
    }
  }
  async function stopSharing() {
    if (!pending) return;
    const selected = pending;
    setWorking(true);
    try {
      await api.personRevoke(selected.partnerId);
      setPending(null);
      await refresh(`You stopped sharing with ${selected.partner}.`);
    } catch (e) {
      setPending(null);
      if ((e as {status?: number}).status === 401)
        clearSession(
          'Your secure session ended. Sign in again with a new code from the agency.',
        );
      else
        setError(
          e instanceof Error ? e.message : 'Your choice could not be updated.',
        );
    } finally {
      setWorking(false);
    }
  }
  async function signOut() {
    setWorking(true);
    try {
      await api.personSignOut();
      clearSession('You are signed out.');
    } catch (e) {
      const status = (e as {status?: number}).status;
      clearSession(
        status === 401
          ? 'You are signed out.'
          : 'We could not confirm sign-out. Your case details are cleared from this page; close this browser window before leaving the device.',
      );
    } finally {
      setWorking(false);
    }
  }
  const active =
    data?.consents.filter(
      c =>
        c.status === 'active' &&
        c.endsOn >= new Date().toISOString().slice(0, 10),
    ) || [];
  const choices =
    data?.partners.filter(p => !active.some(c => c.partnerId === p.id)) || [];
  return (
    <div className="app-frame">
      <a className="usa-skipnav" href="#person-main">
        Skip to the main content
      </a>
      <Masthead
        mark="B"
        title="Benefits agency"
        subtitle="Partner reporting service"
      >
        {signedIn && (
          <button
            type="button"
            disabled={working}
            className="usa-button usa-button--outline usa-button--inverse margin-0"
            onClick={() => void signOut()}
            data-testid="button-person-sign-out"
          >
            Sign out
          </button>
        )}
      </Masthead>
      <main
        className="maxw-tablet-lg margin-x-auto padding-x-2 padding-bottom-6"
        id="person-main"
        tabIndex={-1}
        ref={mainRef}
      >
        <header className="margin-y-4">
          <p className="app-eyebrow">Your information. Your choice.</p>
          <h1>Who can send your information</h1>
          <p className="measure-5 text-base-dark">
            Choose which organizations may send the agency your work hours,
            activities, or reason you are exempt.
          </p>
        </header>
        {loading ? (
          <Panel>
            <Loading label="Checking secure session" />
          </Panel>
        ) : !signedIn ? (
          <Panel
            title="Sign in"
            subtitle="A staff member gives you a one-time code after checking who you are."
          >
            <form
              onSubmit={signIn}
              className="stack"
              data-testid="form-person-sign-in"
            >
              <Field
                label="Your case number"
                hint="Use the case number shown on your agency notice."
              >
                <input
                  value={caseId}
                  onChange={e => setCaseId(e.target.value)}
                  maxLength={64}
                  autoComplete="off"
                  required
                  data-testid="input-person-case"
                />
              </Field>
              <Field
                label="Your one-time code"
                hint="The code works once and ends after 24 hours."
              >
                <input
                  value={code}
                  onChange={e => setCode(e.target.value)}
                  autoComplete="one-time-code"
                  autoCapitalize="characters"
                  maxLength={32}
                  required
                  data-testid="input-person-code"
                />
              </Field>
              {error && <Notice tone="error">{error}</Notice>}
              {notice && <Notice>{notice}</Notice>}
              <div>
                <button
                  className="usa-button"
                  type="submit"
                  disabled={working}
                  data-testid="button-person-sign-in"
                >
                  {working ? 'Checking…' : 'Continue'}
                </button>
              </div>
            </form>
          </Panel>
        ) : (
          <>
            {notice && (
              <Notice tone="success" testId="status-person-message">
                {notice}
              </Notice>
            )}
            {error && (
              <Notice tone="error" testId="status-person-error">
                {error}
              </Notice>
            )}
            <Panel title="Before you choose" testId="panel-person-notice">
              <ul>
                {(data?.notice || []).map((line, i) => (
                  <li key={i} data-testid={`text-person-notice-${i}`}>
                    {line}
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel
              title="Your monthly verification status"
              subtitle={
                verification?.note ||
                'Shows your monthly work-requirement verification status based on agency records first and approved community partner records second.'
              }
              testId="panel-person-verification-status"
            >
              {verificationError ? (
                <Notice tone="error" testId="status-person-verification-error">
                  {verificationError}
                </Notice>
              ) : !verification || verification.months.length === 0 ? (
                <Empty title="No monthly verification results yet">
                  Monthly SNAP and Medicaid work-requirement checks appear here
                  once agency or approved partner records are available for this
                  case.
                </Empty>
              ) : (
                <div className="stack">
                  {verification.months.map(monthEntry => (
                    <div
                      key={monthEntry.month}
                      className="border-top-1px border-base-lighter padding-top-2"
                      data-testid={`row-person-month-${monthEntry.month}`}
                    >
                      <h3 className="margin-top-0 margin-bottom-1">
                        {monthEntry.month}
                      </h3>
                      <div className="stack">
                        {monthEntry.results.map(result => (
                          <div
                            key={`${monthEntry.month}-${result.program}`}
                            data-testid={`row-person-verification-${monthEntry.month}-${result.program}`}
                          >
                            <div>
                              <strong>{result.program.toUpperCase()}</strong>{' '}
                              <span
                                className={tagClass(
                                  result.actionNeeded ? 'warning' : 'active',
                                )}
                              >
                                {result.actionNeeded
                                  ? 'Action needed'
                                  : 'No action needed'}
                              </span>{' '}
                              <span className="font-sans-3xs text-base-dark">
                                ({result.status.replace(/_/g, ' ')})
                              </span>
                            </div>
                            <p className="margin-y-05">
                              <strong>{result.headline}</strong>
                            </p>
                            <p className="margin-y-05 text-base-dark">
                              {result.explanation}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
            <Panel
              title={`Your choices for case ${safeText(data?.caseId)}`}
              subtitle="Only choices for this case are shown."
              testId="panel-person-consents"
            >
              {active.length === 0 && (
                <Empty title="You are not sharing with an organization">
                  Saying no does not change your benefits. You can still send
                  proof yourself.
                </Empty>
              )}
              {data?.consents.map(item => {
                const inEffect =
                  item.status === 'active' &&
                  item.endsOn >= new Date().toISOString().slice(0, 10);
                return (
                  <div
                    className="consent-row"
                    key={item.id}
                    data-testid={`row-person-consent-${item.id}`}
                  >
                    <div>
                      <strong>{item.partner}</strong>{' '}
                      <span
                        className={tagClass(inEffect ? 'active' : 'inactive')}
                      >
                        {inEffect
                          ? 'Sharing'
                          : item.status === 'active'
                            ? 'Ended'
                            : 'Stopped'}
                      </span>
                      <p className="text-base-dark font-sans-3xs">
                        Since {formatDate(item.startsOn)} ·{' '}
                        {inEffect
                          ? `Until ${formatDate(item.endsOn)}`
                          : item.stoppedAt
                            ? `Stopped ${formatDate(item.stoppedAt)}`
                            : `Ended ${formatDate(item.endsOn)}`}
                      </p>
                    </div>
                    {inEffect && (
                      <button
                        className="usa-button usa-button--secondary"
                        type="button"
                        disabled={working}
                        onClick={() => setPending(item)}
                        data-testid={`button-person-revoke-${item.id}`}
                      >
                        Stop sharing
                      </button>
                    )}
                  </div>
                );
              })}
            </Panel>
            {choices.length > 0 ? (
              <Panel
                title="Say yes to an organization"
                subtitle="You can stop sharing sooner at any time."
                testId="panel-person-give-consent"
              >
                <form
                  onSubmit={giveConsent}
                  className="stack"
                  data-testid="form-person-consent"
                >
                  <Field label="Organization">
                    <select
                      value={partnerId}
                      onChange={e => setPartnerId(e.target.value)}
                      required
                      data-testid="select-person-partner"
                    >
                      <option value="">Choose an organization</option>
                      {choices.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="How long">
                    <select
                      value={length}
                      onChange={e => setLength(Number(e.target.value))}
                      data-testid="select-person-duration"
                    >
                      {lengths.map(x => (
                        <option key={x.months} value={x.months}>
                          {x.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <div>
                    <button
                      className="usa-button"
                      type="submit"
                      disabled={working}
                      data-testid="button-person-give-consent"
                    >
                      {working
                        ? 'Saving…'
                        : 'Yes, this organization may send my information'}
                    </button>
                  </div>
                </form>
              </Panel>
            ) : (
              <Panel title="Sharing choices">
                <p>
                  You are sharing with every organization currently available
                  for this service.
                </p>
              </Panel>
            )}
          </>
        )}
        <footer className="border-top-1px border-base-lighter margin-top-3 padding-top-2 font-sans-3xs text-base-dark">
          This page signs out after 15 minutes without activity or after 1 hour.
          On a shared device, sign out when you finish. No case information is
          saved in this browser.
        </footer>
      </main>
      {pending && (
        <ConfirmDialog
          title={`Stop sharing with ${pending.partner}?`}
          description="The organization will no longer be able to send information using this permission. You can choose to share again later."
          confirmLabel="Stop sharing"
          onCancel={() => setPending(null)}
          onConfirm={() => void stopSharing()}
        />
      )}
    </div>
  );
}
