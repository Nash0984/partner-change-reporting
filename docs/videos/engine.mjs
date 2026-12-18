// The shared recording engine. Any product's walkthrough can use it: give it a name, a spec with the role, title,
// subtitle, next-video line and a list of beats, a base URL and an output folder.
//   - Real clicks and typing, a pointer with a click ripple, and a spotlight that dims everything but the thing
//     the caption describes. The page is scrolled so that thing is on screen first.
//   - The page is recorded at 1024 by 496 and scaled up 1.25 times, so text is larger on small players.
//   - Captions sit in their own strip under the page, so they never cover it.
//   - A title card opens each video and an end card closes it.
// Output per video: <name>.mp4, <name>.jpg (the title card), <name>.vtt (captions), <name>.txt (narration to proofread).
//
// A beat is { say, focus, pre, do, after, spot }. say is at most 140 characters. focus is a selector, or a function
// of the helpers, for what to scroll to and outline. pre runs before the focus. do runs the action. after names what
// appears once the action ends, and spot dims everything but the focus (or the after target).
// Needs Playwright with Chromium (pwPath points at its folder) and ffmpeg built with libass.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { assertVideoTargets } from './preflight.mjs';
import { RecordingGuardError, createRecordingCasePolicy, validateRecordingSetup } from './recording-safety.mjs';

const SAFE_VIDEO_NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const FFMPEG_BIN = ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find((p) => existsSync(p)) || '/usr/bin/ffmpeg';

function safeOutPath(outRoot, filename) {
  const resolved = path.resolve(outRoot, filename);
  if (!resolved.startsWith(outRoot + path.sep) && resolved !== outRoot) {
    throw new Error(`Output path escapes output directory: ${filename}`);
  }
  return resolved;
}

