// The six walkthroughs of Partner change reporting. Each one starts where that person really starts, runs one
// complete task and ends when the task ends. Every caption describes what is on screen when it is spoken:
// the recorder scrolls the thing into view, outlines it and, for the key moments, dims everything else.
// The case IDs come from the dedicated recording configuration. Names on screen match the pages: "Send a report", "Review reports",
// "Case ledger", "Monthly results", "Consent and codes", "What the server said".

const rowAny = (v) => `#queue tr:has(td:text-is("${v.env.reportId}"))`;
const row = (v) => `#queue tr:has(td:text-is("${v.env.reportId}")):has(button[data-act="approve"])`;

export const videos = {
  // 1. A community organization reports a person's hours. No sign-in: the organization's key signs the report.
  partner: {
    role: 'Partner organization',
    title: 'Send a report',
    subtitle: 'Report a person\'s certified work hours to the benefits agency.',
    next: 'Next: the person decides who may send their information.',
    beats: [
      { say: 'You work for a community organization. Here you send the agency a person\'s certified hours. Your key signs each report, so no password.',
        focus: 'h1', pre: (v) => v.goto('/') },
      { say: 'Choose your organization, the program, and what you are reporting: Eastside Workforce Center, SNAP, certified activity hours.',
        focus: '#form h2',
        do: async (v) => { await v.choose('#f-org', { index: 0 }); await v.click('input[name="program"][value="snap"]'); await v.click('input[name="kind"][value="activity"]'); } },
      { say: 'For this walkthrough, use the dedicated SNAP case, work experience, and 40 hours.',
        focus: '#f-case',
        do: async (v) => { await v.choose('#f-case', v.env.snapCaseId); await v.choose('#f-code', 'WEX'); await v.fill('#f-hours', '40'); } },
      { say: 'One report covers one calendar month. This one is November 2026, certified by A. Rivera, Program Manager.',
        focus: '#f-start',
        do: async (v) => { await v.fill('#f-start', '2026-11-01'); await v.fill('#f-end', '2026-11-30'); await v.fill('#f-name', 'A. Rivera'); await v.fill('#f-title', 'Program Manager'); } },
      { say: 'Select Send report.',
        focus: '#send', do: async (v) => {
          await v.click('#send'); await v.page.waitForSelector('#result .step', { timeout: 20000 });
          const id = (await v.page.textContent('#result .http')).match(/S-\d+/);
          if (!id) throw new Error('The server did not store the report: ' + await v.page.textContent('#result'));
          (await import('node:fs')).writeFileSync(v.env.out + 'report-id.txt', id[0]);
        } },
      { say: 'The server shows each check it ran, in order. Your organization\'s signature and data sharing agreement both passed.',
        focus: '#result .steps', spot: true },
      { say: 'It also checked that the person has said yes to your organization. Without that yes, the report is refused.',
        focus: '#result .step:has-text("Person consent")', spot: true },
      { say: 'Every check passed, so the report is stored. It waits for a caseworker, and nothing reaches the person\'s case until they approve it.',
        focus: '#result .http', spot: true },
    ],
  },

  // 2. The person decides who may send their information. They start with a one-time code a staff member gave them.
  person: {
    role: 'The person',
    title: 'Choose who can send your information',
    subtitle: 'Say yes or stop sharing with an organization, in your own time.',
    next: 'Next: a caseworker reviews the report and gives a code.',
    beats: [
      { say: 'Employers and training programs can send the agency your work hours, but only if you say yes. This page is where you decide.',
        focus: 'h1', pre: (v) => v.goto('/consent.html') },
      { say: 'For this walkthrough, use the dedicated SNAP case and the one-time code the staff member gave you.',
        focus: '#case-id',
        do: async (v) => { await v.type('#case-id', v.env.snapCaseId); await v.type('#code', v.env.code); await v.click('form button[type="submit"]'); await v.page.waitForSelector('text=Before you say yes'); } },
      { say: 'Read this first. Organizations see only what they send and whether it was accepted. Saying no does not change your benefits.',
        focus: 'ul.notice', spot: true },
      { say: 'Here are the organizations that can send your information now, each with an end date.',
        focus: 'ul.list' },
      { say: 'To stop sharing with Harbor Adult Education, select Stop sharing next to its name.',
        focus: 'ul.list li:has-text("Harbor Adult Education")',
        do: async (v) => { await v.click('button[aria-label="Stop sharing with Harbor Adult Education"]'); await v.page.waitForSelector('text=You stopped sharing with Harbor Adult Education'); } },
      { say: 'The page confirms it. That organization can no longer send reports on your case.',
        focus: '.message', spot: true },
      { say: 'You can say yes again later. Choose the organization and how long it lasts, then select Yes. Here it is six months.',
        focus: 'form:has(#partner)',
        do: async (v) => { await v.choose('#partner', { label: 'Harbor Adult Education' }); await v.choose('#length', '6'); await v.click('form:has(#partner) button[type="submit"]'); await v.page.waitForSelector('text=may now send your information until'); } },
      { say: 'The page shows the date the yes ends. You can change this again at any time.',
        focus: '.message', spot: true },
      { say: 'When you finish, select Sign out. This matters most on a shared device. The page confirms you are signed out.',
        focus: '#sign-out', do: async (v) => { await v.click('#sign-out'); await v.page.waitForSelector('text=You are signed out'); }, after: '.message', spot: true },
    ],
  },

  // 3. A caseworker signs in, approves the partner's report, checks the case and gives a person a code.
  caseworker: {
    role: 'Caseworker',
    title: 'Review a report and give a code',
    subtitle: 'Approve a partner\'s report, check the case, and help a person sign in.',
    next: 'That is the full path: partner, person, caseworker.',
    beats: [
      { say: 'You are a caseworker. Open the console and choose Review reports. Staff pages ask you to sign in with your own account.',
        focus: '#t-staff', pre: (v) => v.goto('/'), do: (v) => v.click('#t-staff') },
      { say: 'Enter your username and password, then select Sign in. Your name goes on everything you approve.',
        focus: '#staff-signin',
        do: async (v) => { await v.type('#s-user', v.env.user); await v.type('#s-pass', v.env.pass); await v.click('#signin-form button[type="submit"]'); await v.page.waitForSelector('#queue tr'); } },
      { say: 'This is the review queue. Nothing reaches a case until staff approve it. Here is the report from Eastside Workforce Center.',
        focus: (v) => row(v), spot: true },
      { say: 'If the report is complete, select Approve. If something is wrong, select Return.',
        focus: (v) => row(v) + ' button[data-act="approve"]',
        do: async (v) => { await v.click(row(v) + ' button[data-act="approve"]'); await v.page.waitForSelector('#queue-msg:has-text("approved")'); }, after: (v) => rowAny(v) },
      { say: 'The page confirms the decision. It is saved in the audit log with your name.',
        focus: '#queue-msg', spot: true },
      { say: 'Open Case ledger. Approving a SNAP report adds a row, and each row needs a documented source and a matching benefit change.',
        focus: '#t-ledger', do: async (v) => { await v.click('#t-ledger'); await v.fill('#l-case', v.env.snapCaseId); await v.click('#l-form button[type="submit"]'); await v.page.waitForSelector('#l-rows tr'); },
        after: 'table:has(#l-rows)', spot: true },
      { say: 'Open Monthly results. Each month shows a result for each program, such as met or short, and how it was decided.',
        focus: '#t-months', do: async (v) => { await v.click('#t-months'); await v.fill('#m-case', v.env.snapCaseId); await v.click('#m-form button[type="submit"]'); await v.page.waitForSelector('#m-rows tr'); },
        after: 'table:has(#m-rows)', spot: true },
      { say: 'A person may ask to say yes or stop sharing. Open Consent and codes, check who they are, and make a code.',
        focus: '#t-consent', do: async (v) => { await v.click('#t-consent'); await v.fill('#c-case', v.env.snapCaseId); await v.click('#c-checked'); await v.click('#c-form button[type="submit"]'); await v.page.waitForSelector('#c-out .secret'); } },
      { say: 'Give the person this code. It works once, for 24 hours. They use it on their own consent page.',
        focus: '#c-out', spot: true,
        do: async (v) => { const code = (await v.page.textContent('#c-out .secret')).trim(); (await import('node:fs')).writeFileSync(v.env.out + 'person-code.txt', code); } },
      { say: 'When you finish, select Sign out. The staff pages ask for a sign in again.',
        focus: '#sign-out', do: async (v) => { await v.click('#sign-out'); await v.page.waitForSelector('#staff-signin:not([hidden])'); }, after: '#staff-signin' },
    ],
  },

  // 4. An admin runs the service: partners and keys, staff accounts, and the audit log.
  admin: {
    role: 'Admin',
    title: 'Run the service',
    subtitle: 'Add a partner, manage staff accounts, and check the audit log.',
    next: 'Next: Medicaid reports, and when a report is refused.',
    beats: [
      { say: 'You are an administrator. Sign in with your own account. You see three pages that caseworkers do not.',
        focus: '#t-staff', pre: (v) => v.goto('/'),
        do: async (v) => { await v.click('#t-staff'); await v.type('#s-user', v.env.adminUser); await v.type('#s-pass', v.env.adminPass); await v.click('#signin-form button[type="submit"]'); await v.page.waitForSelector('#t-partners:not([hidden])'); } },
      { say: 'Open Partners and keys. Each organization is known only by its public keys, and its reports count only with a data sharing agreement.',
        focus: '#t-partners', do: (v) => v.click('#t-partners'), after: '#pk-list', spot: true },
      { say: 'To add an organization, enter its name and the public key it sends you. Never take a private key. This one has no agreement yet.',
        focus: '#pk-form',
        do: async (v) => {
          const { generateKeyPairSync } = await import('node:crypto');
          const pem = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' });
          await v.fill('#pk-name', 'Riverside Training Collaborative'); await v.fill('#pk-pem', pem);
        } },
      { say: 'Select Add partner. The page confirms it. Reports from this organization are refused until an agreement is on file.',
        focus: '#pk-form button[type="submit"]',
        do: async (v) => { await v.click('#pk-form button[type="submit"]'); await v.page.waitForSelector('#pk-msg:has-text("added")'); }, after: '#pk-msg', spot: true },
      { say: 'To retire a key, select Revoke, then select it again to confirm. A revoked key is refused at once and cannot be added back.',
        focus: '#pk-list div.panel:has-text("Riverside Training Collaborative") button[data-revoke]',
        do: async (v) => { const b = '#pk-list div.panel:has-text("Riverside Training Collaborative") button[data-revoke]'; await v.click(b); await v.click(b); await v.page.waitForSelector('#pk-msg:has-text("revoked")'); }, after: '#pk-msg', spot: true },
      { say: 'Open Staff accounts. Give accounts only to people held to the agency\'s confidentiality rules. Choose a role and the programs they review.',
        focus: '#t-accounts', do: async (v) => { await v.click('#t-accounts'); await v.fill('#ac-user', 'demo.newhire'); await v.fill('#ac-name', 'Sam Okafor'); }, after: '#ac-form', spot: true },
      { say: 'Select Add account. The temporary password is shown once. Give it to the person privately. They must change it at first sign in.',
        focus: '#ac-form button[type="submit"]',
        do: async (v) => { await v.click('#ac-form button[type="submit"]'); await v.page.waitForSelector('#ac-msg .secret'); }, after: '#ac-msg', spot: true },
      { say: 'To turn an account off, select Turn off. This ends its sessions at once.',
        focus: 'button[data-user="demo.newhire"][data-status]',
        do: async (v) => { await v.click('button[data-user="demo.newhire"][data-status]'); await v.page.waitForSelector('#ac-msg:has-text("turned off")'); }, after: '#ac-msg', spot: true },
      { say: 'Open Audit log. Every report, decision, sign in and account change is written here, with who did it. The page rechecks every entry.',
        focus: '#t-audit', do: async (v) => { await v.click('#t-audit'); await v.page.waitForSelector('#audit-check:has-text("entries")'); }, after: '#audit-check', spot: true },
      { say: 'When you finish, select Sign out. The three admin pages disappear from the tab bar.',
        focus: '#sign-out', do: async (v) => { await v.click('#sign-out'); await v.page.waitForSelector('#t-audit[hidden]', { state: 'attached' }); }, after: '.tabs' },
    ],
  },

  // 5. Medicaid: a partner sends community service hours, a Medicaid-only caseworker reviews them.
  medicaid: {
    role: 'Partner and caseworker',
    title: 'Report Medicaid hours',
    subtitle: 'A partner sends Medicaid community service hours. A Medicaid caseworker approves them.',
    next: 'Next: when a report is refused.',
    beats: [
      { say: 'Medicaid hours are reported the same way. Choose Medicaid, and the activities change to the Medicaid list.',
        focus: '#form h2', pre: (v) => v.goto('/'),
        do: async (v) => { await v.choose('#f-org', { index: 0 }); await v.click('input[name="program"][value="medicaid"]'); } },
      { say: 'Choose Medicaid community service. Medicaid also needs a person who can confirm the hours.',
        focus: '#f-code', do: async (v) => { await v.choose('#f-code', 'community_service'); }, after: '#g-contact', spot: true },
      { say: 'For this walkthrough, use the dedicated Medicaid case, 80 hours, confirmed by J. Park.',
        focus: '#f-case', do: async (v) => { await v.choose('#f-case', v.env.medicaidCaseId); await v.fill('#f-hours', '80'); } },
      { say: 'Select Send report.',
        focus: '#send', do: async (v) => {
          await v.click('#send'); await v.page.waitForSelector('#result .step', { timeout: 20000 });
          const id = (await v.page.textContent('#result .http')).match(/S-\d+/);
          if (!id) throw new Error('The server did not store the report: ' + await v.page.textContent('#result'));
          (await import('node:fs')).writeFileSync(v.env.out + 'report-id.txt', id[0]);
          v.env.reportId = id[0];
        } },
      { say: 'Every check passed. The report is stored and waits for a caseworker who reviews Medicaid.',
        focus: '#result .http', spot: true },
      { say: 'A caseworker who reviews only Medicaid signs in. The queue shows only the programs this person reviews.',
        focus: '#t-staff', pre: (v) => v.goto('/'),
        do: async (v) => { await v.click('#t-staff'); await v.type('#s-user', v.env.mUser); await v.type('#s-pass', v.env.mPass); await v.click('#signin-form button[type="submit"]'); await v.page.waitForSelector('#queue tr'); } },
      { say: 'This case has a Medicaid noncompliance notice, so its report comes first, nearest response deadline first.',
        focus: (v) => row(v), spot: true },
      { say: 'Select Approve. The page confirms the decision.',
        focus: (v) => row(v) + ' button[data-act="approve"]',
        do: async (v) => { await v.click(row(v) + ' button[data-act="approve"]'); await v.page.waitForSelector('#queue-msg:has-text("approved")'); }, after: '#queue-msg', spot: true },
      { say: 'Open Monthly results for the case. Medicaid hours count apart from SNAP hours. Months before January 2027 show unknown.',
        focus: '#t-months', do: async (v) => { await v.click('#t-months'); await v.fill('#m-case', v.env.medicaidCaseId); await v.click('#m-form button[type="submit"]'); await v.page.waitForSelector('#m-rows tr'); }, after: 'table:has(#m-rows)', spot: true },
      { say: 'When you finish, select Sign out. The staff pages ask for a sign in again.',
        focus: '#sign-out', do: async (v) => { await v.click('#sign-out'); await v.page.waitForSelector('#staff-signin:not([hidden])'); }, after: '#staff-signin' },
    ],
  },

  // 6. When a report is refused: the partner sees each refusal and why.
  refused: {
    role: 'Partner organization',
    title: 'When a report is refused',
    subtitle: 'See each reason the server turns a report away, and what it tells you.',
    next: 'That is the full path for a partner organization.',
    beats: [
      { say: 'Not every report is accepted. The server says why. Start from an example to see each case.',
        focus: '.presets', pre: (v) => v.goto('/') },
      { say: 'An organization the agency does not know is refused at the signature check, and nothing is stored.',
        focus: '[data-preset="forged"]',
        do: async (v) => { await v.click('[data-preset="forged"]'); await v.choose('#f-case', v.env.snapCaseId); await v.click('#send'); await v.page.waitForSelector('#result .step'); }, after: '#result .step:has(.fail)', spot: true },
      { say: 'An organization with no data sharing agreement is refused, however good its report is.',
        focus: '[data-preset="nodsa"]',
        do: async (v) => { await v.click('[data-preset="nodsa"]'); await v.choose('#f-case', v.env.snapCaseId); await v.click('#send'); await v.page.waitForSelector('#result .step'); }, after: '#result .step:has(.fail)', spot: true },
      { say: 'A person who has not said yes to your organization cannot be reported on. Here the case has no consent on file.',
        focus: '#f-case',
        do: async (v) => { await v.click('[data-preset="clean"]'); await v.choose('#f-case', v.env.refusedCaseId); await v.click('#send'); await v.page.waitForSelector('#result .step'); }, after: '#result .step:has(.fail)', spot: true },
      { say: 'An exemption the law no longer allows is refused, and the answer cites the law.',
        focus: '[data-preset="removed"]',
        do: async (v) => { await v.click('[data-preset="removed"]'); await v.choose('#f-case', v.env.snapCaseId); await v.click('#send'); await v.page.waitForSelector('#result .step'); }, after: '#result .step:has(.fail)', spot: true },
      { say: 'Some reports are accepted but flagged. Job search of 40 hours or more is stored, with a note that it may not count.',
        focus: '[data-preset="longsearch"]',
        do: async (v) => { await v.click('[data-preset="longsearch"]'); await v.choose('#f-case', v.env.snapCaseId); await v.click('#send'); await v.page.waitForSelector('#result .step'); }, after: '#result .step:has(.flag)', spot: true },
    ],
  },
};
