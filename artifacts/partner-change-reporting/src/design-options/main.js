import './design-options.css';
import { el } from './dom.js';
import {
  ACCESSIBILITY_CHECKS,
  AVAILABLE_PARTNERS,
  DESIGN_THINKING,
  NO_ACTION_CONFIRMATION,
  OPTIONS,
  PRE_CONSENT_NOTICE,
  ROLES,
  SURFACES,
  createInitialState,
} from './data.js';

const root = document.getElementById('app');
const initial = createInitialState();
const state = {
  option: 'uswds',
  role: 'person',
  surface: 'portal',
  showCompare: false,
  uswdsBannerOpen: false,
  personView: initial.personView,
  mobilePersonTab: initial.mobilePersonTab,
  clarityPersonStep: initial.clarityPersonStep,
  selectedCaseId: initial.selectedCaseId,
  selectedQueueId: initial.selectedQueueId,
  queueFilter: initial.queueFilter,
  staffSection: initial.staffSection,
  adminSection: initial.adminSection,
  partnerSection: initial.partnerSection,
  personConsents: structuredClone(initial.personConsents),
  partnerSubmissions: structuredClone(initial.partnerSubmissions),
  outcomes: {},
  expandedPeriods: new Set(['C-1001-2026-11']),
  expandedTrails: new Set(),
  notice: '',
};

const getCase = (id) => initial.cases[id] || initial.cases[initial.selectedCaseId];
const queueRecord = (id) => initial.queue.find((item) => item.id === id) || initial.queue[0];

function btn(text, action, className, attrs) {
  return el('button', { type: 'button', className: className || 'btn-secondary', 'data-action': action, ...(attrs || {}) }, text);
}

function visibleQueue() {
  return initial.queue.filter((item) => {
    if (state.outcomes[item.id]) return false;
    if (state.queueFilter === 'urgent') return item.urgent;
    if (state.queueFilter === 'snap' || state.queueFilter === 'medicaid') return item.program.toLowerCase() === state.queueFilter;
    return true;
  });
}

