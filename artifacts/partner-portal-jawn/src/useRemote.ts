import {useCallback, useEffect, useRef, useState} from 'react';

type RemoteRequestHandlers<T> = {
  onStart: () => void;
  onSuccess: (result: T) => void;
  onFailure: (error: unknown) => void;
  onSettled: () => void;
};

type RemoteDependency = string | number | boolean | undefined;

function serializeDependencies(deps: readonly RemoteDependency[]) {
  return JSON.stringify(
    deps.map(value => [
      typeof value,
      typeof value === 'number' && Object.is(value, -0) ? '-0' : String(value),
    ]),
  );
}

export class RemoteRequestRunner {
  private requestId = 0;
  private activeController: AbortController | null = null;

  private abortActive() {
    this.activeController?.abort();
    this.activeController = null;
  }

  invalidate() {
    this.requestId += 1;
    this.abortActive();
  }

  start<T>(
    load: (signal: AbortSignal) => Promise<T>,
    handlers: RemoteRequestHandlers<T>,
  ): () => void {
    const requestId = ++this.requestId;
    this.abortActive();
    const controller = new AbortController();
    this.activeController = controller;
    const isCurrent = () => requestId === this.requestId;

    handlers.onStart();
    void Promise.resolve()
      .then(() => load(controller.signal))
      .then(result => {
        if (isCurrent()) handlers.onSuccess(result);
      })
      .catch((error: unknown) => {
        if (isCurrent()) handlers.onFailure(error);
      })
      .finally(() => {
        if (isCurrent()) {
          handlers.onSettled();
          this.activeController = null;
        }
      });

    return () => {
      if (isCurrent()) this.invalidate();
    };
  }
}

export function useRemote<T>(
  load: (signal: AbortSignal) => Promise<T>,
  deps: readonly RemoteDependency[] = [],
) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const requests = useRef(new RemoteRequestRunner());
  const latestLoad = useRef(load);
  const dependencyKey = serializeDependencies(deps);
  const reload = useCallback(() => {
    requests.current.invalidate();
    setVersion(v => v + 1);
  }, []);

  useEffect(() => {
    latestLoad.current = load;
  }, [load]);

  useEffect(() => {
    return requests.current.start(signal => latestLoad.current(signal), {
      onStart: () => {
        setLoading(true);
        setError('');
      },
      onSuccess: setData,
      onFailure: (cause: unknown) => {
        setError(
          cause instanceof Error ? cause.message : 'Could not load records.',
        );
      },
      onSettled: () => setLoading(false),
    });
  }, [dependencyKey, version]);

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
  if (typeof value === 'string') return value;
  return typeof value === 'number' && Number.isFinite(value)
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