const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function buildEndCardMarkup(base, next) {
  const displayUrl = base.replace(/^https:\/\//, '');
  return `<div class=t style="font-size:64px">Try it yourself</div><div class=u>${escapeHtml(displayUrl)}</div><div class=s>${escapeHtml(next)}</div>`;
}

export async function record({
  name, video, base, out, environment, caseIds,
  pwPath = process.env.PW_PATH || 'playwright', extraEnv = {},
}) {
if (typeof name !== 'string' || !SAFE_VIDEO_NAME.test(name)) {
  throw new Error(`Invalid walkthrough video name: ${String(name)}`);
}
const setup = validateRecordingSetup({ baseUrl: base, environment, caseIds });
const BASE = setup.baseUrl;
const outRoot = path.resolve(out);
const OUT = outRoot + path.sep;
const reportId = existsSync(safeOutPath(outRoot, 'report-id.txt')) ? readFileSync(safeOutPath(outRoot, 'report-id.txt'), 'utf8').trim() : null;
const code = existsSync(safeOutPath(outRoot, 'person-code.txt')) ? readFileSync(safeOutPath(outRoot, 'person-code.txt'), 'utf8').trim() : null;
if (name === 'caseworker' && !reportId) {
  throw new RecordingGuardError(
    'MISSING_HANDOFF_REPORT',
    'Caseworker recording requires report-id.txt from the partner walkthrough so it approves only the walkthrough report. Recording refused.',
  );
}
if (name === 'person' && !code) {
  throw new RecordingGuardError(
    'MISSING_HANDOFF_CODE',
    'Person recording requires person-code.txt from the caseworker walkthrough so it signs in only to the walkthrough case. Recording refused.',
  );
}
assertVideoTargets(name, video);
mkdirSync(OUT, { recursive: true });
const require = createRequire(import.meta.url);
const { chromium } = require(pwPath);
const casePolicy = createRecordingCasePolicy(setup.caseIds);

const W = 1024, H = 496;                 // what the browser shows
const WORD_MS = 320, GAP_MS = 250, MIN_MS = 1900, HOLD_MS = 2600;
const NAVY = '162E51';

const OVERLAY_CSS = `
#vid-ring{position:fixed;z-index:2147483645;border:4px solid #face00;border-radius:4px;pointer-events:none;opacity:0;left:0;top:0;width:0;height:0}
#vid-dim{position:fixed;inset:0;z-index:2147483640;background:rgba(8,16,32,.62);pointer-events:none;opacity:0;transition:opacity .35s}
#vid-cursor{position:fixed;z-index:2147483647;width:34px;height:34px;pointer-events:none;left:-60px;top:-60px;
  background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='34' height='34' viewBox='0 0 26 26'><path d='M3 2l17 9-7 2-3 8z' fill='black' stroke='white' stroke-width='2' stroke-linejoin='round'/></svg>") no-repeat}
.vid-ripple{position:fixed;z-index:2147483646;width:14px;height:14px;margin:-7px 0 0 -7px;border:3px solid #face00;border-radius:50%;pointer-events:none;animation:vidr .55s ease-out forwards}
@keyframes vidr{to{transform:scale(4.2);opacity:0}}
html{scroll-behavior:smooth}`;

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CHROMIUM_PATH || undefined;
const browser = await chromium.launch(executablePath ? { executablePath, args: ['--no-sandbox'] } : {});
const context = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: OUT, size: { width: W, height: H } }, deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'UTC' });
await context.addInitScript((css) => {
  const start = () => {
    if (document.getElementById('vid-cursor')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const d = document.createElement('div'); d.id = 'vid-dim'; document.body.appendChild(d);
    const k = document.createElement('div'); k.id = 'vid-cursor'; document.body.appendChild(k);
    addEventListener('mousemove', (e) => { k.style.left = (e.clientX - 4) + 'px'; k.style.top = (e.clientY - 3) + 'px'; }, true);
    addEventListener('mousedown', (e) => { const r = document.createElement('div'); r.className = 'vid-ripple'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; document.body.appendChild(r); setTimeout(() => r.remove(), 700); }, true);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start); else start();
}, OVERLAY_CSS);
const page = await context.newPage();
const videoOpenedAt = Date.now();
let safetyFailure = null;
let rejectSafetyAbort;
const safetyAbortPromise = new Promise((_, reject) => { rejectSafetyAbort = reject; });
// Prevent Node from raising an unhandledRejection before a beat awaits the race.
safetyAbortPromise.catch(() => {});
const appOrigin = new URL(BASE).origin;
const triggerSafetyFailure = (message) => {
  if (!safetyFailure) {
    safetyFailure = message;
    console.error('\n=== RECORDING GUARD BLOCKED ===\n' + message + '\nThe request was aborted before changing any case data. Stopping recording immediately.\n');
    rejectSafetyAbort(new Error(message));
  }
};
const blockMutation = async (route, message) => {
  triggerSafetyFailure(message);
  await route.abort('blockedbyclient').catch(() => {});
};
const readResponse = async (response) => {
  const responseBody = await response.text().catch(() => '');
  let body = null;
  try { body = JSON.parse(responseBody); } catch { /* not JSON */ }
  return { body, responseBody };
};

await context.route('**/*', async (route) => {
  const request = route.request();
  const method = request.method();
  const url = new URL(request.url());
  const pathname = url.pathname;
  const isAppRequest = url.origin === appOrigin;

  if (method === 'GET' && isAppRequest && pathname === '/v1/staff/queue') {
    const response = await route.fetch();
    const { body, responseBody } = await readResponse(response);
    casePolicy.observeQueue(body && body.items);
    await route.fulfill({ response, body: responseBody });
    return;
  }
  if (method === 'GET' && isAppRequest && pathname === '/v1/person/session') {
    const response = await route.fetch();
    const { body, responseBody } = await readResponse(response);
    if (response.ok() && body && body.caseId) {
      try { casePolicy.setPersonCase(body.caseId); }
      catch (err) { triggerSafetyFailure(err instanceof Error ? err.message : 'Recording blocked: person session belongs to an unrelated case.'); }
    }
    await route.fulfill({ response, body: responseBody });
    return;
  }

  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    await route.continue();
    return;
  }

  try {
    const decision = casePolicy.evaluateWriteRequest({
      method,
      url: request.url(),
      appOrigin,
      postData: request.postData(),
    });
    if (decision.mode === 'continue') {
      await route.continue();
      return;
    }

    const response = await route.fetch();
    const { body: result, responseBody } = await readResponse(response);
    if (response.ok() && result) {
      if (decision.kind === 'submission' && result.id) {
        casePolicy.recordSubmission(result.id, decision.caseId);
      } else if (decision.kind === 'person_sign_in' && result.caseId) {
        casePolicy.setPersonCase(result.caseId);
      } else if (decision.kind === 'partner_create' && result.partner && result.partner.id) {
        casePolicy.recordCreatedPartner(result.partner.id);
      } else if (decision.kind === 'staff_user_create' && result.user && result.user.username) {
        casePolicy.recordCreatedStaffUser(result.user.username);
      }
    }
    await route.fulfill({ response, body: responseBody });
  } catch (err) {
    await blockMutation(route, err instanceof Error ? err.message : 'RECORDING GUARD BLOCKED: case safety check failed.');
  }
});

