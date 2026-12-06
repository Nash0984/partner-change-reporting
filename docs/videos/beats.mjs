// The three walkthroughs of Partner change reporting. Each one starts where that person really starts, runs one
// complete task and ends when the task ends. Every caption describes what is on screen when it is spoken:
// the recorder scrolls the thing into view, outlines it and, for the key moments, dims everything else.
// The example case is C-1001 in a sample county. Names on screen match the pages: "Send a report", "Review reports",
// "Case ledger", "Monthly results", "Consent and codes", "What the server said".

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
      { say: 'Enter the person\'s case number, the type of activity, and the hours: case C-1001, work experience, 40 hours.',
        focus: '#f-case',
        do: async (v) => { await v.choose('#f-case', 'C-1001'); await v.choose('#f-code', 'WEX'); await v.fill('#f-hours', '40'); } },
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
      { say: 'A staff member checked who you are and gave you a one-time code. Enter your case number and code, then select Continue.',
        focus: '#case-id',
        do: async (v) => { await v.type('#case-id', 'C-1001'); await v.type('#code', v.env.code); await v.click('form button[type="submit"]'); await v.page.waitForSelector('text=Before you say yes'); } },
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
      { say: 'When you finish, select Sign out. This matters most on a shared device.',
        focus: '#sign-out', do: async (v) => { await v.click('#sign-out'); await v.page.waitForSelector('text=You are signed out'); } },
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
        do: async (v) => { await v.click(row(v) + ' button[data-act="approve"]'); await v.page.waitForSelector('#queue-msg:has-text("approved")'); } },
      { say: 'The page confirms the decision. It is saved in the audit log with your name.',
        focus: '#queue-msg', spot: true },
      { say: 'Open Case ledger. Approving a SNAP report adds a row, and each row needs a documented source and a matching benefit change.',
        focus: '#t-ledger', do: async (v) => { await v.click('#t-ledger'); await v.choose('#l-case', 'C-1001'); await v.page.waitForSelector('#l-rows tr'); },
        after: '#l-rows', spot: true },
      { say: 'Open Monthly results. Each month shows a result for each program, such as met or short, and how it was decided.',
        focus: '#t-months', do: async (v) => { await v.click('#t-months'); await v.fill('#m-case', 'C-1001'); await v.click('#m-form button[type="submit"]'); await v.page.waitForSelector('#m-rows tr'); },
        after: '#m-rows', spot: true },
      { say: 'A person may ask to say yes or stop sharing. Open Consent and codes, check who they are, and make a code.',
        focus: '#t-consent', do: async (v) => { await v.click('#t-consent'); await v.fill('#c-case', 'C-1001'); await v.click('#c-checked'); await v.click('#c-form button[type="submit"]'); await v.page.waitForSelector('#c-out .secret'); } },
      { say: 'Give the person this code. It works once, for 24 hours. They use it on their own consent page.',
        focus: '#c-out', spot: true,
        do: async (v) => { const code = (await v.page.textContent('#c-out .secret')).trim(); (await import('node:fs')).writeFileSync(v.env.out + 'person-code.txt', code); } },
      { say: 'When you finish, select Sign out.',
        focus: '#sign-out', do: async (v) => { await v.click('#sign-out'); } },
    ],
  },
};
