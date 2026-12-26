// A resident's sharing choices: the list, then one question a screen to add an organization: who, how long, check.
import {useState} from 'react';
import {Link} from 'wouter';
import type {PersonConsent, PersonConsents} from '../api';
import {Check, Notice} from '../components';
import {ErrorSummary, useScreenHeading} from '../components/QuestionParts';
import type {AnswerProblem} from '../applyQuestions';
import {formatDate} from '../useRemote';
import {PersonScreen, personLink} from './PersonScreens';

export const isSharing = (choice: PersonConsent, today: string) =>
  choice.status === 'active' && choice.endsOn >= today;

export function SharingList({
  data,
  today,
  busy,
  error,
  message,
  onStop,
}: {
  data: PersonConsents;
  today: string;
  busy: boolean;
  error: string;
  message?: string;
  onStop: (choice: PersonConsent) => void;
}) {
  const now = data.consents.filter(choice => isSharing(choice, today));
  const past = data.consents.filter(choice => !isSharing(choice, today));
  const others = data.partners.some(
    ({id}) => !now.some(({partnerId}) => partnerId === id),
  );
  return (
    <PersonScreen
      title="Who can share about you"
      message={message}
      testId="panel-person-consents"
    >
      <p>
        An organization can send the agency your work or activity hours, but
        only if you say yes. You can stop it at any time.
      </p>
      {error && (
        <Notice tone="error" testId="status-person-error">
          {error}
        </Notice>
      )}
      <h2>Sharing now</h2>
      {now.length === 0 ? (
        <p>
          No one. This does not change your benefits. You can still send proof
          yourself.
        </p>
      ) : (
        <dl className="answer-list">
          {now.map(choice => (
            <div
              key={choice.id}
              data-testid={`row-person-consent-${choice.id}`}
            >
              <dt>{choice.partner}</dt>
              <dd>Until {formatDate(choice.endsOn)}</dd>
              <dd className="answer-list__change">
                <button
                  type="button"
                  className="usa-button usa-button--unstyled"
                  disabled={busy}
                  onClick={() => onStop(choice)}
                  data-testid={`button-person-stop-${choice.partnerId}`}
                >
                  Stop sharing
                  <span className="usa-sr-only"> with {choice.partner}</span>
                </button>
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="apply-actions">
        {others ? (
          <Link
            className="usa-button"
            href={personLink('share-who')}
            data-testid="link-person-add-organization"
          >
            Say yes to an organization
          </Link>
        ) : (
          <p className="margin-0">
            You already said yes to every organization that can share.
          </p>
        )}
      </div>
      {past.length > 0 && (
        <details className="margin-top-4">
          <summary>Choices that ended ({past.length})</summary>
          <dl className="answer-list">
            {past.map(choice => (
              <div key={choice.id}>
                <dt>{choice.partner}</dt>
                <dd>
                  {choice.stoppedAt
                    ? `You stopped it on ${formatDate(choice.stoppedAt)}`
                    : `Ended ${formatDate(choice.endsOn)}`}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </PersonScreen>
  );
}

/** One question with a list of answers to pick from. */
export function PickOne<Value extends string | number>({
  title,
  hint,
  choices,
  value,
  missing,
  testId,
  onPick,
  onContinue,
}: {
  title: string;
  hint?: string;
  choices: Array<{value: Value; label: string}>;
  value: Value | null;
  /** What to say when Continue is pressed with nothing picked. */
  missing: string;
  testId: string;
  onPick: (value: Value) => void;
  onContinue: () => void;
}) {
  const heading = useScreenHeading();
  const [problems, setProblems] = useState<AnswerProblem[]>([]);
  return (
    <>
      <ErrorSummary problems={problems} />
      <form
        className="apply-question"
        onSubmit={event => {
          event.preventDefault();
          if (value !== null) onContinue();
          else setProblems([{field: testId, message: missing}]);
        }}
      >
        <fieldset
          className="usa-fieldset"
          aria-describedby={
            [hint && `${testId}-hint`, problems[0] && `${testId}-error`]
              .filter(Boolean)
              .join(' ') || undefined
          }
        >
          <legend>
            <h1 ref={heading} tabIndex={-1} data-testid="heading-page">
              {title}
            </h1>
          </legend>
          {hint && (
            <div className="usa-hint" id={`${testId}-hint`}>
              {hint}
            </div>
          )}
          {problems[0] && (
            <span className="usa-error-message" id={`${testId}-error`}>
              {problems[0].message}
            </span>
          )}
          {choices.map((choice, index) => (
            <Check
              key={choice.value}
              tile
              type="radio"
              name={testId}
              id={index === 0 ? testId : undefined}
              checked={value === choice.value}
              onChange={() => onPick(choice.value)}
              data-testid={`radio-${testId}-${choice.value}`}
            >
              {choice.label}
            </Check>
          ))}
        </fieldset>
        <div className="apply-actions">
          <button
            type="submit"
            className="usa-button"
            data-testid="button-person-continue"
          >
            Continue
          </button>
        </div>
      </form>
    </>
  );
}

export function CheckChoice({
  partner,
  endsOn,
  notice,
  busy,
  error,
  onYes,
}: {
  partner: string;
  endsOn: string;
  notice: string[];
  busy: boolean;
  error: string;
  onYes: () => void;
}) {
  return (
    <PersonScreen
      title="Check your choice"
      backTo={personLink('share-length')}
      testId="panel-person-notice"
    >
      <dl className="answer-list">
        <div>
          <dt>Who can share about you</dt>
          <dd>{partner}</dd>
          <dd className="answer-list__change">
            <Link href={personLink('share-who')}>
              Change<span className="usa-sr-only"> the organization</span>
            </Link>
          </dd>
        </div>
        <div>
          <dt>Until</dt>
          <dd>{formatDate(endsOn)}</dd>
          <dd className="answer-list__change">
            <Link href={personLink('share-length')}>
              Change<span className="usa-sr-only"> how long</span>
            </Link>
          </dd>
        </div>
      </dl>
      <h2>Before you say yes</h2>
      <ul className="apply-list">
        {notice.map((line, index) => (
          <li key={line} data-testid={`text-person-notice-${index}`}>
            {line}
          </li>
        ))}
      </ul>
      {error && (
        <Notice tone="error" testId="status-person-error">
          {error}
        </Notice>
      )}
      <div className="apply-actions">
        <button
          type="button"
          className="usa-button"
          disabled={busy}
          onClick={onYes}
          data-testid="button-person-give-consent"
        >
          {busy ? 'Saving…' : `Yes, ${partner} can share about me`}
        </button>
        <Link href={personLink('share')}>No, go back</Link>
      </div>
    </PersonScreen>
  );
}
