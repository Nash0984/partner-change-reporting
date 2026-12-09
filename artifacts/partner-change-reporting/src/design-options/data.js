// Shared plain-language content deck, Design Thinking synthesis, and sample dataset
// for six distinct civic-tech design options across all five real project roles
// (Person, Caseworker, Admin, Platform Owner, Community Partner) and three surfaces
// (Web portal, Tablet, Mobile app).
// Copy follows the Plain Language Public Benefits Glossary v6.0.1 (Dec 8, 2026)
// and its five-part no-action notice profile.

export const OPTIONS = [
  {
    id: 'uswds',
    name: 'Public-Service Clarity',
    shortName: '1. Public-Service',
    patternLabel: 'Official agency standard',
    hypothesis:
      'Maximizes institutional trust with an official agency banner, Public Sans typography, numbered step indicators, left-rail side navigation, and high-contrast structured tables.',
  },
  {
    id: 'cfa',
    name: 'Guided Intake & Staff Hub',
    shortName: '2. Guided Hub',
    patternLabel: 'Split-surface intake & triage',
    hypothesis:
      'Separates each audience by job to be done: an ultra-calm centered mobile-first intake card for people, paired with a dark-rail split-pane Staff Hub for caseworkers, admins, and partners.',
  },
  {
    id: 'govuk',
    name: 'Plain Service Paper',
    shortName: '3. Plain Service',
    patternLabel: 'High-contrast print-first layout',
    hypothesis:
      'Eliminates card clutter in favor of stark black-on-white typography, high-contrast primary buttons, bold focus highlights, notification banners, and hairline summary lists that load fast and print cleanly.',
  },
  {
    id: 'benefitscal',
    name: 'Modern State Hub',
    shortName: '4. State Hub',
    patternLabel: 'Hero snapshot & modular cards',
    hypothesis:
      'Leads with a welcoming hero band and three overlapping snapshot tiles so residents immediately see "Am I okay this month?" and staff spot urgent counts in one glance.',
  },
  {
    id: 'editorial',
    name: 'Civic Editorial',
    shortName: '5. Civic Editorial',
    patternLabel: 'Warm paper & serif readability',
    hypothesis:
      'Lowers stress with warm linen paper surfaces, Merriweather serif headlines paired with Public Sans body copy, generous breathing room, and calm expandable period folders.',
  },
  {
    id: 'timeline',
    name: 'Case Timeline Workbench',
    shortName: '6. Case Timeline',
    patternLabel: 'Chronological case console',
    hypothesis:
      'Frames every visit around a live chronological timeline and step-by-step verification checklist so residents know what is done and caseworkers follow consent-first verification in order.',
  },
];

export const SURFACES = [
  { id: 'portal', label: 'Web portal', hint: 'Desktop portal' },
  { id: 'tablet', label: 'Tablet', hint: '820px tablet' },
  { id: 'mobile', label: 'Mobile app', hint: '390px phone app' },
];

export const ROLES = [
  {
    id: 'person',
    label: 'Person',
    heading: 'Your information, your choice.',
    subtitle: 'Choose which community organizations can share your work or training details with the benefits agency.',
  },
  {
    id: 'caseworker',
    label: 'Caseworker',
    heading: 'Review partner reports with context.',
    subtitle: 'Program-scoped SNAP and Medicaid workspace for reviewing incoming reports, checking monthly records, and tracking renewals.',
  },
  {
    id: 'admin',
    label: 'Admin',
    heading: 'Manage accounts, partners, and audit integrity.',
    subtitle: 'Agency administrator console for staff program assignments, partner organization key oversight, and tamper-evident audit checkpoints.',
  },
  {
    id: 'owner',
    label: 'Platform Owner',
    heading: 'Agency setup, owner controls, and system governance.',
    subtitle: 'Unique top-level owner account bootstrapped once during agency setup. Protected from deactivation by other admins.',
  },
  {
    id: 'partner',
    label: 'Community Partner',
    heading: 'Report certified hours and exemptions.',
    subtitle: 'Community organization workspace for submitting certified work or exemption records and tracking caseworker review status.',
  },
];

