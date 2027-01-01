// The names and values of one saved record, in words, for staff. The API sends records as data with no labels.
import type {ReactNode} from 'react';
import {formatDate} from '../useRemote';

const SHORT_NAMES =
  /\b(agi|ctc|eitc|fpl|magi|snap|ssi|ssn|tanf|vita|wic)\b/gi;

/** "certifyingOfficialName" or "certifying_official_name" as "Certifying official name". */
export function nameInWords(name: string): string {
  const words = name
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/\bid\b/g, 'number')
    .trim();
  return (words.charAt(0).toUpperCase() + words.slice(1)).replace(
    SHORT_NAMES,
    name => name.toUpperCase(),
  );
}

function valueInWords(value: unknown): ReactNode {
  if (value === null || value === undefined || value === '')
    return 'Not recorded';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return value.toLocaleString('en-US');
  if (Array.isArray(value))
    return value.length === 0
      ? 'None'
      : value.every(one => typeof one !== 'object')
        ? value.join(', ')
        : value.map((one, index) => <div key={index}>{valueInWords(one)}</div>);
  if (typeof value === 'object')
    return <RecordDetails record={value as Record<string, unknown>} />;
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return formatDate(text);
  return /^[a-z]+(_[a-z]+)+$/.test(text) ? nameInWords(text) : text;
}

export function RecordDetails({
  record,
  words = {},
}: {
  record: Record<string, unknown>;
  /** Better words for some values, by field name. */
  words?: Record<string, string | undefined>;
}) {
  const entries = Object.entries(record);
  if (entries.length === 0) return <p>Nothing else was recorded.</p>;
  return (
    <dl className="record-details">
      {entries.map(([name, value]) => (
        <div key={name}>
          <dt>{nameInWords(name)}</dt>
          <dd>{words[name] ?? valueInWords(value)}</dd>
        </div>
      ))}
    </dl>
  );
}
