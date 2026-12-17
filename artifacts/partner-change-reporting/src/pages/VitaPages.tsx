import {useState, type FormEvent} from 'react';
import {Link} from 'wouter';
import {
  api,
  type ApiError,
  type StaffUser,
  type VitaCertificationTier,
  type VitaFilingStatus,
  type VitaReturnData,
  type VitaTaxReturn,
} from '../api';
import {
  DateText,
  Empty,
  ErrorState,
  Field,
  Loading,
  Notice,
  PageIntro,
  Panel,
  Check,
  tagClass,
  Card,
} from '../components';
import {caseIdValid, responseError, useRemote} from '../useRemote';
import {VitaRetentionPanel} from './VitaRetentionPanel';
import {VitaReferralsPanel} from './VitaReferralsPanel';

const CERTIFICATION_TIERS: Array<{
  value: VitaCertificationTier;
  label: string;
}> = [
  {value: 'basic', label: 'Basic'},
  {value: 'advanced', label: 'Advanced'},
  {value: 'military', label: 'Military'},
  {value: 'international', label: 'International'},
  {value: 'hsa', label: 'Health savings account (HSA)'},
  {value: 'puerto_rico', label: 'Puerto Rico'},
  {value: 'foreign_student', label: 'Foreign student'},
];

const MARYLAND_JURISDICTION = 'US-MD';

const FILING_STATUSES: Array<{value: VitaFilingStatus; label: string}> = [
  {value: 'single', label: 'Single'},
  {value: 'married_joint', label: 'Married filing jointly'},
  {value: 'married_separate', label: 'Married filing separately'},
  {value: 'head_of_household', label: 'Head of household'},
];

const MONEY_FIELDS = [
  ['wages', 'Wages'],
  ['selfEmploymentIncome', 'Self-employment income'],
  ['businessExpenses', 'Business expenses'],
  ['investmentIncome', 'Investment income'],
  ['federalWithholding', 'Federal withholding'],
  ['qualifiedEducationExpenses', 'Qualified education expenses'],
] as const;

function formatMoney(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value))
    return 'Not returned';
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);
}

function formatStatus(status: VitaTaxReturn['status']): string {
  return status.replace(/_/g, ' ');
}

function returnStatusClass(status: VitaTaxReturn['status']): string {
  if (
    status === 'quality_reviewed' ||
    status === 'queued_efile' ||
    status === 'transmitted'
  )
    return 'approved';
  if (status === 'rejected') return 'returned';
  return 'pending';
}

function ActionError({error}: {error: unknown}) {
  const code = (error as ApiError | null)?.code;
  return (
    <Notice tone="error" testId="status-vita-action-error">
      <span>{responseError(error)}</span>
      {code === 'IRS_CERT_REQUIRED' && (
        <>
          {' '}
          Review the certifications recorded for your account on the{' '}
          <Link href="/staff/vita/certifications">IRS certifications page</Link>
          .
        </>
      )}
      {code === 'SEPARATION_OF_DUTIES_VIOLATION' && (
        <>
          {' '}
          Use a different staff member who did not prepare this return to
          complete its independent review.
        </>
      )}
      {code === 'QUALITY_REVIEW_REQUIRED' && (
        <>
          {' '}
          Complete and record an independent quality review before queueing this
          return for e-file.
        </>
      )}
      {code === 'CONSENT_AND_SIGNATURE_REQUIRED' && (
        <>
          {' '}
          Record taxpayer consent and enter the taxpayer's e-signature name
          before queueing.
        </>
      )}
      {code === 'VITA_SEASON_CLOSED' && (
        <>
          {' '}
          This tax year has been closed. No new return data can be entered for
          that filing season.
        </>
      )}
    </Notice>
  );
}

