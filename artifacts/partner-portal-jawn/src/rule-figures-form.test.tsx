import assert from 'node:assert/strict';
import {after, afterEach, describe, it} from 'node:test';
import {JSDOM} from 'jsdom';
import type {Definition} from './ruleDefinition';
import {ruleFixture} from './ruleDefinition.fixture';

const browser = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
});
Object.assign(globalThis, {
  window: browser.window,
  document: browser.window.document,
  HTMLElement: browser.window.HTMLElement,
  Node: browser.window.Node,
  MutationObserver: browser.window.MutationObserver,
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: browser.window.navigator,
});

const [
  React,
  {cleanup, fireEvent, render, screen, waitFor},
  {RuleFiguresForm},
  {TaxRulesPage},
] = await Promise.all([
  import('react'),
  import('@testing-library/react'),
  import('./components/RuleFiguresForm'),
  import('./pages/TaxRulesPage'),
]);

afterEach(cleanup);
after(() => browser.window.close());

function show(result: string[] = [], taken = ['2025.1']) {
  const saved: Definition[] = [];
  render(
    React.createElement(RuleFiguresForm, {
      initial: ruleFixture(),
      takenVersions: taken,
      busy: false,
      submitLabel: 'Save',
      onSave: async (definition: Definition) => {
        saved.push(definition);
        return result;
      },
    }),
  );
  return saved;
}
const type = (name: RegExp, value: string, index = 0) =>
  fireEvent.change(screen.getAllByLabelText(name)[index], {target: {value}});
const save = () => fireEvent.click(screen.getByRole('button', {name: 'Save'}));
const limit = /^Eligible: amount 1/;

void describe('rule figures form', () => {
  void it('saves an untouched package unchanged', async () => {
    const saved = show();
    save();
    await waitFor(() => assert.equal(saved.length, 1));
    assert.deepEqual(saved[0], ruleFixture());
  });

  void it('shows that money is in dollars', () => {
    show();
    assert.ok(screen.getByText('$'));
    assert.ok(screen.getByText('In dollars.'));
  });

  void it('changes only the figure typed', async () => {
    const saved = show();
    type(limit, '2600');
    save();
    await waitFor(() => assert.equal(saved.length, 1));
    const expected = ruleFixture();
    const or = expected.expressions.eligible as {
      values: {right?: {value: number}}[];
    };
    or.values[1].right!.value = 260000;
    assert.deepEqual(saved[0], expected);
  });

  void it('refuses a used version and an inexact amount', () => {
    const saved = show();
    type(/^Version/, '2025.1');
    type(limit, '2510.005');
    save();
    assert.ok(screen.getByText('That version already exists.'));
    assert.ok(screen.getByText(/Eligible: amount 1 must be dollars/));
    assert.equal(saved.length, 0);
  });

  void it('refuses a half-typed end date instead of saving no end', () => {
    const saved = show();
    const end = screen.getByLabelText('End date');
    Object.defineProperty(end, 'validity', {value: {badInput: true}});
    save();
    assert.ok(screen.getByText('End date is incomplete.'));
    assert.equal(saved.length, 0);
  });

  void it('names every unit that is not plain dollars', () => {
    const initial = ruleFixture();
    initial.facts[0].unit = 'BASIS_POINTS';
    const limit = initial.expressions.eligible as unknown as {
      values: {right?: {unit: string}}[];
    };
    limit.values[1].right!.unit = 'BASIS_POINTS';
    render(
      React.createElement(RuleFiguresForm, {
        initial,
        takenVersions: [],
        busy: false,
        submitLabel: 'Save',
        onSave: async () => [],
      }),
    );
    assert.ok(screen.getByText('basis points (300 means 3%)'));
    assert.ok(screen.getByText('In basis points (300 means 3%).'));
  });

  void it('refuses a divisor of zero', () => {
    const initial = ruleFixture();
    initial.outputs[0] = {
      name: 'eligible',
      type: 'integer',
      unit: 'COUNT',
      description: 'Share',
    };
    initial.expressions.eligible = {
      op: 'floor_div',
      value: {op: 'fact', name: 'monthly_income'},
      divisor: 12,
    };
    initial.examples[0].expectedOutputs.eligible = 1;
    const saved: Definition[] = [];
    render(
      React.createElement(RuleFiguresForm, {
        initial,
        takenVersions: [],
        busy: false,
        submitLabel: 'Save',
        onSave: async (d: Definition) => (saved.push(d), []),
      }),
    );
    type(/^Share: amount 1/, '0');
    save();
    assert.ok(
      screen.getByText(/Share: amount 1 must be a whole number of 1 or more/),
    );
    assert.equal(saved.length, 0);
  });

  void it('adds and removes a test case without filling answers in', async () => {
    const saved = show();
    fireEvent.click(screen.getByRole('button', {name: 'Add test case'}));
    save();
    assert.ok(screen.getByText('Test case 2: enter a name.'));
    assert.equal(saved.length, 0);
    type(/^Test case name/, 'Over the limit', 1);
    type(/^Monthly income/, '3000', 1);
    type(/^Elderly member/, 'false', 1);
    type(/^Expected: Eligible/, 'false', 1);
    save();
    await waitFor(() => assert.equal(saved.length, 1));
    assert.deepEqual(saved[0].examples[1], {
      name: 'Over the limit',
      facts: {monthly_income: 300000, elderly: false},
      expectedOutputs: {eligible: false},
    });
    fireEvent.click(screen.getByRole('button', {name: 'Remove test case 2'}));
    save();
    await waitFor(() => assert.equal(saved.length, 2));
    assert.equal(saved[1].examples.length, 1);
  });

  void it('keeps what was typed when the server refuses it', async () => {
    show(['precedence is wrong']);
    type(limit, '2600');
    save();
    await waitFor(() => assert.ok(screen.getByText('precedence is wrong')));
    assert.equal(
      (screen.getByLabelText(limit) as HTMLInputElement).value,
      '2600',
    );
  });
});

