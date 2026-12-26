import type { ReactNode } from 'react';
import i18n from '../i18n';

export type PrintFact = { label: string; value: ReactNode; className?: string };

// "2h 5m 0s" without the seconds that say nothing.
export const shortTime = (time?: string | null) => time?.replace(/([hm])\s+0s$/, '$1');

// What a print takes: columns that line up from row to row where there is room, one line where there isn't.
export function PrintFacts({ facts }: { facts: PrintFact[] }) {
  return (
    <span className="print-facts">
      {facts.map(({ label, value, className }) => (
        <span className={className ? `print-fact ${className}` : 'print-fact'} key={label}>
          <span className="print-fact-label">{i18n.t(label)}</span>
          <strong>{value || '—'}</strong>
        </span>
      ))}
    </span>
  );
}
