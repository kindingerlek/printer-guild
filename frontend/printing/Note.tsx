import i18n from '../i18n';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { Badge } from '../components/Badge';

// Something to know before printing or slicing. `danger` stops it; `warn` only asks for attention.
export function Note({
  tone,
  role = tone === 'danger' ? 'alert' : 'status',
  reveal = false,
  children,
}: {
  tone: 'warn' | 'danger';
  role?: 'alert' | 'status' | 'note';
  // Scrolls to it when it appears, for the answer to a button at the other end
  // of the dialog. Give it a key that changes with its text.
  reveal?: boolean;
  children: ReactNode;
}) {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reveal) element.current?.scrollIntoView({ block: 'nearest' });
  }, [reveal]);
  return (
    <div ref={element} className="print-note" data-tone={tone} role={role}>
      <Badge tone={tone}>{i18n.t(tone === 'danger' ? 'Error' : 'Warning')}</Badge>
      <div>{children}</div>
    </div>
  );
}