/** Serves one package and records what the page sends back. */
function serve(
  status: string,
  definition: unknown = ruleFixture(),
  refusal?: string[],
) {
  const sent: {method: string; path: string; body: {definition: Definition}}[] =
    [];
  const pkg = {
    ...ruleFixture(),
    id: 'RP-1',
    definition,
    status,
    contentDigest: 'abc',
    sources: [],
    validation: null,
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    const method = init?.method ?? 'GET';
    if (method !== 'GET')
      sent.push({method, path, body: JSON.parse(String(init?.body))});
    if (method !== 'GET' && refusal)
      return Response.json(
        {error: 'Fix the package definition before saving.', details: refusal},
        {status: 422},
      );
    return Response.json({success: true, packages: [pkg], package: pkg});
  }) as typeof fetch;
  render(React.createElement(TaxRulesPage));
  return sent;
}

void describe('tax rules page', () => {
  void it('copies a published rule into a new draft', async () => {
    const sent = serve('published');
    fireEvent.click(
      await screen.findByRole('button', {name: 'Copy to new draft'}),
    );
    type(/^Version/, '2027.1');
    fireEvent.click(screen.getByRole('button', {name: 'Create draft copy'}));
    await waitFor(() => assert.equal(sent.length, 1));
    assert.equal(sent[0].method, 'POST');
    assert.equal(sent[0].path, '/v1/staff/vita/rule-packages');
    assert.equal(sent[0].body.definition.precedence, 11);
  });

  void it('saves a draft from the fields and offers no JSON editor', async () => {
    const sent = serve('draft');
    fireEvent.click(
      await screen.findByRole('button', {name: 'Save draft changes'}),
    );
    await waitFor(() => assert.equal(sent[0]?.method, 'PUT'));
    assert.equal(screen.queryByText('Edit draft package JSON'), null);
  });

  void it('blocks checking and approval until changes are saved', async () => {
    serve('draft');
    const approve = () =>
      screen.getByTestId('button-approve-rule') as HTMLButtonElement;
    await screen.findByRole('button', {name: 'Save draft changes'});
    assert.equal(approve().disabled, false);
    type(limit, '2600');
    assert.equal(approve().disabled, true);
    assert.equal(
      (screen.getByTestId('button-validate-rule') as HTMLButtonElement)
        .disabled,
      true,
    );
    assert.ok(screen.getByText('Save your changes first.'));
    type(limit, '2510.00');
    assert.equal(approve().disabled, false);
    type(limit, '2510');
    fireEvent.click(screen.getByRole('button', {name: 'Save draft changes'}));
    await waitFor(() => assert.equal(approve().disabled, false));
  });

  for (const status of ['approved', 'published', 'withdrawn'])
    void it(`lets the publisher read the formula of a rule that is ${status}`, async () => {
      serve(status);
      const reading = await screen.findByTestId('rule-reading');
      assert.ok(
        reading.textContent?.includes(
          'Elderly member or (Monthly income is at most $2510.00)',
        ),
        reading.textContent ?? '',
      );
      assert.ok(reading.textContent?.includes('2026-10-01'));
      assert.equal(reading.querySelector('input, select, textarea'), null);
    });

  void it('says why a copy has higher precedence', async () => {
    serve('published');
    fireEvent.click(
      await screen.findByRole('button', {name: 'Copy to new draft'}),
    );
    assert.ok(screen.getByText(/Raised from 10 to 11/));
  });

  void it('shows each thing the server refused', async () => {
    serve('draft', ruleFixture(), ['precedence is wrong']);
    fireEvent.click(
      await screen.findByRole('button', {name: 'Save draft changes'}),
    );
    assert.ok(await screen.findByText('precedence is wrong'));
  });

  void it('says when it cannot show a rule', async () => {
    serve('draft', {name: 'odd'});
    assert.ok(await screen.findByText('This rule cannot be edited here yet.'));
    assert.equal(screen.queryByTestId('form-rule-figures'), null);
  });

  void it('keeps the new-rule JSON box closed and labeled for developers', async () => {
    serve('published');
    const summary = await screen.findByText(
      'For developers: new rule package (JSON)',
    );
    assert.equal(summary.closest('details')?.open, false);
    assert.ok(
      summary
        .closest('details')
        ?.querySelector('[data-testid="textarea-new-definition"]'),
    );
  });
});
