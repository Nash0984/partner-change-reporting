// The three walkthroughs of Partner change reporting. Each one starts where that person really starts, runs one
// complete task and ends when the task ends. Every caption describes what is on screen when it is spoken:
// the recorder scrolls the thing into view and outlines it first. The example case is C-1001 in a sample county.
// Names on screen match the pages: "Send a report", "Review reports", "Case ledger", "Monthly results",
// "Consent and codes", "What the server said".

// The report the partner video just sent: its id is saved by that run, so this video approves that one and no older report.
const row = (v) => `#queue tr:has(td:text-is("${v.env.reportId}")):has(button[data-act="approve"])`;

export const videos = {
  // 1. A community organization reports a person's hours. No sign-in: the organization's key signs the report.
  partner: {
    title: 'Send a report as a partner organization',
    beats: [
      { say: 'You work for a community organization. This page is where you send the benefits agency a person\'s certified work or training hours.',
        focus: 'h1', pre: (v) => v.goto('/') },
      { say: 'You do not sign in with a password. Your organization\'s key signs each report, so the agency knows it came from you.',
        focus: '#f-org' },
      { say: 'Choose your organization. Here it is Eastside Workforce Center.',
        focus: '#f-org', do: (v) => v.choose('#f-org', { index: 0 }) },
      { say: 'Choose the program. This report is for SNAP.',
        focus: 'fieldset:has(input[name="program"])', do: (v) => v.click('input[name="program"][value="snap"]') },
      { say: 'Say what you are reporting. Here it is certified activity hours.',
        focus: 'fieldset:has(input[name="kind"])', do: (v) => v.click('input[name="kind"][value="activity"]') },
      { say: 'Choose the case number the person gave you. This one is C-1001.',
        focus: '#f-case', do: (v) => v.choose('#f-case', 'C-1001') },
      { say: 'Choose the type of activity, and enter the hours the person completed. Here it is work experience, for 40 hours.',
        focus: '#g-activity', do: async (v) => { await v.choose('#f-code', 'WEX'); await v.fill('#f-hours', '40'); } },
      { say: 'One report covers one calendar month. This one covers November 2026.',
        focus: '#f-start', do: async (v) => { await v.fill('#f-start', '2026-11-01'); await v.fill('#f-end', '2026-11-30'); } },
      { say: 'Enter the name and job title of the person certifying these hours.',
        focus: '#f-name', do: async (v) => { await v.fill('#f-name', 'A. Rivera'); await v.fill('#f-title', 'Program Manager'); } },
      { say: 'Select Send report.',
        focus: '#send', do: async (v) => {
          await v.click('#send'); await v.page.waitForSelector('#result .step', { timeout: 20000 });
          const id = (await v.page.textContent('#result .http')).match(/S-\d+/);
          if (!id) throw new Error('The server did not store the report: ' + await v.page.textContent('#result'));
          (await import('node:fs')).writeFileSync(v.env.out + 'report-id.txt', id[0]);
        } },
      { say: 'The server shows every check it ran, in order. It confirmed that your organization signed the report and has a data sharing agreement with the agency.',
        focus: '#result .steps' },
      { say: 'It also checked that the person has said yes to your organization. Without that yes, the report is refused.',
        focus: '#result .step:has-text("Person consent")' },
      { say: 'Last, it checked the type of activity and that the case is in work requirement tracking. Every check passed, so the report is stored.',
        focus: '#result .step:has-text("Case lookup")' },
      { say: 'The report now waits in the staff review queue. Nothing reaches the person\'s case until a caseworker approves it.',
        focus: '#result .http' },
    ],
  },

  // 2. The person decides who may send their information. They start with a one-time code a staff member gave them.
  person: {
    title: 'Choose who can send your information',
    beats: [
      { say: 'Organizations such as employers and training programs can send the agency your work hours. They can do this only if you say yes. This page is where you decide.',
        focus: 'h1', pre: (v) => v.goto('/consent.html') },
      { say: 'A staff member checked who you are and gave you a one-time code. Enter your case number and your code.',
        focus: '#case-id', do: async (v) => { await v.type('#case-id', 'C-1001'); await v.type('#code', v.env.code); } },
      { say: 'Select Continue.',
        focus: 'form button[type="submit"]', do: async (v) => { await v.click('form button[type="submit"]'); await v.page.waitForSelector('text=Before you say yes'); } },
      { say: 'Read this before you decide. Organizations see only what they send and whether the agency accepted it. They are not told which benefits you get.',
        focus: 'ul.notice' },
      { say: 'Saying no does not change your benefits. Your yes lasts until the date you pick, and you can stop it at any time.',
        focus: 'ul.notice li:last-child' },
      { say: 'Here are the organizations that can send your information now, each with an end date.',
        focus: 'ul.list' },
      { say: 'Suppose you want to stop sharing with Harbor Adult Education. Select Stop sharing next to its name.',
        focus: 'ul.list li:has-text("Harbor Adult Education")',
        do: async (v) => { await v.click('button[aria-label="Stop sharing with Harbor Adult Education"]'); await v.page.waitForSelector('text=You stopped sharing with Harbor Adult Education'); } },
      { say: 'The page confirms it. Harbor Adult Education can no longer send reports on your case.',
        focus: '.message' },
      { say: 'You can say yes again later. Choose the organization, and choose how long the yes lasts. Here it is six months.',
        focus: 'form:has(#partner)',
        do: async (v) => { await v.choose('#partner', { label: 'Harbor Adult Education' }); await v.choose('#length', '6'); } },
      { say: 'Select Yes, they may send my information.',
        focus: 'form:has(#partner) button[type="submit"]',
        do: async (v) => { await v.click('form:has(#partner) button[type="submit"]'); await v.page.waitForSelector('text=may now send your information until'); } },
      { say: 'The page shows the date the yes ends. You can change this again at any time.',
        focus: '.message' },
      { say: 'When you finish, select Sign out. This matters most on a shared device.',
        focus: '#sign-out', do: async (v) => { await v.click('#sign-out'); await v.page.waitForSelector('text=You are signed out'); } },
    ],
  },

  // 3. A caseworker signs in, approves the partner's report, checks the case and gives a person a code.
  caseworker: {
    title: 'Review a partner\'s report as a caseworker',
    beats: [
      { say: 'You are a caseworker. Open the console and choose Review reports.',
        focus: '#t-staff', pre: (v) => v.goto('/'), do: (v) => v.click('#t-staff') },
      { say: 'Staff pages ask you to sign in with your own account. Your name goes on everything you approve.',
        focus: '#staff-signin', do: async (v) => { await v.type('#s-user', v.env.user); } },
      { say: 'Enter your password and select Sign in.',
        focus: '#s-pass', do: async (v) => { await v.type('#s-pass', v.env.pass); await v.click('#signin-form button[type="submit"]'); await v.page.waitForSelector('#queue tr'); } },
      { say: 'This is the review queue. Nothing reaches a case until staff approve it. Reports on a case with a Medicaid notice come first.',
        focus: '#p-staff .panel' },
      { say: 'Here is the report from Eastside Workforce Center: 40 hours of work experience for case C-1001. It is waiting for you.',
        focus: (v) => row(v) },
      { say: 'If the report is complete, select Approve. If something is wrong, select Return.',
        focus: (v) => row(v) + ' button[data-act="approve"]',
        do: async (v) => { await v.click(row(v) + ' button[data-act="approve"]'); await v.page.waitForSelector('#queue-msg:has-text("approved")'); } },
      { say: 'The page confirms the decision. Approval is saved in the audit log with your name.',
        focus: '#queue-msg' },
      { say: 'Now open Case ledger and choose the case.',
        focus: '#t-ledger', do: async (v) => { await v.click('#t-ledger'); await v.choose('#l-case', 'C-1001'); await v.page.waitForSelector('#l-rows tr'); } },
      { say: 'Approving a SNAP report adds a row here. Each row needs a documented source and a matching benefit change, or it is flagged.',
        focus: '#l-rows' },
      { say: 'Open Monthly results and show the case.',
        focus: '#t-months', do: async (v) => { await v.click('#t-months'); await v.fill('#m-case', 'C-1001'); await v.click('#m-form button[type="submit"]'); await v.page.waitForSelector('#m-rows tr'); } },
      { say: 'Each month has a result for each program: met, short, exempt or unknown. It shows the hours counted and how the result was decided. The agency\'s own records are checked first, then approved partner reports.',
        focus: '#m-rows' },
      { say: 'Last, a person may ask to say yes or stop sharing. Open Consent and codes.',
        focus: '#t-consent', do: (v) => v.click('#t-consent') },
      { say: 'Check who the person is, in the office or on a call. Enter their case number and confirm that you checked.',
        focus: '#c-form', do: async (v) => { await v.fill('#c-case', 'C-1001'); await v.click('#c-checked'); } },
      { say: 'Select Make a code.',
        focus: '#c-form button[type="submit"]', do: async (v) => { await v.click('#c-form button[type="submit"]'); await v.page.waitForSelector('#c-out .secret'); } },
      { say: 'Give the person this code. It works once, for 24 hours. They use it on their own consent page.',
        focus: '#c-out',
        do: async (v) => { const code = (await v.page.textContent('#c-out .secret')).trim(); (await import('node:fs')).writeFileSync(v.env.out + 'person-code.txt', code); } },
      { say: 'When you finish, select Sign out.',
        focus: '#sign-out', do: async (v) => { await v.click('#sign-out'); } },
    ],
  },
};
