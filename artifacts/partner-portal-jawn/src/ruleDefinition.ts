// Reads a policy rule package definition and changes its numbers. The server validates what is saved.

export type Field = {
  name: string;
  type: 'integer' | 'boolean' | 'enum';
  unit: string;
  description: string;
  values?: string[];
};

type Binary =
  'add' | 'sub' | 'min' | 'max' | 'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte';

export type Expression =
  | {op: 'fact'; name: string}
  | {
      op: 'const';
      type: Field['type'];
      unit: string;
      value: number | boolean | string;
      values?: string[];
    }
  | {op: 'not'; value: Expression}
  | {op: 'and' | 'or'; values: Expression[]}
  | {op: Binary; left: Expression; right: Expression}
  | {op: 'scale'; value: Expression; numerator: number; denominator: number}
  | {op: 'floor_div'; value: Expression; divisor: number}
  | {op: 'if'; condition: Expression; then: Expression; else: Expression};

export type Value = number | boolean | string;

export type Example = {
  name: string;
  facts: Record<string, Value>;
  expectedOutputs: Record<string, Value>;
};

export type Definition = {
  name: string;
  packageKey: string;
  family: string;
  programCode: string;
  jurisdictionCode: string;
  version: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  precedence: number;
  facts: Field[];
  outputs: Field[];
  expressions: Record<string, Expression>;
  examples: Example[];
};

export type Path = string[];

export type Part =
  {text: string} | {path: Path; unit: string; min?: number; value: number};

const BINARY_WORDS: Record<Binary, string> = {
  add: 'plus',
  sub: 'minus',
  min: 'and',
  max: 'and',
  eq: 'is',
  ne: 'is not',
  lt: 'is less than',
  lte: 'is at most',
  gt: 'is more than',
  gte: 'is at least',
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function isExpression(value: unknown): value is Expression {
  if (!isRecord(value) || typeof value.op !== 'string') return false;
  const whole = (n: unknown) => Number.isSafeInteger(n);
  switch (value.op) {
    case 'fact':
      return typeof value.name === 'string';
    case 'const':
      return value.type === 'integer'
        ? whole(value.value)
        : value.type === 'boolean' || value.type === 'enum';
    case 'not':
      return isExpression(value.value);
    case 'and':
    case 'or':
      return Array.isArray(value.values) && value.values.every(isExpression);
    case 'scale':
      return (
        isExpression(value.value) &&
        whole(value.numerator) &&
        whole(value.denominator)
      );
    case 'floor_div':
      return isExpression(value.value) && whole(value.divisor);
    case 'if':
      return [value.condition, value.then, value.else].every(isExpression);
    default:
      return (
        value.op in BINARY_WORDS &&
        isExpression(value.left) &&
        isExpression(value.right)
      );
  }
}

const isField = (value: unknown) =>
  isRecord(value) &&
  typeof value.name === 'string' &&
  ['integer', 'boolean', 'enum'].includes(value.type as string);

/** Null when the form cannot show every part of the package. */
export function parseDefinition(value: unknown): Definition | null {
  if (!isRecord(value)) return null;
  const {facts, outputs, expressions, examples} = value;
  if (
    !Array.isArray(facts) ||
    !facts.every(isField) ||
    !Array.isArray(outputs) ||
    !outputs.every(isField) ||
    !isRecord(expressions) ||
    !outputs.every(output =>
      isExpression(expressions[(output as Field).name]),
    ) ||
    !Array.isArray(examples) ||
    !examples.every(
      example =>
        isRecord(example) &&
        isRecord(example.facts) &&
        isRecord(example.expectedOutputs),
    )
  )
    return null;
  return value as Definition;
}

/** The formula in words, with each number that staff may change left as its own part. */
export function sentence(expression: Expression, fields: Field[]): Part[] {
  const words = (text: string): Part => ({text});
  const label = (name: string) =>
    fields.find(field => field.name === name)?.description || name;

  function walk(node: Expression, path: Path, nested: boolean): Part[] {
    const child = (next: Expression, ...keys: string[]) =>
      walk(next, [...path, ...keys], true);
    const number = (
      key: string,
      value: number,
      unit: string,
      min?: number,
    ): Part => ({path: [...path, key], unit, value, min});
    const group = (parts: Part[]) =>
      nested ? [words('('), ...parts, words(')')] : parts;

    switch (node.op) {
      case 'fact':
        return [words(label(node.name))];
      case 'const':
        if (node.type === 'integer')
          return [number('value', node.value as number, node.unit)];
        if (node.type === 'boolean') return [words(node.value ? 'yes' : 'no')];
        return [words(String(node.value))];
      case 'not':
        return [
          words('not ('),
          ...walk(node.value, [...path, 'value'], false),
          words(')'),
        ];
      case 'and':
      case 'or':
        return group(
          node.values.flatMap((value, index) => [
            ...(index ? [words(` ${node.op} `)] : []),
            ...child(value, 'values', String(index)),
          ]),
        );
      case 'scale':
        return group([
          ...child(node.value, 'value'),
          words(' × '),
          number('numerator', node.numerator, 'COUNT'),
          words(' ÷ '),
          number('denominator', node.denominator, 'COUNT', 1),
          words(', rounded down'),
        ]);
      case 'floor_div':
        return group([
          ...child(node.value, 'value'),
          words(' ÷ '),
          number('divisor', node.divisor, 'COUNT', 1),
          words(', rounded down'),
        ]);
      case 'if':
        return group([
          words('if '),
          ...child(node.condition, 'condition'),
          words(' then '),
          ...child(node.then, 'then'),
          words(' otherwise '),
          ...child(node.else, 'else'),
        ]);
      default:
        return group([
          ...(node.op === 'min' ? [words('the smaller of ')] : []),
          ...(node.op === 'max' ? [words('the larger of ')] : []),
          ...child(node.left, 'left'),
          words(` ${BINARY_WORDS[node.op]} `),
          ...child(node.right, 'right'),
        ]);
    }
  }
  return walk(expression, [], false);
}

export function setNumber(
  definition: Definition,
  output: string,
  path: Path,
  value: number,
): Definition {
  const next = structuredClone(definition);
  let node = next.expressions[output] as unknown as Record<string, unknown>;
  for (const key of path.slice(0, -1))
    node = node[key] as Record<string, unknown>;
  node[path[path.length - 1]] = value;
  return next;
}

/** Null unless the text is exactly one amount in the unit. Nothing is rounded. */
export function parseAmount(text: string, unit: string): number | null {
  const cents = unit === 'USD_CENTS';
  const match = (cents ? /^(-?)(\d+)(?:\.(\d{1,2}))?$/ : /^(-?)(\d+)$/).exec(
    text.trim(),
  );
  if (!match) return null;
  const [, sign, whole, part = ''] = match;
  const value = Number(cents ? whole + part.padEnd(2, '0') : whole);
  if (!Number.isSafeInteger(value)) return null;
  return sign && value ? -value : value;
}

export function formatAmount(value: number, unit: string): string {
  if (unit !== 'USD_CENTS') return String(value);
  const digits = String(Math.abs(value)).padStart(3, '0');
  return `${value < 0 ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** A copy to work on. Publishing refuses equal precedence on overlapping dates. */
export function nextDraft(definition: Definition): Definition {
  const next = structuredClone(definition);
  next.version = '';
  if (next.effectiveTo === null) next.precedence += 1;
  return next;
}
