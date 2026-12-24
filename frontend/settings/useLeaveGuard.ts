import { useEffect, useLayoutEffect, useRef } from 'react';
import { guardLeaving } from '../components/leaveGuard';

// For a form on a page: leaving it with something unsaved asks first, as a dialog does.
export function useLeaveGuard(changed: boolean, busy = false) {
  const latest = useRef({ changed, busy });
  useLayoutEffect(() => {
    latest.current = { changed, busy };
  });
  useEffect(
    () =>
      guardLeaving({
        busy: () => latest.current.busy,
        changed: () => latest.current.changed,
        discard: () => {}, // the page goes away with what was typed
      }),
    []
  );
}
