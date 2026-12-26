import { useEffect, useRef } from 'react';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';

export type CheckboxProps = Omit<ComponentPropsWithoutRef<'input'>, 'type' | 'children'> & {
  // Some of what it stands for is checked, but not all.
  indeterminate?: boolean;
  // Without one, give `aria-label`.
  label?: ReactNode;
};

export function Checkbox({ indeterminate = false, label, className, ...props }: CheckboxProps) {
  const input = useRef<HTMLInputElement>(null);
  // Only settable from a script, and a click clears it.
  useEffect(() => {
    if (input.current) input.current.indeterminate = indeterminate;
  });
  return (
    <label className={['hub-check', !label && 'bare', className].filter(Boolean).join(' ')}>
      <input {...props} ref={input} type="checkbox" />
      {label && <span>{label}</span>}
    </label>
  );
}
