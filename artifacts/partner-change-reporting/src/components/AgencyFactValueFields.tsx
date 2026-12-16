import type {ChangeEvent} from 'react';
import {Field} from '../components';

export type AgencyFactValueField = {
  name: string;
  label: string;
  type: 'number' | 'boolean' | 'string';
  unit?: 'dollars' | 'cents' | 'basis_points';
  options?: string[];
  min?: number;
  max?: number;
};

export type AgencyFactValueSchema = {
  label: string;
  fields: AgencyFactValueField[];
};

export type AgencyFactValueMap = Record<string, string | boolean | undefined>;

type AgencyFactValueFieldsProps = {
  schema: AgencyFactValueSchema;
  value: AgencyFactValueMap;
  onChange: (name: string, value: string | boolean) => void;
  errors: Record<string, string | undefined>;
};

const UNIT_DETAILS: Record<
  NonNullable<AgencyFactValueField['unit']>,
  {label: string; hint: string}
> = {
  dollars: {
    label: 'dollars',
    hint: 'Enter the amount in whole dollars.',
  },
  cents: {
    label: 'dollars',
    hint: 'Enter dollars and cents.',
  },
  basis_points: {
    label: 'percent',
    hint: 'Enter a percentage.',
  },
};

function controlTestId(field: AgencyFactValueField): string {
  const kind =
    field.type === 'boolean'
      ? 'select'
      : field.type === 'number'
        ? 'input'
        : field.options?.length
          ? 'select'
          : 'input';
  return `${kind}-agency-fact-value-${field.name}`;
}

export function AgencyFactValueFields({
  schema,
  value,
  onChange,
  errors,
}: AgencyFactValueFieldsProps) {
  return (
    <div className="agency-fact-value-fields">
      <h3 className="font-sans-md margin-top-0 margin-bottom-2">
        {schema.label}
      </h3>
      <div className="form-grid">
        {schema.fields.map((field, index) => {
          const id = `agency-fact-value-${index}`;
          const errorId = `${id}-error`;
          const error = errors[field.name];
          const rawValue = value[field.name];
          const textValue = typeof rawValue === 'string' ? rawValue : '';
          const unit = field.unit ? UNIT_DETAILS[field.unit] : undefined;
          const label = unit ? `${field.label} (${unit.label})` : field.label;
          const describedBy = error ? errorId : undefined;
          const common = {
            id,
            'aria-invalid': error ? true : undefined,
            'aria-describedby': describedBy,
            'data-testid': controlTestId(field),
          };

          if (field.type === 'boolean') {
            const current = value[field.name];
            const selected =
              typeof current === 'boolean' ? String(current) : (current ?? '');
            return (
              <Field
                key={field.name}
                label={label}
                hint="Choose Yes or No."
                error={error}
                errorId={errorId}
              >
                <select
                  {...common}
                  required
                  value={selected}
                  onChange={(event: ChangeEvent<HTMLSelectElement>) => {
                    if (event.target.value !== '')
                      onChange(field.name, event.target.value === 'true');
                  }}
                >
                  <option value="">Choose yes or no</option>
                  <option value="true">Yes</option>
                  <option value="false">No</option>
                </select>
              </Field>
            );
          }

          if (field.type === 'number') {
            return (
              <Field
                key={field.name}
                label={label}
                hint={unit?.hint}
                error={error}
                errorId={errorId}
              >
                <input
                  {...common}
                  type="number"
                  required
                  value={textValue}
                  min={field.min}
                  max={field.max}
                  step={
                    field.unit === 'cents' || field.unit === 'basis_points'
                      ? '0.01'
                      : '1'
                  }
                  onChange={(event: ChangeEvent<HTMLInputElement>) =>
                    onChange(field.name, event.target.value)
                  }
                />
              </Field>
            );
          }

          if (field.options?.length) {
            return (
              <Field
                key={field.name}
                label={label}
                error={error}
                errorId={errorId}
              >
                <select
                  {...common}
                  required
                  value={textValue}
                  onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                    onChange(field.name, event.target.value)
                  }
                >
                  <option value="">Choose an option</option>
                  {field.options.map(option => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </Field>
            );
          }

          return (
            <Field
              key={field.name}
              label={label}
              error={error}
              errorId={errorId}
            >
              <input
                {...common}
                type="text"
                required
                value={textValue}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  onChange(field.name, event.target.value)
                }
              />
            </Field>
          );
        })}
      </div>
    </div>
  );
}

export default AgencyFactValueFields;
