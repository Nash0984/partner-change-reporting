// Records one narrated demo video: speaks each line with the local Kokoro voice, drives the real pages while the
// line plays, then adds captions and title cards. run.sh starts the servers and seeds the data first.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PW_PATH || 'playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const S = process.env.WORK_DIR;
const st = JSON.parse(fs.readFileSync(`${S}/state.json`));
const A = 'http://localhost:8080',
  P = 'http://localhost:8081';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tid = t => `[data-testid="${t}"]`;
// ---- story pieces
const signIn = who => async v => {
  await v.ctx.clearCookies();
  await v.ctx.addCookies(
    st.staff[who].cookie.split('; ').map(p => {
      const i = p.indexOf('=');
      return {
        name: p.slice(0, i),
        value: p.slice(i + 1),
        domain: 'localhost',
        path: '/',
        secure: true,
      };
    }),
  );
};
const go = (base, path) => async v => {
  await v.page.goto(base + path);
  await v.page.waitForLoadState('networkidle').catch(() => {});
  await sleep(300);
};
const staff = (who, path) => async v => {
  await signIn(who)(v);
  await go(A, path)(v);
};
const cont = async v => {
  await v.click(tid('button-apply-continue'));
};
const num = (id, val) => async v => {
  await v.type(tid(id), val);
  await cont(v);
};
const last = async v => {
  const b = v.page.locator('main input[type=checkbox] + label');
  await v.click(await b.nth((await b.count()) - 1));
  await cont(v);
};
const applyStart = async v => {
  await v.click(tid('button-apply-start'));
  await num('input-public-household-size', '3')(v);
  await num('input-public-age', '34')(v);
};
const applyMid = async v => {
  await last(v);
  await num('input-public-earned-income', '1400')(v);
  await num('input-public-unearned-income', '0')(v);
  await num('input-public-resources', '500')(v);
};
const applyEnd = async v => {
  await num('input-public-shelter', '950')(v);
  await v.click(tid('checkbox-public-bill-none') + ' + label');
  await cont(v);
  await v.click(tid('radio-public-farm-work-no') + ' + label');
  await cont(v);
  await v.click(tid('button-public-screen-continue'));
  await v.page.waitForSelector('text=may qualify');
};
const card = id => `article:has-text("${id}")`;
const approve = id => async v => {
  v.page.on('response', r => {
    if (r.url().includes('/decision')) console.log('decision', r.status());
  });
  const btn = `${card(id)} button:has-text("Approve report")`;
  await (await v.loc(btn)).scrollIntoViewIfNeeded();
  await sleep(900);
  await v.click(btn);
  const c = v.page.locator(tid('button-confirm'));
  await c
    .or(v.page.locator('text=was approved'))
    .first()
    .waitFor({timeout: 15000});
  if (await c.count()) await v.click(tid('button-confirm'));
  await v.page.waitForSelector('text=was approved');
};
const ledger = c => async v => {
  await v.click('nav a:has-text("Case ledger")');
  await v.type(tid('input-ledger-case'), c);
  await v.click(tid('button-ledger-search'));
  await v.page.waitForSelector(tid('table-ledger'));
};
const code = c => async v => {
  await v.click('nav a:has-text("Consents and codes")');
  await v.type(tid('input-consent-case'), c);
  await v.click(tid('button-consent-search'));
  await v.click('label:has-text("I checked the identity")');
  await v.click(tid('button-issue-code'));
  await v.page.waitForSelector(tid('result-access-code'));
  v.code = (await v.page.textContent(tid('result-access-code'))).match(
    /[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/,
  )[0];
};
const person = c => async v => {
  await v.ctx.clearCookies();
  await go(A, '/consent.html')(v);
  await v.type(tid('input-person-case'), c);
  await v.type(tid('input-person-code'), v.code);
  await v.click(tid('button-person-sign-in'));
  await v.click(tid('link-person-sharing'));
  await v.page.waitForSelector(tid('panel-person-consents'));
};
const stop = async v => {
  await v.click(
    `${tid('panel-person-consents')} button:has-text("Stop sharing")`,
  );
  await v.click(tid('button-confirm'));
  await v.page.waitForSelector('text=You stopped sharing');
};

const videos = {
  agency: {
    aud: 'For benefit agencies',
    title: 'Eligibility answers and reviewed partner reports',
    sub: 'Recorded on a local copy with made-up people and organizations.',
    beats: [
      {
        say: 'Partner Portal helps a benefits agency take applications and check what community partners report.',
        pre: go(P, '/'),
        focus: 'h1',
      },
      {
        say: 'A resident answers a few plain questions, one screen at a time. This demonstration saves nothing.',
        pre: go(P, '/apply/SNAP'),
        do: applyStart,
      },
      {
        say: 'The form asks only what the chosen programs read: income, savings, rent and utility bills.',
        do: applyMid,
      },
      {
        say: 'At the end, the resident sees each result with its reason and the next step.',
        do: applyEnd,
        hold: 5,
      },
      {
        say: 'Staff see partner reports in one queue. Nothing reaches a case until a caseworker approves it.',
        pre: staff('sam.cole', '/staff/queue'),
        focus: card('C-1001'),
        spot: true,
      },
      {
        say: 'Each report was signed by the partner. The caseworker checks it and approves it.',
        do: approve('C-1001'),
        focus: 'main',
      },
      {
        say: 'The case ledger shows the approved hours, their source, and the change on the case.',
        do: ledger('C-1001'),
        focus: tid('table-ledger'),
        spot: true,
      },
      {
        say: 'Every staff sign-in needs a second factor, and every decision goes into a checked audit log.',
        pre: staff('dana.okafor', '/staff/audit'),
        focus: tid('status-audit-check'),
        spot: true,
      },
      {
        say: 'People stay in control of sharing. After an identity check, staff give them a one-time code.',
        pre: staff('sam.cole', '/staff/queue'),
        do: code('C-1001'),
        focus: tid('result-access-code'),
        spot: true,
      },
      {
        say: 'The person signs in, sees who may send information about them, and can stop any of it.',
        pre: person('C-1001'),
        focus: tid('panel-person-consents'),
        hold: 3,
      },
      {
        say: 'Administrators approve partners, manage their signing keys, and control each staff account.',
        pre: staff('dana.okafor', '/staff/partners'),
        focus: 'h1',
      },
      {
        say: 'Eligibility figures come from one named release of shared rules, so each decision records what it read.',
        pre: go(A, '/staff/eligibility'),
        focus: 'h1',
      },
    ],
  },
  partner: {
    aud: 'For community partners',
    title: 'Report work hours from your own system',
    sub: 'Employers, training providers, volunteer sites and case managers.',
    beats: [
      {
        say: 'Community partners send work hours and exemption claims to a signed API, from their own systems.',
        pre: go(A, '/developer/api'),
        focus: 'h1',
      },
      {
        say: 'The agency approves your organization first. Every request is signed, so it cannot be forged or replayed.',
        do: async v => {
          await v.page.mouse.wheel(0, 420);
          await sleep(2500);
          await v.page.mouse.wheel(0, 420);
        },
      },
      {
        say: 'A report you send waits in the agency queue, with its checks shown, until a caseworker decides.',
        pre: staff('sam.cole', '/staff/queue'),
        focus: card('C-1002'),
        spot: true,
        hold: 3,
      },
      {
        say: 'The person stays in control. A caseworker checks identity and gives them a one-time code.',
        do: code('C-1002'),
        focus: tid('result-access-code'),
        spot: true,
        hold: 2,
      },
      {
        say: 'The person signs in and sees every organization that may send information about them.',
        pre: person('C-1002'),
        focus: tid('panel-person-consents'),
        hold: 3,
      },
      {
        say: 'They can stop sharing at any time. After that, that organization can no longer report on them.',
        do: stop,
        focus: tid('status-person-message'),
        spot: true,
        hold: 3,
      },
    ],
  },
  investor: {
    aud: 'For investors',
    title: 'One record from resident to caseworker',
    sub: 'Pre-customer product. Every person and organization shown is made up.',
    beats: [
      {
        say: 'Public benefit rules ask people to show work hours. Proof is scattered across employers and programs.',
        pre: go(P, '/'),
        focus: 'h1',
      },
      {
        say: 'Partner Portal collects that proof at the source, and puts a caseworker in charge of each decision.',
      },
      {
        say: 'Start with the resident. They answer plain questions about their household, one screen at a time.',
        pre: go(P, '/apply/SNAP'),
        do: applyStart,
      },
      {
        say: 'A rule engine screens a catalog of 42 programs, using figures from a named, dated rules release.',
        do: applyMid,
      },
      {
        say: 'The resident gets a result with its reason and next step, instead of a form sent into silence.',
        do: applyEnd,
        hold: 5,
      },
      {
        say: 'Partners report through a signed API. Each report arrives in the agency queue with its checks.',
        pre: staff('sam.cole', '/staff/queue'),
        focus: card('C-1003'),
        spot: true,
        hold: 3,
      },
      {
        say: 'A caseworker approves or returns it. Software does not change a case on its own here.',
        do: approve('C-1003'),
        focus: 'main',
      },
      {
        say: 'The ledger keeps what changed and why, which matters when a decision is appealed.',
        do: ledger('C-1003'),
        focus: tid('table-ledger'),
        spot: true,
        hold: 4,
      },
      {
        say: 'Consent belongs to the person. After checking identity, a caseworker gives them a one-time code.',
        do: code('C-1003'),
        focus: tid('result-access-code'),
        spot: true,
      },
      {
        say: 'The person sees who may share information about them, and can stop any of it.',
        pre: person('C-1003'),
        focus: tid('panel-person-consents'),
        hold: 3,
      },
      {
        say: 'One click, one confirmation, and that organization can no longer send reports on their case.',
        do: stop,
        focus: tid('status-person-message'),
        spot: true,
        hold: 3,
      },
      {
        say: 'Administrators approve partners, manage signing keys, and control each staff account.',
        pre: staff('dana.okafor', '/staff/partners'),
        focus: 'h1',
      },
      {
        say: 'Every decision is written to an audit log, and each entry is checked against its hash.',
        pre: staff('dana.okafor', '/staff/audit'),
        focus: tid('status-audit-check'),
        spot: true,
      },
      {
        say: 'The product has no live customers yet. The next step is a pilot with one agency and its partners.',
        pre: go(P, '/'),
        focus: 'h1',
      },
    ],
  },
};
// ---- engine
const names = process.argv.slice(2);
(async () => {
  for (const name of names) {
    const video = videos[name];
    fs.writeFileSync(
      `${S}/work/${name}.json`,
      JSON.stringify(video.beats.map(b => b.say)),
    );
    execFileSync(
      `${process.env.KOKORO_DIR}/.tts-venv/bin/python`,
      [`${HERE}/tts.py`, name],
      {stdio: 'inherit'},
    );
    const durs = JSON.parse(fs.readFileSync(`${S}/work/${name}.dur.json`));
    const b = await chromium.launch();
    const ctx = await b.newContext({
      viewport: {width: 1024, height: 496},
      recordVideo: {dir: S + '/work', size: {width: 1024, height: 496}},
    });
    await ctx.addInitScript(() => {
      const go = () => {
        if (document.getElementById('vc')) return;
        const k = document.createElement('div');
        k.id = 'vc';
        k.style.cssText =
          'position:fixed;z-index:2147483647;width:18px;height:18px;margin:-9px;border-radius:50%;background:rgba(250,206,0,.75);border:2px solid #000;pointer-events:none;left:-40px;top:-40px';
        document.body.appendChild(k);
        addEventListener(
          'mousemove',
          e => {
            k.style.left = e.clientX + 'px';
            k.style.top = e.clientY + 'px';
          },
          true,
        );
      };
      document.readyState === 'loading'
        ? addEventListener('DOMContentLoaded', go)
        : go();
    });
    const t0 = Date.now();
    const page = await ctx.newPage();
    const v = {
      page,
      ctx,
      async loc(s) {
        return typeof s === 'string' ? page.locator(s).first() : s;
      },
      async click(s) {
        const l = await v.loc(s);
        await l.scrollIntoViewIfNeeded({timeout: 8000});
        const bx = await l.boundingBox();
        await page.mouse.move(
          bx.x + Math.min(bx.width / 2, 90),
          bx.y + bx.height / 2,
          {steps: 10},
        );
        await l.click({timeout: 8000});
        await sleep(350);
      },
      async type(s, t) {
        await v.click(s);
        await (await v.loc(s)).pressSequentially(t, {delay: 45});
        await sleep(150);
      },
    };
    const mark = async (sel, spot) => {
      const l = page.locator(sel).first();
      await l.evaluate(
        (el, spot) => {
          const r0 = el.getBoundingClientRect();
          scrollTo({
            top: Math.max(
              0,
              r0.top + scrollY - (r0.height < 440 ? (496 - r0.height) / 2 : 24),
            ),
            behavior: 'instant',
          });
          const r = el.getBoundingClientRect(),
            d = document.createElement('div');
          d.id = 'vr';
          d.style.cssText =
            `position:fixed;z-index:2147483640;pointer-events:none;border:4px solid #face00;border-radius:4px;left:${r.left - 6}px;top:${r.top - 6}px;width:${r.width + 4}px;height:${r.height + 4}px;` +
            (spot ? 'box-shadow:0 0 0 2000px rgba(8,16,32,.55)' : '');
          document.body.appendChild(d);
        },
        spot,
        {timeout: 8000},
      );
    };
    const clear = () =>
      page
        .evaluate(() => document.getElementById('vr')?.remove())
        .catch(() => {});
    const cues = [];
    let lead = 0;
    for (const [i, bt] of video.beats.entries()) {
      try {
        if (bt.pre) await bt.pre(v);
        if (i === 0) lead = (Date.now() - t0) / 1000;
        const start = Date.now() - t0 - lead * 1000;
        if (bt.do) {
          await clear();
          await bt.do(v);
        }
        if (bt.focus && bt.focus !== 'h1' && bt.focus !== 'main')
          await mark(bt.focus, bt.spot);
        const left =
          durs[i] * 1000 + 500 - (Date.now() - t0 - lead * 1000 - start);
        await sleep(Math.max(1200, left) + (bt.hold || 0) * 1000);
        cues.push({
          from: start,
          to: Date.now() - t0 - lead * 1000,
          text: bt.say,
          i,
        });
        await clear();
      } catch (e) {
        await page.screenshot({path: `${S}/work/${name}-fail.png`});
        console.log(name, 'beat', i, bt.say, e.message.split('\n')[0]);
        process.exit(1);
      }
    }
    const webm = await page.video().path();
    await ctx.close();
    const cp = await b.newPage({viewport: {width: 1280, height: 720}});
    const fontDir = path.join(
      HERE,
      '../../../artifacts/partner-portal-jawn/node_modules/@uswds/uswds/packages/uswds-core/src/assets/fonts/public-sans',
    );
    const font = (weight, face) =>
      `@font-face{font-family:PS;font-weight:${weight};src:url(data:font/woff2;base64,${fs.readFileSync(`${fontDir}/PublicSans-${face}.woff2`, 'base64')})}`;
    const css =
      font(400, 'Regular') +
      font(700, 'Bold') +
      'body{margin:0;width:1280px;height:720px;box-sizing:border-box;padding:0 110px;background:#162e51;color:#fff;font-family:PS;display:flex;flex-direction:column;justify-content:center;border-bottom:10px solid #005ea2}.mark{font-size:28px;font-weight:700;opacity:.85}.t{font-size:44px;font-weight:700;margin:56px 0 14px;line-height:1.2}.s{font-size:28px;opacity:.92}';
    const card = async (heading, line, file) => {
      await cp.setContent(
        `<style>${css}</style><div class=mark>Partner Portal</div><div class=t>${heading}</div><div class=s>${line}</div>`,
      );
      await cp.evaluate(() => document.fonts.ready);
      await cp.screenshot({path: file, type: 'jpeg', quality: 92});
    };
    await card(
      video.title,
      `${video.aud}. ${video.sub}`,
      `${S}/videos/${name}.jpg`,
    );
    await card(
      'verify.appliedpolicysystems.com',
      'Screens show made-up sample data. Narration is a synthetic voice.',
      `${S}/work/${name}-end.jpg`,
    );
    await b.close();
    const ts = ms => {
      const t = Math.max(0, ms),
        s = Math.floor(t / 1000);
      return `0:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${String(Math.floor((t % 1000) / 10)).padStart(2, '0')}`;
    };
    const ass = `${S}/work/${name}.ass`;
    fs.writeFileSync(
      ass,
      `[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: C,DejaVu Sans,28,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,2,60,60,16,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n` +
        cues
          .map(c => `Dialogue: 0,${ts(c.from)},${ts(c.to)},C,,0,0,0,,${c.text}`)
          .join('\n') +
        '\n',
    );
    const ff = a =>
      execFileSync('ffmpeg', ['-nostdin', '-y', '-loglevel', 'error', ...a], {
        stdio: 'inherit',
      });
    const enc = [
      '-r',
      '25',
      '-c:v',
      'libx264',
      '-crf',
      '22',
      '-pix_fmt',
      'yuv420p',
      '-an',
    ];
    ff([
      '-ss',
      lead.toFixed(2),
      '-i',
      webm,
      '-vf',
      `scale=1280:620:flags=lanczos,pad=1280:720:0:0:color=0x162E51,ass=${ass}`,
      ...enc,
      `${S}/work/${name}-main.mp4`,
    ]);
    ff([
      '-loop',
      '1',
      '-t',
      '3.5',
      '-i',
      `${S}/videos/${name}.jpg`,
      '-vf',
      'scale=1280:720',
      ...enc,
      `${S}/work/${name}-t.mp4`,
    ]);
    ff([
      '-loop',
      '1',
      '-t',
      '4',
      '-i',
      `${S}/work/${name}-end.jpg`,
      '-vf',
      'scale=1280:720',
      ...enc,
      `${S}/work/${name}-e.mp4`,
    ]);
    const total = ['t', 'main', 'e'].reduce(
      (n, x) =>
        n +
        Number(
          execFileSync('ffprobe', [
            '-v',
            'error',
            '-show_entries',
            'format=duration',
            '-of',
            'csv=p=0',
            `${S}/work/${name}-${x}.mp4`,
          ]).toString(),
        ),
      0,
    );
    const inputs = cues.flatMap(c => ['-i', `${S}/audio/${name}-${c.i}.wav`]);
    const mix =
      cues
        .map(
          (c, k) =>
            `[${k + 3}]adelay=${Math.round(c.from + 3500)}:all=1[a${k}]`,
        )
        .join(';') +
      ';' +
      cues.map((c, k) => `[a${k}]`).join('') +
      `amix=inputs=${cues.length}:normalize=0,apad=whole_dur=${(total + 0).toFixed(2)}[a]`;
    ff([
      '-i',
      `${S}/work/${name}-t.mp4`,
      '-i',
      `${S}/work/${name}-main.mp4`,
      '-i',
      `${S}/work/${name}-e.mp4`,
      ...inputs,
      '-filter_complex',
      `[0][1][2]concat=n=3:v=1:a=0[v];${mix}`,
      '-map',
      '[v]',
      '-map',
      '[a]',
      '-c:v',
      'libx264',
      '-crf',
      '24',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-ar',
      '48000',
      '-t',
      total.toFixed(2),
      '-movflags',
      '+faststart',
      `${S}/videos/${name}.mp4`,
    ]);
    console.log(
      'wrote',
      name,
      execFileSync('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'csv=p=0',
        `${S}/videos/${name}.mp4`,
      ])
        .toString()
        .trim(),
      's',
    );
  }
})();