export const PRE_CONSENT_NOTICE = [
  'Saying yes is optional. You choose which organization may share your information and for how long.',
  'An organization can send only your work hours, training hours, or why work rules do not apply.',
  'The agency checks its own records first, including wage information, before using an organization’s report.',
  'A caseworker reviews every report before it can be used in your case.',
  'You can stop sharing at any time. In a live service, you can also stop sharing by phone or at a local office.',
];

// Five-part no-action notice profile from the Plain Language Glossary v6.0.1.
// Free of contradictory "action required / submit form by [date]" boilerplate.
export const NO_ACTION_CONFIRMATION = {
  title: 'Your health coverage continues',
  coverageStatus:
    'Your Medicaid health coverage continues. We renewed it using records we already have.',
  noAction:
    'You do not need to fill out or return a form.',
  coveragePeriod:
    'Your coverage continues through December 31, 2027.',
  contactIfWrong:
    'Contact your agency only if something on this notice is wrong or has changed.',
  contactAndAccess:
    'Call the number on your notice with questions or updates. You can ask for a free interpreter or disability help.',
  scopeNote:
    'This health coverage notice is separate from your monthly work update above.',
};

export const AVAILABLE_PARTNERS = [
  { id: 1, name: 'Community Job Center', detail: 'Work hours & job training' },
  { id: 2, name: 'Neighborhood Health Clinic', detail: 'Health & care exemptions' },
  { id: 3, name: 'Adult Learning Center', detail: 'Education & training hours' },
  { id: 4, name: 'Family Resource Center', detail: 'Caregiving & family support' },
];

