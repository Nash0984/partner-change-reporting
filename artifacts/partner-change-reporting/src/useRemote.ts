import {useCallback, useEffect, useState} from 'react';

export function useRemote<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(v => v + 1), []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    load()
      .then(result => {
        if (active) setData(result);
      })
      .catch((e: unknown) => {
        if (active)
          setError(e instanceof Error ? e.message : 'Could not load records.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [...deps, version]);
  return {data, error, loading, reload, setData};
}

export function formatDate(value?: string | null) {
  if (!value) return 'Not recorded';
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = dateOnly
    ? new Date(
        Number(dateOnly[1]),
        Number(dateOnly[2]) - 1,
        Number(dateOnly[3]),
        12,
      )
    : new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  if (
    dateOnly &&
    (date.getFullYear() !== Number(dateOnly[1]) ||
      date.getMonth() !== Number(dateOnly[2]) - 1 ||
      date.getDate() !== Number(dateOnly[3]))
  )
    return value;
  return date.toLocaleDateString(undefined, {dateStyle: 'medium'});
}
/** A timestamp with its date and time of day, for records such as audit entries where the hour matters. */
export function formatDateTime(value?: string | null) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  return date.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
export function safeText(value: unknown, fallback = 'Not provided'): string {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : fallback;
}
export function caseIdValid(value: string) {
  return /^[A-Za-z0-9-]{3,64}$/.test(value.trim());
}
export function responseError(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'The request could not be completed.';
}