function monthLabel(month) {
  const parts = month.split('-').map(Number);
  return new Date(Date.UTC(parts[0], parts[1] - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/* ==========================================================================
   1. COMPACT TOP STUDIO SWITCHER (COMPLETELY SEPARATE FROM THE PRODUCT UI)
   ========================================================================== */
function renderStudioBar() {
  return el('header', { className: 'studio-bar', 'aria-label': 'Design preview switcher' },
    el('div', { className: 'studio-inner' },
      el('div', { className: 'studio-row' },
        el('span', { className: 'studio-brand', text: 'DESIGN PREVIEW' }),
        el('div', { className: 'studio-pills', role: 'group', 'aria-label': 'Design options' },
          OPTIONS.map((opt) => btn(opt.shortName, 'choose-option', 'studio-pill', {
            'data-option': opt.id,
            'aria-pressed': String(state.option === opt.id),
          })),
        ),
        el('div', { className: 'studio-right' },
          btn(state.showCompare ? 'Hide compare' : 'Compare & rationale', 'toggle-compare', 'studio-pill studio-accent', {
            'aria-expanded': String(state.showCompare),
          }),
          el('a', { className: 'studio-link', href: './index.html', text: 'Exit preview' }),
        ),
      ),
      el('div', { className: 'studio-row studio-row-sub' },
        el('span', { className: 'studio-label', text: 'ROLE' }),
        el('div', { className: 'studio-pills', role: 'group', 'aria-label': 'Project roles' },
          ROLES.map((role) => btn(role.label, 'choose-role', 'studio-pill', {
            'data-role': role.id,
            'aria-pressed': String(state.role === role.id),
          })),
        ),
        el('div', { className: 'studio-right' },
          el('span', { className: 'studio-label', text: 'SURFACE' }),
          el('div', { className: 'studio-pills', role: 'group', 'aria-label': 'Device surface' },
            SURFACES.map((surface) => btn(surface.label, 'choose-surface', 'studio-pill', {
              'data-surface': surface.id,
              'aria-pressed': String(state.surface === surface.id),
            })),
          ),
        ),
      ),
    ),
  );
}

/* ==========================================================================
   2. SHARED INTERACTIVE MODULES (STYLED COMPLETELY DIFFERENTLY PER OPTION)
   ========================================================================== */
function renderNoActionNotice() {
  const n = NO_ACTION_CONFIRMATION;
  if (state.option === 'govuk') {
    return el('section', { className: 'govuk-notification govuk-notification-success', 'aria-labelledby': 'renewal-title' },
      el('div', { className: 'govuk-notification-header', text: 'Health coverage update' }),
      el('div', { className: 'govuk-notification-body' },
        el('h3', { id: 'renewal-title', text: n.title }),
        el('p', { text: n.coverageStatus }),
        el('ul', { className: 'clean-list' },
          el('li', { text: n.noAction }),
          el('li', { text: n.coveragePeriod }),
          el('li', { text: n.contactIfWrong }),
          el('li', { text: n.contactAndAccess }),
        ),
        el('p', { className: 'muted', text: n.scopeNote }),
      ),
    );
  }
  return el('section', { className: 'notice-box notice-renewal', 'aria-labelledby': 'renewal-title' },
    el('p', { className: 'kicker', text: 'Health coverage notice · separate from monthly work' }),
    el('h3', { id: 'renewal-title', text: n.title }),
    el('p', { text: n.coverageStatus }),
    el('ul', { className: 'clean-list' },
      el('li', { text: n.noAction }),
      el('li', { text: n.coveragePeriod }),
      el('li', { text: n.contactIfWrong }),
      el('li', { text: n.contactAndAccess }),
    ),
    el('p', { className: 'muted', text: n.scopeNote }),
  );
}

function renderMonthlyStatusBox() {
  return el('section', { className: 'notice-box notice-good', 'aria-labelledby': 'monthly-title' },
    el('p', { className: 'kicker', text: 'Monthly work check' }),
    el('h3', { id: 'monthly-title', text: 'October 2026: Complete' }),
    el('p', { text: 'Your monthly work check is complete. You do not need to send anything else for October.' }),
    el('p', { className: 'muted', text: 'This monthly work check is separate from your health coverage notice.' }),
  );
}

function renderPreConsentBox() {
  return el('section', { className: 'card-box pre-consent-box', 'aria-labelledby': 'pre-consent-title' },
    el('h3', { id: 'pre-consent-title', text: 'Before you choose' }),
    el('ul', { className: 'clean-list' }, PRE_CONSENT_NOTICE.map((line) => el('li', { text: line }))),
  );
}

function renderConsentRows(live, ended, allowStop) {
  const canStop = allowStop !== false;
  const all = [...live, ...ended];
  if (!all.length) return el('p', { className: 'empty-box', text: 'You are not sharing with any organization right now.' });

  if (state.option === 'govuk') {
    return el('dl', { className: 'govuk-summary-list' }, all.map((c) =>
      el('div', { className: 'govuk-summary-row' },
        el('dt', { className: 'govuk-summary-key', text: c.partner }),
        el('dd', { className: 'govuk-summary-val' },
          el('span', { className: `tag ${c.status === 'active' ? 'tag-good' : 'tag-muted'}`, text: c.status === 'active' ? 'Sharing' : 'Stopped' }),
          el('div', { className: 'muted', text: c.status === 'active' ? `Until ${c.endsOn}. ${c.lastReport}.` : `Stopped ${c.stoppedAt}.` }),
        ),
        el('dd', { className: 'govuk-summary-act' },
          c.status === 'active' && canStop ? btn('Stop sharing', 'stop-sharing', 'link-btn danger-link', { 'data-partner-id': c.partnerId }) : el('span', { className: 'muted', text: '—' }),
        ),
      ),
    ));
  }

  return el('div', { className: 'consent-list' }, all.map((c) =>
    el('div', { className: 'consent-row' },
      el('div', {},
        el('strong', { text: c.partner }),
        el('div', { className: 'muted', text: c.status === 'active' ? `Sharing until ${c.endsOn}. ${c.lastReport}.` : `Stopped ${c.stoppedAt}.` }),
      ),
      el('div', { className: 'row-actions' },
        el('span', { className: `tag ${c.status === 'active' ? 'tag-good' : 'tag-muted'}`, text: c.status === 'active' ? 'Sharing' : 'Stopped' }),
        c.status === 'active' && canStop ? btn('Stop sharing', 'stop-sharing', 'btn-danger', { 'data-partner-id': c.partnerId }) : null,
      ),
    ),
  ));
}

function renderAddSharingForm() {
  const candidates = AVAILABLE_PARTNERS.filter((p) => !state.personConsents.some((c) => c.partnerId === p.id && c.status === 'active'));
  if (!candidates.length) return el('p', { className: 'empty-box', text: 'You are already sharing with every listed organization.' });
  return el('div', { className: 'form-row' },
    el('label', { className: 'field' },
      el('span', { text: 'Organization' }),
      el('select', { id: 'share-partner', 'aria-label': 'Organization' },
        candidates.map((p) => el('option', { value: String(p.id), text: `${p.name} — ${p.detail}` })),
      ),
    ),
    el('label', { className: 'field' },
      el('span', { text: 'For how long' }),
      el('select', { id: 'share-duration', 'aria-label': 'Duration' },
        [['3', '3 months'], ['6', '6 months'], ['12', '1 year']].map((d) =>
          el('option', { value: d[0], selected: d[0] === '6', text: d[1] }),
        ),
      ),
    ),
    btn('Allow sharing', 'add-sharing', 'btn-primary'),
  );
}

function renderSignInPreview() {
  return el('section', { className: 'card-box', 'aria-labelledby': 'signin-title' },
    el('p', { className: 'kicker', text: 'One-time code sign-in' }),
    el('h2', { id: 'signin-title', text: 'Sign in with your case number and code' }),
    el('p', { className: 'lead', text: 'A caseworker gives you a one-time 24-hour code after verifying who you are. This preview does not ask for a real code.' }),
    el('div', { className: 'action-row' },
      btn('Continue to Case C-1001', 'enter-person', 'btn-primary'),
    ),
  );
}

function queueFilterControl() {
  return el('label', { className: 'field field-inline' },
    el('span', { text: 'Filter' }),
    el('select', { id: 'queue-filter', 'data-filter': 'queue' },
      [['all', 'All programs'], ['urgent', 'Urgent Medicaid'], ['snap', 'SNAP'], ['medicaid', 'Medicaid']].map((o) =>
        el('option', { value: o[0], selected: state.queueFilter === o[0], text: o[1] }),
      ),
    ),
  );
}

function renderCaseInspector(item) {
  if (!item) return el('div', { className: 'card-box empty-box', text: 'All reports in this filter have been reviewed in preview.' });
  const caseData = getCase(item.caseId);
  const period = caseData ? caseData.periods.find((p) => p.month === item.month) : null;
  return el('article', { className: 'inspector-card', 'aria-labelledby': 'inspector-title' },
    el('div', { className: 'inspector-head' },
      el('div', {},
        el('p', { className: 'kicker', text: `Report ${item.id} · ${item.program}` }),
        el('h3', { id: 'inspector-title', text: `Case ${item.caseId}` }),
      ),
      el('span', { className: `tag ${item.urgent ? 'tag-urgent' : item.missingItem ? 'tag-warn' : 'tag-info'}`, text: item.urgent ? 'Urgent deadline' : item.missingItem ? 'Hold · Consent' : 'Standard' }),
    ),
    el('p', { text: item.summary }),
    el('dl', { className: 'kv-list' },
      el('div', { className: 'kv-row' }, el('dt', { text: 'Organization' }), el('dd', { text: item.partner })),
      el('div', { className: 'kv-row' }, el('dt', { text: 'Received' }), el('dd', { text: item.received })),
      el('div', { className: 'kv-row' }, el('dt', { text: 'Consent' }), el('dd', { text: item.consentActive ? 'Active' : 'Missing — hold before approval' })),
      el('div', { className: 'kv-row' }, el('dt', { text: 'Deadline' }), el('dd', { text: item.urgent ? item.deadline : 'Standard queue' })),
      period ? el('div', { className: 'kv-row' }, el('dt', { text: 'Monthly context' }), el('dd', { text: `${period.label}: ${period.medicaidResult}` })) : null,
    ),
    item.missingItem ? el('div', { className: 'notice-box notice-urgent' },
      el('strong', { text: 'Hold required: ' }),
      el('span', { text: item.missingItem }),
    ) : null,
    el('div', { className: 'action-row' },
      btn('Approve report', 'review-outcome', 'btn-primary', { 'data-outcome': 'Approved', 'data-queue-id': item.id }),
      btn('Return for follow-up', 'review-outcome', 'btn-secondary', { 'data-outcome': 'Returned for follow-up', 'data-queue-id': item.id }),
    ),
  );
}

function renderMonthlyResultsPanel() {
  const caseIds = Object.keys(initial.cases);
  const caseId = state.selectedCaseId || initial.selectedCaseId;
  const caseData = getCase(caseId);
  return el('section', { className: 'card-box' },
    el('div', { className: 'panel-head' },
      el('div', {},
        el('h2', { text: 'Monthly results by period' }),
        el('p', { className: 'muted', text: 'Agency records are checked first; approved partner reports fill gaps. Pending reports are never counted yet.' }),
      ),
      el('label', { className: 'field' },
        el('span', { text: 'Case' }),
        el('select', { id: 'case-filter', 'data-filter': 'case' },
          caseIds.map((id) => el('option', { value: id, selected: id === caseId, text: `${id} (${getCase(id).programs.join(' / ')})` })),
        ),
      ),
    ),
    el('div', { className: 'period-stack' }, caseData.periods.map((period) => {
      const key = `${caseId}-${period.month}`;
      const open = state.expandedPeriods.has(key);
      const trailOpen = state.expandedTrails.has(key);
      return el('details', { className: 'period-box', open },
        el('summary', { 'data-action': 'toggle-period', 'data-period-key': key },
          el('div', {},
            el('strong', { text: period.label }),
            el('div', { className: 'muted', text: period.alert }),
          ),
          el('span', { className: `tag ${period.alertTone === 'bad' ? 'tag-urgent' : period.alertTone === 'good' ? 'tag-good' : 'tag-warn'}`, text: period.alertTone === 'bad' ? 'Deadline' : period.alertTone === 'good' ? 'Complete' : 'Review' }),
        ),
        el('div', { className: 'period-body' },
          el('dl', { className: 'kv-list' },
            el('div', { className: 'kv-row' }, el('dt', { text: 'SNAP' }), el('dd', { text: period.snapResult })),
            el('div', { className: 'kv-row' }, el('dt', { text: 'Medicaid' }), el('dd', { text: period.medicaidResult })),
          ),
          el('details', { className: 'trail-box', open: trailOpen },
            el('summary', { 'data-action': 'toggle-trail', 'data-period-key': key, text: 'Sources checked (agency first)' }),
            el('ol', { className: 'clean-list' }, period.sourcesTrail.map((s) =>
              el('li', {}, el('strong', { text: `${s.source}: ` }), el('span', { text: s.outcome })),
            )),
          ),
        ),
      );
    })),
  );
}

function renderExPartePanel() {
  const s = initial.exParteSummary;
  return el('section', { className: 'card-box' },
    el('p', { className: 'kicker', text: `Ex parte operations · ${s.reportingPeriod}` }),
    el('h2', { text: 'Administrative renewal summary' }),
    el('div', { className: 'kpi-grid' },
      [
        ['Cases reviewed', s.totalCasesReviewed],
        ['Verified without contact', s.verifiedWithoutContact],
        ['Admin rate', s.exParteRate],
        ['Partner-assisted', s.partnerAssistedCases],
        ['No-action notices ready', s.noActionNoticesReady],
        ['Waiting for staff review', s.pendingHumanReview],
      ].map((m) => el('div', { className: 'kpi-tile' }, el('span', { className: 'muted', text: m[0] }), el('strong', { text: String(m[1]) }))),
    ),
    el('div', { className: 'notice-box notice-urgent' },
      el('strong', { text: 'Human decision boundary: ' }),
      el('span', { text: 'A rules check organizes records and flags cases ready for review. It cannot approve, deny, or end coverage; a qualified caseworker must decide.' }),
    ),
    renderNoActionNotice(),
  );
}

function renderAdminContent(isOwner) {
  if (state.adminSection === 'accounts') {
    return el('section', { className: 'card-box' },
      el('p', { className: 'kicker', text: isOwner ? 'Platform Owner · Governance' : 'Admin · Accounts' }),
      el('h2', { text: 'Owner, admin, and caseworker accounts' }),
      isOwner ? el('div', { className: 'notice-box notice-good' },
        el('strong', { text: 'Platform Owner safeguard active: ' }),
        el('span', { text: 'One-time setup code is retired. No other admin can deactivate or change the Platform Owner account.' }),
      ) : null,
      el('div', { className: 'table-wrap' },
        el('table', { className: 'data-table' },
          el('thead', {}, el('tr', {}, el('th', { text: 'Account' }), el('th', { text: 'Role' }), el('th', { text: 'Programs' }), el('th', { text: 'Status' }))),
          el('tbody', {}, initial.adminAccounts.map((a) => el('tr', {},
            el('th', { scope: 'row', text: `${a.displayName} (${a.username})` }),
            el('td', { 'data-label': 'Role', text: a.role === 'owner' ? 'Platform Owner' : a.role === 'admin' ? 'Admin' : 'Caseworker' }),
            el('td', { 'data-label': 'Programs', text: a.programs.join(', ') }),
            el('td', { 'data-label': 'Status' }, el('span', { className: `tag ${a.role === 'owner' ? 'tag-info' : 'tag-good'}`, text: a.status })),
          ))),
        ),
      ),
    );
  }
  if (state.adminSection === 'partners') {
    return el('section', { className: 'card-box' },
      el('p', { className: 'kicker', text: 'Partner registry' }),
      el('h2', { text: 'Community partner organizations & key counts' }),
      el('p', { className: 'muted', text: 'Signing keys live on partner servers only. Private keys are never shown or tested in the browser.' }),
      el('div', { className: 'table-wrap' },
        el('table', { className: 'data-table' },
          el('thead', {}, el('tr', {}, el('th', { text: 'Organization' }), el('th', { text: 'Agreement' }), el('th', { text: 'Active keys' }), el('th', { text: 'Last report' }))),
          el('tbody', {}, initial.adminPartners.map((p) => el('tr', {},
            el('th', { scope: 'row', text: p.name }),
            el('td', { 'data-label': 'Agreement', text: p.agreementStatus }),
            el('td', { 'data-label': 'Active keys', text: `${p.activeKeys} of 5 max` }),
            el('td', { 'data-label': 'Last report', text: p.lastReport }),
          ))),
        ),
      ),
    );
  }
  return el('section', { className: 'card-box' },
    el('p', { className: 'kicker', text: 'Tamper-evident audit log' }),
    el('h2', { text: 'Audit log & signed checkpoint' }),
    el('div', { className: 'notice-box notice-good' },
      el('strong', { text: 'Checkpoint verified: ' }),
      el('span', { text: '412 chained entries match the latest RFC 9162 / C2SP signed checkpoint.' }),
    ),
    el('ol', { className: 'timeline-list' }, initial.auditEntries.map((e) =>
      el('li', { className: 'timeline-item done' },
        el('strong', { text: `#${e.seq} · ${e.actor}` }),
        el('div', { text: e.action }),
        el('div', { className: 'muted', text: e.timestamp }),
      ),
    )),
  );
}

function renderPartnerContent() {
  if (state.partnerSection === 'submit') {
    return el('section', { className: 'card-box' },
      el('p', { className: 'kicker', text: 'Community Job Center · Partner submission' }),
      el('h2', { text: 'Submit a certified report (preview)' }),
      el('p', { className: 'muted', text: 'Active person consent is enforced on every submission. Pick Case C-1003 to test the 403 CONSENT_REQUIRED safeguard.' }),
      el('div', { className: 'form-row' },
        el('label', { className: 'field' },
          el('span', { text: 'Case ID' }),
          el('select', { id: 'partner-case' },
            [['C-1001', 'C-1001 (Active consent)'], ['C-1002', 'C-1002 (Active consent)'], ['C-1003', 'C-1003 (No consent — blocked)']].map((o) =>
              el('option', { value: o[0], text: o[1] }),
            ),
          ),
        ),
        el('label', { className: 'field' },
          el('span', { text: 'Program' }),
          el('select', { id: 'partner-program' },
            [['SNAP', 'SNAP'], ['Medicaid', 'Medicaid']].map((o) => el('option', { value: o[0], text: o[1] })),
          ),
        ),
        el('label', { className: 'field' },
          el('span', { text: 'Report type' }),
          el('select', { id: 'partner-type' },
            [['Work hours certification', 'Work hours certification'], ['Training hours certification', 'Training hours certification'], ['Exemption claim', 'Exemption claim']].map((o) =>
              el('option', { value: o[0], text: o[1] }),
            ),
          ),
        ),
        btn('Submit certified report', 'submit-partner-report', 'btn-primary'),
      ),
      el('p', { className: 'muted', text: 'Production submissions use server-to-server RFC 9421 Ed25519 request signatures — never a browser signing tester.' }),
    );
  }
  if (state.partnerSection === 'reports') {
    return el('section', { className: 'card-box' },
      el('p', { className: 'kicker', text: 'Submission tracker' }),
      el('h2', { text: 'Submitted partner reports' }),
      el('div', { className: 'table-wrap' },
        el('table', { className: 'data-table' },
          el('thead', {}, el('tr', {}, el('th', { text: 'Report' }), el('th', { text: 'Case & program' }), el('th', { text: 'Type' }), el('th', { text: 'Status' }))),
          el('tbody', {}, state.partnerSubmissions.map((s) => el('tr', {},
            el('th', { scope: 'row', text: `${s.id} (${s.month})` }),
            el('td', { 'data-label': 'Case & program', text: `${s.caseId} · ${s.program}` }),
            el('td', { 'data-label': 'Type', text: s.type }),
            el('td', { 'data-label': 'Status' }, el('span', { className: `tag ${s.status.includes('Approved') ? 'tag-good' : 'tag-warn'}`, text: s.status })),
          ))),
        ),
      ),
    );
  }
  return el('section', { className: 'card-box' },
    el('p', { className: 'kicker', text: 'API & consent rules' }),
    el('h2', { text: 'Partner integration readiness' }),
    el('ul', { className: 'clean-list' },
      el('li', { text: 'Data sharing agreement: Active for Community Job Center.' }),
      el('li', { text: 'Consent enforcement: Missing consent returns 403 CONSENT_REQUIRED.' }),
      el('li', { text: 'Key security: Private signing keys stay on the partner server; zero credentials in browser code.' }),
      el('li', { text: 'Caseworker review: Accepted reports return 201 and remain pending until staff review.' }),
    ),
  );
}

/* ==========================================================================
   3. SIX GENUINELY DISTINCT PRODUCT ARCHITECTURES
   ========================================================================== */
function getRoleNavItems() {
  if (state.role === 'caseworker') return [['queue', 'Review queue', visibleQueue().length], ['months', 'Monthly results', null], ['exparte', 'Ex parte renewals', null]];
  if (state.role === 'admin' || state.role === 'owner') return [['accounts', state.role === 'owner' ? 'Admins & staff' : 'Staff accounts', 4], ['partners', 'Partner orgs', 4], ['audit', 'Audit log', null]];
  if (state.role === 'partner') return [['submit', 'Submit report', null], ['reports', 'Submitted reports', state.partnerSubmissions.length], ['api', 'API & consent rules', null]];
  return [];
}

function activeRoleSection() {
  if (state.role === 'caseworker') return state.staffSection;
  if (state.role === 'admin' || state.role === 'owner') return state.adminSection;
  if (state.role === 'partner') return state.partnerSection;
  return '';
}

function sectionActionName() {
  if (state.role === 'caseworker') return 'choose-section';
  if (state.role === 'admin' || state.role === 'owner') return 'choose-admin-section';
  return 'choose-partner-section';
}

function renderCaseworkerQueueByArchitecture() {
  const items = visibleQueue();
  const sel = queueRecord(state.selectedQueueId);
  const record = (sel && !state.outcomes[sel.id] && items.some((i) => i.id === sel.id)) ? sel : items[0];

  // Option 1 (USWDS): Structured high-contrast USWDS table + detail card below
  if (state.option === 'uswds') {
    return el('div', { className: 'stack-lg' },
      el('section', { className: 'card-box' },
        el('div', { className: 'panel-head' },
          el('div', {}, el('h2', { text: 'Partner report review queue' }), el('p', { className: 'muted', text: 'Reports facing Medicaid noncompliance deadlines appear first.' })),
          queueFilterControl(),
        ),
        el('div', { className: 'table-wrap' },
          el('table', { className: 'data-table' },
            el('thead', {}, el('tr', {}, el('th', { text: 'Report' }), el('th', { text: 'Case' }), el('th', { text: 'Deadline' }), el('th', { text: 'Consent / check' }), el('th', { text: 'Action' }))),
            el('tbody', {}, items.length ? items.map((item) => el('tr', { className: record && record.id === item.id ? 'row-selected' : '' },
              el('th', { scope: 'row' }, el('strong', { text: `${item.id} · ${item.program}` }), el('div', { className: 'muted', text: `${item.partner} — ${item.summary}` })),
              el('td', { 'data-label': 'Case', text: item.caseId }),
              el('td', { 'data-label': 'Deadline' }, el('span', { className: `tag ${item.urgent ? 'tag-urgent' : 'tag-muted'}`, text: item.urgent ? item.deadline : 'Standard' })),
              el('td', { 'data-label': 'Check', text: item.missingItem || 'Consent active' }),
              el('td', { 'data-label': 'Action' }, btn(record && record.id === item.id ? 'Selected' : 'Review', 'select-queue', 'btn-secondary', { 'data-queue-id': item.id })),
            )) : el('tr', {}, el('td', { colspan: '5', className: 'empty-box', text: 'No open reports match this filter.' }))),
          ),
        ),
      ),
      renderCaseInspector(record),
    );
  }

  // Option 2 (CfA Staff Hub) & Option 6 (Timeline): True Master / Detail Split Pane
  if (state.option === 'cfa' || state.option === 'timeline') {
    return el('div', { className: 'split-hub' },
      el('div', { className: 'card-box' },
        el('div', { className: 'panel-head' }, el('h2', { text: `Open queue (${items.length})` }), queueFilterControl()),
        el('div', { className: 'triage-list' }, items.length ? items.map((item) =>
          el('button', {
            type: 'button',
            className: `triage-row${item.urgent ? ' is-urgent' : ''}${record && record.id === item.id ? ' is-selected' : ''}`,
            'data-action': 'select-queue',
            'data-queue-id': item.id,
          },
          el('div', {},
            el('strong', { text: `${item.id} · ${item.program} · Case ${item.caseId}` }),
            el('div', { className: 'muted', text: `${item.partner} · ${item.summary}` }),
          ),
          el('span', { className: `tag ${item.urgent ? 'tag-urgent' : item.missingItem ? 'tag-warn' : 'tag-muted'}`, text: item.urgent ? 'Urgent' : item.missingItem ? 'Hold' : 'Standard' }),
          ),
        ) : el('p', { className: 'empty-box', text: 'No open reports match this filter.' })),
      ),
      el('div', { className: 'stack-md' },
        state.option === 'timeline' && record ? el('section', { className: 'card-box' },
          el('p', { className: 'kicker', text: 'Consent-first verification order' }),
          el('ol', { className: 'timeline-list' },
            el('li', { className: `timeline-item ${record.consentActive ? 'done' : 'warn'}` }, el('strong', { text: record.consentActive ? '1. Active consent verified' : '1. Consent missing — hold' }), el('div', { className: 'muted', text: record.partner })),
            el('li', { className: 'timeline-item done' }, el('strong', { text: '2. Agency records checked first' }), el('div', { className: 'muted', text: `Received ${record.received}` })),
            el('li', { className: `timeline-item ${record.urgent ? 'warn' : 'active'}` }, el('strong', { text: record.urgent ? `3. ${record.deadline}` : '3. Ready for caseworker decision' })),
          ),
        ) : null,
        renderCaseInspector(record),
      ),
    );
  }

  // Option 3 (GOV.UK): Stark hairline Summary List + inline review sheet
  if (state.option === 'govuk') {
    return el('div', { className: 'stack-lg' },
      el('div', { className: 'panel-head' }, el('h2', { text: 'Reports waiting for review' }), queueFilterControl()),
      items.length ? el('dl', { className: 'govuk-summary-list' }, items.map((item) =>
        el('div', { className: 'govuk-summary-row' },
          el('dt', { className: 'govuk-summary-key', text: `${item.id} (${item.caseId})` }),
          el('dd', { className: 'govuk-summary-val' },
            el('strong', { text: `${item.program} — ${item.partner}` }),
            el('div', { className: 'muted', text: item.summary }),
            el('span', { className: `tag ${item.urgent ? 'tag-urgent' : item.missingItem ? 'tag-warn' : 'tag-info'}`, text: item.urgent ? item.deadline : item.missingItem ? 'Consent missing' : 'Standard' }),
          ),
          el('dd', { className: 'govuk-summary-act' }, btn(record && record.id === item.id ? 'Viewing' : 'Review', 'select-queue', 'link-btn', { 'data-queue-id': item.id })),
        ),
      )) : el('p', { className: 'empty-box', text: 'No open reports match this filter.' }),
      renderCaseInspector(record),
    );
  }

  // Option 4 (BenefitsCal): Modular 2-column Triage Cards + Inspector
  if (state.option === 'benefitscal') {
    return el('div', { className: 'stack-lg' },
      el('div', { className: 'panel-head' }, el('h2', { text: 'Partner report cards' }), queueFilterControl()),
      el('div', { className: 'card-grid-2' }, items.length ? items.map((item) =>
        el('button', {
          type: 'button',
          className: `triage-card${item.urgent ? ' is-urgent' : ''}${record && record.id === item.id ? ' is-selected' : ''}`,
          'data-action': 'select-queue',
          'data-queue-id': item.id,
        },
        el('div', { className: 'triage-card-top' },
          el('strong', { text: `${item.id} · ${item.program}` }),
          el('span', { className: `tag ${item.urgent ? 'tag-urgent' : item.missingItem ? 'tag-warn' : 'tag-muted'}`, text: item.urgent ? 'Urgent' : item.missingItem ? 'Hold' : 'Standard' }),
        ),
        el('div', { className: 'muted', text: `Case ${item.caseId} · ${item.partner}` }),
        el('div', { text: item.summary }),
        item.urgent ? el('div', { className: 'urgent-line', text: item.deadline }) : null,
        ),
      ) : el('p', { className: 'empty-box', text: 'No open reports match this filter.' })),
      renderCaseInspector(record),
    );
  }

  // Option 5 (Civic Editorial): Expandable Month-Grouped Folders
  const months = [...new Set(items.map((i) => i.month))].sort().reverse();
  return el('div', { className: 'stack-lg' },
    el('div', { className: 'panel-head' }, el('h2', { text: 'Reports grouped by month' }), queueFilterControl()),
    el('div', { className: 'period-stack' }, months.length ? months.map((m) => {
      const group = items.filter((i) => i.month === m);
      const urgent = group.some((i) => i.urgent);
      return el('details', { className: 'period-box', open: urgent },
        el('summary', {},
          el('div', {}, el('strong', { text: monthLabel(m) }), el('div', { className: 'muted', text: `${group.length} ${group.length === 1 ? 'report' : 'reports'}` })),
          urgent ? el('span', { className: 'tag tag-urgent', text: 'Urgent deadline' }) : null,
        ),
        el('div', { className: 'period-body triage-list' }, group.map((item) =>
          el('button', {
            type: 'button',
            className: `triage-row${item.urgent ? ' is-urgent' : ''}${record && record.id === item.id ? ' is-selected' : ''}`,
            'data-action': 'select-queue',
            'data-queue-id': item.id,
          },
          el('div', {}, el('strong', { text: `${item.id} · ${item.program} · Case ${item.caseId}` }), el('div', { className: 'muted', text: `${item.partner} — ${item.summary}` })),
          el('span', { className: `tag ${item.urgent ? 'tag-urgent' : 'tag-muted'}`, text: item.urgent ? item.deadline : 'Standard' }),
          ),
        )),
      );
    }) : el('p', { className: 'empty-box', text: 'No open reports match this filter.' })),
    renderCaseInspector(record),
  );
}

function renderPersonByArchitecture() {
  if (state.personView === 'signin') return renderSignInPreview();
  const live = state.personConsents.filter((c) => c.status === 'active');
  const ended = state.personConsents.filter((c) => c.status !== 'active');

  // Option 1: USWDS Official 4-step Step Indicator + Right Status Column
  if (state.option === 'uswds') {
    const step = state.clarityPersonStep;
    const steps = ['Read first', 'Choose org', 'Review', 'Change later'];
    const body = step === 1
      ? [el('h2', { text: 'Read before sharing' }), renderPreConsentBox(), el('div', { className: 'action-row' }, btn('Next: choose an organization', 'clarity-next-step', 'btn-primary', { 'data-step': '2' }), btn('Continue without sharing', 'clarity-review', 'btn-secondary'))]
      : step === 2
        ? [el('h2', { text: 'Choose an organization' }), renderAddSharingForm(), el('div', { className: 'action-row' }, btn('Back', 'clarity-previous-step', 'btn-secondary', { 'data-step': '1' }), btn('Skip to review', 'clarity-review', 'btn-secondary'))]
        : step === 3
          ? [el('h2', { text: 'Review your choices' }), renderConsentRows(live, ended, false), el('div', { className: 'action-row' }, btn('Back', 'clarity-previous-step', 'btn-secondary', { 'data-step': '2' }), btn('Next: how to stop sharing', 'clarity-next-step', 'btn-primary', { 'data-step': '4' }))]
          : [el('h2', { text: 'Stop sharing anytime' }), renderConsentRows(live, ended, true), el('div', { className: 'action-row' }, btn('Back to review', 'clarity-previous-step', 'btn-secondary', { 'data-step': '3' }))];
    return el('div', { className: 'two-col-main' },
      el('section', { className: 'card-box' },
        el('ol', { className: 'uswds-steps', 'aria-label': 'Progress' }, steps.map((label, i) =>
          el('li', { className: i + 1 < step ? 'is-complete' : i + 1 === step ? 'is-current' : '' },
            el('span', { className: 'step-num', text: String(i + 1) }),
            el('span', { className: 'step-lbl', text: label }),
          ),
        )),
        body,
      ),
      el('aside', { className: 'stack-md' }, renderMonthlyStatusBox(), renderNoActionNotice()),
    );
  }

  // Option 2: Code for America / GetYourRefund Ultra-Calm Centered 560px Intake Card
  if (state.option === 'cfa') {
    return el('div', { className: 'cfa-centered' },
      el('div', { className: 'cfa-progress-track', 'aria-hidden': 'true' }, el('div', { className: 'cfa-progress-fill', style: 'width: 75%' })),
      el('section', { className: 'card-box cfa-card' },
        el('p', { className: 'kicker', text: 'Case C-1001 · October 2026' }),
        el('h2', { text: 'You’re all set for October.' }),
        el('p', { className: 'lead', text: 'Your monthly work check is complete. Below, you can control which local organizations may share your hours.' }),
        renderConsentRows(live, ended, true),
        el('details', { className: 'cfa-drawer' },
          el('summary', { text: '+ Allow another organization to share' }),
          renderPreConsentBox(),
          renderAddSharingForm(),
        ),
      ),
      renderNoActionNotice(),
    );
  }

  // Option 3: GOV.UK / USDS Single-Column Summary List & Notification Banner
  if (state.option === 'govuk') {
    return el('div', { className: 'govuk-narrow' },
      renderNoActionNotice(),
      el('h2', { text: 'Monthly work check' }),
      el('div', { className: 'govuk-inset', text: 'October 2026 is complete. You do not need to send anything else for October.' }),
      el('h2', { text: 'Organizations allowed to share' }),
      renderConsentRows(live, ended, true),
      el('h2', { text: 'Allow another organization' }),
      renderPreConsentBox(),
      renderAddSharingForm(),
    );
  }

  // Option 4: BenefitsCal / Nava Hero Snapshot + Modular Service Cards
  if (state.option === 'benefitscal') {
    return el('div', { className: 'stack-lg' },
      el('div', { className: 'two-col-even' },
        el('section', { className: 'card-box' },
          el('p', { className: 'kicker', text: 'Your sharing permissions' }),
          el('h2', { text: 'Who can send your hours' }),
          renderConsentRows(live, ended, true),
          el('h3', { className: 'subhead', text: 'Allow another organization' }),
          renderAddSharingForm(),
        ),
        el('div', { className: 'stack-md' }, renderPreConsentBox(), renderNoActionNotice()),
      ),
    );
  }

  // Option 5: Civic Editorial (Warm Serif + Generous Reading Columns)
  if (state.option === 'editorial') {
    return el('div', { className: 'two-col-even' },
      el('section', { className: 'card-box' },
        el('p', { className: 'kicker', text: 'Your choices · Case C-1001' }),
        el('h2', { text: 'You are in charge of sharing.' }),
        el('p', { className: 'lead', text: 'Saying yes lets one organization send only your work or training details. You can stop at any time.' }),
        renderConsentRows(live, ended, true),
        el('details', { className: 'period-box' },
          el('summary', { text: 'Allow another organization' }),
          el('div', { className: 'period-body' }, renderAddSharingForm()),
        ),
      ),
      el('aside', { className: 'stack-md' }, renderPreConsentBox(), renderMonthlyStatusBox(), renderNoActionNotice()),
    );
  }

  // Option 6: Case Timeline Workbench ("What is done · What is next")
  return el('div', { className: 'two-col-main' },
    el('section', { className: 'card-box' },
      el('p', { className: 'kicker', text: 'Case C-1001 timeline' }),
      el('h2', { text: 'What is done and what you can do' }),
      el('ol', { className: 'timeline-list' },
        el('li', { className: 'timeline-item done' }, el('strong', { text: 'October work check complete' }), el('div', { className: 'muted', text: 'Nothing else to send for October 2026.' })),
        el('li', { className: 'timeline-item done' }, el('strong', { text: 'Medicaid coverage renewed through Dec 31, 2027' }), el('div', { className: 'muted', text: 'No form needed unless your details changed.' })),
        el('li', { className: 'timeline-item active' }, el('strong', { text: `${live.length} active sharing ${live.length === 1 ? 'permission' : 'permissions'}` }), el('div', { className: 'muted', text: 'Optional — manage below anytime.' })),
      ),
      renderConsentRows(live, ended, true),
      el('h3', { className: 'subhead', text: 'Allow another organization' }),
      renderAddSharingForm(),
    ),
    el('aside', { className: 'stack-md' }, renderNoActionNotice(), renderPreConsentBox()),
  );
}

function renderActiveRoleBody() {
  if (state.role === 'person') return renderPersonByArchitecture();
  if (state.role === 'caseworker') {
    if (state.staffSection === 'queue') return renderCaseworkerQueueByArchitecture();
    if (state.staffSection === 'months') return renderMonthlyResultsPanel();
    return renderExPartePanel();
  }
  if (state.role === 'admin' || state.role === 'owner') return renderAdminContent(state.role === 'owner');
  return renderPartnerContent();
}

/* ==========================================================================
   4. FULL PRODUCT SHELL PER DESIGN OPTION (DESKTOP & TABLET)
   ========================================================================== */
function renderProductApp() {
  const role = ROLES.find((r) => r.id === state.role) || ROLES[0];
  const navItems = getRoleNavItems();
  const activeSec = activeRoleSection();
  const navAction = sectionActionName();
  const liveConsents = state.personConsents.filter((c) => c.status === 'active').length;
  const openReports = visibleQueue().length;
  const urgentReports = visibleQueue().filter((i) => i.urgent).length;

  const statusToast = state.notice
    ? el('div', { id: 'notice-status', className: 'live-toast', role: 'status', 'aria-live': 'polite', text: state.notice })
    : el('div', { id: 'notice-status', className: 'visually-hidden', role: 'status', 'aria-live': 'polite' });

  // --- OPTION 1: USWDS OFFICIAL AGENCY PORTAL ---
  if (state.option === 'uswds') {
    return el('div', { className: 'app-shell theme-uswds' },
      el('div', { className: 'uswds-banner' },
        el('div', { className: 'app-container uswds-banner-inner' },
          el('span', { text: 'An official public-benefits agency portal · Sample design preview' }),
          btn(state.uswdsBannerOpen ? 'Hide details ▲' : 'Here’s how you know ▼', 'toggle-uswds-banner', 'uswds-banner-btn'),
        ),
        state.uswdsBannerOpen ? el('div', { className: 'app-container uswds-banner-expand' },
          el('p', { text: 'Official websites use verified agency domains and HTTPS encryption. This screen uses sample records only and does not save data.' }),
        ) : null,
      ),
      el('div', { className: 'uswds-header' },
        el('div', { className: 'app-container uswds-header-inner' },
          el('div', {},
            el('span', { className: 'uswds-agency', text: 'Department of Human Services' }),
            el('strong', { className: 'uswds-service', text: 'Partner Change Reporting' }),
          ),
          el('div', { className: 'header-actions' },
            state.role === 'person' ? btn('Sign-in preview', 'enter-signin', 'uswds-header-btn') : null,
            state.role === 'caseworker' ? btn('Issue person code', 'issue-access-code', 'uswds-header-btn') : null,
            el('span', { className: 'role-chip', text: role.label }),
          ),
        ),
      ),
      el('div', { className: 'app-container app-main' },
        statusToast,
        el('div', { className: 'page-intro' },
          el('h1', { text: role.heading }),
          el('p', { className: 'lead', text: role.subtitle }),
        ),
        navItems.length ? el('div', { className: 'uswds-layout' },
          el('nav', { className: 'uswds-sidenav', 'aria-label': `${role.label} navigation` },
            navItems.map((n) => btn(n[2] != null ? `${n[1]} (${n[2]})` : n[1], navAction, 'uswds-sidenav-item', {
              'data-section': n[0],
              'aria-current': activeSec === n[0] ? 'page' : null,
            })),
          ),
          el('div', { className: 'app-content' }, renderActiveRoleBody()),
        ) : renderActiveRoleBody(),
      ),
    );
  }

  // --- OPTION 2: CODE FOR AMERICA GUIDED INTAKE (PERSON) + DARK-RAIL STAFF HUB ---
  if (state.option === 'cfa') {
    if (state.role === 'person') {
      return el('div', { className: 'app-shell theme-cfa theme-cfa-person' },
        el('div', { className: 'cfa-person-header' },
          el('div', { className: 'cfa-centered cfa-header-row' },
            el('strong', { text: 'Partner Change Reporting' }),
            btn(state.personView === 'signin' ? 'Back to case' : 'Sign-in flow', state.personView === 'signin' ? 'enter-person' : 'enter-signin', 'link-btn'),
          ),
        ),
        el('div', { className: 'app-container app-main' }, statusToast, renderActiveRoleBody()),
      );
    }
    return el('div', { className: 'app-shell theme-cfa theme-cfa-hub' },
      el('div', { className: 'hub-layout' },
        el('aside', { className: 'hub-sidebar' },
          el('div', { className: 'hub-brand' },
            el('span', { className: 'hub-role', text: role.label }),
            el('strong', { text: 'Staff Hub' }),
          ),
          el('nav', { className: 'hub-nav', 'aria-label': `${role.label} navigation` },
            navItems.map((n) => btn(n[2] != null ? `${n[1]} · ${n[2]}` : n[1], navAction, 'hub-nav-item', {
              'data-section': n[0],
              'aria-current': activeSec === n[0] ? 'page' : null,
            })),
          ),
          state.role === 'caseworker' ? btn('+ Issue person code', 'issue-access-code', 'hub-side-cta') : null,
        ),
        el('div', { className: 'hub-main' },
          el('div', { className: 'hub-topbar' },
            el('h1', { text: role.heading }),
            el('span', { className: 'tag tag-info', text: `${role.label} · Sample data` }),
          ),
          statusToast,
          renderActiveRoleBody(),
        ),
      ),
    );
  }

  // --- OPTION 3: GOV.UK / USDS PLAIN SERVICE ---
  if (state.option === 'govuk') {
    return el('div', { className: 'app-shell theme-govuk' },
      el('div', { className: 'govuk-header' },
        el('div', { className: 'app-container govuk-header-inner' },
          el('strong', { className: 'govuk-brand', text: 'BENEFITS SERVICE' }),
          el('span', { className: 'govuk-service', text: 'Partner Change Reporting' }),
          el('span', { className: 'govuk-phase', text: role.label.toUpperCase() }),
        ),
      ),
      el('div', { className: 'govuk-blue-bar' }),
      navItems.length ? el('div', { className: 'govuk-subnav' },
        el('div', { className: 'app-container govuk-subnav-inner' },
          navItems.map((n) => btn(n[2] != null ? `${n[1]} (${n[2]})` : n[1], navAction, 'govuk-subnav-btn', {
            'data-section': n[0],
            'aria-current': activeSec === n[0] ? 'page' : null,
          })),
        ),
      ) : null,
      el('div', { className: 'app-container app-main' },
        statusToast,
        el('div', { className: 'page-intro' },
          el('h1', { text: role.heading }),
          el('p', { className: 'lead', text: role.subtitle }),
        ),
        renderActiveRoleBody(),
      ),
    );
  }

  // --- OPTION 4: BENEFITSCAL / NAVA MODERN STATE HUB ---
  if (state.option === 'benefitscal') {
    const tiles = state.role === 'person'
      ? [
        ['October work check', 'Complete', 'Nothing else to send', 'good'],
        ['Medicaid coverage', 'Renewed', 'Through Dec 31, 2027 · no form', 'info'],
        ['Active sharing', `${liveConsents} orgs`, 'Optional · stop anytime', 'accent'],
      ]
      : state.role === 'caseworker'
        ? [
          ['Urgent Medicaid deadlines', String(urgentReports), 'Review before due date', 'urgent'],
          ['Open partner reports', String(openReports), 'Pending caseworker review', 'accent'],
          ['Admin renewal rate', initial.exParteSummary.exParteRate, 'November 2026 sample', 'good'],
        ]
        : state.role === 'partner'
          ? [
            ['Submitted reports', String(state.partnerSubmissions.length), 'Community Job Center', 'accent'],
            ['Agreement status', 'Active', 'Signed API enabled', 'good'],
            ['Consent check', 'Enforced', '403 if not active', 'info'],
          ]
          : [
            ['Active accounts', String(initial.adminAccounts.length), 'Owner, admin & caseworkers', 'accent'],
            ['Partner orgs', String(initial.adminPartners.length), 'All agreements active', 'good'],
            ['Audit checkpoint', 'Verified', '412 chained entries', 'info'],
          ];

    return el('div', { className: 'app-shell theme-benefitscal' },
      el('div', { className: 'bcal-header' },
        el('div', { className: 'app-container bcal-header-inner' },
          el('strong', { text: 'State Benefits Portal' }),
          navItems.length ? el('nav', { className: 'bcal-nav' },
            navItems.map((n) => btn(n[1], navAction, 'bcal-nav-btn', {
              'data-section': n[0],
              'aria-current': activeSec === n[0] ? 'page' : null,
            })),
          ) : el('span', { className: 'role-chip', text: 'Case C-1001' }),
        ),
      ),
      el('div', { className: 'bcal-hero' },
        el('div', { className: 'app-container' },
          el('p', { className: 'bcal-kicker', text: `${role.label} dashboard` }),
          el('h1', { text: role.heading }),
          el('p', { className: 'bcal-sub', text: role.subtitle }),
        ),
      ),
      el('div', { className: 'app-container app-main bcal-overlap' },
        el('div', { className: 'snapshot-row' }, tiles.map((t) =>
          el('article', { className: `snapshot-card snap-${t[3]}` },
            el('span', { className: 'snap-label', text: t[0] }),
            el('strong', { className: 'snap-val', text: t[1] }),
            el('span', { className: 'muted', text: t[2] }),
          ),
        )),
        statusToast,
        renderActiveRoleBody(),
      ),
    );
  }

  // --- OPTION 5: CIVIC EDITORIAL / MARYLAND STYLE GUIDE ---
  if (state.option === 'editorial') {
    return el('div', { className: 'app-shell theme-editorial' },
      el('div', { className: 'ed-header' },
        el('div', { className: 'app-container ed-header-inner' },
          el('div', {},
            el('span', { className: 'kicker', text: `Public Benefits Service · ${role.label}` }),
            el('h1', { text: role.heading }),
            el('p', { className: 'lead', text: role.subtitle }),
          ),
          navItems.length ? el('nav', { className: 'ed-nav' },
            navItems.map((n) => btn(n[1], navAction, 'ed-nav-btn', {
              'data-section': n[0],
              'aria-current': activeSec === n[0] ? 'page' : null,
            })),
          ) : null,
        ),
      ),
      el('div', { className: 'app-container app-main' }, statusToast, renderActiveRoleBody()),
    );
  }

  // --- OPTION 6: CASE TIMELINE WORKBENCH ---
  return el('div', { className: 'app-shell theme-timeline' },
    el('div', { className: 'hub-layout' },
      el('aside', { className: 'hub-sidebar pine-sidebar' },
        el('div', { className: 'hub-brand' },
          el('span', { className: 'hub-role', text: role.label }),
          el('strong', { text: 'Case Timeline' }),
        ),
        navItems.length ? el('nav', { className: 'hub-nav' },
          navItems.map((n) => btn(n[2] != null ? `${n[1]} · ${n[2]}` : n[1], navAction, 'hub-nav-item', {
            'data-section': n[0],
            'aria-current': activeSec === n[0] ? 'page' : null,
          })),
        ) : el('p', { className: 'pine-note', text: 'Chronological view of your work check, renewal notice, and sharing choices.' }),
      ),
      el('div', { className: 'hub-main' },
        el('div', { className: 'hub-topbar' },
          el('h1', { text: role.heading }),
          el('span', { className: 'tag tag-good', text: role.label }),
        ),
        statusToast,
        renderActiveRoleBody(),
      ),
    ),
  );
}

/* ==========================================================================
   5. MOBILE APP SHELL (390px) — ADOPTS THE SELECTED OPTION'S DESIGN SYSTEM
   ========================================================================== */
function renderMobileApp() {
  const role = ROLES.find((r) => r.id === state.role) || ROLES[0];
  const live = state.personConsents.filter((c) => c.status === 'active');
  const ended = state.personConsents.filter((c) => c.status !== 'active');

  const tabs = state.role === 'person'
    ? [['home', 'Home', 'choose-mobile-tab', state.mobilePersonTab], ['sharing', 'Sharing', 'choose-mobile-tab', state.mobilePersonTab], ['notices', 'Notices', 'choose-mobile-tab', state.mobilePersonTab]]
    : state.role === 'caseworker'
      ? [['queue', 'Queue', 'choose-section', state.staffSection], ['months', 'Monthly', 'choose-section', state.staffSection], ['exparte', 'Renewals', 'choose-section', state.staffSection]]
      : state.role === 'admin' || state.role === 'owner'
        ? [['accounts', 'Accounts', 'choose-admin-section', state.adminSection], ['partners', 'Partners', 'choose-admin-section', state.adminSection], ['audit', 'Audit', 'choose-admin-section', state.adminSection]]
        : [['submit', 'Submit', 'choose-partner-section', state.partnerSection], ['reports', 'Reports', 'choose-partner-section', state.partnerSection], ['api', 'API', 'choose-partner-section', state.partnerSection]];

  const screenBody = state.role === 'person'
    ? (state.mobilePersonTab === 'home'
      ? [renderMonthlyStatusBox(), renderNoActionNotice()]
      : state.mobilePersonTab === 'sharing'
        ? [el('section', { className: 'card-box' }, el('h3', { text: 'Who may share' }), renderConsentRows(live, ended, true)), el('section', { className: 'card-box' }, el('h3', { text: 'Allow organization' }), renderAddSharingForm())]
        : [renderNoActionNotice(), renderPreConsentBox()])
    : renderActiveRoleBody();

  return el('div', { className: `phone-shell theme-${state.option}` },
    el('div', { className: 'phone-status', 'aria-hidden': 'true' },
      el('span', { text: '9:41' }),
      el('span', { className: 'phone-notch' }),
      el('span', { text: '5G · 100%' }),
    ),
    el('div', { className: 'phone-topbar' },
      el('div', {},
        el('span', { className: 'kicker', text: `${OPTIONS.find((o) => o.id === state.option).shortName}` }),
        el('strong', { text: role.label }),
      ),
      el('span', { className: 'tag tag-info', text: 'Mobile App' }),
    ),
    el('div', { className: 'phone-body' },
      state.notice ? el('div', { className: 'live-toast', role: 'status', text: state.notice }) : null,
      screenBody,
    ),
    el('nav', { className: 'phone-tabs', 'aria-label': `${role.label} mobile tabs` },
      tabs.map((t) => btn(t[1], t[2], 'phone-tab', {
        [t[2] === 'choose-mobile-tab' ? 'data-tab' : 'data-section']: t[0],
        'aria-pressed': String(t[3] === t[0]),
      })),
    ),
  );
}

/* ==========================================================================
   6. DESIGN THINKING & COMPARISON DRAWER
   ========================================================================== */
function renderCompareDrawer() {
  if (!state.showCompare) return null;
  return el('section', { className: 'compare-drawer', 'aria-labelledby': 'compare-heading' },
    el('div', { className: 'app-container' },
      el('div', { className: 'panel-head' },
        el('div', {},
          el('p', { className: 'kicker', text: DESIGN_THINKING.framework }),
          el('h2', { id: 'compare-heading', text: 'Design Thinking Synthesis & Six-Option Comparison' }),
        ),
        btn('Close comparison', 'toggle-compare', 'btn-secondary'),
      ),
      el('p', { className: 'hmw-text', text: DESIGN_THINKING.hmw }),
      el('div', { className: 'insight-row' }, DESIGN_THINKING.insights.map((ins) =>
        el('article', { className: 'insight-box' },
          el('h3', { text: ins.title }),
          el('p', {}, el('strong', { text: 'Evidence: ' }), ins.evidence),
          el('p', {}, el('strong', { text: 'Implication: ' }), ins.implication),
        ),
      )),
      el('div', { className: 'compare-cards' }, OPTIONS.map((opt) => {
        const f = DESIGN_THINKING.adoptionForces[opt.id];
        return el('article', { className: 'compare-card' },
          el('p', { className: 'kicker', text: opt.patternLabel }),
          el('h3', { text: opt.name }),
          el('p', { text: opt.hypothesis }),
          el('dl', { className: 'forces-dl' },
            el('dt', { text: 'Push' }), el('dd', { text: f.push }),
            el('dt', { text: 'Pull' }), el('dd', { text: f.pull }),
            el('dt', { text: 'Anxiety' }), el('dd', { text: f.anxiety }),
            el('dt', { text: 'Riskiest assumption' }), el('dd', { text: f.riskiestAssumption }),
          ),
          btn(`Preview ${opt.shortName}`, 'choose-option', 'btn-primary', { 'data-option': opt.id }),
        );
      })),
      el('div', { className: 'card-box' },
        el('h3', { text: '5-User Validation Plan & Section 508 / WCAG 2.2 AA Readiness' }),
        el('p', { text: DESIGN_THINKING.testPlan }),
        el('ul', { className: 'clean-list' }, ACCESSIBILITY_CHECKS.map((a) =>
          el('li', {}, el('strong', { text: `${a.criterion} (${a.status}): ` }), a.detail),
        )),
      ),
    ),
  );
}

/* ==========================================================================
   7. RENDER & EVENT HANDLING
   ========================================================================== */
function render() {
  const stage = state.surface === 'mobile'
    ? el('div', { className: 'stage-center' }, renderMobileApp())
    : state.surface === 'tablet'
      ? el('div', { className: 'stage-center' }, el('div', { className: 'tablet-frame' }, renderProductApp()))
      : renderProductApp();

  root.replaceChildren(
    el('div', { className: 'preview-root' },
      el('a', { className: 'skip-link', href: '#product-stage', text: 'Skip to product preview' }),
      renderStudioBar(),
      renderCompareDrawer(),
      el('main', { id: 'product-stage', className: 'product-stage' }, stage),
    ),
  );
}

root.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;

  if (action === 'choose-option') {
    state.option = target.dataset.option;
    state.showCompare = false;
    state.notice = '';
    fetch('/v1/design-theme', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ themeId: state.option }),
    }).catch(() => {});
  } else if (action === 'choose-role') {
    state.role = target.dataset.role;
    state.notice = '';
  } else if (action === 'choose-surface') {
    state.surface = target.dataset.surface;
  } else if (action === 'toggle-compare') {
    state.showCompare = !state.showCompare;
  } else if (action === 'toggle-uswds-banner') {
    state.uswdsBannerOpen = !state.uswdsBannerOpen;
  } else if (action === 'choose-mobile-tab') {
    state.mobilePersonTab = target.dataset.tab;
    state.personView = 'status';
  } else if (action === 'enter-signin') {
    state.personView = 'signin';
    state.role = 'person';
  } else if (action === 'enter-person') {
    state.personView = 'status';
    state.role = 'person';
  } else if (action === 'choose-section') {
    state.staffSection = target.dataset.section;
  } else if (action === 'choose-admin-section') {
    state.adminSection = target.dataset.section;
  } else if (action === 'choose-partner-section') {
    state.partnerSection = target.dataset.section;
  } else if (action === 'clarity-next-step' || action === 'clarity-previous-step') {
    state.clarityPersonStep = Number(target.dataset.step);
  } else if (action === 'clarity-review') {
    state.clarityPersonStep = 3;
    state.notice = 'Skipped adding sharing. You can choose anytime.';
  } else if (action === 'select-queue') {
    state.selectedQueueId = target.dataset.queueId;
  } else if (action === 'review-outcome') {
    const id = target.dataset.queueId;
    state.outcomes[id] = target.dataset.outcome;
    const next = visibleQueue()[0];
    if (next) state.selectedQueueId = next.id;
    state.notice = `${id}: ${target.dataset.outcome} (preview only).`;
  } else if (action === 'stop-sharing') {
    const c = state.personConsents.find((i) => i.partnerId === Number(target.dataset.partnerId));
    if (c) {
      c.status = 'stopped';
      c.stoppedAt = 'Today (preview)';
      state.notice = `Stopped sharing with ${c.partner} in this preview.`;
    }
  } else if (action === 'add-sharing') {
    const sel = root.querySelector('#share-partner');
    const dur = root.querySelector('#share-duration');
    const partner = AVAILABLE_PARTNERS.find((p) => p.id === Number(sel ? sel.value : 0));
    if (partner) {
      state.personConsents.push({
        partnerId: partner.id,
        partner: partner.name,
        status: 'active',
        startsOn: 'Today',
        endsOn: `${dur ? dur.value : '6'} months from today`,
        stoppedAt: null,
        lastReport: 'No reports sent yet',
      });
      if (state.option === 'uswds') state.clarityPersonStep = 3;
      state.notice = `Allowed sharing with ${partner.name} in this preview.`;
    }
  } else if (action === 'issue-access-code') {
    state.notice = 'Generated sample 24-hour person access code for Case C-1001 (preview only).';
  } else if (action === 'submit-partner-report') {
    const caseEl = root.querySelector('#partner-case');
    const progEl = root.querySelector('#partner-program');
    const typeEl = root.querySelector('#partner-type');
    const caseId = caseEl ? caseEl.value : 'C-1001';
    if (caseId === 'C-1003') {
      state.notice = 'Blocked (403 CONSENT_REQUIRED): Case C-1003 does not have active sharing consent.';
    } else {
      const nextId = `R-${4090 + state.partnerSubmissions.length}`;
      state.partnerSubmissions.unshift({
        id: nextId,
        caseId,
        program: progEl ? progEl.value : 'SNAP',
        type: typeEl ? typeEl.value : 'Work hours certification',
        month: '2026-12',
        submitted: 'Today',
        consentStatus: 'Active',
        status: 'Pending caseworker review',
      });
      state.partnerSection = 'reports';
      state.notice = `Submitted ${nextId} for ${caseId}. Waiting for caseworker review.`;
    }
  } else if (action === 'toggle-period') {
    const k = target.dataset.periodKey;
    if (state.expandedPeriods.has(k)) state.expandedPeriods.delete(k);
    else state.expandedPeriods.add(k);
  } else if (action === 'toggle-trail') {
    const k = target.dataset.periodKey;
    if (state.expandedTrails.has(k)) state.expandedTrails.delete(k);
    else state.expandedTrails.add(k);
  }
  render();
});

root.addEventListener('change', (event) => {
  const t = event.target;
  if (t.matches('[data-filter="queue"]')) {
    state.queueFilter = t.value;
    const first = visibleQueue()[0];
    if (first) state.selectedQueueId = first.id;
    render();
  } else if (t.matches('[data-filter="case"]')) {
    state.selectedCaseId = t.value;
    render();
  }
});

render();

fetch('/v1/design-theme')
  .then((res) => (res.ok ? res.json() : null))
  .then((data) => {
    if (data && data.success && data.themeId && OPTIONS.some((o) => o.id === data.themeId)) {
      if (state.option !== data.themeId) {
        state.option = data.themeId;
        render();
      }
    }
  })
  .catch(() => {});
