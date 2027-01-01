// Free tax help: the returns a site is working on, one return at a time, and who holds which IRS certification.
import {useState, type FormEvent, type ReactNode} from 'react';
import {Link, useLocation, useSearch} from 'wouter';
import {
  api,
  type StaffUser,
  type VitaCertificationTier,
  type VitaFilingStatus,
  type VitaReturnData,
  type VitaTaxReturn,
} from '../api';
import {
  Check,
  DateText,
  ErrorState,
  Facts,
  Field,
  Loading,
  Notice,
  PageIntro,
  Panel,
  tagClass,
} from '../components';
import {BackTo, ListTable} from '../components/AdminParts';
import {AnswerField, plainNumber} from '../components/AnswerField';
import {caseLink} from '../components/CasePage';
import {inDollars, jurisdictionName} from '../components/eligibilityWords';
import {nameInWords} from '../components/RecordDetails';
import {TaxActionMessage} from '../components/TaxActionMessage';
import {
  CERTIFICATION_TIERS,
  FILING_STATUSES,
  returnStep,
} from '../components/taxHelpWords';
import {lastTaxYear} from '../lastTaxYear';
import {todayHere} from '../residentWords';
import {caseIdValid, useRemote} from '../useRemote';
import {VitaReferralsPanel} from './VitaReferralsPanel';
import {VitaRetentionPanel} from './VitaRetentionPanel';

const RETURNS = '/staff/vita/returns';
const returnLink = (id: string) =>
  `${RETURNS}?return=${encodeURIComponent(id)}`;
// Maryland's own form asks for the county, so the question shows only for a Maryland return.
const ASKS_COUNTY = 'US-MD';

