// Static checks of the two pages: every element the scripts look up exists, scripts parse, and the
// consent page never builds markup from text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildEndCardMarkup } from '../../../docs/videos/engine.mjs';

const pagePath = (file) =>
  file === 'consent.html'
    ? new URL('../../partner-change-reporting/public/consent.html', import.meta.url)
    : new URL('../../partner-change-reporting/' + file, import.meta.url);
const read = (file) => readFileSync(pagePath(file), 'utf8');
const script = (html) => html.split('<script>')[1].split('</script>')[0];
const ids = (html) => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));

for (const file of ['index.html', 'consent.html']) {
  test(`${file}: the script parses and every id it looks up is on the page`, () => {
    const html = read(file);
    const js = script(html);
    assert.doesNotThrow(() => new Function(js));
    const present = ids(html);
    const wanted = new Set([
      ...[...js.matchAll(/\$\('#([A-Za-z][\w-]*)'\)/g)].map((m) => m[1]),
      ...[...js.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]),
    ]);
    const missing = [...wanted].filter((id) => !present.has(id));
    assert.deepEqual(missing, []);
  });
}

test('every tab has a panel and the admin tabs are marked', () => {
  const html = read('index.html');
  const tabs = [...html.matchAll(/role="tab" id="t-([a-z]+)"[^>]*aria-controls="p-([a-z]+)"/g)];
  assert.ok(tabs.length >= 8);
  for (const [, tab, panel] of tabs) {
    assert.equal(tab, panel);
    assert.match(html, new RegExp(`id="p-${panel}" role="tabpanel" tabindex="0" aria-labelledby="t-${tab}"`));
  }
  for (const admin of ['audit', 'partners', 'accounts']) assert.match(html, new RegExp(`id="t-${admin}"[^>]*data-admin`));
});

test('the page has no sample partner tester or signing credentials', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /\/v1\/demo\/credentials|privateKeySeed|UNREGISTERED_DEMO_SEED|id="p-partner"/);
  assert.match(html, /Partner API/);
  assert.match(html, /\/openapi\.json/);
});

test('the consent page sets text only, never HTML', () => {
  const js = script(read('consent.html'));
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
});

const MISLEADING_STATUS = /\b(?:practice|test|demo)\s+(?:system|site|service|environment|mode)\b|\b(?:sample|test|demo)\s+(?:records?|data|content)\b|\b(?:every|all)\s+(?:case|record|organization|key)s?\b[\s\S]{0,80}\b(?:are|is|contain|contains|have|has)\b[\s\S]{0,40}\b(?:sample|test|demo)\b|\b(?:service|site|database)\b[\s\S]{0,80}\b(?:are|is|contain|contains|have|has)\b[\s\S]{0,40}\b(?:practice|sample|test|demo)\b/i;

test('user-facing pages avoid unsupported service and record status claims', () => {
  for (const file of ['index.html', 'consent.html']) {
    assert.doesNotMatch(read(file), MISLEADING_STATUS, `${file} must not label the service or its records`);
  }
  const instructions = readFileSync(new URL('../../../docs/videos/README.md', import.meta.url), 'utf8');
  assert.doesNotMatch(instructions, MISLEADING_STATUS, 'walkthrough instructions must not assert a service or database status');
});

test('staff case searches use notice-based guidance without fixed example cases', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /<datalist id="cases"|C-100[123]|C-9999/);
  assert.match(html, /Use the case number shown on the agency notice\./);
  for (const id of ['l-case', 'm-case', 'c-case', 'cl-case']) {
    assert.match(html, new RegExp(`id="${id}" type="text"`));
  }
});

test('consent sign-in uses notice-based case guidance without a fixed example', () => {
  const html = read('consent.html');
  assert.doesNotMatch(html, /C-100[123]|C-9999/);
  assert.match(html, /Use the case number shown on your agency notice\./);
});

test('generated walkthrough end-card copy avoids unsupported service status claims', () => {
  const markup = buildEndCardMarkup('https://example.org/path', 'Next walkthrough');
  assert.match(markup, /Try it yourself/);
  assert.match(markup, /example\.org\/path/);
  assert.match(markup, /Next walkthrough/);
  assert.doesNotMatch(markup, MISLEADING_STATUS);
});

// The consent page's end dates: 3 and 6 calendar months (clamped to the month's last day) and 365 days for
// a year, all from the UTC date, so each falls within today to today + 365 as the server requires.
test('consent end dates stay inside the 365-day limit at month ends and in leap years', (t) => {
  const js = script(read('consent.html'));
  const today = js.match(/function today\(\)\{[^\n]*\}/)[0];
  const plus = js.match(/function plus\(months\)\{[\s\S]*?\n\}/)[0];
  const endDate = new Function('months', `${today}\n${plus}\nreturn plus(months);`);
  const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;
  const cases = [
    ['2026-08-31T23:59:00Z', { 3: '2026-11-30', 6: '2027-02-28', 12: '2027-08-31' }],
    ['2027-08-31T00:00:00Z', { 3: '2027-11-30', 6: '2028-02-29', 12: '2028-08-30' }],
    ['2028-02-29T12:00:00Z', { 3: '2028-05-29', 6: '2028-08-29', 12: '2029-02-28' }],
    ['2026-12-05T21:00:00Z', { 3: '2027-03-05', 6: '2027-06-05', 12: '2027-12-05' }],
  ];
  for (const [now, want] of cases) {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(now) });
    for (const m of ['3', '6', '12']) {
      const got = endDate(m);
      assert.equal(got, want[m], `${now} plus ${m}`);
      assert.ok(days(now.slice(0, 10), got) <= 365);
    }
    t.mock.timers.reset();
  }
});

test('the consent page never passes a null note to the page, which would print the word "null"', () => {
  const js = script(read('consent.html'));
  assert.match(js, /nodes\.filter\(function\(n\)\{return n!=null;\}\)/);
});

test('the review queue shows older records that carry no details without printing "undefined"', () => {
  const html = read('index.html');
  assert.match(html, /Earlier record, no details/);
  assert.doesNotMatch(html, /a\.report\.hoursCertified\+/);
});
