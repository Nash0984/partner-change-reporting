import {useEffect, useMemo, useState} from 'react';
import {Link} from 'wouter';
import {
  api,
  formatStaffRole,
  staffHasProgramAccess,
  type ActiveAdminExclusion,
  type EligibilityDetermination,
  type EligibilityPathway,
  type EligibilityProfile,
  type MedicaidCategory,
  type StaffUser,
} from '../api';
import {
  breakAfter,
  ConfirmDialog,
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
} from '../components';
import {caseIdValid, responseError, useRemote} from '../useRemote';
import {DeterminationCard} from './EligibilityShared';
import {ExpeditedSnapDeadline} from './ExpeditedSnap';

const MEDICAID_CATEGORIES: Array<{value: MedicaidCategory; label: string}> = [
  {value: 'adult_expansion', label: 'Adult expansion (MAGI)'},
  {value: 'pregnant', label: 'Pregnant individual'},
  {value: 'child', label: 'Child under 19'},
  {value: 'parent_caretaker', label: 'Parent or caretaker relative'},
  {value: 'aged', label: 'Aged (65 or older, Non-MAGI)'},
  {value: 'blind', label: 'Blind (Non-MAGI)'},
  {value: 'disabled', label: 'Disabled (Non-MAGI)'},
  {value: 'ssi_linked', label: 'SSI-linked Medicaid'},
  {value: 'mandatory_other', label: 'Other mandatory Medicaid group'},
];

type TriState = 'unset' | 'yes' | 'no';

type ProfileFormState = {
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
  shelterCosts: string;
  investmentIncomeAnnual: string;
  hasMinorChild: boolean;
  isPregnant: boolean;
  hasDisability: boolean;
  medicareEnrolled: boolean;
  ssiRecipient: boolean;
  mandatoryGroup: boolean;
  categoricallyEligible: boolean;
  ssnVerified: boolean;
  guardianConsentPresent: boolean;
  isPhiladelphiaResident: TriState;
  isOwnerOccupied: TriState;
  isPhiladelphiaBusiness: TriState;
  businessGrossReceiptsAnnual: string;
};

function toTriState(val: boolean | null | undefined): TriState {
  if (val === true) return 'yes';
  if (val === false) return 'no';
  return 'unset';
}

function fromTriState(val: TriState): boolean | null {
  if (val === 'yes') return true;
  if (val === 'no') return false;
  return null;
}

function emptyFormState(): ProfileFormState {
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
    shelterCosts: '0',
    investmentIncomeAnnual: '0',
    hasMinorChild: false,
    isPregnant: false,
    hasDisability: false,
    medicareEnrolled: false,
    ssiRecipient: false,
    mandatoryGroup: false,
    categoricallyEligible: false,
    ssnVerified: true,
    guardianConsentPresent: false,
    isPhiladelphiaResident: 'unset',
    isOwnerOccupied: 'unset',
    isPhiladelphiaBusiness: 'unset',
    businessGrossReceiptsAnnual: '',
  };
}

function profileToForm(profile: EligibilityProfile): ProfileFormState {
  return {
    jurisdictionCode: profile.jurisdictionCode,
    pathway: profile.pathway,
    medicaidCategory: profile.medicaidCategory,
    householdSize: String(profile.householdSize),
    applicantAge: String(profile.applicantAge),
    qualifyingChildren: String(profile.qualifyingChildren),
    monthlyEarnedIncome: String(profile.monthlyEarnedIncome),
    monthlyUnearnedIncome: String(profile.monthlyUnearnedIncome),
    countableResources: String(profile.countableResources),
    dependentCareExpenses: String(profile.dependentCareExpenses),
    medicalExpenses: String(profile.medicalExpenses),
    shelterCosts: String(profile.shelterCosts),
    investmentIncomeAnnual: String(profile.investmentIncomeAnnual),
    hasMinorChild: profile.hasMinorChild,
    isPregnant: profile.isPregnant,
    hasDisability: profile.hasDisability,
    medicareEnrolled: profile.medicareEnrolled,
    ssiRecipient: profile.ssiRecipient,
    mandatoryGroup: profile.mandatoryGroup,
    categoricallyEligible: profile.categoricallyEligible,
    ssnVerified: profile.ssnVerified,
    guardianConsentPresent: profile.guardianConsentPresent,
    isPhiladelphiaResident: toTriState(profile.isPhiladelphiaResident),
    isOwnerOccupied: toTriState(profile.isOwnerOccupied),
    isPhiladelphiaBusiness: toTriState(profile.isPhiladelphiaBusiness),
    businessGrossReceiptsAnnual:
      profile.businessGrossReceiptsAnnual === null ||
      profile.businessGrossReceiptsAnnual === undefined
        ? ''
        : String(profile.businessGrossReceiptsAnnual),
  };
}

