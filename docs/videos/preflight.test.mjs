import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { videos } from './beats.mjs';
import { inspectVideo } from './preflight.mjs';
import { buildEndCardMarkup, record } from './engine.mjs';

test('a matching target and caption label pass the source check', () => {
  const pageSources = new Map([
    ['/', '<!doctype html><button id="save-report">Save report</button>'],
  ]);
  const video = {
    beats: [{ say: 'Select Save report.', focus: '#save-report' }],
  };

  assert.deepEqual(inspectVideo('sample', video, pageSources), []);
});

test('missing selectors and stale spoken labels are both reported', () => {
  const pageSources = new Map([
    ['/', '<!doctype html><button id="submit">Submit report</button>'],
  ]);
  const video = {
    beats: [{ say: 'Select Send report.', focus: '#send' }],
  };

  const findings = inspectVideo('sample', video, pageSources);
  assert.ok(findings.some((finding) => finding.includes('#send is missing from /')));
  assert.ok(findings.some((finding) => finding.includes('caption label "Send report" is missing from /')));
});

test('static attribute values are checked against the current page source', () => {
  const pageSources = new Map([
    ['/', '<form id="report"><button data-act="accept">Approve</button></form>'],
  ]);
  const video = {
    beats: [{ say: 'Select Approve.', focus: '#report button[data-act="approve"]' }],
  };

  const findings = inspectVideo('sample', video, pageSources);
  assert.ok(findings.some((finding) => finding.includes('[data-act="approve"] is missing from /')));
});

test('the preflight reads target callbacks without running navigation or page actions', () => {
  let preRan = false;
  let actionRan = false;
  const pageSources = new Map([
    ['/', '<!doctype html>'],
    ['/consent.html', '<!doctype html><input id="case-id"><button>Continue</button>'],
  ]);
  const video = {
    beats: [
      {
        say: 'Select Continue.',
        focus: '#case-id',
        pre: async (v) => {
          preRan = true;
          await v.goto('/consent.html');
        },
        do: () => {
          actionRan = true;
        },
      },
    ],
  };

  assert.deepEqual(inspectVideo('sample', video, pageSources), []);
  assert.equal(preRan, false);
  assert.equal(actionRan, false);
});

test('the recorder stops before launching a browser or creating output for stale targets', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'walkthrough-preflight-'));
  const out = join(temp, 'out') + '/';
  const video = {
    beats: [{ say: 'Select Send report.', focus: '#missing' }],
  };

  try {
    await assert.rejects(
      record({
        name: 'sample',
        video,
        base: 'https://example.invalid',
        environment: 'staging',
        caseIds: ['WALKTHROUGH-SNAP-01', 'WALKTHROUGH-MEDICAID-01', 'WALKTHROUGH-REFUSED-01'],
        out,
        pwPath: 'missing-playwright-package',
      }),
      /Walkthrough preflight failed/,
    );
    assert.equal(existsSync(out), false);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('the operator guide lists every walkthrough defined in beats.mjs', () => {
  const instructions = readFileSync(new URL('./README.md', import.meta.url), 'utf8');
  for (const name of Object.keys(videos)) {
    assert.match(instructions, new RegExp(`\\| \`${name}\` \\|`));
  }
});

// The same words the app's own pages may not use.
const MISLEADING_STATUS =
  /\b(?:practice|test|demo)\s+(?:system|site|service|environment|mode)\b|\b(?:sample|test|demo)\s+(?:records?|data|content)\b|\b(?:every|all)\s+(?:case|record|organization|key)s?\b[^.\n!?]{0,80}\b(?:are|is|contain|contains|have|has)\b[^.\n!?]{0,40}\b(?:sample|test|demo)\b|\b(?:service|site|database)\b[^.\n!?]{0,80}\b(?:are|is|contain|contains|have|has)\b[^.\n!?]{0,40}\b(?:practice|sample|test|demo)\b/i;

test('the end card makes no unsupported claim about service status', () => {
  const markup = buildEndCardMarkup('https://example.org/path', 'Next walkthrough');
  assert.match(markup, /Try it yourself/);
  assert.match(markup, /example\.org\/path/);
  assert.match(markup, /Next walkthrough/);
  assert.doesNotMatch(markup, MISLEADING_STATUS);
});
