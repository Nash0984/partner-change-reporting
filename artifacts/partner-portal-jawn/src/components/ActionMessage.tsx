// What the last press did. Focus moves here, because the button that was pressed is often gone.
import {useEffect, useRef, type ReactNode} from 'react';
import {Notice} from '../components';

export function ActionMessage({
  done,
  problem,
  testId,
}: {
  done?: ReactNode;
  problem?: ReactNode;
  testId: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done || problem) box.current?.focus();
  }, [done, problem]);
  return (
    <div ref={box} tabIndex={-1}>
      {problem ? (
        <Notice tone="error" testId={`${testId}-error`}>
          {problem}
        </Notice>
      ) : (
        done && (
          <Notice tone="success" testId={`${testId}-success`}>
            {done}
          </Notice>
        )
      )}
    </div>
  );
}