function initialCaseFromSearch(): string {
  const raw =
    new URLSearchParams(window.location.search).get('caseId')?.trim() || '';
  return caseIdValid(raw) ? raw : '';
}

export function EligibilityPage({user}: {user: StaffUser}) {
  const catalog = useRemote(signal => api.eligibilityPrograms(signal), []);
  const initialCase = useMemo(() => initialCaseFromSearch(), []);
  const [entry, setEntry] = useState(initialCase);
  const [caseId, setCaseId] = useState(initialCase);
  const [validation, setValidation] = useState('');
  const [form, setForm] = useState<ProfileFormState>(emptyFormState);
  const [saving, setSaving] = useState(false);
  const [confirmingAnswers, setConfirmingAnswers] = useState(false);
  const [screening, setScreening] = useState(false);
  const [selectedProgram, setSelectedProgram] = useState('');
  const [catalogFilter, setCatalogFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [assignedOnly, setAssignedOnly] = useState(user.role !== 'admin');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pendingProfileVersionId, setPendingProfileVersionId] = useState<
    string | null
  >(null);
  const [latestScreen, setLatestScreen] = useState<{
    determination: EligibilityDetermination;
    adminExclusions: ActiveAdminExclusion[];
  } | null>(null);

  useEffect(() => {
    setPendingProfileVersionId(null);
  }, [caseId]);

  const profileRemote = useRemote(
    signal =>
      caseId ? api.eligibilityProfile(caseId, signal) : Promise.resolve(null),
    [caseId],
  );
  const applicationsRemote = useRemote(
    signal => api.staffApplications(signal),
    [],
  );

  const programs = useMemo(
    () => catalog.data?.programs ?? [],
    [catalog.data?.programs],
  );
  const jurisdictions = useMemo(
    () => catalog.data?.jurisdictions ?? [],
    [catalog.data?.jurisdictions],
  );

  const accessiblePrograms = useMemo(
    () => programs.filter(p => staffHasProgramAccess(user, p.key)),
    [programs, user],
  );

  const categories = useMemo(
    () =>
      Array.from(new Set(programs.map(p => p.category))).sort((a, b) =>
        a.localeCompare(b),
      ),
    [programs],
  );

  const filteredCatalog = useMemo(() => {
    const query = catalogFilter.trim().toLowerCase();
    return programs.filter(p => {
      if (assignedOnly && !staffHasProgramAccess(user, p.key)) return false;
      if (categoryFilter && p.category !== categoryFilter) return false;
      if (!query) return true;
      return (
        p.code.toLowerCase().includes(query) ||
        p.label.toLowerCase().includes(query) ||
        p.fullName.toLowerCase().includes(query) ||
        p.agency.toLowerCase().includes(query) ||
        p.jurisdictionScope.toLowerCase().includes(query)
      );
    });
  }, [programs, assignedOnly, categoryFilter, catalogFilter, user]);

  useEffect(() => {
    if (!selectedProgram && accessiblePrograms.length > 0) {
      const preferred =
        accessiblePrograms.find(p => p.code === 'MEDICAID') ||
        accessiblePrograms.find(p => p.code === 'SNAP') ||
        accessiblePrograms[0];
      setSelectedProgram(preferred.code);
    } else if (
      selectedProgram &&
      accessiblePrograms.length > 0 &&
      !accessiblePrograms.some(p => p.code === selectedProgram)
    ) {
      setSelectedProgram(accessiblePrograms[0].code);
    }
  }, [accessiblePrograms, selectedProgram]);

  useEffect(() => {
    if (!caseId) {
      setForm(emptyFormState());
      return;
    }
    if (profileRemote.data?.profile) {
      setForm(profileToForm(profileRemote.data.profile));
    } else if (profileRemote.data && profileRemote.data.profile === null) {
      setForm(emptyFormState());
    }
  }, [caseId, profileRemote.data]);

  function findCase(e: React.FormEvent) {
    e.preventDefault();
    const value = entry.trim();
    if (!caseIdValid(value)) {
      setValidation(
        'Enter a case number using 3 to 64 letters, numbers or dashes.',
      );
      return;
    }
    setValidation('');
    setMessage('');
    setError('');
    setLatestScreen(null);
    setCaseId(value);
  }

  function parseNonNegative(
    raw: string,
    label: string,
    integer = false,
  ): number | null {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || (integer && !Number.isInteger(n))) {
      setError(
        `${label} must be a valid non-negative ${integer ? 'whole number' : 'amount'}.`,
      );
      return null;
    }
    return n;
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!caseId) return;
    setMessage('');
    setError('');

    const householdSize = parseNonNegative(
      form.householdSize,
      'Household size',
      true,
    );
    const applicantAge = parseNonNegative(
      form.applicantAge,
      'Applicant age',
      true,
    );
    const qualifyingChildren = parseNonNegative(
      form.qualifyingChildren,
      'Qualifying children',
      true,
    );
    const monthlyEarnedIncome = parseNonNegative(
      form.monthlyEarnedIncome,
      'Monthly earned income',
    );
    const monthlyUnearnedIncome = parseNonNegative(
      form.monthlyUnearnedIncome,
      'Monthly unearned income',
    );
    const countableResources = parseNonNegative(
      form.countableResources,
      'Countable resources',
    );
    const dependentCareExpenses = parseNonNegative(
      form.dependentCareExpenses,
      'Dependent care expenses',
    );
    const medicalExpenses = parseNonNegative(
      form.medicalExpenses,
      'Medical expenses',
    );
    const shelterCosts = parseNonNegative(form.shelterCosts, 'Shelter costs');
    const investmentIncomeAnnual = parseNonNegative(
      form.investmentIncomeAnnual,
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
      shelterCosts === null ||
      investmentIncomeAnnual === null
    ) {
      return;
    }
    if (householdSize < 1 || householdSize > 20) {
      setError('Household size must be between 1 and 20.');
      return;
    }
    if (applicantAge > 130) {
      setError('Applicant age must be 130 or under.');
      return;
    }
    if (qualifyingChildren > 20) {
      setError('Qualifying children must be 20 or fewer.');
      return;
    }

    let businessGrossReceiptsAnnual: number | null = null;
    if (form.businessGrossReceiptsAnnual.trim() !== '') {
      const parsed = parseNonNegative(
        form.businessGrossReceiptsAnnual,
        'Annual business gross receipts',
      );
      if (parsed === null) return;
      businessGrossReceiptsAnnual = parsed;
    }

    setSaving(true);
    try {
      const result = await api.saveEligibilityProfile(caseId, {
        jurisdictionCode: form.jurisdictionCode,
        pathway: form.pathway,
        medicaidCategory: form.medicaidCategory,
        householdSize,
        applicantAge,
        qualifyingChildren,
        monthlyEarnedIncome,
        monthlyUnearnedIncome,
        countableResources,
        dependentCareExpenses,
        medicalExpenses,
        shelterCosts,
        investmentIncomeAnnual,
        hasMinorChild: form.hasMinorChild,
        isPregnant: form.isPregnant,
        hasDisability: form.hasDisability,
        medicareEnrolled: form.medicareEnrolled,
        ssiRecipient: form.ssiRecipient,
        mandatoryGroup: form.mandatoryGroup,
        categoricallyEligible: form.categoricallyEligible,
        ssnVerified: form.ssnVerified,
        guardianConsentPresent: form.guardianConsentPresent,
        isPhiladelphiaResident: fromTriState(form.isPhiladelphiaResident),
        isOwnerOccupied: fromTriState(form.isOwnerOccupied),
        isPhiladelphiaBusiness: fromTriState(form.isPhiladelphiaBusiness),
        businessGrossReceiptsAnnual,
      });
      if (result.profileConflict && result.pendingVersion) {
        setPendingProfileVersionId(result.pendingVersion.id);
        setMessage('');
      } else {
        setPendingProfileVersionId(null);
        setForm(profileToForm(result.profile));
        setMessage(`Eligibility profile saved for case ${caseId}.`);
        profileRemote.reload();
      }
    } catch (err) {
      setError(responseError(err));
    } finally {
      setSaving(false);
    }
  }

  /** Saves the applicant's answers unchanged, which makes them the agency's record. */
  async function confirmAnswers(profile: EligibilityProfile) {
    const facts: Partial<EligibilityProfile> = {...profile};
    for (const name of [
      'caseId',
      'updatedAt',
      'updatedBy',
      'selfReported',
    ] as const)
      delete facts[name];
    setMessage('');
    setError('');
    setSaving(true);
    try {
      await api.saveEligibilityProfile(caseId, facts);
      setMessage(
        `You checked the applicant’s answers. They are now the agency’s record for case ${caseId}.`,
      );
      profileRemote.reload();
    } catch (err) {
      setError(responseError(err));
    } finally {
      setSaving(false);
      setConfirmingAnswers(false);
    }
  }

  async function runScreenForProgram(programCodeToRun: string) {
    if (!caseId || !programCodeToRun) return;
    setError('');
    setMessage('');
    setSelectedProgram(programCodeToRun);
    setScreening(true);
    try {
      const res = await api.runExParteRenewal(caseId, {
        programCode: programCodeToRun,
        pathway: form.pathway,
        jurisdictionCode: form.jurisdictionCode,
      });
      setLatestScreen({
        determination: res.determination,
        adminExclusions: res.adminExclusions || [],
      });
      setMessage(
        `Z3 eligibility screening completed for ${res.determination.programCode} (${res.determination.id}).`,
      );
    } catch (err) {
      setError(responseError(err));
    } finally {
      setScreening(false);
    }
  }

  async function runScreen(e: React.FormEvent) {
    e.preventDefault();
    await runScreenForProgram(selectedProgram);
  }

  const savedProfile = profileRemote.data?.profile ?? null;
  const incomingApplications = applicationsRemote.data?.applications || [];

  return (
    <>
      <PageIntro
        eyebrow="Eligibility"
        title="Eligibility screening"
        actions={
          caseId ? (
            <Link
              className="usa-button usa-button--outline"
              href={`/staff/ex-parte?caseId=${encodeURIComponent(caseId)}`}
              data-testid="link-eligibility-to-ex-parte"
            >
              Open ex parte renewal
            </Link>
          ) : undefined
        }
      >
        Maintain agency-held case eligibility profiles and run program
        screenings with checked rules. Your{' '}
        {formatStaffRole(user.role).toLowerCase()} account can run screenings
        for{' '}
        {user.role === 'admin'
          ? 'all catalog programs.'
          : `${accessiblePrograms.length} assigned ${accessiblePrograms.length === 1 ? 'program' : 'programs'}.`}
      </PageIntro>

      {message && (
        <Notice tone="success" testId="status-eligibility-success">
          {message}
        </Notice>
      )}
      {pendingProfileVersionId && caseId && (
        <Notice tone="warning" testId="status-eligibility-pending-review">
          Edited profile version {pendingProfileVersionId} is saved and waiting
          for staff review. The prior active profile remains in effect until
          resolved.{' '}
          <Link
            href={`/staff/ex-parte?caseId=${encodeURIComponent(caseId)}`}
            data-testid="link-resolve-profile-conflict"
          >
            Review and resolve profile versions
          </Link>
        </Notice>
      )}
      {error && (
        <Notice tone="error" testId="status-eligibility-error">
          {error}
        </Notice>
      )}

      <Panel
        title="Find a case"
        subtitle="Enter the case number to load or record its agency eligibility profile."
      >
        <form
          className="toolbar"
          onSubmit={findCase}
          data-testid="form-eligibility-case-search"
        >
          <Field label="Case number">
            <input
              id="eligibility-case"
              value={entry}
              onChange={e => setEntry(e.target.value)}
              autoComplete="off"
              maxLength={64}
              required
              data-testid="input-eligibility-case"
            />
          </Field>
          <button
            className="usa-button"
            type="submit"
            data-testid="button-eligibility-search"
          >
            Load case
          </button>
        </form>
        {validation && <Notice tone="error">{validation}</Notice>}
      </Panel>

      {caseId && (
        <div className="stack" style={{marginTop: 18}}>
          <Panel
            title={`Case eligibility profile · ${caseId}`}
            subtitle={
              savedProfile
                ? savedProfile.selfReported
                  ? 'Last updated by the applicant'
                  : `Last updated by ${savedProfile.updatedBy?.replace(/^staff:/, '') || 'staff'}`
                : 'No saved profile was returned for this case yet. Enter verified agency facts below.'
            }
            action={
              <button
                type="button"
                className="usa-button usa-button--outline"
                onClick={profileRemote.reload}
                data-testid="button-refresh-profile"
              >
                Refresh
              </button>
            }
            testId="panel-eligibility-profile"
          >
            {profileRemote.loading ? (
              <Loading label="Loading eligibility profile" />
            ) : profileRemote.error ? (
              <ErrorState
                message={profileRemote.error}
                retry={profileRemote.reload}
              />
            ) : (
              <>
                {savedProfile ? (
                  <p
                    className="text-base-dark font-sans-3xs"
                    style={{marginBottom: 14}}
                  >
                    Updated <DateText value={savedProfile.updatedAt} /> ·
                    Jurisdiction{' '}
                    <strong>{savedProfile.jurisdictionCode}</strong> · Pathway{' '}
                    <strong>{savedProfile.pathway}</strong>
                  </p>
                ) : (
                  <div style={{marginBottom: 14}}>
                    <Notice tone="info" testId="status-profile-missing">
                      No eligibility profile exists yet for case {caseId}. Save
                      verified household facts before running a determination.
                    </Notice>
                  </div>
                )}

                {savedProfile?.selfReported && (
                  <div className="margin-bottom-2">
                    <Notice tone="warning" silent testId="status-self-reported">
                      <strong>
                        These are the applicant’s own answers. No one has
                        checked them yet.
                      </strong>{' '}
                      Programs that need proof cannot be approved on them alone.
                      If an answer is wrong, change it below and save.
                    </Notice>
                    <button
                      type="button"
                      className="usa-button"
                      onClick={() => setConfirmingAnswers(true)}
                      data-testid="button-confirm-answers"
                    >
                      I checked these answers
                    </button>
                    {confirmingAnswers && (
                      <ConfirmDialog
                        title="Did you check these answers?"
                        description={`They become the agency’s record for case ${caseId}, with your name. Decisions can then rest on them.${
                          savedProfile.ssnVerified
                            ? ' This also records the Social Security number as verified. If it is not, cancel, clear that box below, and save.'
                            : ''
                        } Changes you have not saved are not included.`}
                        confirmLabel={
                          saving ? 'Saving…' : 'Yes, I checked them'
                        }
                        danger={false}
                        confirmDisabled={saving}
                        onCancel={() => {
                          if (!saving) setConfirmingAnswers(false);
                        }}
                        onConfirm={() => void confirmAnswers(savedProfile)}
                      />
                    )}
                  </div>
                )}

                <form
                  onSubmit={saveProfile}
                  className="form-grid"
                  data-testid="form-eligibility-profile"
                >
                  <Field
                    label="Jurisdiction"
                    hint="Government unit (federal baseline, state, district, or municipality)."
                  >
                    <select
                      value={form.jurisdictionCode}
                      onChange={e =>
                        setForm(f => ({...f, jurisdictionCode: e.target.value}))
                      }
                      data-testid="select-profile-jurisdiction"
                    >
                      {jurisdictions.length > 0 ? (
                        jurisdictions.map(j => (
                          <option key={j.code} value={j.code}>
                            {j.name} ({j.code} · {j.unitType})
                          </option>
                        ))
                      ) : (
                        <option value={form.jurisdictionCode}>
                          {form.jurisdictionCode}
                        </option>
                      )}
                    </select>
                  </Field>

                  <Field label="Medicaid eligibility pathway">
                    <select
                      value={form.pathway}
                      onChange={e =>
                        setForm(f => ({
                          ...f,
                          pathway: e.target.value as EligibilityPathway,
                        }))
                      }
                      data-testid="select-profile-pathway"
                    >
                      <option value="magi">
                        MAGI (Modified Adjusted Gross Income)
                      </option>
                      <option value="non_magi">
                        Non-MAGI (Aged, Blind, or Disabled)
                      </option>
                    </select>
                  </Field>

                  <Field label="Medicaid category">
                    <select
                      value={form.medicaidCategory}
                      onChange={e =>
                        setForm(f => ({
                          ...f,
                          medicaidCategory: e.target.value as MedicaidCategory,
                        }))
                      }
                      data-testid="select-profile-category"
                    >
                      {MEDICAID_CATEGORIES.map(cat => (
                        <option key={cat.value} value={cat.value}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                  </Field>

                  <Field
                    label="Household size"
                    hint="Whole number from 1 to 20."
                  >
                    <input
                      type="number"
                      min="1"
                      max="20"
                      step="1"
                      value={form.householdSize}
                      onChange={e =>
                        setForm(f => ({...f, householdSize: e.target.value}))
                      }
                      required
                      data-testid="input-profile-household-size"
                    />
                  </Field>

                  <Field
                    label="Applicant age"
                    hint="Whole number from 0 to 130."
                  >
                    <input
                      type="number"
                      min="0"
                      max="130"
                      step="1"
                      value={form.applicantAge}
                      onChange={e =>
                        setForm(f => ({...f, applicantAge: e.target.value}))
                      }
                      required
                      data-testid="input-profile-age"
                    />
                  </Field>

                  <Field
                    label="Qualifying children"
                    hint="Whole number from 0 to 20."
                  >
                    <input
                      type="number"
                      min="0"
                      max="20"
                      step="1"
                      value={form.qualifyingChildren}
                      onChange={e =>
                        setForm(f => ({
                          ...f,
                          qualifyingChildren: e.target.value,
                        }))
                      }
                      required
                      data-testid="input-profile-children"
                    />
                  </Field>

                  <Field label="Monthly earned income ($)">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.monthlyEarnedIncome}
                      onChange={e =>
                        setForm(f => ({
                          ...f,
                          monthlyEarnedIncome: e.target.value,
                        }))
                      }
                      required
                      data-testid="input-profile-earned-income"
                    />
                  </Field>

                  <Field label="Monthly unearned income ($)">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.monthlyUnearnedIncome}
                      onChange={e =>
                        setForm(f => ({
                          ...f,
                          monthlyUnearnedIncome: e.target.value,
                        }))
                      }
                      required
                      data-testid="input-profile-unearned-income"
                    />
                  </Field>

                  <Field label="Countable resources ($)">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.countableResources}
                      onChange={e =>
                        setForm(f => ({
                          ...f,
                          countableResources: e.target.value,
                        }))
                      }
                      required
                      data-testid="input-profile-resources"
                    />
                  </Field>

                  <Field label="Dependent care expenses ($/mo)">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.dependentCareExpenses}
                      onChange={e =>
                        setForm(f => ({
                          ...f,
                          dependentCareExpenses: e.target.value,
                        }))
                      }
                      required
                      data-testid="input-profile-dependent-care"
                    />
                  </Field>

                  <Field label="Medical expenses ($/mo)">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.medicalExpenses}
                      onChange={e =>
                        setForm(f => ({...f, medicalExpenses: e.target.value}))
                      }
                      required
                      data-testid="input-profile-medical"
                    />
                  </Field>

                  <Field label="Shelter costs ($/mo)">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.shelterCosts}
                      onChange={e =>
                        setForm(f => ({...f, shelterCosts: e.target.value}))
                      }
                      required
                      data-testid="input-profile-shelter"
                    />
                  </Field>

                  <Field label="Annual investment income ($)">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.investmentIncomeAnnual}
                      onChange={e =>
                        setForm(f => ({
                          ...f,
                          investmentIncomeAnnual: e.target.value,
                        }))
                      }
                      required
                      data-testid="input-profile-investment"
                    />
                  </Field>

                  <fieldset className="usa-fieldset app-field wide">
                    <legend className="usa-legend">
                      Household and statutory status flags
                    </legend>
                    <div className="form-grid" style={{marginTop: 6}}>
                      <Check
                        checked={form.hasMinorChild}
                        onChange={e =>
                          setForm(f => ({
                            ...f,
                            hasMinorChild: e.target.checked,
                          }))
                        }
                        data-testid="checkbox-profile-minor-child"
                      >
                        Minor child in household
                      </Check>
                      <Check
                        checked={form.isPregnant}
                        onChange={e =>
                          setForm(f => ({...f, isPregnant: e.target.checked}))
                        }
                        data-testid="checkbox-profile-pregnant"
                      >
                        Pregnant
                      </Check>
                      <Check
                        checked={form.hasDisability}
                        onChange={e =>
                          setForm(f => ({
                            ...f,
                            hasDisability: e.target.checked,
                          }))
                        }
                        data-testid="checkbox-profile-disability"
                      >
                        Verified disability
                      </Check>
                      <Check
                        checked={form.medicareEnrolled}
                        onChange={e =>
                          setForm(f => ({
                            ...f,
                            medicareEnrolled: e.target.checked,
                          }))
                        }
                        data-testid="checkbox-profile-medicare"
                      >
                        Medicare Part A or B enrolled
                      </Check>
                      <Check
                        checked={form.ssiRecipient}
                        onChange={e =>
                          setForm(f => ({
                            ...f,
                            ssiRecipient: e.target.checked,
                          }))
                        }
                        data-testid="checkbox-profile-ssi"
                      >
                        SSI recipient
                      </Check>
                      <Check
                        checked={form.mandatoryGroup}
                        onChange={e =>
                          setForm(f => ({
                            ...f,
                            mandatoryGroup: e.target.checked,
                          }))
                        }
                        data-testid="checkbox-profile-mandatory"
                      >
                        Mandatory Medicaid eligibility group
                      </Check>
                      <Check
                        checked={form.categoricallyEligible}
                        onChange={e =>
                          setForm(f => ({
                            ...f,
                            categoricallyEligible: e.target.checked,
                          }))
                        }
                        data-testid="checkbox-profile-categorical"
                      >
                        Categorically eligible (SNAP BBCE)
                      </Check>
                      <Check
                        checked={form.ssnVerified}
                        onChange={e =>
                          setForm(f => ({
                            ...f,
                            ssnVerified: e.target.checked,
                          }))
                        }
                        data-testid="checkbox-profile-ssn"
                      >
                        SSN verified
                      </Check>
                      <Check
                        checked={form.guardianConsentPresent}
                        onChange={e =>
                          setForm(f => ({
                            ...f,
                            guardianConsentPresent: e.target.checked,
                          }))
                        }
                        data-testid="checkbox-profile-guardian"
                      >
                        Guardian consent on file
                      </Check>
                    </div>
                  </fieldset>

                  <details className="wide report-detail">
                    <summary>
                      Municipal / Philadelphia local program fields (optional)
                    </summary>
                    <div className="form-grid" style={{marginTop: 12}}>
                      <Field label="Philadelphia resident">
                        <select
                          value={form.isPhiladelphiaResident}
                          onChange={e =>
                            setForm(f => ({
                              ...f,
                              isPhiladelphiaResident: e.target
                                .value as TriState,
                            }))
                          }
                          data-testid="select-profile-phl-resident"
                        >
                          <option value="unset">Not recorded</option>
                          <option value="yes">Yes</option>
                          <option value="no">No</option>
                        </select>
                      </Field>
                      <Field label="Owner-occupied residence (Homestead)">
                        <select
                          value={form.isOwnerOccupied}
                          onChange={e =>
                            setForm(f => ({
                              ...f,
                              isOwnerOccupied: e.target.value as TriState,
                            }))
                          }
                          data-testid="select-profile-owner-occupied"
                        >
                          <option value="unset">Not recorded</option>
                          <option value="yes">Yes</option>
                          <option value="no">No</option>
                        </select>
                      </Field>
                      <Field label="Philadelphia business (BIRT)">
                        <select
                          value={form.isPhiladelphiaBusiness}
                          onChange={e =>
                            setForm(f => ({
                              ...f,
                              isPhiladelphiaBusiness: e.target
                                .value as TriState,
                            }))
                          }
                          data-testid="select-profile-phl-business"
                        >
                          <option value="unset">Not recorded</option>
                          <option value="yes">Yes</option>
                          <option value="no">No</option>
                        </select>
                      </Field>
                      <Field
                        label="Annual business gross receipts ($)"
                        hint="Leave blank if not applicable."
                      >
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={form.businessGrossReceiptsAnnual}
                          onChange={e =>
                            setForm(f => ({
                              ...f,
                              businessGrossReceiptsAnnual: e.target.value,
                            }))
                          }
                          data-testid="input-profile-business-receipts"
                        />
                      </Field>
                    </div>
                  </details>

                  <div className="wide">
                    <button
                      type="submit"
                      className="usa-button"
                      disabled={saving}
                      data-testid="button-save-profile"
                    >
                      {saving ? 'Saving…' : 'Save eligibility profile'}
                    </button>
                  </div>
                </form>
              </>
            )}
          </Panel>

          <Panel
            title={`Run Z3 eligibility screen · ${caseId}`}
            subtitle="Evaluates agency-held facts and profile first, then approved partner records, using the live Z3 engine."
            testId="panel-run-screen"
          >
            {catalog.loading ? (
              <Loading label="Loading program catalog" />
            ) : catalog.error ? (
              <ErrorState message={catalog.error} retry={catalog.reload} />
            ) : accessiblePrograms.length === 0 ? (
              <Notice tone="warning" testId="status-no-program-access">
                Your account has no assigned programs in the eligibility
                catalog. Ask an administrator to assign program access before
                running a screening.
              </Notice>
            ) : (
              <form
                onSubmit={runScreen}
                className="toolbar"
                data-testid="form-run-eligibility-screen"
              >
                <Field label="Program (assigned scope)">
                  <select
                    id="screen-program"
                    value={selectedProgram}
                    onChange={e => setSelectedProgram(e.target.value)}
                    data-testid="select-screen-program"
                  >
                    {accessiblePrograms.map(p => (
                      <option key={p.code} value={p.code}>
                        {p.code} — {p.fullName}
                      </option>
                    ))}
                  </select>
                </Field>
                <button
                  type="submit"
                  className="usa-button"
                  disabled={screening || !selectedProgram}
                  data-testid="button-run-screen"
                >
                  {screening ? 'Running Z3 check…' : 'Run screening'}
                </button>
              </form>
            )}

            {latestScreen && (
              <div style={{marginTop: 14}}>
                <DeterminationCard
                  determination={latestScreen.determination}
                  adminExclusions={latestScreen.adminExclusions}
                />
              </div>
            )}
          </Panel>
        </div>
      )}

      <Panel
        title="Incoming public applications"
        subtitle="Direct multi-benefit and single-program applications submitted on this site, scoped to your assigned programs."
        action={
          <button
            type="button"
            className="usa-button usa-button--outline"
            onClick={applicationsRemote.reload}
            data-testid="button-refresh-applications"
          >
            Refresh
          </button>
        }
        testId="panel-incoming-applications"
      >
        {applicationsRemote.loading ? (
          <Loading label="Loading submitted applications" />
        ) : applicationsRemote.error ? (
          <ErrorState
            message={applicationsRemote.error}
            retry={applicationsRemote.reload}
          />
        ) : incomingApplications.length === 0 ? (
          <Empty title="No submitted public applications in your program scope">
            When residents submit direct applications from /apply, their case
            profile and Z3 screening findings appear here automatically.
          </Empty>
        ) : (
          <>
            <div className="usa-table-container--scrollable" tabIndex={0}>
              <table
                className="usa-table usa-table--borderless"
                data-testid="table-incoming-applications"
              >
                <thead>
                  <tr>
                    <th>Application</th>
                    <th>Case</th>
                    <th>Applicant</th>
                    <th>Programs</th>
                    <th>Jurisdiction</th>
                    <th>Submitted</th>
                    <th>SNAP expedited service</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {incomingApplications.map(app => (
                    <tr key={app.id} data-testid={`row-application-${app.id}`}>
                      <td className="mono">{app.id}</td>
                      <td className="mono">{app.caseId}</td>
                      <td>{app.applicantName || 'Not recorded'}</td>
                      <td>{app.selectedPrograms.join(', ')}</td>
                      <td className="mono">{app.jurisdictionCode}</td>
                      <td>
                        <DateText value={app.submittedAt} />
                      </td>
                      <td data-testid={`text-expedited-${app.id}`}>
                        <ExpeditedSnapDeadline application={app} />
                      </td>
                      <td>
                        <div className="page-actions">
                          <button
                            type="button"
                            className="usa-button usa-button--outline"
                            onClick={() => {
                              setEntry(app.caseId);
                              setCaseId(app.caseId);
                              setLatestScreen(null);
                              setMessage('');
                              setError('');
                            }}
                            data-testid={`button-load-app-${app.id}`}
                          >
                            Load profile
                          </button>
                          <Link
                            className="usa-button usa-button--outline"
                            href={`/staff/ex-parte?caseId=${encodeURIComponent(app.caseId)}`}
                            data-testid={`link-app-ex-parte-${app.id}`}
                          >
                            Ex parte
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              Expedited service is checked from income, cash, rent, utility
              bills and farm work. A household counts the higher of its own
              utility bills and the standard allowance (7 CFR 273.2(i)).
            </p>
          </>
        )}
      </Panel>

      <Panel
        title="Live program catalog"
        subtitle={
          catalog.data
            ? `${catalog.data.programCount} programs · rule package ${catalog.data.rulePackageVersion}`
            : 'Loaded directly from /v1/eligibility/programs.'
        }
        action={
          <button
            type="button"
            className="usa-button usa-button--outline"
            onClick={catalog.reload}
            data-testid="button-refresh-catalog"
          >
            Refresh
          </button>
        }
        testId="panel-program-catalog"
      >
        <div className="toolbar">
          <Field label="Filter programs">
            <input
              id="catalog-search"
              value={catalogFilter}
              onChange={e => setCatalogFilter(e.target.value)}
              placeholder="Code, name, agency, or jurisdiction"
              data-testid="input-catalog-filter"
            />
          </Field>
          <Field label="Category">
            <select
              id="catalog-category"
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value)}
              data-testid="select-catalog-category"
            >
              <option value="">All categories</option>
              {categories.map(cat => (
                <option key={cat} value={cat}>
                  {cat.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </Field>
          {user.role !== 'admin' && (
            <div style={{paddingBottom: 10}}>
              <Check
                checked={assignedOnly}
                onChange={e => setAssignedOnly(e.target.checked)}
                data-testid="checkbox-catalog-assigned-only"
              >
                Show assigned programs only
              </Check>
            </div>
          )}
          <span
            className="text-base-dark font-sans-3xs"
            data-testid="text-catalog-count"
          >
            {filteredCatalog.length}{' '}
            {filteredCatalog.length === 1 ? 'program' : 'programs'} shown
          </span>
        </div>

        {catalog.loading ? (
          <Loading label="Loading program catalog" />
        ) : catalog.error ? (
          <ErrorState message={catalog.error} retry={catalog.reload} />
        ) : filteredCatalog.length === 0 ? (
          <Empty title="No matching programs">
            Adjust the filter or clear "Show assigned programs only" to browse
            the full catalog.
          </Empty>
        ) : (
          <div className="usa-table-container--scrollable" tabIndex={0}>
            <table
              className="usa-table usa-table--borderless usa-table--stacked"
              data-testid="table-program-catalog"
            >
              <caption>
                Live programs returned by the eligibility engine
              </caption>
              <thead>
                <tr>
                  <th>Program</th>
                  <th>Agency and jurisdiction</th>
                  <th>Authority</th>
                  <th>{caseId ? 'Your access and action' : 'Your access'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredCatalog.map(p => {
                  const allowed = staffHasProgramAccess(user, p.key);
                  return (
                    <tr key={p.code} data-testid={`row-program-${p.code}`}>
                      <td data-label="Program">
                        <strong>{breakAfter(p.label, '/')}</strong>
                        <div className="text-base-dark font-sans-3xs">
                          {p.fullName}
                        </div>
                        <span className="mono parts text-base-dark">
                          {breakAfter(p.code, '_')}
                        </span>
                      </td>
                      <td data-label="Agency and jurisdiction">
                        {p.agency}
                        <br />
                        <span className="mono text-base-dark">
                          {p.jurisdictionScope}
                        </span>
                      </td>
                      <td data-label="Authority" className="parts">
                        {breakAfter(p.authority, '_')}
                      </td>
                      <td
                        data-label={
                          caseId ? 'Your access and action' : 'Your access'
                        }
                      >
                        <span
                          className={tagClass(allowed ? 'active' : 'inactive')}
                        >
                          {allowed ? 'Assigned' : 'Restricted'}
                        </span>
                        {caseId && (
                          <>
                            <br />
                            {allowed ? (
                              <button
                                type="button"
                                className="usa-button usa-button--outline"
                                disabled={screening}
                                onClick={() => void runScreenForProgram(p.code)}
                                data-testid={`button-screen-program-${p.code}`}
                              >
                                {screening && selectedProgram === p.code
                                  ? 'Running…'
                                  : 'Screen case'}
                              </button>
                            ) : (
                              <span className="text-base-dark font-sans-3xs">
                                Program access required
                              </span>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
