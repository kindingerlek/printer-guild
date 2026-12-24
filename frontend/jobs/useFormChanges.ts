import { useEffect, useRef } from 'react';

// Tells whether a form differs from how it first appeared. For a dialog that stays
// open after saving, where the fields that were saved are replaced.
export function useFormChanges(report?: (changed: boolean) => void) {
  const form = useRef<HTMLFormElement>(null),
    before = useRef<string>(undefined);
  const check = () => {
    if (!form.current) return report?.(false);
    const now = JSON.stringify([...new FormData(form.current)]);
    before.current ??= now;
    report?.(now !== before.current);
  };
  // Fields come and go with some choices.
  useEffect(check);
  const latest = useRef(report);
  latest.current = report;
  useEffect(() => () => latest.current?.(false), []);
  return { ref: form, onChange: check };
}