export function createInitialState() {
  return {
    personView: 'status',
    mobilePersonTab: 'home',
    clarityPersonStep: 1,
    selectedCaseId: 'C-1001',
    selectedQueueId: 'R-4079',
    queueFilter: 'all',
    staffSection: 'queue',
    adminSection: 'accounts',
    partnerSection: 'submit',
    personConsents: [
      {
        partnerId: 1,
        partner: 'Community Job Center',
        status: 'active',
        startsOn: 'Sep 10, 2026',
        endsOn: 'Mar 10, 2027',
        stoppedAt: null,
        lastReport: 'One report is waiting for caseworker review',
      },
      {
        partnerId: 2,
        partner: 'Neighborhood Health Clinic',
        status: 'active',
        startsOn: 'Oct 1, 2026',
        endsOn: 'Apr 1, 2027',
        stoppedAt: null,
        lastReport: 'No reports sent yet',
      },
      {
        partnerId: 4,
        partner: 'Family Resource Center',
        status: 'revoked',
        startsOn: 'Apr 15, 2026',
        endsOn: 'Oct 15, 2026',
        stoppedAt: 'Aug 22, 2026',
        lastReport: 'Stopped on Aug 22, 2026',
      },
    ],
    cases: {
      'C-1001': {
        id: 'C-1001',
        programs: ['SNAP', 'Medicaid'],
        periods: [
          {
            month: '2026-11',
            label: 'November 2026',
            alert: 'One partner report is waiting for caseworker review.',
            alertTone: 'warn',
            snapResult: 'Waiting for caseworker review',
            medicaidResult: 'Records need review',
            sourcesTrail: [
              { step: 1, source: 'Agency records', outcome: 'Checked first.' },
              { step: 2, source: 'Community Job Center report R-4085', outcome: 'Waiting for caseworker review; not counted yet.' },
            ],
          },
          {
            month: '2026-10',
            label: 'October 2026',
            alert: 'Check complete — no action needed.',
            alertTone: 'good',
            snapResult: 'Complete — no action needed',
            medicaidResult: 'Complete — no action needed',
            sourcesTrail: [
              { step: 1, source: 'Agency records', outcome: 'Checked first and sufficient.' },
              { step: 2, source: 'Partner reports', outcome: 'Not needed for October.' },
            ],
          },
          {
            month: '2026-09',
            label: 'September 2026',
            alert: 'Medicaid noncompliance response due Dec 15, 2026.',
            alertTone: 'bad',
            snapResult: 'Waiting for caseworker review',
            medicaidResult: 'Response due Dec 15, 2026',
            sourcesTrail: [
              { step: 1, source: 'Agency records', outcome: 'Checked first.' },
              { step: 2, source: 'Community Job Center report R-4082', outcome: 'Waiting for caseworker review.' },
              { step: 3, source: 'Response deadline', outcome: 'Due Dec 15, 2026.' },
            ],
          },
        ],
      },
      'C-1002': {
        id: 'C-1002',
        programs: ['SNAP', 'Medicaid'],
        periods: [
          {
            month: '2026-11',
            label: 'November 2026',
            alert: 'Medicaid noncompliance response due Dec 12, 2026.',
            alertTone: 'bad',
            snapResult: 'Not in scope for this check',
            medicaidResult: 'Waiting for caseworker review',
            sourcesTrail: [
              { step: 1, source: 'Agency records', outcome: 'Checked first.' },
              { step: 2, source: 'Neighborhood Health Clinic report R-4079', outcome: 'Waiting for caseworker review.' },
              { step: 3, source: 'Response deadline', outcome: 'Due Dec 12, 2026.' },
            ],
          },
        ],
      },
      'C-1003': {
        id: 'C-1003',
        programs: ['SNAP'],
        periods: [
          {
            month: '2026-11',
            label: 'November 2026',
            alert: 'Agency records complete; check partner consent before using report.',
            alertTone: 'warn',
            snapResult: 'Complete from agency records',
            medicaidResult: 'Not enrolled',
            sourcesTrail: [
              { step: 1, source: 'Agency records', outcome: 'Check complete.' },
              { step: 2, source: 'Adult Learning Center report R-4088', outcome: 'Consent is not active; do not use without confirmation.' },
            ],
          },
        ],
      },
    },
    queue: [
      {
        id: 'R-4079',
        caseId: 'C-1002',
        program: 'Medicaid',
        partner: 'Neighborhood Health Clinic',
        summary: 'Exemption report · Nov 2026',
        month: '2026-11',
        received: 'Dec 7, 2026',
        deadline: 'Due Dec 12, 2026 (3 days)',
        urgent: true,
        consentActive: true,
        missingItem: null,
      },
      {
        id: 'R-4082',
        caseId: 'C-1001',
        program: 'Medicaid',
        partner: 'Community Job Center',
        summary: 'Training hours report · Sep 2026',
        month: '2026-09',
        received: 'Dec 8, 2026',
        deadline: 'Due Dec 15, 2026 (6 days)',
        urgent: true,
        consentActive: true,
        missingItem: null,
      },
      {
        id: 'R-4085',
        caseId: 'C-1001',
        program: 'SNAP',
        partner: 'Community Job Center',
        summary: 'Work hours report · Nov 2026',
        month: '2026-11',
        received: 'Dec 8, 2026',
        deadline: 'Standard queue',
        urgent: false,
        consentActive: true,
        missingItem: null,
      },
      {
        id: 'R-4088',
        caseId: 'C-1003',
        program: 'SNAP',
        partner: 'Adult Learning Center',
        summary: 'Work and training report · Nov 2026',
        month: '2026-11',
        received: 'Dec 9, 2026',
        deadline: 'Standard queue',
        urgent: false,
        consentActive: false,
        missingItem: 'Active consent missing — confirm before approval.',
      },
    ],
    exParteSummary: {
      reportingPeriod: 'November 2026',
      totalCasesReviewed: 1240,
      verifiedWithoutContact: 868,
      exParteRate: '70.0%',
      partnerAssistedCases: 248,
      noActionNoticesReady: 1116,
      pendingHumanReview: 124,
    },
    adminAccounts: [
      { username: 'g.owner', displayName: 'G. Owner', role: 'owner', programs: ['SNAP', 'Medicaid'], status: 'Protected owner' },
      { username: 'a.patel', displayName: 'A. Patel', role: 'admin', programs: ['SNAP', 'Medicaid'], status: 'Active' },
      { username: 'm.rivera', displayName: 'M. Rivera', role: 'caseworker', programs: ['SNAP', 'Medicaid'], status: 'Active' },
      { username: 'j.chen', displayName: 'J. Chen', role: 'caseworker', programs: ['Medicaid'], status: 'Active' },
    ],
    adminPartners: [
      { id: 1, name: 'Community Job Center', agreementStatus: 'Active', activeKeys: 2, lastReport: 'Dec 8, 2026' },
      { id: 2, name: 'Neighborhood Health Clinic', agreementStatus: 'Active', activeKeys: 1, lastReport: 'Dec 7, 2026' },
      { id: 3, name: 'Adult Learning Center', agreementStatus: 'Active', activeKeys: 1, lastReport: 'Dec 9, 2026' },
      { id: 4, name: 'Family Resource Center', agreementStatus: 'Active', activeKeys: 1, lastReport: 'Aug 22, 2026' },
    ],
    auditEntries: [
      { seq: 412, timestamp: 'Dec 9, 2026 · 09:04 UTC', actor: 'Caseworker m.rivera', action: 'Issued one-time person access code for Case C-1001', verified: true },
      { seq: 411, timestamp: 'Dec 8, 2026 · 16:42 UTC', actor: 'Partner #1 (signed API)', action: 'Submitted work hours report R-4085 for Case C-1001', verified: true },
      { seq: 410, timestamp: 'Dec 8, 2026 · 14:15 UTC', actor: 'Admin a.patel', action: 'Updated program assignment (Medicaid) for j.chen', verified: true },
      { seq: 409, timestamp: 'Dec 7, 2026 · 11:20 UTC', actor: 'Person (Case C-1001)', action: 'Allowed sharing with Neighborhood Health Clinic for 6 months', verified: true },
    ],
    partnerSubmissions: [
      { id: 'R-4085', caseId: 'C-1001', program: 'SNAP', type: 'Work hours certification', month: '2026-11', submitted: 'Dec 8, 2026', consentStatus: 'Active', status: 'Pending caseworker review' },
      { id: 'R-4082', caseId: 'C-1001', program: 'Medicaid', type: 'Training hours certification', month: '2026-09', submitted: 'Dec 8, 2026', consentStatus: 'Active', status: 'Pending · due Dec 15' },
      { id: 'R-4074', caseId: 'C-1004', program: 'SNAP', type: 'Work hours certification', month: '2026-10', submitted: 'Nov 2, 2026', consentStatus: 'Active', status: 'Approved by caseworker' },
    ],
  };
}

