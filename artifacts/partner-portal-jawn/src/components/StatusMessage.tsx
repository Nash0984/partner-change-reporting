// What happened after a press. The page moves to it, because the control that was pressed is often gone by then.
import {useEffect, useRef} from 'react';
import {Notice} from '../components';

/** A new object each time, so the same words said twice are still read out twice. */
export type Status = {tone: 'success' | 'error'; text: string} | null;

export function StatusMessage({
  status,
  testId,
}: {
  status: Status;
  testId: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (status) box.current?.focus();
  }, [status]);
  return (
    <div ref={box} tabIndex={-1}>
      {status && (
        <Notice tone={status.tone} testId={`${testId}-${status.tone}`}>
          {status.text}
        </Notice>
      )}
    </div>
  );
}
