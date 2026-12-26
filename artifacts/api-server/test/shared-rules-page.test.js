// The staff page that runs one shared rule asks the shared rules service, in the words that service reads.
import {mock, test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSharedRuleFromDb} from '../src/eligibility/shared-rule-store.js';

const noLocalRelease = async () => [];
const env = {RULES_API_ORIGIN: 'https://rules.test'};

function run(t, status, body) {
  const fetch = mock.method(
    globalThis,
    'fetch',
    async () => new Response(JSON.stringify(body), {status}),
  );
  t.after(() => fetch.mock.restore());
  return evaluateSharedRuleFromDb(
    noLocalRelease,
    {
      ruleId: 'snap.exp.entitled',
      effectiveOn: '2026-06-30',
      facts: {liquid_resources: 0},
      agencyKey: 'example-agency',
    },
    undefined,
    env,
  ).then(result => ({result, fetch}));
}

test('a rule is run for the day staff picked', async t => {
  const {result, fetch} = await run(t, 200, {value: true});
  assert.deepEqual(result.evaluation, {value: true});
  const [url, {body}] = fetch.mock.calls[0].arguments;
  assert.equal(url, 'https://rules.test/v1/rules/snap.exp.entitled/evaluate');
  assert.deepEqual(JSON.parse(body), {
    facts: {liquid_resources: 0},
    on: '2026-06-30',
    verify: true,
  });
});

test('a rule with no answer for the day says why', async t => {
  const message = 'snap.exp.entitled has no version in force on 2026-06-30';
  const {result} = await run(t, 422, {error: {code: 'rule_refused', message}});
  assert.deepEqual(result, {errorStatus: 422, error: message});
});
