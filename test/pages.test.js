// Static checks of the two pages: every element the scripts look up exists, scripts parse, and the
// consent page never builds markup from text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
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
  assert.ok(tabs.length >= 9);
  for (const [, tab, panel] of tabs) {
    assert.equal(tab, panel);
    assert.match(html, new RegExp(`id="p-${panel}" role="tabpanel" aria-labelledby="t-${tab}"`));
  }
  for (const admin of ['audit', 'partners', 'accounts']) assert.match(html, new RegExp(`id="t-${admin}"[^>]*data-admin`));
});

test('the consent page sets text only, never HTML', () => {
  const js = script(read('consent.html'));
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
});

test('the pages do not call their records made up', () => {
  for (const file of ['index.html', 'consent.html']) assert.doesNotMatch(read(file), /synthetic/i);
});
