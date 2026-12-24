import { useEffect, useLayoutEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { askDiscard, guardLeaving } from '../components/leaveGuard';
import type { Guard } from '../components/leaveGuard';

// The editor open inside the page, if any.
let open: Guard | undefined;

// For what would remove that editor without changing the address, such as the tabs.
export async function leaveEditor(action: () => void) {
  const editor = open;
  if (editor?.busy()) return;
  if (editor?.changed()) {
    if (!(await askDiscard())) return;
    flushSync(editor.discard);
  }
  action();
}

// Asks before the address or `leaveEditor` throws away what was typed in an inline editor.
export function useEditGuard(editing: boolean, guard: Guard) {
  const latest = useRef(guard);
  useLayoutEffect(() => {
    latest.current = guard;
  });
  useEffect(() => {
    if (!editing) return;
    const own: Guard = {
      busy: () => latest.current.busy(),
      changed: () => latest.current.changed(),
      discard: () => latest.current.discard(),
    };
    open = own;
    const release = guardLeaving(own);
    return () => {
      release();
      if (open === own) open = undefined;
    };
  }, [editing]);
}
