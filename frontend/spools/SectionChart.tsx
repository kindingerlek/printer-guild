import { useLayoutEffect, useState, type ReactNode, type RefObject } from 'react';
import { Button } from '../components/Button';
import { DateTime } from '../components/DateTime';
import i18n from '../i18n';
import type { Report } from './SpoolsPage';

export const grams = (mg: number) => (mg / 1000).toLocaleString(i18n.language, { maximumFractionDigits: 1 }) + ' g';

// Small sections get a minimum size in CSS. Says when that changes the proportions.
export function useEnlarged(chart: RefObject<HTMLElement | null>, sizes: string) {
  const [enlarged, setEnlarged] = useState(false);
  useLayoutEffect(() => {
    const root = chart.current;
    if (!root) return;
    const measure = () => {
      const parts = Array.from(root.querySelectorAll<HTMLElement>('[data-mg]'), (el) => ({
        area: el.offsetWidth * el.offsetHeight,
        mg: Number(el.dataset.mg),
      }));
      const area = parts.reduce((sum, p) => sum + p.area, 0);
      const mg = parts.reduce((sum, p) => sum + p.mg, 0);
      if (area && mg) setEnlarged(parts.some((p) => Math.abs(p.area / area - p.mg / mg) > 0.02));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [chart, sizes]);
  return enlarged;
}

export type Tone = 'left' | 'own' | 'others';

// One color of a chart, with its own amount. Pressing it shows or hides its details.
export function ChartSection({
  tone,
  mg,
  name,
  open,
  controls,
  toggle,
  children,
}: {
  tone: Tone;
  mg: number;
  name: string; // what a screen reader says before the amount
  open: boolean;
  controls: string;
  toggle: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`chart-section chart-${tone}`}
      style={{ flexGrow: mg }}
      data-mg={mg}
      aria-label={`${name}, ${grams(mg)}`}
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      onClick={toggle}
    >
      {children}
    </button>
  );
}

export type SectionPrint = Pick<Report['usage'][number], 'job' | 'mg' | 'print'> & { created?: number; who?: string };

const SHORT = 5;
// The prints behind a section, the newest first.
export function SectionPrints({ prints }: { prints: SectionPrint[] }) {
  const [all, setAll] = useState(false);
  const sorted = [...prints].sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
  if (!sorted.length) return null;
  return (
    <>
      <ul className="section-prints">
        {(all ? sorted : sorted.slice(0, SHORT)).map((p) => {
          const title = p.print
            ? p.print.title || i18n.t('Print removed from the log')
            : i18n.t('Someone else’s print');
          return (
            <li key={p.job}>
              <span className="section-print">
                {p.print?.listed ? <a href={`#jobs/print/${encodeURIComponent(p.job)}`}>{title}</a> : title}
              </span>
              <small className="finance-caption">
                {p.who && p.who + ' · '}
                <DateTime value={p.created} />
              </small>
              <strong>{grams(p.mg)}</strong>
            </li>
          );
        })}
      </ul>
      {!all && sorted.length > SHORT && (
        <Button size="small" onClick={() => setAll(true)}>
          {i18n.t('Show all {{count}} prints', { count: sorted.length })}
        </Button>
      )}
    </>
  );
}