/** One change at a time, and what came of it. */
function useTaxAction() {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [error, setError] = useState<unknown>(null);
  async function run(work: () => Promise<string>) {
    setBusy(true);
    setDone('');
    setError(null);
    try {
      setDone(await work());
      return true;
    } catch (caught) {
      setError(caught);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return {busy, done, error, run};
}

export function VitaReturnsPage({user}: {user: StaffUser}) {
  const returns = useRemote(signal => api.vitaReturns(signal), []);
  const catalog = useRemote(signal => api.eligibilityPrograms(signal), []);
  const [, setLocation] = useLocation();
  const asked = new URLSearchParams(useSearch()).get('return');
  const all = returns.data?.returns ?? [];
  const jurisdictions = catalog.data?.jurisdictions ?? [];
  const waiting = all.filter(({status}) =>
    ['draft', 'calculated', 'quality_reviewed', 'rejected'].includes(status),
  );
  const finished = all.filter(item => !waiting.includes(item));
  const open = all.find(({id}) => id === asked);

  if (!returns.data)
    return (
      <>
        <PageIntro title="Tax returns" />
        {returns.error ? (
          <ErrorState message={returns.error} retry={returns.reload} />
        ) : (
          <Loading label="Loading tax returns" />
        )}
      </>
    );
  if (asked)
    return open ? (
      <OneReturn
        key={open.id}
        item={open}
        user={user}
        place={jurisdictionName(open.jurisdictionCode, jurisdictions)}
        onChanged={returns.reload}
      />
    ) : (
      <>
        <BackTo href={RETURNS}>All tax returns</BackTo>
        <PageIntro title="We could not find that return">
          It may be from a filing season that was closed.
        </PageIntro>
      </>
    );
  return (
    <>
      <PageIntro
        title="Tax returns"
        actions={
          <Link
            className="usa-button usa-button--outline"
            href="/staff/vita/certifications"
            data-testid="link-vita-to-certifications"
          >
            Volunteer certifications
          </Link>
        }
      >
        Open a return to take its next step. Each one is calculated, reviewed by
        a second person, and then queued for e-file.
      </PageIntro>
      <h2>To work on ({waiting.length})</h2>
      {waiting.length > 0 ? (
        <ReturnList items={waiting} testId="list-vita-returns" />
      ) : (
        <p data-testid="text-no-returns">No return is waiting for a step.</p>
      )}
      <details data-testid="panel-start-return">
        <summary>Start a return</summary>
        <StartReturn
          jurisdictions={jurisdictions}
          onCreated={item => {
            returns.reload();
            setLocation(returnLink(item.id));
          }}
        />
      </details>
      {finished.length > 0 && (
        <details>
          <summary>Queued and sent ({finished.length})</summary>
          <ReturnList items={finished} testId="list-vita-returns-sent" />
        </details>
      )}
      <VitaReferralsPanel />
      <details data-testid="details-close-season">
        <summary>Close a filing season</summary>
        <VitaRetentionPanel user={user} onClosed={returns.reload} />
      </details>
    </>
  );
}

function ReturnList({items, testId}: {items: VitaTaxReturn[]; testId: string}) {
  return (
    <ListTable
      label="Tax returns"
      columns={['Return', 'Next step', 'Prepared by', 'Started']}
      testId={testId}
    >
      {items.map(item => {
        const step = returnStep(item.status);
        return (
          <tr key={item.id} data-testid={`card-vita-return-${item.id}`}>
            <th scope="row">
              <Link
                href={returnLink(item.id)}
                data-testid={`link-vita-return-${item.id}`}
              >
                {item.taxYear} return, {item.id}
              </Link>
              <span className="staff-table__under">
                Case {item.caseId}, {FILING_STATUSES[item.filingStatus]}
              </span>
            </th>
            <td>
              <span
                className={tagClass(step.tone)}
                data-testid={`status-vita-return-${item.id}`}
              >
                {step.label}
              </span>
              <span className="staff-table__under">{step.next}</span>
            </td>
            <td>{item.preparedBy}</td>
            <td>
              <DateText value={item.createdAt} />
            </td>
          </tr>
        );
      })}
    </ListTable>
  );
}

const MONEY = {
  wages: 'Wages',
  selfEmploymentIncome: 'Self-employment income',
  businessExpenses: 'Business expenses',
  investmentIncome: 'Investment income',
  federalWithholding: 'Federal tax withheld',
  qualifiedEducationExpenses: 'Education expenses that qualify',
} as const;
type MoneyName = keyof typeof MONEY;
const MONEY_NAMES = Object.keys(MONEY) as MoneyName[];
const FIRST_YEAR = 2024;
const LAST_YEAR = 2030;

function StartReturn({
  jurisdictions,
  onCreated,
}: {
  jurisdictions: Array<{code: string; name: string}>;
  onCreated: (item: VitaTaxReturn) => void;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({
    taxYear: String(lastTaxYear()),
    filingStatus: 'single',
  });
  const [ssnVerified, setSsnVerified] = useState(false);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const action = useTaxAction();
  const answer = (name: string) => ({
    value: answers[name] ?? '',
    onChange: (event: {target: {value: string}}) =>
      setAnswers(before => ({...before, [name]: event.target.value})),
  });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const found: Record<string, string> = {};
    const caseId = (answers.caseId ?? '').trim();
    if (!caseIdValid(caseId))
      found.caseId =
        'Enter a case number with 3 to 64 letters, numbers or dashes';
    const taxYear = Number(answers.taxYear);
    if (
      !Number.isInteger(taxYear) ||
      taxYear < FIRST_YEAR ||
      taxYear > LAST_YEAR
    )
      found.taxYear = `Enter a year from ${FIRST_YEAR} to ${LAST_YEAR}`;
    if (!answers.jurisdiction) found.jurisdiction = 'Choose a jurisdiction';
    const amounts: VitaReturnData = {};
    for (const name of MONEY_NAMES) {
      const amount = plainNumber(answers[name]?.trim() || '0');
      if (amount === null || !Number.isSafeInteger(amount))
        found[name] = 'Enter whole dollars, like 1200';
      else amounts[name] = amount;
    }
    const children = plainNumber(answers.children?.trim() || '0');
    if (children === null || !Number.isInteger(children) || children > 20)
      found.children = 'Enter a whole number from 0 to 20';
    setProblems(found);
    if (Object.keys(found).length > 0) {
      requestAnimationFrame(() =>
        form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    const county =
      answers.jurisdiction === ASKS_COUNTY ? answers.county?.trim() : '';
    await action.run(async () => {
      const {taxReturn} = await api.createVitaReturn({
        caseId,
        jurisdictionCode: answers.jurisdiction,
        taxYear,
        filingStatus: answers.filingStatus as VitaFilingStatus,
        returnData: {
          ...amounts,
          qualifyingChildren: children ?? 0,
          ...(county ? {marylandCounty: county} : {}),
          ssnVerified,
        },
      });
      onCreated(taxReturn);
      return `Return ${taxReturn.id} is started.`;
    });
  }
  return (
    <form
      noValidate
      onSubmit={event => void submit(event)}
      data-testid="form-vita-create-return"
    >
      <p>
        Do not enter a Social Security number or other taxpayer number here.
      </p>
      <TaxActionMessage done={action.done} error={action.error} />
      <div className="answer-grid">
        <AnswerField
          id="return-case"
          label="Case number"
          problem={problems.caseId}
        >
          <input
            {...answer('caseId')}
            maxLength={64}
            autoComplete="off"
            data-testid="input-vita-case-id"
          />
        </AnswerField>
        <AnswerField
          id="return-year"
          label="Tax year"
          problem={problems.taxYear}
        >
          <input
            {...answer('taxYear')}
            inputMode="numeric"
            maxLength={4}
            data-testid="input-vita-tax-year"
          />
        </AnswerField>
        <AnswerField id="return-status" label="Filing status">
          <select
            {...answer('filingStatus')}
            data-testid="select-vita-filing-status"
          >
            {Object.entries(FILING_STATUSES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </AnswerField>
        <AnswerField
          id="return-place"
          label="Where the taxpayer files"
          problem={problems.jurisdiction}
        >
          <select
            {...answer('jurisdiction')}
            data-testid="input-vita-jurisdiction"
          >
            <option value="">Choose a jurisdiction</option>
            {jurisdictions.map(({code, name}) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </AnswerField>
        {answers.jurisdiction === ASKS_COUNTY && (
          <AnswerField id="return-county" label="County" optional>
            <input
              {...answer('county')}
              maxLength={80}
              data-testid="input-vita-maryland-county"
            />
          </AnswerField>
        )}
        <AnswerField
          id="return-children"
          label="Qualifying children"
          optional
          problem={problems.children}
        >
          <input
            {...answer('children')}
            inputMode="numeric"
            data-testid="input-vita-qualifying-children"
          />
        </AnswerField>
      </div>
      <fieldset className="usa-fieldset fact-fields">
        <legend className="usa-legend">Amounts for the year</legend>
        <p className="usa-hint">Whole dollars. Leave a box blank for none.</p>
        <div className="answer-grid">
          {MONEY_NAMES.map(name => (
            <AnswerField
              key={name}
              id={`return-${name}`}
              label={MONEY[name]}
              optional
              money
              problem={problems[name]}
            >
              <input
                {...answer(name)}
                inputMode="numeric"
                autoComplete="off"
                data-testid={`input-vita-${name}`}
              />
            </AnswerField>
          ))}
        </div>
      </fieldset>
      <Check
        checked={ssnVerified}
        onChange={event => setSsnVerified(event.target.checked)}
        data-testid="checkbox-vita-ssn-verified"
      >
        The taxpayer’s Social Security number was verified
      </Check>
      <button
        className="usa-button margin-top-2"
        type="submit"
        disabled={action.busy}
        data-testid="button-vita-create-return"
      >
        {action.busy ? 'Starting…' : 'Start this return'}
      </button>
    </form>
  );
}

function OneReturn({
  item,
  user,
  place,
  onChanged,
}: {
  item: VitaTaxReturn;
  user: StaffUser;
  place: string;
  onChanged: () => void;
}) {
  const action = useTaxAction();
  const [notes, setNotes] = useState('');
  const [signer, setSigner] = useState('');
  const [consent, setConsent] = useState(false);
  const step = returnStep(item.status);
  const {returnData: data} = item;
  const take = (work: () => Promise<unknown>, done: string) =>
    void action
      .run(async () => {
        await work();
        return done;
      })
      .then(worked => worked && onChanged());
  const calculate = (
    <button
      type="button"
      className={
        item.status === 'draft'
          ? 'usa-button'
          : 'usa-button usa-button--outline'
      }
      disabled={action.busy}
      onClick={() =>
        take(
          () => api.calculateVitaReturn(item.id),
          'The return is calculated. Check the figures below.',
        )
      }
      data-testid={`button-vita-calculate-${item.id}`}
    >
      {item.status === 'draft' ? 'Calculate the return' : 'Calculate again'}
    </button>
  );
  let next: ReactNode;
  if (item.status === 'calculated')
    next =
      item.preparedBy === user.username ? (
        <>
          <Notice
            tone="info"
            silent
            testId={`status-vita-own-review-block-${item.id}`}
          >
            You prepared this return, so someone else has to review it.
          </Notice>
          <p>{calculate}</p>
        </>
      ) : (
        <form
          onSubmit={event => {
            event.preventDefault();
            take(
              () => api.qualityReviewVitaReturn(item.id, notes),
              'Your quality review is saved. The return is ready to queue.',
            );
          }}
          data-testid={`form-vita-review-${item.id}`}
        >
          <p>
            Compare the figures below with the taxpayer’s papers. Then record
            your review.
          </p>
          <Field label="Notes (optional)">
            <textarea
              value={notes}
              onChange={event => setNotes(event.target.value)}
              maxLength={500}
              rows={3}
              data-testid={`input-vita-review-notes-${item.id}`}
            />
          </Field>
          <div className="button-row">
            <button
              type="submit"
              className="usa-button"
              disabled={action.busy}
              data-testid={`button-vita-quality-review-${item.id}`}
            >
              I reviewed this return
            </button>
            {calculate}
          </div>
        </form>
      );
  else if (item.status === 'quality_reviewed')
    next = (
      <form
        onSubmit={event => {
          event.preventDefault();
          take(
            () => api.queueVitaReturnForEfile(item.id, signer),
            'The return is queued for e-file.',
          );
        }}
        data-testid={`form-vita-queue-${item.id}`}
      >
        <p>
          The taxpayer signs Form 8879 first, in the way your site uses. Then
          record it here.
        </p>
        <Check
          checked={consent}
          onChange={event => setConsent(event.target.checked)}
          data-testid={`checkbox-vita-consent-${item.id}`}
        >
          The taxpayer agreed to e-file and signed
        </Check>
        <Field label="Name the taxpayer signed with">
          <input
            value={signer}
            onChange={event => setSigner(event.target.value)}
            maxLength={200}
            required
            autoComplete="off"
            data-testid={`input-vita-signer-name-${item.id}`}
          />
        </Field>
        <button
          type="submit"
          className="usa-button margin-top-2"
          disabled={action.busy || !consent}
          data-testid={`button-vita-queue-efile-${item.id}`}
        >
          Queue for e-file
        </button>
      </form>
    );
  else if (['queued_efile', 'transmitted', 'accepted'].includes(item.status))
    next = (
      <Link
        className="usa-button"
        href={`/staff/vita-efile?return=${encodeURIComponent(item.id)}`}
      >
        E-file this return
      </Link>
    );
  else next = calculate;
  return (
    <>
      <BackTo href={RETURNS}>All tax returns</BackTo>
      <PageIntro
        title={`${item.taxYear} return for case ${item.caseId}`}
        actions={
          <span
            className={tagClass(step.tone)}
            data-testid={`status-vita-return-${item.id}`}
          >
            {step.label}
          </span>
        }
      />
      <div className="stack">
        <TaxActionMessage done={action.done} error={action.error} />
        <Panel
          title="Next step"
          subtitle={
            item.status === 'calculated' && item.preparedBy !== user.username
              ? 'Review this return.'
              : `${step.next}.`
          }
        >
          {next}
        </Panel>
        <Calculation item={item} />
        <section aria-labelledby="return-answers">
          <h2 id="return-answers">What was entered</h2>
          <Facts
            facts={[
              {label: 'Return number', value: item.id},
              {
                label: 'Case',
                value: (
                  <Link href={caseLink('/staff/eligibility', item.caseId)}>
                    {item.caseId}
                  </Link>
                ),
              },
              {
                label: 'Filing status',
                value: FILING_STATUSES[item.filingStatus],
              },
              {label: 'Where the taxpayer files', value: place},
              ...MONEY_NAMES.map(name => ({
                label: MONEY[name],
                value: inDollars(data[name] ?? 0),
              })),
              {
                label: 'Qualifying children',
                value: String(data.qualifyingChildren ?? 0),
              },
              {
                label: 'Social Security number verified',
                value: data.ssnVerified ? 'Yes' : 'No',
              },
              {
                label: 'Prepared by',
                value: (
                  <>
                    {item.preparedBy}, <DateText value={item.createdAt} />
                  </>
                ),
              },
              ...(item.reviewedBy
                ? [
                    {
                      label: 'Reviewed by',
                      value: (
                        <>
                          {item.reviewedBy},{' '}
                          <DateText value={item.reviewedAt} />
                        </>
                      ),
                    },
                  ]
                : []),
              ...(item.reviewNotes
                ? [{label: 'Review notes', value: item.reviewNotes}]
                : []),
              ...(item.legalHold
                ? [{label: 'Legal hold', value: 'Yes, keep this return'}]
                : []),
            ]}
          />
        </section>
      </div>
    </>
  );
}

function outputInWords(name: string, value: unknown): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number')
    return name.endsWith('_cents')
      ? inDollars(value / 100)
      : value.toLocaleString('en-US');
  return value === null || value === undefined
    ? 'Not worked out'
    : String(value);
}

function Calculation({item}: {item: VitaTaxReturn}) {
  const {calculation, z3CreditVerification: second} = item;
  if (!calculation) return null;
  const rule = calculation.rulePackage;
  return (
    <section
      aria-labelledby="return-figures"
      data-testid={`details-vita-calculation-${item.id}`}
    >
      <h2 id="return-figures">Figures worked out</h2>
      <Facts
        facts={Object.entries(calculation.outputs ?? {}).map(
          ([name, value]) => ({
            label: nameInWords(name.replace(/_cents$/, '')),
            value: outputInWords(name, value),
          }),
        )}
      />
      {second && !second.proofVerified && (
        <Notice
          tone="warning"
          silent
          testId={`status-vita-credit-verification-${item.id}`}
        >
          The second check did not confirm these figures. Work them out by hand
          before anyone reviews the return.
        </Notice>
      )}
      <details>
        <summary>Rules used</summary>
        <Facts
          facts={[
            ...(rule
              ? [
                  {
                    label: 'Rule package',
                    value: `${rule.packageKey}, version ${rule.version}`,
                  },
                  {
                    label: 'In effect',
                    value: (
                      <>
                        From <DateText value={rule.effectiveFrom} />
                        {rule.effectiveTo && (
                          <>
                            {' '}
                            to <DateText value={rule.effectiveTo} />
                          </>
                        )}
                      </>
                    ),
                  },
                ]
              : []),
            ...(second
              ? [
                  {
                    label: 'Second check',
                    value: second.proofVerified
                      ? 'It gives the same result.'
                      : 'It did not confirm the result.',
                  },
                ]
              : []),
            {
              label: 'Law and IRS guidance',
              value: (calculation.citations ?? []).join('; ') || 'None listed',
            },
          ]}
        />
      </details>
    </section>
  );
}

export function VitaCertificationsPage({user}: {user: StaffUser}) {
  const remote = useRemote(signal => api.vitaCertifications(signal), []);
  const canRecord =
    user.role === 'admin' || user.role === 'vita_site_coordinator';
  const all = remote.data?.certifications ?? [];
  const mine = all.filter(({username}) => username === user.username);
  const others = all.filter(({username}) => username !== user.username);
  const today = todayHere();
  const table = (items: typeof all, label: string, testId: string) => (
    <ListTable
      label={label}
      columns={['Certification', 'Good until', 'Recorded by']}
      testId={testId}
    >
      {items.map(item => (
        <tr key={item.id} data-testid={`row-vita-certification-${item.id}`}>
          <th scope="row">
            <strong>
              {CERTIFICATION_TIERS[item.certificationTier] ??
                item.certificationTier}
            </strong>
            <span className="staff-table__under">
              {item.username}, {item.jurisdictionCode}
            </span>
          </th>
          <td>
            <DateText value={item.expiresOn} />
            {item.expiresOn.slice(0, 10) < today && (
              <span className="staff-table__under">
                <strong>Expired</strong>
              </span>
            )}
          </td>
          <td>{item.verifiedBy}</td>
        </tr>
      ))}
    </ListTable>
  );
  return (
    <>
      <PageIntro title="Volunteer certifications">
        The IRS certification each person passed. The portal checks it before
        anyone prepares or reviews a return.
      </PageIntro>
      {remote.error ? (
        <ErrorState message={remote.error} retry={remote.reload} />
      ) : !remote.data ? (
        <Loading label="Loading certifications" />
      ) : (
        <div className="stack">
          <section aria-labelledby="my-certifications">
            <h2 id="my-certifications">Yours</h2>
            {mine.length > 0 ? (
              table(
                mine,
                'Your certifications',
                'table-vita-own-certifications',
              )
            ) : (
              <p>
                None is recorded for you. You cannot prepare or review a return
                until one is.
              </p>
            )}
          </section>
          {others.length > 0 && (
            <section aria-labelledby="other-certifications">
              <h2 id="other-certifications">Everyone else</h2>
              {table(
                others,
                'Certifications of other staff',
                'table-vita-certifications',
              )}
            </section>
          )}
          {canRecord && <RecordCertification onSaved={remote.reload} />}
        </div>
      )}
    </>
  );
}

function RecordCertification({onSaved}: {onSaved: () => void}) {
  const [username, setUsername] = useState('');
  const [tier, setTier] = useState<VitaCertificationTier>('basic');
  const [place, setPlace] = useState('US');
  const [expiresOn, setExpiresOn] = useState('');
  const action = useTaxAction();
  async function submit(event: FormEvent) {
    event.preventDefault();
    const saved = await action.run(async () => {
      const {certification} = await api.addVitaCertification({
        username: username.trim().toLowerCase(),
        certificationTier: tier,
        jurisdictionCode: place.trim(),
        expiresOn,
      });
      return `The ${CERTIFICATION_TIERS[tier]} certification is recorded for ${certification.username}.`;
    });
    if (!saved) return;
    setUsername('');
    setExpiresOn('');
    onSaved();
  }
  return (
    <Panel
      title="Record a certification"
      subtitle="Look at the person’s IRS certificate first."
    >
      <TaxActionMessage done={action.done} error={action.error} />
      <form
        onSubmit={event => void submit(event)}
        data-testid="form-vita-certification"
      >
        <div className="answer-grid">
          <AnswerField id="cert-username" label="Username">
            <input
              value={username}
              onChange={event => setUsername(event.target.value)}
              autoComplete="off"
              pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,31}"
              title="3 to 32 letters, numbers, dots, dashes or underscores"
              maxLength={32}
              data-testid="input-vita-certification-username"
            />
          </AnswerField>
          <AnswerField id="cert-tier" label="Certification">
            <select
              value={tier}
              onChange={event =>
                setTier(event.target.value as VitaCertificationTier)
              }
              data-testid="select-vita-certification-tier"
            >
              {Object.entries(CERTIFICATION_TIERS).map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </select>
          </AnswerField>
          <AnswerField
            id="cert-place"
            label="Jurisdiction code"
            hint="US for the federal certification."
          >
            <input
              value={place}
              onChange={event => setPlace(event.target.value)}
              pattern="[A-Za-z0-9\-]{2,50}"
              title="2 to 50 letters, numbers or dashes"
              maxLength={50}
              data-testid="input-vita-certification-jurisdiction"
            />
          </AnswerField>
          <AnswerField id="cert-expires" label="Good until">
            <input
              type="date"
              value={expiresOn}
              onChange={event => setExpiresOn(event.target.value)}
              data-testid="input-vita-certification-expiration"
            />
          </AnswerField>
        </div>
        <button
          className="usa-button"
          type="submit"
          disabled={action.busy}
          data-testid="button-record-vita-certification"
        >
          {action.busy ? 'Saving…' : 'Record this certification'}
        </button>
      </form>
    </Panel>
  );
}
