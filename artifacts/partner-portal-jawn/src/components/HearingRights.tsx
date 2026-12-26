// The right to a hearing, in plain words. The day counts come from the shared rules through the API.
// SNAP: 7 CFR 273.15(f), (g), (h) and (k). Medicaid: 42 CFR 431.206, 431.221, 431.224 and 431.230.
import type {AnswerDeadline, HearingRight} from '../api';
import {PROGRAM_NAMES, dayInWords} from '../residentWords';

export function HearingRights({
  rights,
  notices = [],
  heading: Heading = 'h2',
}: {
  rights: HearingRight[];
  /** The notices on this case. A day that a notice gives wins over the general rule. */
  notices?: AnswerDeadline[];
  heading?: 'h2' | 'h3';
}) {
  const medicaid = rights.some(({program}) => program === 'medicaid');
  return (
    <div data-testid="panel-hearing-rights">
      <p>
        You can ask for a hearing if you do not agree with what the agency
        decides, or if it takes too long. A person who did not make the decision
        listens to you and looks at it again.
      </p>
      <Heading>When to ask</Heading>
      <ul className="apply-list">
        {rights.map(({program, days, jurisdictionMaySetFewer}) => (
          <li key={program} data-testid={`text-hearing-${program}`}>
            <strong>{PROGRAM_NAMES[program]}:</strong>{' '}
            {jurisdictionMaySetFewer
              ? `look for the last day on your notice. It can be up to ${days} days from the day the notice was mailed.`
              : `within ${days} days of the decision or change.`}
          </li>
        ))}
        {notices.map(
          ({program, noticeDate, hearingBy}) =>
            noticeDate &&
            hearingBy && (
              <li key={`${program}-${noticeDate}`}>
                Your {PROGRAM_NAMES[program]} notice dated{' '}
                {dayInWords(noticeDate)} gives you until{' '}
                <strong>{dayInWords(hearingBy)}</strong>.
              </li>
            ),
        )}
      </ul>
      <Heading>Keep your benefits while you wait</Heading>
      <p>
        Your benefits may stay the same until the hearing if you ask before the
        day they would change. Your notice gives that day. If the hearing does
        not go your way, you may have to pay some of it back.
      </p>
      <Heading>How to ask</Heading>
      <ul className="apply-list">
        <li>
          Use the phone number or address on your notice. For SNAP you can just
          say it out loud. It does not have to be in writing.
        </li>
        <li>
          A friend, a relative, a lawyer or anyone else you choose can speak for
          you.
        </li>
        {medicaid && (
          <li>
            If waiting could harm your health, ask Medicaid for a faster
            hearing.
          </li>
        )}
      </ul>
      <p>
        The notice from the agency is the official one. If its dates are not the
        same as the dates here, go by the notice.
      </p>
    </div>
  );
}
