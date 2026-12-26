import {useEffect, useMemo, useState} from 'react';
import {Link} from 'wouter';
import {
  api,
  type ApplicationProfile,
  type EligibilityPathway,
  type MedicaidCategory,
  type PublicScreenResponse,
  type SubmittedBenefitApplication,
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
import {responseError, useRemote} from '../useRemote';
import {formatOutcomeLabel, outcomeBadgeClass} from './EligibilityShared';
import {ExpeditedSnapNote, ExpeditedSnapNotice} from './ExpeditedSnap';
import {
  ExpeditedSnapQuestions,
  NO_EXPEDITED_SNAP_ANSWERS,
  utilityCostsOf,
  type ExpeditedSnapAnswers,
} from './ExpeditedSnapQuestions';

type TriState = 'unset' | 'yes' | 'no';

type ScreeningAnswers = {
  jurisdictionCode: string;
  pathway: EligibilityPathway;
  medicaidCategory: MedicaidCategory;
  householdSize: string;
  applicantAge: string;
  qualifyingChildren: string;
  monthlyEarnedIncome: string;
  monthlyUnearnedIncome: string;
  countableResources: string;
  dependentCareExpenses: string;
  medicalExpenses: string;
  rentOrMortgage: string;
  investmentIncomeAnnual: string;
  hasMinorChild: boolean;
  isPregnant: boolean;
  hasDisability: boolean;
  medicareEnrolled: boolean;
  ssiRecipient: boolean;
  categoricallyEligible: boolean;
  ssnVerified: boolean;
  guardianConsentPresent: boolean;
  isPhiladelphiaResident: TriState;
  isOwnerOccupied: TriState;
  isPhiladelphiaBusiness: TriState;
  businessGrossReceiptsAnnual: string;
} & ExpeditedSnapAnswers;

function defaultAnswers(): ScreeningAnswers {
  return {
    jurisdictionCode: 'US',
    pathway: 'magi',
    medicaidCategory: 'adult_expansion',
    householdSize: '1',
    applicantAge: '30',
    qualifyingChildren: '0',
    monthlyEarnedIncome: '0',
    monthlyUnearnedIncome: '0',
    countableResources: '0',
    dependentCareExpenses: '0',
    medicalExpenses: '0',
    rentOrMortgage: '0',
    investmentIncomeAnnual: '0',
    hasMinorChild: false,
    isPregnant: false,
    hasDisability: false,
    medicareEnrolled: false,
    ssiRecipient: false,
    categoricallyEligible: false,
    ssnVerified: true,
    guardianConsentPresent: false,
    isPhiladelphiaResident: 'unset',
    isOwnerOccupied: 'unset',
    isPhiladelphiaBusiness: 'unset',
    businessGrossReceiptsAnnual: '',
    ...NO_EXPEDITED_SNAP_ANSWERS,
  };
}

function fromTriState(val: TriState): boolean | null {
  if (val === 'yes') return true;
  if (val === 'no') return false;
  return null;
}

function jurisdictionMatchesScope(
  jurisdictionCode: string,
  programScope: string,
): boolean {
  if (!programScope || programScope === 'US') return true;
  return (
    jurisdictionCode === programScope ||
    jurisdictionCode.startsWith(`${programScope}-`)
  );
}

export function ApplyPage({initialProgramCode}: {initialProgramCode?: string}) {
  const catalog = useRemote(signal => api.eligibilityPrograms(signal), []);
  const programs = useMemo(
    () => catalog.data?.programs ?? [],
    [catalog.data?.programs],
  );
  const jurisdictions = useMemo(
    () => catalog.data?.jurisdictions ?? [],
    [catalog.data?.jurisdictions],
  );
  const instanceScope = catalog.data?.instanceScope || null;
  const agencyUnconfigured = Boolean(catalog.data && !instanceScope?.agencyKey);
  const demonstration = Boolean(instanceScope?.demonstration);
  useEffect(() => {
    if (demonstration)
      document.title = 'Try applying for benefits | Demonstration';
  }, [demonstration]);
  const applicationReady =
    !catalog.loading && !catalog.error && !agencyUnconfigured;

  const activeSingleProgram = useMemo(() => {
    if (!initialProgramCode) return null;
    const upper = decodeURIComponent(initialProgramCode).trim().toUpperCase();
    return (
      programs.find(p => p.code === upper || p.key.toUpperCase() === upper) ||
      null
    );
  }, [initialProgramCode, programs]);

  const isSingleMode = Boolean(initialProgramCode);
  const [answers, setAnswers] = useState<ScreeningAnswers>(defaultAnswers);
  const [step, setStep] = useState<'screen' | 'apply' | 'submitted'>('screen');
  const [screeningBusy, setScreeningBusy] = useState(false);
  const [screenData, setScreenData] = useState<PublicScreenResponse | null>(
    null,
  );
  const [selectedPrograms, setSelectedPrograms] = useState<string[]>([]);
  const [applicantName, setApplicantName] = useState('');
  const [contactMethod, setContactMethod] = useState<
    'email' | 'phone' | 'mail' | 'none'
  >('email');
  const [contactValue, setContactValue] = useState('');
  const [attestationAccepted, setAttestationAccepted] = useState(false);
  const [attestationSignedBy, setAttestationSignedBy] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] =
    useState<SubmittedBenefitApplication | null>(null);
  const [programSearch, setProgramSearch] = useState('');
  const [error, setError] = useState('');

  // Align jurisdiction to a locked white-label instance or jurisdiction-specific single program.
  useEffect(() => {
    if (instanceScope?.locked && instanceScope.jurisdictionCode) {
      setAnswers(prev =>
        jurisdictions.some(j => j.code === prev.jurisdictionCode)
          ? prev
          : {...prev, jurisdictionCode: instanceScope.jurisdictionCode!},
      );
    }
  }, [instanceScope?.locked, instanceScope?.jurisdictionCode, jurisdictions]);

  useEffect(() => {
    if (activeSingleProgram) {
      if (
        !instanceScope?.locked &&
        activeSingleProgram.jurisdictionScope &&
        activeSingleProgram.jurisdictionScope !== 'US'
      ) {
        setAnswers(prev =>
          prev.jurisdictionCode === 'US'
            ? {...prev, jurisdictionCode: activeSingleProgram.jurisdictionScope}
            : prev,
        );
      }
      setSelectedPrograms([activeSingleProgram.code]);
    }
    setStep('screen');
    setScreenData(null);
    setSubmitted(null);
    setError('');
  }, [activeSingleProgram, initialProgramCode, instanceScope?.locked]);

  function buildProfilePayload(): ApplicationProfile | null {
    const num = (
      raw: string,
      label: string,
      integer = false,
    ): number | null => {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0 || (integer && !Number.isInteger(n))) {
        setError(
          `${label} must be a valid non-negative ${integer ? 'whole number' : 'amount'}.`,
        );
        return null;
      }
      return n;
    };
    const householdSize = num(answers.householdSize, 'Household size', true);
    const applicantAge = num(answers.applicantAge, 'Applicant age', true);
    const qualifyingChildren = num(
      answers.qualifyingChildren,
      'Qualifying children',
      true,
    );
    const monthlyEarnedIncome = num(
      answers.monthlyEarnedIncome,
      'Monthly earned income',
    );
    const monthlyUnearnedIncome = num(
      answers.monthlyUnearnedIncome,
      'Monthly unearned income',
    );
    const countableResources = num(
      answers.countableResources,
      'Countable resources',
    );
    const dependentCareExpenses = num(
      answers.dependentCareExpenses,
      'Dependent care expenses',
    );
    const medicalExpenses = num(answers.medicalExpenses, 'Medical expenses');
    const rentOrMortgage = num(answers.rentOrMortgage, 'Rent or mortgage');
    const utilityCosts = num(utilityCostsOf(answers), 'Utility bills');
    const investmentIncomeAnnual = num(
      answers.investmentIncomeAnnual,
      'Annual investment income',
    );
    if (
      householdSize === null ||
      applicantAge === null ||
      qualifyingChildren === null ||
      monthlyEarnedIncome === null ||
      monthlyUnearnedIncome === null ||
      countableResources === null ||
      dependentCareExpenses === null ||
      medicalExpenses === null ||
      rentOrMortgage === null ||
      utilityCosts === null ||
      investmentIncomeAnnual === null
    ) {
      return null;
    }
    if (householdSize < 1 || householdSize > 20) {
      setError('Household size must be between 1 and 20.');
      return null;
    }
    let businessGrossReceiptsAnnual: number | null = null;
    if (answers.businessGrossReceiptsAnnual.trim() !== '') {
      const parsed = num(
        answers.businessGrossReceiptsAnnual,
        'Annual business gross receipts',
      );
      if (parsed === null) return null;
      businessGrossReceiptsAnnual = parsed;
    }
    return {
      jurisdictionCode: answers.jurisdictionCode,
      pathway: answers.pathway,
      medicaidCategory: answers.medicaidCategory,
      householdSize,
      applicantAge,
      qualifyingChildren,
      monthlyEarnedIncome,
      monthlyUnearnedIncome,
      countableResources,
      dependentCareExpenses,
      medicalExpenses,
      shelterCosts: rentOrMortgage + utilityCosts,
      utilityCosts,
      utilityBills: answers.utilityBills,
      farmWork: answers.farmWork,
      investmentIncomeAnnual,
      hasMinorChild: answers.hasMinorChild,
      isPregnant: answers.isPregnant,
      hasDisability: answers.hasDisability,
      medicareEnrolled: answers.medicareEnrolled,
      ssiRecipient: answers.ssiRecipient,
      categoricallyEligible: answers.categoricallyEligible,
      ssnVerified: answers.ssnVerified,
      guardianConsentPresent: answers.guardianConsentPresent,
      isPhiladelphiaResident: fromTriState(answers.isPhiladelphiaResident),
      isOwnerOccupied: fromTriState(answers.isOwnerOccupied),
      isPhiladelphiaBusiness: fromTriState(answers.isPhiladelphiaBusiness),
      businessGrossReceiptsAnnual,
    };
  }

  async function runBriefScreening(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const profile = buildProfilePayload();
    if (!profile) return;

    setScreeningBusy(true);
    try {
      const programCodes = activeSingleProgram
        ? [activeSingleProgram.code]
        : undefined;
      const result = await api.publicEligibilityScreen({profile, programCodes});
      setScreenData(result);
      if (activeSingleProgram) {
        setSelectedPrograms([activeSingleProgram.code]);
      } else {
        const eligibleCodes = result.results
          .filter(
            r =>
              r.outcome === 'eligible' ||
              r.outcome === 'additional_info_needed',
          )
          .map(r => r.programCode);
        setSelectedPrograms(
          eligibleCodes.length > 0
            ? eligibleCodes
            : result.results.slice(0, 1).map(r => r.programCode),
        );
      }
      setStep('apply');
    } catch (err) {
      setError(responseError(err));
    } finally {
      setScreeningBusy(false);
    }
  }

  function toggleProgram(code: string) {
    setSelectedPrograms(prev =>
      prev.includes(code)
        ? prev.filter(item => item !== code)
        : [...prev, code],
    );
  }

  async function submitApplication(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const profile = buildProfilePayload();
    if (!profile) return;
    if (selectedPrograms.length === 0) {
      setError('Select at least one program to include in your application.');
      return;
    }
    if (demonstration) {
      // The last step stays in the browser, so nothing is sent or saved.
      setSubmitted({
        id: 'Demonstration',
        caseId: 'Not saved',
        applicationKind:
          selectedPrograms.length === 1 ? 'single_program' : 'multi_benefit',
        selectedPrograms,
        jurisdictionCode: answers.jurisdictionCode,
        preferredContactMethod: 'none',
        status: 'demonstration',
        screeningResults: (screenData?.results ?? []).filter(r =>
          selectedPrograms.includes(r.programCode),
        ),
        submittedAt: new Date().toISOString(),
      });
      setStep('submitted');
      return;
    }
    if (!applicantName.trim()) {
      setError('Enter your full name.');
      return;
    }
    if (contactMethod !== 'none' && !contactValue.trim()) {
      setError(
        'Enter your contact information for the selected contact method.',
      );
      return;
    }
    if (!attestationAccepted) {
      setError('Confirm the attestation before submitting your application.');
      return;
    }
    if (!attestationSignedBy.trim()) {
      setError('Type your full name to sign the application.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.submitPublicApplication({
        applicationKind:
          isSingleMode && selectedPrograms.length === 1
            ? 'single_program'
            : 'multi_benefit',
        selectedPrograms,
        profile,
        applicantName: applicantName.trim(),
        preferredContactMethod: contactMethod,
        ...(contactMethod !== 'none'
          ? {contactValue: contactValue.trim()}
          : {}),
        attestationAccepted: true,
        attestationSignedBy: attestationSignedBy.trim(),
      });
      setSubmitted(res.application);
      setStep('submitted');
    } catch (err) {
      setError(responseError(err));
    } finally {
      setSubmitting(false);
    }
  }

  const jurisdictionPrograms = useMemo(
    () =>
      programs.filter(p =>
        jurisdictionMatchesScope(answers.jurisdictionCode, p.jurisdictionScope),
      ),
    [programs, answers.jurisdictionCode],
  );

  const filteredDirectory = useMemo(() => {
    const q = programSearch.trim().toLowerCase();
    if (!q) return jurisdictionPrograms;
    return jurisdictionPrograms.filter(
      p =>
        p.code.toLowerCase().includes(q) ||
        p.label.toLowerCase().includes(q) ||
        p.fullName.toLowerCase().includes(q) ||
        p.agency.toLowerCase().includes(q) ||
        p.jurisdictionScope.toLowerCase().includes(q),
    );
  }, [jurisdictionPrograms, programSearch]);

  const singleEngine = activeSingleProgram?.ruleEngine || null;
  const noIncomeTestSingle =
    singleEngine === 'z3_phl_city_id' || singleEngine === 'z3_phl_homestead';
  const businessOnlySingle = singleEngine === 'z3_phl_birt_exempt';
  const showIncomeFields = !noIncomeTestSingle && !businessOnlySingle;
  const showResourceField =
    !noIncomeTestSingle &&
    !businessOnlySingle &&
    (!activeSingleProgram ||
      singleEngine === 'z3_medicaid' ||
      singleEngine === 'z3_ssi' ||
      singleEngine === 'z3_snap');
  const showShelterField = !activeSingleProgram
    ? jurisdictionPrograms.some(p => p.ruleEngine === 'z3_snap')
    : singleEngine === 'z3_snap';
  const showHouseholdCircumstances = !noIncomeTestSingle && !businessOnlySingle;
  const hasPhlProgramInScope = jurisdictionPrograms.some(
    p => p.jurisdictionScope === 'US-PA-PHL',
  );
  const showPhiladelphiaFields =
    answers.jurisdictionCode === 'US-PA-PHL' &&
    hasPhlProgramInScope &&
    (!activeSingleProgram ||
      activeSingleProgram.jurisdictionScope === 'US-PA-PHL');
  const jurisdictionLockedToSingle = Boolean(
    instanceScope?.locked && jurisdictions.length <= 1,
  );

  return (
    <>
      <PageIntro
        eyebrow={
          catalog.loading
            ? 'No sign-in required'
            : agencyUnconfigured
              ? 'Agency setup required'
              : demonstration
                ? 'Demonstration · made-up agency'
                : isSingleMode
                  ? 'Individual program application · no sign-in required'
                  : 'Multi-benefit application · no sign-in required'
        }
        title={
          agencyUnconfigured
            ? 'Applications unavailable'
            : demonstration
              ? activeSingleProgram
                ? `Try applying for ${activeSingleProgram.label}`
                : 'Try applying for benefits'
              : activeSingleProgram
                ? `Apply for ${activeSingleProgram.label}`
                : 'Apply for benefits'
        }
        actions={
          isSingleMode && !catalog.loading ? (
            <Link
              className="usa-button usa-button--outline"
              href="/apply"
              data-testid="link-switch-multi-benefit"
            >
              {demonstration
                ? 'Try several programs instead'
                : 'Apply for multiple programs instead'}
            </Link>
          ) : undefined
        }
      >
        {catalog.loading
          ? 'Loading the programs you can check here.'
          : agencyUnconfigured
            ? 'This portal is not connected to a benefits agency yet. It will not collect or save household information until an agency completes setup.'
            : demonstration
              ? `See how a resident would apply to the ${instanceScope?.agencyName}. Answer a few household questions once and check several programs together.`
              : activeSingleProgram
                ? `${activeSingleProgram.fullName} (${activeSingleProgram.authority}). Answer a few household questions once to verify eligibility with our live rules engine and submit your application directly on this site.`
                : 'Start with a brief household screening that carries every answer straight into your multi-benefit application — no re-typing, and you can submit directly on this site across all applicable programs.'}
      </PageIntro>

      {demonstration && (
        <Notice tone="warning" testId="status-public-apply-demonstration">
          <strong>
            This is a demonstration, so you cannot apply for benefits here.
          </strong>{' '}
          {instanceScope?.jurisdictionName} and its agency are made up. Use
          made-up answers. Nothing you enter is saved or sent to an agency. To
          apply for real, visit{' '}
          <a href="https://www.usa.gov/benefits">USA.gov benefits</a>.
        </Notice>
      )}

      {error && (
        <Notice tone="error" testId="status-public-apply-error">
          {error}
        </Notice>
      )}

      {isSingleMode && !catalog.loading && !activeSingleProgram && (
        <Notice tone="error" testId="status-unknown-program">
          We could not find program {initialProgramCode}. Choose a program from
          the list below or start a multi-benefit application.
        </Notice>
      )}

      {agencyUnconfigured && (
        <Notice tone="warning" testId="status-public-apply-unavailable">
          This service cannot accept or save applications until an agency is
          configured. No household information will be collected here.
        </Notice>
      )}

      {applicationReady && step === 'screen' && (
        <Panel
          title={
            activeSingleProgram
              ? `Step 1 of 2 · Household details for ${activeSingleProgram.label}`
              : 'Step 1 of 2 · Brief screening (entered once)'
          }
          subtitle={
            demonstration
              ? 'The rules engine checks these answers and carries them to the next step. It uses federal figures in effect on October 1, 2026.'
              : 'Your answers here check eligibility with the live Z3 rules engine and carry straight into your application with no duplicate entry.'
          }
          testId="panel-public-screening"
        >
          <form
            onSubmit={runBriefScreening}
            className="form-grid"
            data-testid="form-public-screening"
          >
            {jurisdictionLockedToSingle ? (
              <Field
                label="Agency jurisdiction"
                hint="This site is configured exclusively for this jurisdiction."
              >
                <input
                  value={`${instanceScope?.jurisdictionName || answers.jurisdictionCode} (${answers.jurisdictionCode})`}
                  readOnly
                  aria-readonly="true"
                  data-testid="input-public-jurisdiction-locked"
                />
              </Field>
            ) : (
              <Field
                label="Where you live (jurisdiction)"
                hint={
                  instanceScope?.locked
                    ? `Scoped to ${instanceScope.jurisdictionName || instanceScope.jurisdictionCode} and its local units.`
                    : 'Includes federal baseline, states, districts, and municipalities.'
                }
              >
                <select
                  value={answers.jurisdictionCode}
                  onChange={e =>
                    setAnswers(a => ({...a, jurisdictionCode: e.target.value}))
                  }
                  data-testid="select-public-jurisdiction"
                >
                  {jurisdictions.length > 0 ? (
                    jurisdictions.map(j => (
                      <option key={j.code} value={j.code}>
                        {j.name} ({j.code})
                      </option>
                    ))
                  ) : (
                    <option value="US">United States (Federal Baseline)</option>
                  )}
                </select>
              </Field>
            )}

            {!businessOnlySingle && (
              <Field
                label="Household size"
                hint="Include yourself and household members (1 to 20)."
              >
                <input
                  type="number"
                  min="1"
                  max="20"
                  step="1"
                  value={answers.householdSize}
                  onChange={e =>
                    setAnswers(a => ({...a, householdSize: e.target.value}))
                  }
                  required
                  data-testid="input-public-household-size"
                />
              </Field>
            )}

            {!businessOnlySingle && (
              <Field label="Your age" hint="Whole number from 0 to 130.">
                <input
                  type="number"
                  min="0"
                  max="130"
                  step="1"
                  value={answers.applicantAge}
                  onChange={e =>
                    setAnswers(a => ({...a, applicantAge: e.target.value}))
                  }
                  required
                  data-testid="input-public-age"
                />
              </Field>
            )}

            {showIncomeFields && (
              <>
                <Field
                  label="Qualifying children in household"
                  hint="Whole number from 0 to 20."
                >
                  <input
                    type="number"
                    min="0"
                    max="20"
                    step="1"
                    value={answers.qualifyingChildren}
                    onChange={e =>
                      setAnswers(a => ({
                        ...a,
                        qualifyingChildren: e.target.value,
                      }))
                    }
                    required
                    data-testid="input-public-children"
                  />
                </Field>

                <Field
                  label="Monthly earned income ($)"
                  hint="Wages or self-employment before taxes."
                >
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={answers.monthlyEarnedIncome}
                    onChange={e =>
                      setAnswers(a => ({
                        ...a,
                        monthlyEarnedIncome: e.target.value,
                      }))
                    }
                    required
                    data-testid="input-public-earned-income"
                  />
                </Field>

                <Field
                  label="Monthly unearned income ($)"
                  hint="Social Security, unemployment, child support, etc."
                >
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={answers.monthlyUnearnedIncome}
                    onChange={e =>
                      setAnswers(a => ({
                        ...a,
                        monthlyUnearnedIncome: e.target.value,
                      }))
                    }
                    required
                    data-testid="input-public-unearned-income"
                  />
                </Field>
              </>
            )}

            {showResourceField && (
              <Field
                label="Countable resources ($)"
                hint={
                  answers.jurisdictionCode === 'US-CA'
                    ? 'California counts assets again for Non-MAGI Medicaid as of January 1, 2026: up to $130,000 for one person or $195,000 for two.'
                    : 'Cash, checking, or savings (used for Non-MAGI & SNAP where applicable).'
                }
              >
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={answers.countableResources}
                  onChange={e =>
                    setAnswers(a => ({
                      ...a,
                      countableResources: e.target.value,
                    }))
                  }
                  required
                  data-testid="input-public-resources"
                />
              </Field>
            )}

            {showShelterField && (
              <Field
                label="Monthly rent or mortgage ($)"
                hint="Include property tax and home insurance. Leave out utility bills."
              >
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={answers.rentOrMortgage}
                  onChange={e =>
                    setAnswers(a => ({...a, rentOrMortgage: e.target.value}))
                  }
                  required
                  data-testid="input-public-shelter"
                />
              </Field>
            )}

            {showShelterField && (
              <ExpeditedSnapQuestions
                answers={answers}
                farmWorkQuestion={catalog.data?.farmWorkQuestion ?? null}
                onChange={change => setAnswers(a => ({...a, ...change}))}
              />
            )}

            {showHouseholdCircumstances && (
              <fieldset className="usa-fieldset app-field wide">
                <legend className="usa-legend">Household circumstances</legend>
                <div className="form-grid" style={{marginTop: 6}}>
                  <Check
                    checked={answers.hasMinorChild}
                    onChange={e =>
                      setAnswers(a => ({
                        ...a,
                        hasMinorChild: e.target.checked,
                      }))
                    }
                    data-testid="checkbox-public-minor-child"
                  >
                    Minor child lives in the home
                  </Check>
                  <Check
                    checked={answers.isPregnant}
                    onChange={e =>
                      setAnswers(a => ({...a, isPregnant: e.target.checked}))
                    }
                    data-testid="checkbox-public-pregnant"
                  >
                    Someone in the household is pregnant
                  </Check>
                  <Check
                    checked={answers.hasDisability}
                    onChange={e =>
                      setAnswers(a => ({
                        ...a,
                        hasDisability: e.target.checked,
                      }))
                    }
                    data-testid="checkbox-public-disability"
                  >
                    Disability
                  </Check>
                  <Check
                    checked={answers.medicareEnrolled}
                    onChange={e =>
                      setAnswers(a => ({
                        ...a,
                        medicareEnrolled: e.target.checked,
                      }))
                    }
                    data-testid="checkbox-public-medicare"
                  >
                    Enrolled in Medicare
                  </Check>
                  <Check
                    checked={answers.ssiRecipient}
                    onChange={e =>
                      setAnswers(a => ({
                        ...a,
                        ssiRecipient: e.target.checked,
                      }))
                    }
                    data-testid="checkbox-public-ssi"
                  >
                    Receives SSI
                  </Check>
                </div>
              </fieldset>
            )}

            {showPhiladelphiaFields && (
              <div className="wide report-detail">
                <h3>Philadelphia local program details</h3>
                <div className="form-grid" style={{marginTop: 10}}>
                  <Field label="Philadelphia resident">
                    <select
                      value={answers.isPhiladelphiaResident}
                      onChange={e =>
                        setAnswers(a => ({
                          ...a,
                          isPhiladelphiaResident: e.target.value as TriState,
                        }))
                      }
                      data-testid="select-public-phl-resident"
                    >
                      <option value="unset">Not specified</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </Field>
                  <Field label="Own and occupy your home (Homestead)">
                    <select
                      value={answers.isOwnerOccupied}
                      onChange={e =>
                        setAnswers(a => ({
                          ...a,
                          isOwnerOccupied: e.target.value as TriState,
                        }))
                      }
                      data-testid="select-public-owner-occupied"
                    >
                      <option value="unset">Not specified</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </Field>
                  <Field label="Operate a Philadelphia business (BIRT)">
                    <select
                      value={answers.isPhiladelphiaBusiness}
                      onChange={e =>
                        setAnswers(a => ({
                          ...a,
                          isPhiladelphiaBusiness: e.target.value as TriState,
                        }))
                      }
                      data-testid="select-public-phl-business"
                    >
                      <option value="unset">Not specified</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </Field>
                  <Field label="Annual business gross receipts ($)">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={answers.businessGrossReceiptsAnnual}
                      onChange={e =>
                        setAnswers(a => ({
                          ...a,
                          businessGrossReceiptsAnnual: e.target.value,
                        }))
                      }
                      data-testid="input-public-business-receipts"
                    />
                  </Field>
                </div>
              </div>
            )}

            <div className="wide">
              <button
                type="submit"
                className="usa-button"
                disabled={screeningBusy}
                data-testid="button-public-screen-continue"
              >
                {screeningBusy
                  ? 'Checking eligibility…'
                  : 'Check eligibility & continue to application'}
              </button>
            </div>
          </form>
        </Panel>
      )}

      {applicationReady && step === 'apply' && screenData && (
        <div className="stack">
          <Panel
            title="Your carried-over household details"
            subtitle="Already captured from Step 1 — you do not need to re-enter any of these fields."
            action={
              <button
                type="button"
                className="usa-button usa-button--outline"
                onClick={() => setStep('screen')}
                data-testid="button-edit-screening-answers"
              >
                Edit answers
              </button>
            }
          >
            <div className="report-meta" data-testid="summary-carried-answers">
              <span>
                Jurisdiction: <strong>{screenData.jurisdictionCode}</strong>
              </span>
              <span>
                Household size: <strong>{answers.householdSize}</strong>
              </span>
              <span>
                Age: <strong>{answers.applicantAge}</strong>
              </span>
              <span>
                Monthly earned: <strong>${answers.monthlyEarnedIncome}</strong>
              </span>
              <span>
                Monthly unearned:{' '}
                <strong>${answers.monthlyUnearnedIncome}</strong>
              </span>
              <span>
                Resources: <strong>${answers.countableResources}</strong>
              </span>
              <span>
                Rule package:{' '}
                <span className="mono">{screenData.rulePackageVersion}</span>
              </span>
            </div>
          </Panel>

          <Panel
            title={
              demonstration
                ? `Step 2 of 2 · See the results (${screenData.eligibleCount} likely eligible of ${screenData.evaluatedCount} checked)`
                : isSingleMode && activeSingleProgram
                  ? `Step 2 of 2 · Complete your ${activeSingleProgram.label} application`
                  : `Step 2 of 2 · Select programs and submit (${screenData.eligibleCount} likely eligible of ${screenData.evaluatedCount} checked)`
            }
            subtitle={
              demonstration
                ? 'Choose the programs to include. The likely ones are already selected.'
                : 'Every program checked below is included in your single direct submission. Eligible programs are pre-selected for you.'
            }
            testId="panel-public-application-step"
          >
            <form
              onSubmit={submitApplication}
              className="stack"
              data-testid="form-public-application"
            >
              <div
                className="list-cards"
                data-testid="list-public-screen-results"
              >
                {screenData.results.map(res => {
                  const checked = selectedPrograms.includes(res.programCode);
                  return (
                    <Card
                      key={res.programCode}
                      data-testid={`card-public-program-${res.programCode}`}
                    >
                      <div className="report-top">
                        <Check
                          checked={checked}
                          onChange={() => toggleProgram(res.programCode)}
                          data-testid={`checkbox-apply-${res.programCode}`}
                        >
                          <strong>
                            {res.label} — {res.fullName}
                          </strong>
                        </Check>
                        <span
                          className={tagClass(outcomeBadgeClass(res.outcome))}
                        >
                          {formatOutcomeLabel(res.outcome)}
                        </span>
                      </div>
                      <p style={{marginTop: 8, marginBottom: 6}}>
                        {res.summary}
                      </p>
                      <ExpeditedSnapNote result={res} />
                      <div className="report-meta">
                        <span>{res.agency}</span>
                        <span>{res.authority}</span>
                        <span>
                          {res.z3Verified
                            ? 'Z3 proof verified'
                            : demonstration
                              ? 'Income and household check'
                              : 'Agency review'}
                        </span>
                        {!isSingleMode && (
                          <Link
                            href={`/apply/${encodeURIComponent(res.programCode)}`}
                          >
                            {demonstration ? 'Try' : 'Apply for'} {res.label}{' '}
                            only
                          </Link>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>

              <div className="form-grid" style={{marginTop: 12}}>
                {demonstration ? (
                  <p className="wide" data-testid="text-demonstration-identity">
                    A real application would now ask for a name, contact details
                    and a signature. This demonstration skips them.
                  </p>
                ) : (
                  <>
                    <Field label="Applicant full name" wide>
                      <input
                        value={applicantName}
                        onChange={e => setApplicantName(e.target.value)}
                        maxLength={120}
                        required
                        data-testid="input-applicant-name"
                      />
                    </Field>

                    <Field label="Preferred contact method">
                      <select
                        value={contactMethod}
                        onChange={e =>
                          setContactMethod(
                            e.target.value as typeof contactMethod,
                          )
                        }
                        data-testid="select-contact-method"
                      >
                        <option value="email">Email</option>
                        <option value="phone">Phone / SMS</option>
                        <option value="mail">Postal mail</option>
                        <option value="none">No follow-up contact</option>
                      </select>
                    </Field>

                    {contactMethod !== 'none' && (
                      <Field
                        label={
                          contactMethod === 'email'
                            ? 'Email address'
                            : contactMethod === 'phone'
                              ? 'Phone number'
                              : 'Mailing address'
                        }
                      >
                        <input
                          value={contactValue}
                          onChange={e => setContactValue(e.target.value)}
                          maxLength={200}
                          required
                          data-testid="input-contact-value"
                        />
                      </Field>
                    )}

                    <div className="wide">
                      <Check
                        checked={attestationAccepted}
                        onChange={e => setAttestationAccepted(e.target.checked)}
                        data-testid="checkbox-attestation"
                      >
                        I declare that the information provided in this
                        application is true and complete to the best of my
                        knowledge, and I authorize the agency to check
                        agency-held records first to verify eligibility.
                      </Check>
                    </div>

                    <Field
                      label="Electronic signature (type your full name)"
                      wide
                    >
                      <input
                        value={attestationSignedBy}
                        onChange={e => setAttestationSignedBy(e.target.value)}
                        maxLength={120}
                        required
                        data-testid="input-attestation-signature"
                      />
                    </Field>
                  </>
                )}

                <div className="wide">
                  <button
                    type="submit"
                    className="usa-button"
                    disabled={submitting || selectedPrograms.length === 0}
                    data-testid="button-submit-public-application"
                  >
                    {submitting
                      ? 'Submitting application…'
                      : `${demonstration ? 'Finish the demonstration' : 'Submit application'} (${selectedPrograms.length} ${selectedPrograms.length === 1 ? 'program' : 'programs'})`}
                  </button>
                </div>
              </div>
            </form>
          </Panel>
        </div>
      )}

      {applicationReady && step === 'submitted' && submitted && (
        <Panel
          title={
            demonstration
              ? 'Demonstration finished'
              : `Application submitted · ${submitted.id}`
          }
          subtitle={
            demonstration
              ? 'At a real agency, staff would now see these answers and results.'
              : 'Your household details and Z3 eligibility findings have been filed directly with the agency for review.'
          }
          testId="panel-public-application-receipt"
        >
          {demonstration ? (
            <Notice tone="success" testId="status-demonstration-finished">
              You did not apply for benefits, and nothing was saved.
            </Notice>
          ) : (
            <>
              <Notice
                tone="success"
                testId="status-public-application-submitted"
              >
                Application {submitted.id} was received on{' '}
                <DateText value={submitted.submittedAt} /> under case number{' '}
                <strong className="mono">{submitted.caseId}</strong>.
              </Notice>

              <div className="integrity-grid" style={{marginTop: 16}}>
                <div className="integrity-card">
                  <span>Case number</span>
                  <strong className="mono" data-testid="text-submitted-case-id">
                    {submitted.caseId}
                  </strong>
                  <p>
                    Keep this number for agency follow-up and consent sharing.
                  </p>
                </div>
                <div className="integrity-card">
                  <span>Programs filed</span>
                  <strong>{submitted.selectedPrograms.length}</strong>
                  <p>{submitted.selectedPrograms.join(', ')}</p>
                </div>
              </div>
            </>
          )}

          <ExpeditedSnapNotice
            application={submitted}
            demonstration={demonstration}
          />

          <div className="list-cards" style={{marginTop: 16}}>
            {submitted.screeningResults.map(res => (
              <Card key={res.programCode}>
                <div className="report-top">
                  <h3>
                    {res.label} — {res.fullName}
                  </h3>
                  <span className={tagClass(outcomeBadgeClass(res.outcome))}>
                    {formatOutcomeLabel(res.outcome)}
                  </span>
                </div>
                <p>{res.summary}</p>
                <p className="text-base-dark font-sans-3xs">
                  {res.agency} · {res.authority}
                </p>
              </Card>
            ))}
          </div>

          <div className="decision-actions">
            <button
              type="button"
              className="usa-button usa-button--outline"
              onClick={() => {
                setStep('screen');
                setSubmitted(null);
                setScreenData(null);
                setApplicantName('');
                setContactValue('');
                setAttestationAccepted(false);
                setAttestationSignedBy('');
              }}
              data-testid="button-start-another-application"
            >
              {demonstration
                ? 'Try different answers'
                : 'Start another application'}
            </button>
          </div>
        </Panel>
      )}

      <Panel
        title={
          catalog.loading || agencyUnconfigured
            ? 'Available programs'
            : demonstration
              ? 'Try one program'
              : 'Apply for an individual program'
        }
        subtitle={
          catalog.loading
            ? 'Loading programs.'
            : agencyUnconfigured
              ? `Showing ${jurisdictionPrograms.length} programs for ${answers.jurisdictionCode}. Application workflows require agency setup.`
              : demonstration
                ? `${jurisdictionPrograms.length} programs in this demonstration.`
                : `Showing ${jurisdictionPrograms.length} programs offered for ${answers.jurisdictionCode} — out-of-jurisdiction programs are hidden automatically.`
        }
        testId="panel-individual-program-workflows"
      >
        <div className="toolbar">
          <Field label="Find a program">
            <input
              id="public-program-search"
              value={programSearch}
              onChange={e => setProgramSearch(e.target.value)}
              placeholder="Medicaid, SNAP, CHIP, VITA, Homestead…"
              data-testid="input-public-program-search"
            />
          </Field>
          <span className="text-base-dark font-sans-3xs">
            {filteredDirectory.length}{' '}
            {filteredDirectory.length === 1 ? 'program' : 'programs'} available
          </span>
        </div>

        {catalog.loading ? (
          <Loading label="Loading programs" />
        ) : catalog.error ? (
          <ErrorState message={catalog.error} retry={catalog.reload} />
        ) : filteredDirectory.length === 0 ? (
          <Empty title="No matching programs" />
        ) : (
          <div className="usa-table-container--scrollable" tabIndex={0}>
            <table
              className="usa-table usa-table--borderless"
              data-testid="table-public-program-workflows"
            >
              <thead>
                <tr>
                  <th>Program</th>
                  <th>Agency</th>
                  <th>Jurisdiction</th>
                  <th>Authority</th>
                  <th>
                    {agencyUnconfigured ? 'Availability' : 'Direct workflow'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredDirectory.map(p => (
                  <tr key={p.code} data-testid={`row-public-program-${p.code}`}>
                    <td>
                      <strong>{p.label}</strong>
                      <div className="text-base-dark font-sans-3xs">
                        {p.fullName}
                      </div>
                    </td>
                    <td>{p.agency}</td>
                    <td className="mono">{p.jurisdictionScope}</td>
                    <td>{p.authority}</td>
                    <td>
                      {agencyUnconfigured ? (
                        'Requires agency setup'
                      ) : (
                        <Link
                          className="usa-button usa-button--outline"
                          href={`/apply/${encodeURIComponent(p.code)}`}
                          data-testid={`link-apply-program-${p.code}`}
                        >
                          {demonstration
                            ? 'Try this program'
                            : 'Apply directly'}
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
