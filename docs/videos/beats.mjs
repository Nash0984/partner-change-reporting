// The three walkthroughs of Partner change reporting. Each one starts where that person really starts, runs one
// complete task and ends when the task ends. Every caption describes what is on screen when it is spoken:
// the recorder scrolls the thing into view, outlines it and, for the key moments, dims everything else.
// The case IDs come from the dedicated recording configuration. Names on screen match the pages: "Review reports",
// "Case ledger", "Consents and codes", "Partners and keys", "Staff accounts" and "Audit log".
// Targets use the pages' data-testid values and visible text. USWDS draws each checkbox on its label and moves the
// real input off screen, so a checkbox is ticked by clicking its label.

const report = (v) => `[data-testid="list-review-reports"] article:has-text("${v.env.reportId}")`;
const success = (text) => `main [role="status"]:has-text("${text}")`;
// A confirmation pushes the page down as it appears; wait for the layout to settle before it is outlined.
const settle = (v) => v.sleep(700);

export const videos = {
  // 1. The person decides who may send their information. They start with a one-time code a staff member gave them.
  person: {
    role: 'The person',
    title: 'Choose who can send your information',
    subtitle: 'Say yes or stop sharing with an organization, in your own time.',
    next: 'Next: a caseworker reviews the report and gives a code.',
    beats: [
      { say: 'You decide which organizations may send the agency your work hours.',
        focus: 'h1', pre: (v) => v.goto('/consent.html') },
      { say: 'Enter your case number and the one-time code a staff member gave you, then select Continue.',
        focus: '[data-testid="form-person-sign-in"]',
        do: async (v) => {
          await v.type('[data-testid="input-person-case"]', v.env.snapCaseId);
          await v.type('[data-testid="input-person-code"]', v.env.code);
          await v.click('[data-testid="button-person-sign-in"]');
          await v.page.waitForSelector('[data-testid="panel-person-notice"]');
        } },
      { say: 'Read this first. Saying no does not change your benefits.',
        focus: '[data-testid="panel-person-notice"]', spot: true },
      { say: 'Here are the organizations that can send your information now, each with an end date.',
        focus: '[data-testid="panel-person-consents"]' },
      { say: 'The training at Eastside Workforce Center is over, so select Stop sharing, then confirm.',
        focus: '[data-testid="panel-person-consents"] button:has-text("Stop sharing")',
        do: async (v) => {
          await v.click('[data-testid="panel-person-consents"] button:has-text("Stop sharing")');
          await v.click('[data-testid="button-confirm"]');
          await v.page.waitForSelector('text=You stopped sharing with'); await settle(v);
        },
        after: '[data-testid="status-person-message"]' },
      { say: 'The page confirms it. That organization can no longer send reports on your case.',
        focus: '[data-testid="status-person-message"]', spot: true },
      { say: 'A new program can send your hours once you say yes. Pick the organization and how long, here six months.',
        focus: '[data-testid="form-person-consent"]',
        do: async (v) => {
          await v.choose('[data-testid="select-person-partner"]', { label: 'Harbor Adult Education' });
          await v.choose('[data-testid="select-person-duration"]', { label: '6 months' });
          await v.click('[data-testid="button-person-give-consent"]');
          await v.page.waitForSelector('text=may send your information until'); await settle(v);
        } },
      { say: 'The page shows the date the yes ends. You can change this again at any time.',
        focus: '[data-testid="status-person-message"]', spot: true },
      { say: 'When you finish, select Sign out. It matters most on a shared device.',
        focus: '[data-testid="button-person-sign-out"]',
        do: async (v) => { await v.click('[data-testid="button-person-sign-out"]'); await v.page.waitForSelector('text=You are signed out'); },
        after: '[data-testid="form-person-sign-in"]' },
    ],
  },

  // 2. A caseworker signs in, reviews a pending report, checks the case and gives a person a code.
  caseworker: {
    role: 'Caseworker',
    title: 'Review a report and give a code',
    subtitle: 'Approve a partner\'s report, check the case, and help a person sign in.',
    next: 'Next: the person uses the code to choose who may send their information.',
    beats: [
      { say: 'You are a caseworker. Staff pages ask everyone to sign in with their own account. Your name goes on everything you approve.',
        focus: '[data-testid="form-staff-sign-in"]', pre: (v) => v.goto('/staff/queue'),
        do: async (v) => {
          await v.type('[data-testid="input-staff-username"]', v.env.user);
          await v.type('[data-testid="input-staff-password"]', v.env.pass);
          await v.click('[data-testid="button-staff-sign-in"]');
          await v.page.waitForSelector('[data-testid="list-review-reports"]');
        } },
      { say: 'This is the review queue. Nothing reaches a case until staff approve it.',
        focus: (v) => report(v), spot: true },
      { say: 'If the report is complete, select Approve report. If not, select Return report.',
        focus: (v) => `${report(v)} button:has-text("Approve report")` },
      { say: 'Select Approve report. The page confirms it, and the audit log records your name.',
        focus: (v) => `${report(v)} button:has-text("Approve report")`,
        do: async (v) => {
          await v.click(`${report(v)} button:has-text("Approve report")`);
          await v.page.waitForSelector(success('was approved')); await settle(v);
        },
        after: success('was approved'), spot: true },
      { say: 'Open Case ledger. The approved report is now a row, with its source and the benefit change it caused.',
        focus: 'nav a:has-text("Case ledger")',
        do: async (v) => {
          await v.click('nav a:has-text("Case ledger")');
          await v.fill('[data-testid="input-ledger-case"]', v.env.snapCaseId);
          await v.click('[data-testid="button-ledger-search"]');
          await v.page.waitForSelector('[data-testid="table-ledger"]');
        },
        after: '[data-testid="table-ledger"]', spot: true },
      { say: 'A person may ask to change who can send their information. Open Consents and codes, check who they are, and issue a code.',
        focus: 'nav a:has-text("Consents and codes")',
        do: async (v) => {
          await v.click('nav a:has-text("Consents and codes")');
          await v.fill('[data-testid="input-consent-case"]', v.env.snapCaseId);
          await v.click('[data-testid="button-consent-search"]');
          await v.click('label:has-text("I checked the identity")');
          await v.click('[data-testid="button-issue-code"]');
          await v.page.waitForSelector('[data-testid="result-access-code"]');
        } },
      { say: 'Give the person this code privately. It works once, for 24 hours.',
        focus: '[data-testid="result-access-code"]', spot: true,
        do: async (v) => {
          const text = await v.page.textContent('[data-testid="result-access-code"]');
          const code = text.match(/[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/)?.[0];
          if (!code) throw new Error('No access code was shown.');
          (await import('node:fs')).writeFileSync(v.env.out + 'person-code.txt', code);
        } },
      { say: 'When you finish, select Sign out. The staff pages ask for a sign in again.',
        focus: '[data-testid="button-sign-out"]',
        do: async (v) => { await v.click('[data-testid="button-sign-out"]'); await v.page.waitForSelector('[data-testid="form-staff-sign-in"]'); },
        after: '[data-testid="form-staff-sign-in"]' },
    ],
  },

  // 3. An admin runs the service: partners and keys, staff accounts, and the audit log.
  admin: {
    role: 'Admin',
    title: 'Run the service',
    subtitle: 'Add a partner, manage staff accounts, and check the audit log.',
    next: 'That is the service administration walkthrough.',
    beats: [
      { say: 'You are an administrator. Sign in with your own account. You see pages that caseworkers do not.',
        focus: '[data-testid="form-staff-sign-in"]', pre: (v) => v.goto('/staff/queue'),
        do: async (v) => {
          await v.type('[data-testid="input-staff-username"]', v.env.adminUser);
          await v.type('[data-testid="input-staff-password"]', v.env.adminPass);
          await v.click('[data-testid="button-staff-sign-in"]');
          await v.page.waitForSelector('nav a:has-text("Partners and keys")');
        } },
      { say: 'Open Partners and keys. Reports count only from approved partners with a data sharing agreement.',
        focus: 'nav a:has-text("Partners and keys")',
        do: async (v) => { await v.click('nav a:has-text("Partners and keys")'); await v.page.waitForSelector('[data-testid="input-partner-name"]'); },
        after: 'h1', spot: true },
      { say: 'Enter the organization\'s name, choose its partner type, and paste the public key it sends. The type limits which reports it may send. Never take a private key.',
        focus: '[data-testid="input-partner-name"]',
        do: async (v) => {
          const { generateKeyPairSync } = await import('node:crypto');
          const pem = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' });
          await v.fill('[data-testid="input-partner-name"]', 'Riverside Training Collaborative');
          await v.choose('[data-testid="select-partner-type"]', { label: 'Training or education provider' });
          await v.fill('[data-testid="input-partner-public-key"]', pem);
        } },
      { say: 'Select Add partner. The page confirms it. The new partner is pending, and its reports are refused until you approve it.',
        focus: '[data-testid="button-add-partner"]',
        do: async (v) => { await v.click('[data-testid="button-add-partner"]'); await v.page.waitForSelector(success('Partner and initial public key added')); await settle(v); },
        after: success('Partner and initial public key added'), spot: true },
      { say: 'Select Approve partner, give a reason, and confirm. The page keeps your name, the date and the reason.',
        focus: 'article:has-text("Riverside Training Collaborative") button:has-text("Approve partner")',
        do: async (v) => {
          await v.click('article:has-text("Riverside Training Collaborative") button:has-text("Approve partner")');
          await v.fill('[data-testid="input-partner-reason"]', 'Data sharing agreement signed');
          await v.click('[data-testid="button-confirm"]');
          await v.page.waitForSelector(success('is approved'));
          await settle(v);
        },
        after: success('is approved'), spot: true },
      { say: 'To retire a key, select Revoke key, give a reason, then confirm. A revoked key is refused at once and cannot be added back.',
        focus: 'article:has-text("Riverside Training Collaborative") button:has-text("Revoke key")',
        do: async (v) => {
          await v.click('article:has-text("Riverside Training Collaborative") button:has-text("Revoke key")');
          await v.fill('[data-testid="input-partner-reason"]', 'Key rotated');
          await v.click('[data-testid="button-confirm"]');
          await v.page.waitForSelector(success('revoked'));
        },
        after: success('revoked'), spot: true },
      { say: 'Open Staff accounts. Give accounts only to people held to the agency\'s confidentiality rules. Choose a role and the programs they review.',
        focus: 'nav a:has-text("Staff accounts")',
        do: async (v) => {
          await v.click('nav a:has-text("Staff accounts")');
          await v.page.waitForSelector('[data-testid="table-staff-accounts"]');
          await v.fill('[data-testid="input-new-username"]', 'demo.newhire');
          await v.fill('[data-testid="input-new-display-name"]', 'Dana Okafor');
          await v.choose('[data-testid="select-new-role"]', { label: 'Caseworker' });
          await v.click('[data-testid="form-new-account"] label:text-is("SNAP")');
        },
        after: '[data-testid="form-new-account"]' },
      { say: 'Select Create account. The temporary password shows once. Give it to the person privately.',
        focus: '[data-testid="button-create-account"]',
        do: async (v) => { await v.click('[data-testid="button-create-account"]'); await v.page.waitForSelector(success('Give this password')); await settle(v); },
        after: success('Give this password'), spot: true },
      { say: 'To turn an account off, select Turn off. This ends its sessions at once.',
        focus: '[data-testid="row-user-demo.newhire"] button:has-text("Turn off")',
        do: async (v) => {
          await v.click('[data-testid="row-user-demo.newhire"] button:has-text("Turn off")');
          await v.page.waitForSelector(success('turned off')); await settle(v);
        },
        after: success('turned off'), spot: true },
      { say: 'Open Audit log. It records every decision and account change, and rechecks each entry.',
        focus: 'nav a:has-text("Audit log")',
        do: async (v) => { await v.click('nav a:has-text("Audit log")'); await v.page.waitForSelector('[data-testid="status-audit-check"]'); },
        after: '[data-testid="status-audit-check"]', spot: true },
      { say: 'When you finish, select Sign out. The staff pages ask for a sign in again.',
        focus: '[data-testid="button-sign-out"]',
        do: async (v) => { await v.click('[data-testid="button-sign-out"]'); await v.page.waitForSelector('[data-testid="form-staff-sign-in"]'); },
        after: '[data-testid="form-staff-sign-in"]' },
    ],
  },
};
