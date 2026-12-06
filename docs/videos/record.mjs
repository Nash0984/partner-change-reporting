// Records a walkthrough with Playwright: real clicks and typing, a visible pointer, a highlight on whatever the
// caption describes, and the page scrolled so that thing is on screen before the caption speaks of it.
// Output per video: <name>.webm, <name>.mp4, <name>.vtt (captions) and <name>.txt (narration, for proofreading).
//
//   BASE_URL=https://partner-change-reporting.onrender.com node docs/videos/record.mjs partner
//   DEMO_CASEWORKER_USER=... DEMO_CASEWORKER_PASS=... node docs/videos/record.mjs caseworker   (writes person-code.txt)
//   node docs/videos/record.mjs person                                                         (reads person-code.txt)
//
// Needs Playwright with Chromium (PW_PATH points at its folder) and ffmpeg.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { videos } from './beats.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_PATH || 'playwright');
const name = process.argv[2];
const video = videos[name];
if (!video) { console.error('Pick one of: ' + Object.keys(videos).join(', ')); process.exit(1); }
const BASE = (process.env.BASE_URL || 'https://partner-change-reporting.onrender.com').replace(/\/$/, '');
const OUT = process.env.OUT_DIR || new URL('./out/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const WORD_MS = 380, GAP_MS = 500, MIN_MS = 2200;
const CAPTION_CSS = `
#vid-caption{position:fixed;left:0;right:0;bottom:0;z-index:2147483646;background:rgba(14,22,38,.94);color:#fff;font:600 25px/1.35 -apple-system,'Segoe UI',Roboto,Arial,sans-serif;padding:16px 56px 18px;text-align:center;min-height:100px;display:flex;align-items:center;justify-content:center;border-top:4px solid #face00}
#vid-caption:empty{display:none}
.vid-hl{outline:5px solid #face00!important;outline-offset:5px!important;border-radius:2px}
#vid-cursor{position:fixed;z-index:2147483647;width:26px;height:26px;margin:-4px 0 0 -4px;pointer-events:none;left:-50px;top:-50px;
  background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='26' height='26' viewBox='0 0 26 26'><path d='M3 2l17 9-7 2-3 8z' fill='black' stroke='white' stroke-width='2' stroke-linejoin='round'/></svg>") no-repeat}
html{scroll-behavior:smooth}`;

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: OUT, size: { width: 1280, height: 720 } }, deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'UTC' });
await context.addInitScript((css) => {
  const start = () => {
    if (document.getElementById('vid-caption')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const c = document.createElement('div'); c.id = 'vid-caption'; c.setAttribute('aria-hidden', 'true'); document.body.appendChild(c);
    const k = document.createElement('div'); k.id = 'vid-cursor'; document.body.appendChild(k);
    addEventListener('mousemove', (e) => { k.style.left = e.clientX + 'px'; k.style.top = e.clientY + 'px'; }, true);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start); else start();
}, CAPTION_CSS);
const page = await context.newPage();
const t0 = Date.now();
const cues = [];
const env = { BASE, user: process.env.DEMO_CASEWORKER_USER, pass: process.env.DEMO_CASEWORKER_PASS,
  reportId: existsSync(OUT + 'report-id.txt') ? readFileSync(OUT + 'report-id.txt', 'utf8').trim() : process.env.REPORT_ID,
  code: existsSync(OUT + 'person-code.txt') ? readFileSync(OUT + 'person-code.txt', 'utf8').trim() : process.env.PERSON_CODE, out: OUT };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let mouse = { x: 640, y: 360 };

// Scroll so the target is fully visible above the caption bar (top 600 px of the 720 px frame).
async function bring(sel) {
  await page.locator(sel).first().evaluate((el) => {
    const r = el.getBoundingClientRect(), room = 600, top = 70;
    const y = r.height < room - top ? r.top + scrollY - (room - r.height) / 2 : r.top + scrollY - top;
    scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
  });
  await sleep(900);
}
async function highlight(sel) {
  await page.evaluate(() => document.querySelectorAll('.vid-hl').forEach((e) => e.classList.remove('vid-hl')));
  if (sel) await page.locator(sel).first().evaluate((el) => el.classList.add('vid-hl'));
}
const api = {
  page, env, sleep,
  async goto(path) { await page.goto(BASE + path, { waitUntil: 'networkidle' }); await sleep(600); },
  async move(sel) {
    await bring(sel);
    const b = await page.locator(sel).first().boundingBox();
    await page.mouse.move(b.x + Math.min(b.width / 2, 120), b.y + b.height / 2, { steps: 25 }); await sleep(250);
  },
  async click(sel) { await api.move(sel); await page.locator(sel).first().click(); await sleep(500); },
  async type(sel, text) { await api.click(sel); await page.locator(sel).first().pressSequentially(text, { delay: 70 }); await sleep(300); },
  async choose(sel, value) { await api.move(sel); await page.locator(sel).first().selectOption(value); await sleep(500); },
  async fill(sel, text) { await api.click(sel); await page.locator(sel).first().fill(text); await sleep(300); },
};

for (const beat of video.beats) {
 try {
  const startedAt = Date.now();
  const words = beat.say.trim().split(/\s+/).length;
  const speak = Math.max(MIN_MS, words * WORD_MS);
  if (beat.pre) await beat.pre(api);
  const focus = typeof beat.focus === 'function' ? beat.focus(api) : beat.focus;
  if (focus) { await bring(focus); await highlight(focus); }
  const capStart = Date.now() - t0;
  await page.evaluate((t) => { const c = document.getElementById('vid-caption'); if (c) c.textContent = t; }, beat.say);
  if (beat.do) await beat.do(api);
  const spent = Date.now() - startedAt;
  if (spent < speak) await sleep(speak - spent);
  cues.push({ from: capStart, to: Date.now() - t0, text: beat.say });
  await page.evaluate(() => { const c = document.getElementById('vid-caption'); if (c) c.textContent = ''; });
  await highlight(null);
  await sleep(GAP_MS);
 } catch (err) {
  await page.screenshot({ path: OUT + name + '-failed.png' });
  console.error('Beat failed: ' + beat.say + '\n' + err.message.split('\n')[0]);
  await context.close(); await browser.close(); process.exit(1);
 }
}
await sleep(1200);
const webm = await page.video().path();
await context.close(); await browser.close();

const stamp = (ms) => { const s = Math.max(0, ms) / 1000; return new Date(s * 1000).toISOString().slice(11, 23); };
writeFileSync(OUT + name + '.vtt', 'WEBVTT\n\n' + cues.map((c, i) => `${i + 1}\n${stamp(c.from)} --> ${stamp(c.to)}\n${c.text}\n`).join('\n'));
writeFileSync(OUT + name + '.txt', video.title + '\n\n' + cues.map((c) => c.text).join('\n\n') + '\n');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', '-an', OUT + name + '.mp4']);
console.log('wrote', OUT + name + '.mp4', cues.length + ' captions');