export const DESIGN_THINKING = {
  framework: 'Double Diamond + Jobs-to-be-Done Four Forces',
  hmw: 'How might we help people control who shares their work or training records — and help caseworkers, admins, owners, and community partners act accurately — without confusing notices, extra paperwork, or ambiguity about who decides?',
  insights: [
    {
      title: 'Contradictory notices create unnecessary paperwork',
      evidence: 'Plain Language Public Benefits Glossary v6.0.1 and renewal service-blueprint research show that adding "return this form" boilerplate to a renewal confirmation drives avoidable calls and drop-off.',
      implication: 'Keep monthly work updates strictly separate from health-coverage renewal notices, and follow the five-part no-action notice structure.',
    },
    {
      title: 'Administrative burden hits three ways: learning, compliance, and stress',
      evidence: 'Administrative Burden Reduction guidance highlights that institutional jargon and dense forms raise cognitive and emotional costs for residents.',
      implication: 'Lead person-facing screens with plain-language reassurance, clear opt-out choices, and calm phone-first layouts.',
    },
    {
      title: 'Five real roles need distinct workflows, not one generic screen',
      evidence: 'Actual backend routes separate Person, program-scoped Caseworker, Admin, protected Platform Owner, and Community Partner responsibilities.',
      implication: 'Model all five real roles across Web portal, Tablet, and Mobile app surfaces so every workflow is evaluated before the full rebuild.',
    },
  ],
  adoptionForces: {
    uswds: {
      push: 'Unstructured agency screens erode resident trust and fail Section 508 expectations.',
      pull: 'Unmistakable official agency banner, numbered step indicator, side nav, and high-contrast alerts.',
      anxiety: 'Experienced caseworkers may find structured tables slower than a split-pane queue.',
      habit: 'Lowest retraining friction for federal and state benefit agencies.',
      riskiestAssumption: 'High-volume caseworkers may scroll more on desktop unless paired with fast triage filters.',
    },
    cfa: {
      push: 'One-size-fits-all portals overwhelm residents on phones and waste space for caseworkers.',
      pull: 'Calm centered mobile-first intake card for people + dark-rail split-pane Staff Hub for staff.',
      anxiety: 'Two distinct shells (intake card vs. staff hub) require disciplined shared tokens.',
      habit: 'Proven pattern across high-volume public-benefit intake and staff triage portals.',
      riskiestAssumption: 'Maintaining visual cohesion across the calm person card and dense staff hub.',
    },
    govuk: {
      push: 'Heavy card UIs slow down older phones, print poorly, and distract from legal notice text.',
      pull: 'Stark black-on-white typography, high-contrast primary buttons, bold focus highlights, and summary lists.',
      anxiety: 'Stakeholders expecting colorful dashboards may find the stark paper aesthetic minimalist.',
      habit: 'Gold standard for accessibility, screen readers, and print-to-PDF parity.',
      riskiestAssumption: 'Residents used to graphical apps may still want clear visual status tags.',
    },
    benefitscal: {
      push: 'Fragmented menus force people to hunt just to see if anything is due this month.',
      pull: 'Welcome hero band + three snapshot tiles answer "Am I okay?" in two seconds.',
      anxiety: 'Too many dashboard tiles can feel crowded on small screens if not tightly capped at 3.',
      habit: 'Immediately familiar to residents and staff who use modern state benefit portals.',
      riskiestAssumption: 'Keeping snapshot tiles concise so urgent notices never get buried.',
    },
    editorial: {
      push: 'Cold, clinical benefit forms raise anxiety about losing health care or food assistance.',
      pull: 'Warm linen surfaces, serif headlines, and expandable month drawers lower emotional friction.',
      anxiety: 'Collapsed month folders could hide an urgent Medicaid deadline if badges are subtle.',
      habit: 'Feels calm and human-centered while staying grounded in institutional credibility.',
      riskiestAssumption: 'Busy staff reviewers may prefer an always-open queue over month accordions.',
    },
    timeline: {
      push: 'People and caseworkers lose track of what already happened across months and what comes next.',
      pull: 'Chronological timeline + 3-step verification checklist enforce consent-first review order.',
      anxiety: 'Timeline framing feels different from traditional spreadsheet-style queues.',
      habit: 'Natural vertical scrolling fit for phones and tablets.',
      riskiestAssumption: 'Single-case depth must not slow down bulk daily triage.',
    },
  },
  testPlan:
    'Before full build: run 5 task-based sessions (3 residents on phones completing consent + reading the no-action notice; 2 caseworkers on tablet/desktop triaging an urgent Medicaid deadline and a missing-consent report). Success means 0 residents mistake the no-action notice for an action request and 100% of staff spot missing consent before approving.',
};

export const ACCESSIBILITY_CHECKS = [
  {
    criterion: 'Text contrast (WCAG 2.2 AA 1.4.3)',
    status: 'Target 4.5:1+ normal / 3:1+ large',
    detail: 'Verify every foreground/background pair, badge, and focus ring across the chosen production implementation before launch.',
  },
  {
    criterion: 'Touch targets (WCAG 2.2 AA 2.5.8)',
    status: '44×44 CSS px minimum on primary controls',
    detail: 'Buttons, tabs, selects, and summary rows maintain at least 44px height across portal, tablet, and mobile app views.',
  },
  {
    criterion: 'Keyboard access & visible focus (2.1.1 / 2.4.7)',
    status: 'Semantic controls + high-visibility focus rings',
    detail: 'Skip link, semantic controls, aria-pressed/aria-current states, and forced-colors support.',
  },
  {
    criterion: 'Plain-language glossary alignment (v6.0.1)',
    status: 'Verified 0 errors / 0 warnings',
    detail: 'Five-part no-action notice confirms coverage, states no form is needed, gives end date, explains corrections, and provides interpreter/disability help.',
  },
];
