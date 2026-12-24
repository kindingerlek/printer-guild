import type { ReactNode } from 'react';

// ok: ready or done. info: in progress. warn: needs attention.
// danger: failed or late. neutral: off or cancelled.
export type BadgeTone = 'ok' | 'info' | 'warn' | 'danger' | 'neutral';

// The one look of a state. The words say it; the color only helps.
export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={['hub-badge', className].filter(Boolean).join(' ')} data-tone={tone}>
      {children}
    </span>
  );
}