const cues = [];
const env = { BASE, out: OUT, ...extraEnv, reportId, code };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Scroll so the target is fully visible, centred, or its top is in view when it is taller than the frame.
async function bring(sel) {
  await page.locator(sel).first().evaluate((el, h) => {
    const r = el.getBoundingClientRect(), top = 24;
    const y = r.height < h - 2 * top ? r.top + scrollY - (h - r.height) / 2 : r.top + scrollY - top;
    scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
  }, H);
  await sleep(650);
}
// Ring the target in gold. With spot, dim everything else, leaving a window around the target. Drawn from the
// element's position, so it works on table rows too; called again after an action in case the page redrew.
async function highlight(sel, spot, wait = 4000) {
  await page.evaluate(() => { const r = document.getElementById('vid-ring'); if (r) r.style.opacity = '0'; const d = document.getElementById('vid-dim'); if (d) d.style.opacity = '0'; });
  if (!sel) return;
  await page.locator(sel).first().evaluate((el, spotlight) => {
    let ring = document.getElementById('vid-ring');
    if (!ring) { ring = document.createElement('div'); ring.id = 'vid-ring'; document.body.appendChild(ring); }
    const r = el.getBoundingClientRect(), pad = 6;
    Object.assign(ring.style, { left: (r.left - pad) + 'px', top: (r.top - pad) + 'px', width: (r.width + 2 * pad) + 'px', height: (r.height + 2 * pad) + 'px', opacity: '1' });
    if (!spotlight) return;
    const p = 14, x1 = Math.max(0, r.left - p), y1 = Math.max(0, r.top - p), x2 = Math.min(innerWidth, r.right + p), y2 = Math.min(innerHeight, r.bottom + p);
    const d = document.getElementById('vid-dim');
    d.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x1}px ${y1}px, ${x1}px ${y2}px, ${x2}px ${y2}px, ${x2}px ${y1}px, ${x1}px ${y1}px)`;
    d.style.opacity = '1';
  }, !!spot, { timeout: wait });
}
// While a caption is read, the pointer drifts slowly across the target, so a long hold is never a frozen frame.
// The moves are spread over the whole hold, so the caption stays up for its full reading time.
let pointer = { x: W / 2, y: H / 2 };
async function drift(sel, ms) {
  if (ms < 1500 || !sel) return sleep(ms);
  let box = null;
  try { box = await page.locator(sel).first().boundingBox({ timeout: 800 }); } catch { /* gone */ }
  if (!box) return sleep(ms);
  const tx = Math.min(Math.max(box.x + box.width * 0.7, 20), W - 20), ty = Math.min(Math.max(box.y + box.height * 0.5, 20), H - 20);
  const n = Math.max(8, Math.round(ms / 70)), from = { ...pointer };
  for (let i = 1; i <= n; i++) {
    await page.mouse.move(from.x + (tx - from.x) * i / n, from.y + (ty - from.y) * i / n);
    await sleep(ms / n);
  }
  pointer = { x: tx, y: ty };
}
const api = {
  page, env, sleep,
  async goto(path) { await page.goto(BASE + path, { waitUntil: 'load' }); await page.waitForLoadState('networkidle').catch(() => {}); await sleep(400); },
  async move(sel) {
    await bring(sel);
    const b = await page.locator(sel).first().boundingBox();
    pointer = { x: b.x + Math.min(b.width / 2, 110), y: b.y + b.height / 2 };
    await page.mouse.move(pointer.x, pointer.y, { steps: 14 }); await sleep(150);
  },
  async click(sel) { await api.move(sel); await page.locator(sel).first().click(); await sleep(350); },
  async type(sel, text) { await api.click(sel); await page.locator(sel).first().pressSequentially(text, { delay: 35 }); await sleep(200); },
  async choose(sel, value) { await api.move(sel); await page.locator(sel).first().selectOption(value); await sleep(300); },
  async fill(sel, text) { await api.click(sel); await page.locator(sel).first().fill(text); await sleep(200); },
};

const runGuarded = (fn) => Promise.race([fn(), safetyAbortPromise]);

let leadSec = 0;
if (video.beforeRecord) {
  await runGuarded(() => video.beforeRecord(api));
  if (safetyFailure) throw new Error(safetyFailure);
  leadSec = Math.max(0, (Date.now() - videoOpenedAt) / 1000);
}
const recordingStart = Date.now();

for (const beat of video.beats) {
  try {
    if (beat.say.length > 140) throw new Error('Caption is over 140 characters, so it would run past two lines: ' + beat.say);
    const speak = Math.max(MIN_MS, beat.say.trim().split(/\s+/).length * WORD_MS);
    if (beat.pre) await runGuarded(() => beat.pre(api));
    if (safetyFailure) throw new Error(safetyFailure);
    const focus = typeof beat.focus === 'function' ? beat.focus(api) : beat.focus;
    // With an after step the page changes during the action, so only the content that appears is spotlit.
    if (focus) { await runGuarded(() => bring(focus)); await runGuarded(() => highlight(focus, beat.spot && !beat.after)); }
    const capStartAbs = Date.now(), capStart = capStartAbs - recordingStart;
    if (beat.do) await runGuarded(() => beat.do(api));
    if (safetyFailure) throw new Error(safetyFailure);
    let shownAt = 0;
    if (beat.after) { const f2 = typeof beat.after === 'function' ? beat.after(api) : beat.after; await runGuarded(() => bring(f2)); await runGuarded(() => highlight(f2, beat.spot)); shownAt = Date.now(); }
    else if (focus && beat.do) { try { await runGuarded(() => highlight(focus, false, 800)); } catch (err) { if (safetyFailure) throw err; /* the page replaced it */ } }
    const visible = Date.now() - capStartAbs;
    if (visible < speak) await runGuarded(() => drift(focus, speak - visible));
    // What appeared after the action stays on screen long enough to read.
    if (shownAt && Date.now() - shownAt < HOLD_MS) await runGuarded(() => sleep(HOLD_MS - (Date.now() - shownAt)));
    cues.push({ from: capStart, to: Date.now() - recordingStart, text: beat.say });
    await highlight(null);
    await sleep(GAP_MS);
  } catch (err) {
    await page.screenshot({ path: OUT + name + '-failed.png' }).catch(() => {});
    const reason = safetyFailure || (err instanceof Error ? err.message.split('\n')[0] : String(err));
    console.error('Beat failed: ' + beat.say + '\n' + reason);
    await context.close(); await browser.close(); process.exit(1);
  }
}
await sleep(900);
const webm = await page.video().path();
const mainMs = Date.now() - recordingStart;
await context.close();

// Title and end cards, drawn as pages so they use the same fonts as the site.
const card = (inner) => `<!doctype html><meta charset=utf-8><style>*{box-sizing:border-box}body{margin:0;width:1280px;height:720px;background:#${NAVY};color:#fff;font-family:Inter,system-ui,sans-serif;display:flex;flex-direction:column;justify-content:center;padding:0 110px}
.k{font-size:30px;font-weight:600;opacity:.85;margin-bottom:26px}.t{font-size:78px;line-height:1.06;font-weight:750;letter-spacing:-.01em;max-width:1040px;margin-bottom:34px}
.pill{display:inline-block;align-self:flex-start;background:#face00;color:#1b1b1b;font-weight:700;font-size:30px;padding:8px 22px;border-radius:4px;margin-bottom:34px}
.s{font-size:32px;line-height:1.4;max-width:980px;opacity:.95}.u{font-size:46px;font-weight:700;margin:6px 0 30px}.bar{position:absolute;left:0;top:0;bottom:0;width:18px;background:#face00}</style><div class=bar></div>${inner}`;
const cardPage = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
await cardPage.setContent(card(`<div class=k>Partner change reporting</div><div class=pill>${escapeHtml(video.role)}</div><div class=t>${escapeHtml(video.title)}</div><div class=s>${escapeHtml(video.subtitle)}</div>`));
await cardPage.screenshot({ path: OUT + name + '.jpg', type: 'jpeg', quality: 90 });
await cardPage.setContent(card(`<div class=k>Partner change reporting</div>${buildEndCardMarkup(BASE, video.next)}`));
await cardPage.screenshot({ path: OUT + name + '-end.jpg', type: 'jpeg', quality: 90 });
await browser.close();

// Captions: WebVTT for the page, ASS for the strip under the video.
const TITLE_MS = 3600; // the title card plays before the page, so page-side captions start after it
const vtt = (ms) => new Date(Math.max(0, ms) + TITLE_MS).toISOString().slice(11, 23);
const ass = (ms) => { const t = Math.max(0, ms); const cs = Math.round((t % 1000) / 10); const s = Math.floor(t / 1000); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${String(cs).padStart(2, '0')}`; };
const vttPath = safeOutPath(outRoot, `${name}.vtt`);
const txtPath = safeOutPath(outRoot, `${name}.txt`);
const assPath = safeOutPath(outRoot, `${name}.ass`);
writeFileSync(vttPath, 'WEBVTT\n\n' + cues.map((c, i) => `${i + 1}\n${vtt(c.from)} --> ${vtt(c.to)}\n${c.text}\n`).join('\n'));
writeFileSync(txtPath, video.title + '\n\n' + cues.map((c) => c.text).join('\n\n') + '\n');
writeFileSync(assPath, `[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Cap,Inter,29,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,2,70,70,20,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n` +
  cues.map((c) => `Dialogue: 0,${ass(c.from)},${ass(c.to)},Cap,,0,0,0,,${c.text.replace(/[{}\\]/g, '')}`).join('\n') + '\n');

const ff = (...a) => execFileSync(FFMPEG_BIN, ['-y', '-loglevel', 'error', ...a]);
const mainMp4 = safeOutPath(outRoot, `${name}-main.mp4`);
const titleMp4 = safeOutPath(outRoot, `${name}-t.mp4`);
const endMp4 = safeOutPath(outRoot, `${name}-e.mp4`);
const finalMp4 = safeOutPath(outRoot, `${name}.mp4`);
ff(...(leadSec > 0 ? ['-ss', leadSec.toFixed(3)] : []), '-i', webm, '-vf', `scale=1280:620:flags=lanczos,pad=1280:720:0:0:color=0x${NAVY},ass=${assPath}:fontsdir=/usr/share/fonts/opentype/inter`, '-r', '25', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-an', mainMp4);
const still = (img, secs, outFile) => ff('-loop', '1', '-t', String(secs), '-i', img, '-vf', `scale=1280:720,fade=t=in:st=0:d=0.4,fade=t=out:st=${secs - 0.4}:d=0.4,format=yuv420p`, '-r', '25', '-c:v', 'libx264', '-crf', '20', '-an', outFile);
still(safeOutPath(outRoot, `${name}.jpg`), 3.6, titleMp4); still(safeOutPath(outRoot, `${name}-end.jpg`), 4.4, endMp4);
ff('-i', titleMp4, '-i', mainMp4, '-i', endMp4, '-filter_complex', 'concat=n=3:v=1:a=0', '-c:v', 'libx264', '-crf', '28', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', finalMp4);
console.log('wrote ' + finalMp4, cues.length + ' captions, page part ' + Math.round(mainMs / 1000) + ' s');
}