export function VitaCertificationsPage({user}: {user: StaffUser}) {
  const remote = useRemote(signal => api.vitaCertifications(signal), []);
  const [username, setUsername] = useState('');
  const [tier, setTier] = useState<VitaCertificationTier>('basic');
  const [jurisdictionCode, setJurisdictionCode] = useState('US');
  const [expiresOn, setExpiresOn] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<unknown>(null);
  const canRecord =
    user.role === 'admin' || user.role === 'vita_site_coordinator';
  const certifications = remote.data?.certifications || [];
  const ownCertifications = certifications.filter(
    cert => cert.username === user.username,
  );

  async function recordCertification(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setError(null);
    setBusy(true);
    try {
      const result = await api.addVitaCertification({
        username: username.trim().toLowerCase(),
        certificationTier: tier,
        jurisdictionCode: jurisdictionCode.trim(),
        expiresOn,
      });
      setMessage(
        `Certification ${result.certification.id} recorded for ${result.certification.username}.`,
      );
      setUsername('');
      setExpiresOn('');
      remote.reload();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageIntro eyebrow="Volunteer tax assistance" title="IRS certifications">
        Review recorded Link &amp; Learn certification tiers and expiration
        dates. The VITA service checks the required tier and expiration for each
        protected action.
      </PageIntro>
      {message && (
        <Notice tone="success" testId="status-vita-certification-success">
          {message}
        </Notice>
      )}
      {error && <ActionError error={error} />}
      <Panel
        title="Your recorded certifications"
        subtitle="These records are returned by the VITA service. The service, not this screen, decides whether a certification meets an action's requirements."
        action={
          <button
            className="usa-button usa-button--outline"
            type="button"
            onClick={remote.reload}
            data-testid="button-refresh-vita-certifications"
          >
            Refresh
          </button>
        }
      >
        {remote.loading ? (
          <Loading label="Loading IRS certifications" />
        ) : remote.error ? (
          <ErrorState message={remote.error} retry={remote.reload} />
        ) : ownCertifications.length === 0 ? (
          <Empty title="No certification records are linked to your username">
            The service may block preparation or review actions until it records
            the required IRS certification.
          </Empty>
        ) : (
          <div className="usa-table-container--scrollable" tabIndex={0}>
            <table
              className="usa-table usa-table--borderless"
              data-testid="table-vita-own-certifications"
            >
              <caption>IRS certifications recorded for {user.username}</caption>
              <thead>
                <tr>
                  <th>Tier</th>
                  <th>Jurisdiction</th>
                  <th>Expires</th>
                  <th>Recorded by</th>
                </tr>
              </thead>
              <tbody>
                {ownCertifications.map(cert => (
                  <tr
                    key={cert.id}
                    data-testid={`row-vita-own-certification-${cert.id}`}
                  >
                    <td>
                      {CERTIFICATION_TIERS.find(
                        option => option.value === cert.certificationTier,
                      )?.label || cert.certificationTier}
                    </td>
                    <td>{cert.jurisdictionCode}</td>
                    <td>
                      <DateText value={cert.expiresOn} />
                    </td>
                    <td>{cert.verifiedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel
        title="Recorded staff certifications"
        subtitle="Certification records returned by the staff VITA service."
      >
        {remote.loading ? (
          <Loading label="Loading staff certifications" />
        ) : remote.error ? null : certifications.length === 0 ? (
          <Empty title="No staff certifications have been recorded" />
        ) : (
          <div className="usa-table-container--scrollable" tabIndex={0}>
            <table
              className="usa-table usa-table--borderless"
              data-testid="table-vita-certifications"
            >
              <caption>Staff certification records, newest first</caption>
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Tier</th>
                  <th>Jurisdiction</th>
                  <th>Expires</th>
                  <th>Recorded by</th>
                </tr>
              </thead>
              <tbody>
                {certifications.map(cert => (
                  <tr
                    key={cert.id}
                    data-testid={`row-vita-certification-${cert.id}`}
                  >
                    <td>{cert.username}</td>
                    <td>
                      {CERTIFICATION_TIERS.find(
                        option => option.value === cert.certificationTier,
                      )?.label || cert.certificationTier}
                    </td>
                    <td>{cert.jurisdictionCode}</td>
                    <td>
                      <DateText value={cert.expiresOn} />
                    </td>
                    <td>{cert.verifiedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {canRecord && (
        <Panel
          title="Record a staff certification"
          subtitle="Only administrators and VITA site coordinators can add certification records."
        >
          <form
            onSubmit={event => void recordCertification(event)}
            className="form-grid"
            data-testid="form-vita-certification"
          >
            <Field label="Staff username">
              <input
                value={username}
                onChange={event => setUsername(event.target.value)}
                autoComplete="off"
                pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,31}"
                title="Use 3 to 32 letters, numbers, dots, dashes, or underscores."
                maxLength={32}
                required
                data-testid="input-vita-certification-username"
              />
            </Field>
            <Field label="Certification tier">
              <select
                value={tier}
                onChange={event =>
                  setTier(event.target.value as VitaCertificationTier)
                }
                data-testid="select-vita-certification-tier"
              >
                {CERTIFICATION_TIERS.map(option => (
                  <option value={option.value} key={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Jurisdiction code">
              <input
                value={jurisdictionCode}
                onChange={event => setJurisdictionCode(event.target.value)}
                pattern="[A-Za-z0-9-]{2,50}"
                title="Use 2 to 50 letters, numbers, or dashes."
                maxLength={50}
                required
                data-testid="input-vita-certification-jurisdiction"
              />
            </Field>
            <Field label="Expiration date">
              <input
                type="date"
                value={expiresOn}
                onChange={event => setExpiresOn(event.target.value)}
                required
                data-testid="input-vita-certification-expiration"
              />
            </Field>
            <div className="wide">
              <button
                className="usa-button"
                type="submit"
                disabled={busy}
                data-testid="button-record-vita-certification"
              >
                {busy ? 'Recording…' : 'Record certification'}
              </button>
            </div>
          </form>
        </Panel>
      )}
    </>
  );
}

function formatRuleOutputValue(name: string, value: unknown): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number' && name.endsWith('_cents'))
    return formatMoney(value / 100);
  if (typeof value === 'number') return value.toLocaleString();
  if (value === null || value === undefined) return 'Not returned';
  return String(value);
}

function CalculationDetails({taxReturn}: {taxReturn: VitaTaxReturn}) {
  const calculation = taxReturn.calculation;
  const verification = taxReturn.z3CreditVerification;
  if (!calculation) return null;
  const outputEntries = calculation.outputs
    ? Object.entries(calculation.outputs)
    : [];

  return (
    <details
      className="report-detail"
      data-testid={`details-vita-calculation-${taxReturn.id}`}
    >
      <summary>View server calculation and verification</summary>
      {calculation.rulePackage && (
        <p className="text-base-dark font-sans-3xs" style={{marginTop: 12}}>
          Rule package:{' '}
          <strong className="mono">
            {calculation.rulePackage.packageKey}@
            {calculation.rulePackage.version}
          </strong>{' '}
          ({calculation.rulePackage.jurisdictionCode}, effective{' '}
          {calculation.rulePackage.effectiveFrom}
          {calculation.rulePackage.effectiveTo
            ? ` to ${calculation.rulePackage.effectiveTo}`
            : ' onward'}
          )
        </p>
      )}
      <div className="vita-stat-grid" style={{marginTop: 12}}>
        {outputEntries.length > 0 ? (
          outputEntries.map(([key, value]) => (
            <div className="vita-stat" key={key}>
              <span>{key.replace(/_/g, ' ')}</span>
              <strong>{formatRuleOutputValue(key, value)}</strong>
            </div>
          ))
        ) : (
          <>
            {calculation.adjustedGrossIncome !== undefined && (
              <div className="vita-stat">
                <span>Adjusted gross income</span>
                <strong>{formatMoney(calculation.adjustedGrossIncome)}</strong>
              </div>
            )}
            {calculation.taxableIncome !== undefined && (
              <div className="vita-stat">
                <span>Taxable income</span>
                <strong>{formatMoney(calculation.taxableIncome)}</strong>
              </div>
            )}
            {calculation.federalRefund !== undefined && (
              <div className="vita-stat">
                <span>Federal refund</span>
                <strong>{formatMoney(calculation.federalRefund)}</strong>
              </div>
            )}
            {calculation.netFederalTax !== undefined && (
              <div className="vita-stat">
                <span>Net federal tax</span>
                <strong>{formatMoney(calculation.netFederalTax)}</strong>
              </div>
            )}
            {calculation.credits?.totalCredits !== undefined && (
              <div className="vita-stat">
                <span>Federal credits</span>
                <strong>{formatMoney(calculation.credits.totalCredits)}</strong>
              </div>
            )}
          </>
        )}
      </div>
      <p className="text-base-dark font-sans-3xs" style={{marginTop: 12}}>
        These outputs are returned by the shared Z3 rule engine. This screen
        does not calculate tax or independently validate the result.
      </p>
      {verification && (
        <Notice
          tone={verification.proofVerified ? 'success' : 'warning'}
          testId={`status-vita-credit-verification-${taxReturn.id}`}
        >
          Z3 proof verification (
          {verification.packageVersion || verification.credit || 'rule package'}
          ):{' '}
          {verification.proofVerified ? 'proof verified' : 'proof not verified'}
          . Solver status: {verification.status}; uniqueness:{' '}
          {verification.uniqueness || 'not returned'}.
          {verification.solverVersion
            ? ` Solver: ${verification.solverVersion}.`
            : ''}
        </Notice>
      )}
      {Array.isArray(calculation.citations) &&
        calculation.citations.length > 0 && (
          <div className="report-detail">
            <h4>Returned citations</h4>
            <ul>
              {calculation.citations.map(citation => (
                <li key={citation}>{citation}</li>
              ))}
            </ul>
          </div>
        )}
      {taxReturn.reviewNotes && (
        <p
          className="text-base-dark font-sans-3xs"
          data-testid={`text-vita-review-notes-${taxReturn.id}`}
        >
          Quality review notes: {taxReturn.reviewNotes}
        </p>
      )}
    </details>
  );
}

export function VitaReturnsPage({user}: {user: StaffUser}) {
  const remote = useRemote(signal => api.vitaReturns(signal), []);
  const catalog = useRemote(signal => api.eligibilityPrograms(signal), []);
  const jurisdictionOptions = catalog.data?.jurisdictions || [];
  const [caseId, setCaseId] = useState('');
  const [jurisdictionCode, setJurisdictionCode] = useState('');
  const [taxYear, setTaxYear] = useState('2026');
  const [filingStatus, setFilingStatus] = useState<VitaFilingStatus>('single');
  const [money, setMoney] = useState<
    Record<(typeof MONEY_FIELDS)[number][0], string>
  >({
    wages: '0',
    selfEmploymentIncome: '0',
    businessExpenses: '0',
    investmentIncome: '0',
    federalWithholding: '0',
    qualifiedEducationExpenses: '0',
  });
  const [qualifyingChildren, setQualifyingChildren] = useState('0');
  const [marylandCounty, setMarylandCounty] = useState('');
  const [ssnVerified, setSsnVerified] = useState(false);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [signerNames, setSignerNames] = useState<Record<string, string>>({});
  const [consentByReturn, setConsentByReturn] = useState<
    Record<string, boolean>
  >({});
  const [busyId, setBusyId] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<unknown>(null);
  const returns = remote.data?.returns || [];

  async function createReturn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setError(null);
    const normalizedCaseId = caseId.trim();
    if (!caseIdValid(normalizedCaseId)) {
      setError(
        new Error(
          'Enter a case number using 3 to 64 letters, numbers, or dashes.',
        ),
      );
      return;
    }
    const parsedYear = Number(taxYear);
    if (
      !Number.isInteger(parsedYear) ||
      parsedYear < 2024 ||
      parsedYear > 2030
    ) {
      setError(
        new Error('Enter a whole-number tax year from 2024 through 2030.'),
      );
      return;
    }
    const parsedMoney = Object.fromEntries(
      MONEY_FIELDS.map(([key]) => {
        const value = money[key].trim() === '' ? 0 : Number(money[key]);
        return [key, value];
      }),
    ) as Record<(typeof MONEY_FIELDS)[number][0], number>;
    if (
      Object.values(parsedMoney).some(
        value => !Number.isSafeInteger(value) || value < 0,
      )
    ) {
      setError(
        new Error(
          'Enter non-negative whole-dollar amounts in each income and expense field.',
        ),
      );
      return;
    }
    const children = Number(qualifyingChildren);
    if (!Number.isInteger(children) || children < 0 || children > 20) {
      setError(
        new Error(
          'Enter a whole number of qualifying children from 0 through 20.',
        ),
      );
      return;
    }
    const jurisdiction = jurisdictionCode.trim();
    if (!jurisdiction) {
      setError(
        new Error(
          'Choose a jurisdiction before saving. The list shows the places this service covers.',
        ),
      );
      return;
    }
    setCreateBusy(true);
    try {
      const trimmedCounty =
        jurisdiction === MARYLAND_JURISDICTION ? marylandCounty.trim() : '';
      const returnData: VitaReturnData = {
        ...parsedMoney,
        qualifyingChildren: children,
        ...(trimmedCounty ? {marylandCounty: trimmedCounty} : {}),
        ssnVerified,
      };
      const result = await api.createVitaReturn({
        caseId: normalizedCaseId,
        jurisdictionCode: jurisdiction,
        taxYear: parsedYear,
        filingStatus,
        returnData,
      });
      setMessage(
        `Tax return ${result.taxReturn.id} was created for case ${result.taxReturn.caseId}.`,
      );
      setCaseId('');
      remote.reload();
    } catch (caught) {
      setError(caught);
    } finally {
      setCreateBusy(false);
    }
  }

  async function performAction(
    taxReturn: VitaTaxReturn,
    action: 'calculate' | 'review' | 'queue',
  ) {
    setMessage('');
    setError(null);
    setBusyId(taxReturn.id);
    try {
      if (action === 'calculate') {
        await api.calculateVitaReturn(taxReturn.id);
        setMessage(
          `Return ${taxReturn.id} was calculated by the VITA service.`,
        );
      } else if (action === 'review') {
        await api.qualityReviewVitaReturn(
          taxReturn.id,
          reviewNotes[taxReturn.id] || '',
        );
        setMessage(`Return ${taxReturn.id} was quality reviewed.`);
        setReviewNotes(current => ({...current, [taxReturn.id]: ''}));
      } else {
        await api.queueVitaReturnForEfile(
          taxReturn.id,
          signerNames[taxReturn.id] || '',
        );
        setMessage(`Return ${taxReturn.id} was queued for e-file.`);
        setSignerNames(current => ({...current, [taxReturn.id]: ''}));
        setConsentByReturn(current => ({...current, [taxReturn.id]: false}));
      }
      remote.reload();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusyId('');
    }
  }

  return (
    <>
      <PageIntro
        eyebrow="Volunteer tax assistance"
        title="VITA tax returns"
        actions={
          <Link
            className="usa-button usa-button--outline"
            href="/staff/vita/certifications"
            data-testid="link-vita-to-certifications"
          >
            IRS certifications
          </Link>
        }
      >
        Create and prepare returns, review server calculations, complete
        independent quality review, and queue returns for e-file. The VITA
        service enforces certification and review requirements.
      </PageIntro>
      {message && (
        <Notice tone="success" testId="status-vita-return-success">
          {message}
        </Notice>
      )}
      {error && <ActionError error={error} />}

      <VitaRetentionPanel user={user} onClosed={remote.reload} />

      <Panel
        title="Create a tax return"
        subtitle="Only enter the information required by this VITA workflow. Do not enter a Social Security number or other taxpayer identifier here."
      >
        <form
          onSubmit={event => void createReturn(event)}
          className="form-grid"
          data-testid="form-vita-create-return"
        >
          <Field
            label="Case number"
            hint="Use the case number already assigned by your agency."
          >
            <input
              value={caseId}
              onChange={event => setCaseId(event.target.value)}
              autoComplete="off"
              pattern="[A-Za-z0-9-]{3,64}"
              title="Use 3 to 64 letters, numbers, or dashes."
              maxLength={64}
              required
              data-testid="input-vita-case-id"
            />
          </Field>
          <Field label="Tax year">
            <input
              type="number"
              min={2024}
              max={2030}
              step={1}
              value={taxYear}
              onChange={event => setTaxYear(event.target.value)}
              required
              data-testid="input-vita-tax-year"
            />
          </Field>
          <Field label="Filing status">
            <select
              value={filingStatus}
              onChange={event =>
                setFilingStatus(event.target.value as VitaFilingStatus)
              }
              data-testid="select-vita-filing-status"
            >
              {FILING_STATUSES.map(option => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Jurisdiction"
            hint={
              jurisdictionOptions.length > 0
                ? `Choose where the return is filed. Covered: ${jurisdictionOptions
                    .map(option => option.name)
                    .join(', ')}.`
                : 'Choose where the return is filed. The list of covered places is loading.'
            }
          >
            <select
              value={jurisdictionCode}
              onChange={event => setJurisdictionCode(event.target.value)}
              required
              data-testid="input-vita-jurisdiction"
            >
              <option value="">Choose a jurisdiction</option>
              {jurisdictionOptions.map(option => (
                <option key={option.code} value={option.code}>
                  {option.name} ({option.code})
                </option>
              ))}
            </select>
          </Field>
          {MONEY_FIELDS.map(([key, label]) => (
            <Field key={key} label={`${label} (whole dollars)`}>
              <input
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={money[key]}
                onChange={event =>
                  setMoney(current => ({...current, [key]: event.target.value}))
                }
                data-testid={`input-vita-${key}`}
              />
            </Field>
          ))}
          <Field
            label="Qualifying children"
            hint="Enter a whole number from 0 through 20."
          >
            <input
              type="number"
              min={0}
              max={20}
              step={1}
              value={qualifyingChildren}
              onChange={event => setQualifyingChildren(event.target.value)}
              data-testid="input-vita-qualifying-children"
            />
          </Field>
          {jurisdictionCode === MARYLAND_JURISDICTION && (
            <Field
              label="Maryland county"
              hint="Needed for the Maryland Form 502 preview."
            >
              <input
                value={marylandCounty}
                onChange={event => setMarylandCounty(event.target.value)}
                maxLength={80}
                data-testid="input-vita-maryland-county"
              />
            </Field>
          )}
          <div className="field wide">
            <Check
              checked={ssnVerified}
              onChange={event => setSsnVerified(event.target.checked)}
              data-testid="checkbox-vita-ssn-verified"
            >
              Taxpayer SSN verification has been completed outside this screen
            </Check>
          </div>
          <div className="wide">
            <button
              className="usa-button"
              type="submit"
              disabled={createBusy}
              data-testid="button-vita-create-return"
            >
              {createBusy ? 'Creating return…' : 'Create return'}
            </button>
          </div>
        </form>
      </Panel>

      <Panel
        title="Tax returns"
        subtitle="Returns and calculation details are loaded directly from the VITA service."
        action={
          <button
            className="usa-button usa-button--outline"
            type="button"
            onClick={remote.reload}
            data-testid="button-refresh-vita-returns"
          >
            Refresh
          </button>
        }
      >
        {remote.loading ? (
          <Loading label="Loading VITA tax returns" />
        ) : remote.error ? (
          <ErrorState message={remote.error} retry={remote.reload} />
        ) : returns.length === 0 ? (
          <Empty title="No tax returns were returned">
            Create a return above when you have an agency case number and the
            required taxpayer information.
          </Empty>
        ) : (
          <div className="list-cards" data-testid="list-vita-returns">
            {returns.map(taxReturn => {
              const busy = busyId === taxReturn.id;
              const locked =
                taxReturn.status === 'queued_efile' ||
                taxReturn.status === 'transmitted';
              const ownReturn = taxReturn.preparedBy === user.username;
              return (
                <Card
                  key={taxReturn.id}
                  data-testid={`card-vita-return-${taxReturn.id}`}
                >
                  <div className="report-top">
                    <div>
                      <h3>{taxReturn.id}</h3>
                      <div className="report-meta">
                        <span>Case {taxReturn.caseId}</span>
                        <span>{taxReturn.taxYear}</span>
                        <span>{taxReturn.jurisdictionCode}</span>
                        <span>
                          {FILING_STATUSES.find(
                            option => option.value === taxReturn.filingStatus,
                          )?.label || taxReturn.filingStatus}
                        </span>
                        <span>Prepared by {taxReturn.preparedBy}</span>
                        {taxReturn.reviewedBy && (
                          <span>Reviewed by {taxReturn.reviewedBy}</span>
                        )}
                      </div>
                    </div>
                    <span
                      className={tagClass(returnStatusClass(taxReturn.status))}
                      data-testid={`status-vita-return-${taxReturn.id}`}
                    >
                      {formatStatus(taxReturn.status)}
                    </span>
                  </div>
                  <div className="report-meta">
                    <span>
                      Created <DateText value={taxReturn.createdAt} />
                    </span>
                    {taxReturn.reviewedAt && (
                      <span>
                        Reviewed <DateText value={taxReturn.reviewedAt} />
                      </span>
                    )}
                  </div>
                  <CalculationDetails taxReturn={taxReturn} />
                  <div className="decision-actions">
                    {!locked && taxReturn.status !== 'quality_reviewed' && (
                      <button
                        type="button"
                        className="usa-button usa-button--outline"
                        disabled={busy}
                        onClick={() =>
                          void performAction(taxReturn, 'calculate')
                        }
                        data-testid={`button-vita-calculate-${taxReturn.id}`}
                      >
                        {busy ? 'Working…' : 'Calculate return'}
                      </button>
                    )}
                    {taxReturn.status === 'calculated' &&
                      (ownReturn ? (
                        <Notice
                          tone="warning"
                          testId={`status-vita-own-review-block-${taxReturn.id}`}
                        >
                          You prepared this return. A different staff member
                          must perform its independent quality review.
                        </Notice>
                      ) : (
                        <form
                          className="vita-action-form"
                          onSubmit={event => {
                            event.preventDefault();
                            void performAction(taxReturn, 'review');
                          }}
                          data-testid={`form-vita-review-${taxReturn.id}`}
                        >
                          <Field
                            label={`Quality review notes for ${taxReturn.id}`}
                            hint="Optional; up to 500 characters."
                          >
                            <textarea
                              value={reviewNotes[taxReturn.id] || ''}
                              onChange={event =>
                                setReviewNotes(current => ({
                                  ...current,
                                  [taxReturn.id]: event.target.value,
                                }))
                              }
                              maxLength={500}
                              data-testid={`input-vita-review-notes-${taxReturn.id}`}
                            />
                          </Field>
                          <button
                            type="submit"
                            className="usa-button"
                            disabled={busy}
                            data-testid={`button-vita-quality-review-${taxReturn.id}`}
                          >
                            {busy ? 'Saving review…' : 'Record quality review'}
                          </button>
                        </form>
                      ))}
                    {taxReturn.status === 'quality_reviewed' && (
                      <form
                        className="vita-action-form"
                        onSubmit={event => {
                          event.preventDefault();
                          void performAction(taxReturn, 'queue');
                        }}
                        data-testid={`form-vita-queue-${taxReturn.id}`}
                      >
                        <Field
                          label={`Taxpayer e-signature name for ${taxReturn.id}`}
                          hint="Enter the taxpayer's name only after consent and signature have been obtained through your approved process."
                        >
                          <input
                            value={signerNames[taxReturn.id] || ''}
                            onChange={event =>
                              setSignerNames(current => ({
                                ...current,
                                [taxReturn.id]: event.target.value,
                              }))
                            }
                            maxLength={200}
                            required
                            data-testid={`input-vita-signer-name-${taxReturn.id}`}
                          />
                        </Field>
                        <Check
                          checked={Boolean(consentByReturn[taxReturn.id])}
                          onChange={event =>
                            setConsentByReturn(current => ({
                              ...current,
                              [taxReturn.id]: event.target.checked,
                            }))
                          }
                          required
                          data-testid={`checkbox-vita-consent-${taxReturn.id}`}
                        >
                          Taxpayer consent and e-signature have been obtained
                          for this return
                        </Check>
                        <button
                          type="submit"
                          className="usa-button"
                          disabled={busy || !consentByReturn[taxReturn.id]}
                          data-testid={`button-vita-queue-efile-${taxReturn.id}`}
                        >
                          {busy ? 'Queueing…' : 'Queue for e-file'}
                        </button>
                      </form>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </Panel>
      <VitaReferralsPanel />
    </>
  );
}
