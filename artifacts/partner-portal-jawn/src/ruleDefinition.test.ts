import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  formatAmount,
  nextDraft,
  parseAmount,
  parseDefinition,
  sentence,
  setNumber,
  type Expression,
} from './ruleDefinition';
import {ruleFixture} from './ruleDefinition.fixture';

const words = (expression: Expression) =>
  sentence(expression, ruleFixture().facts)
    .map(part => ('text' in part ? part.text : `[${part.value}]`))
    .join('');

const fact: Expression = {op: 'fact', name: 'monthly_income'};
const flag: Expression = {op: 'fact', name: 'elderly'};
const one: Expression = {op: 'const', type: 'integer', unit: 'COUNT', value: 1};

void describe('rule definition figures', () => {
  void it('reads dollars as cents and refuses anything inexact', () => {
    assert.equal(parseAmount('2510', 'USD_CENTS'), 251000);
    assert.equal(parseAmount('2510.5', 'USD_CENTS'), 251050);
    for (const bad of ['2,510.50', '2510.005', '', ' ', '1e3'])
      assert.equal(parseAmount(bad, 'USD_CENTS'), null, bad);
    assert.equal(parseAmount('0', 'COUNT'), 0);
    assert.equal(parseAmount('1.5', 'COUNT'), null);
    assert.equal(parseAmount('99999999999999999999', 'COUNT'), null);
    assert.equal(formatAmount(251000, 'USD_CENTS'), '2510.00');
    assert.equal(formatAmount(-5, 'USD_CENTS'), '-0.05');
  });

  void it('puts every operator into words', () => {
    const binary = [
      'add',
      'sub',
      'min',
      'max',
      'eq',
      'ne',
      'lt',
      'lte',
      'gt',
      'gte',
    ] as const;
    for (const op of binary)
      assert.ok(
        words({op, left: fact, right: one}).includes('Monthly income'),
        op,
      );
    assert.equal(words(one), '[1]');
    assert.equal(
      words({op: 'min', left: fact, right: one}),
      'the smaller of Monthly income and [1]',
    );
    assert.equal(words({op: 'not', value: flag}), 'not (Elderly member)');
    assert.equal(
      words({op: 'scale', value: fact, numerator: 13, denominator: 10}),
      'Monthly income × [13] ÷ [10], rounded down',
    );
    assert.equal(
      words({op: 'floor_div', value: fact, divisor: 12}),
      'Monthly income ÷ [12], rounded down',
    );
    assert.equal(
      words({op: 'if', condition: flag, then: one, else: one}),
      'if Elderly member then [1] otherwise [1]',
    );
  });

  void it('brackets a nested choice so it reads only one way', () => {
    assert.equal(
      words({
        op: 'and',
        values: [
          flag,
          {
            op: 'or',
            values: [flag, {op: 'if', condition: flag, then: flag, else: flag}],
          },
        ],
      }),
      'Elderly member and (Elderly member or (if Elderly member then Elderly member otherwise Elderly member))',
    );
  });

  void it('refuses a formula it cannot show', () => {
    const odd = structuredClone(ruleFixture()) as unknown as {
      expressions: Record<string, unknown>;
    };
    odd.expressions.eligible = {op: 'pow'};
    assert.equal(parseDefinition(odd), null);
    assert.equal(parseDefinition({}), null);
    assert.deepEqual(parseDefinition(ruleFixture()), ruleFixture());
  });

  void it('changes one number and leaves the original alone', () => {
    const before = ruleFixture();
    const after = setNumber(
      before,
      'eligible',
      ['values', '1', 'right', 'value'],
      260000,
    );
    assert.deepEqual(before, ruleFixture());
    assert.equal(
      JSON.stringify(after),
      JSON.stringify(ruleFixture()).replace('"value":251000', '"value":260000'),
    );
  });

  void it('raises precedence only when the copied rule never ends', () => {
    const open = nextDraft(ruleFixture());
    assert.equal(open.version, '');
    assert.equal(open.precedence, 11);
    assert.deepEqual(open.expressions, ruleFixture().expressions);
    assert.equal(
      nextDraft({...ruleFixture(), effectiveTo: '2027-09-30'}).precedence,
      10,
    );
  });
});
