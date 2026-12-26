// Expedited SNAP service, 7 CFR 273.2(i)(1) and (i)(3)(i): who must get benefits within 7 days.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {
  ExpeditedSnapDeadline,
  ExpeditedSnapNote,
  ExpeditedSnapNotice,
} from '../../partner-portal-jawn/src/pages/ExpeditedSnap.tsx';
import {expeditedSnapService} from '../src/eligibility/expedited-snap.js';

const partnerPortal = new URL(
  '../../partner-portal-jawn/package.json',
  import.meta.url,
);
const requirePartner = createRequire(partnerPortal);
const React = requirePartner('react');
const {renderToStaticMarkup} = requirePartner('react-dom/server');

const DAY = '2026-12-25';
const household = (income, cash, shelter = 0) => ({
  monthlyEarnedIncome: income,
  countableResources: cash,
  shelterCosts: shelter,
});
const entitled = profile => expeditedSnapService(profile, DAY) !== null;

test('income under $150 with no more than $100 on hand', () => {
  assert.deepEqual(expeditedSnapService(household(0, 0), DAY), {
    days: 7,
    authority: '7 CFR 273.2(i)',
  });
  assert.equal(entitled(household(149.99, 100)), true);
  assert.equal(entitled(household(150, 0)), false);
  assert.equal(entitled(household(0, 100.01)), false);
});

test('income and cash together below rent or mortgage and utilities', () => {
  assert.equal(entitled(household(1000, 199.99, 1200)), true);
  assert.equal(entitled(household(1000, 200, 1200)), false);
  assert.equal(entitled(household(1000, 200, 0)), false);
});

test('unearned income counts as much as earned income', () => {
  const both = {
    monthlyEarnedIncome: 75,
    monthlyUnearnedIncome: 74.99,
    countableResources: 0,
  };
  assert.equal(entitled(both), true);
  assert.equal(entitled({...both, monthlyUnearnedIncome: 75}), false);
});

test('a day the shared rules do not cover gives no deadline', () => {
  assert.equal(expeditedSnapService(household(0, 0), '2010-01-01'), null);
});

test('applicants and staff see the deadline, and see none when there is none', t => {
  const originalReact = globalThis.React;
  globalThis.React = React;
  t.after(() => {
    globalThis.React = originalReact;
  });
  const text = (component, props) =>
    renderToStaticMarkup(React.createElement(component, props)).replace(
      /<[^>]+>/g,
      '',
    );
  const snap = {
    programCode: 'SNAP',
    expeditedService: expeditedSnapService(household(0, 0), DAY),
  };
  const application = {
    selectedPrograms: ['SNAP'],
    submittedAt: new Date(2026, 11, 25, 15).toISOString(),
    screeningResults: [snap],
  };
  const plain = {...application, screeningResults: [{programCode: 'SNAP'}]};

  assert.match(
    text(ExpeditedSnapNote, {result: snap}),
    /within 7 days of your application \(7 CFR 273\.2\(i\)\)/,
  );
  assert.equal(text(ExpeditedSnapNote, {result: {programCode: 'SNAP'}}), '');
  for (const demonstration of [false, true]) {
    assert.match(
      text(ExpeditedSnapNotice, {application, demonstration}),
      /by Jan 1, 2027/,
    );
    assert.equal(
      text(ExpeditedSnapNotice, {application: plain, demonstration}),
      '',
    );
  }
  assert.equal(
    text(ExpeditedSnapDeadline, {application}),
    'Benefits due by Jan 1, 2027',
  );
  assert.equal(
    text(ExpeditedSnapDeadline, {application: plain}),
    'Not shown by the answers',
  );
  assert.equal(
    text(ExpeditedSnapDeadline, {
      application: {...plain, selectedPrograms: ['MEDICAID']},
    }),
    'No SNAP listed',
  );
});

test('the Apply page and the staff list show it', () => {
  const page = name =>
    readFileSync(new URL(`src/pages/${name}.tsx`, partnerPortal), 'utf8');
  assert.match(page('ApplyPage'), /<ExpeditedSnapNote result=\{res\} \/>/);
  assert.match(
    page('ApplyPage'),
    /<ExpeditedSnapNotice\s+application=\{submitted\}/,
  );
  assert.match(
    page('EligibilityPage'),
    /<ExpeditedSnapDeadline application=\{app\} \/>/,
  );
});
