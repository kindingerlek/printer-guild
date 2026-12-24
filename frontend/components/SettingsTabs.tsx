import { useLayoutEffect, useRef } from 'react';
import i18n from '../i18n';
import { SlidingThumb } from './SlidingThumb';
import { can, canOpen, currentUser } from '../permissions';
import type { User } from '../types';

const settings = [
  ['general', 'General'],
  ['settings', 'Printers'],
  ['users', 'Users'],
  ['storage', 'Storage'],
  ['profiles', 'Slicer profiles'],
  ['slicer-bridge', 'Slicer connection'],
  ['home-assistant', 'Home Assistant'],
] as const;
export type SettingsView = (typeof settings)[number][0];
export const settingsViews: string[] = settings.map(([id]) => id);

// Whether a page can be opened. In the menu, Settings is one entry for both of its first tabs.
export function canOpenPage(user: User | null, view: string) {
  if (view === 'general') return can(user, 'settings:manage');
  if (view === 'settings') return can(user, 'printers:manage');
  return canOpen(user, view);
}

// Which sides of a strip that scrolls sideways have more to show.
export const cutEdges = (strip: { scrollLeft: number; clientWidth: number; scrollWidth: number }) =>
  [strip.scrollLeft > 1 && 'start', strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1 && 'end']
    .filter(Boolean)
    .join(' ');

export function SectionTabs<T extends string>({
  current,
  tabs,
  label,
  onSelect,
  hrefFor,
}: {
  current: T;
  tabs: readonly (readonly [T, string])[];
  label: string;
  onSelect?: (id: T) => void;
  hrefFor?: (id: T) => string;
}) {
  const strip = useRef<HTMLElement>(null);
  const fade = () => {
    if (strip.current) strip.current.dataset.cut = cutEdges(strip.current);
  };
  useLayoutEffect(fade); // the tabs or their language may have changed
  useLayoutEffect(() => {
    if (!strip.current) return;
    const observer = new ResizeObserver(fade);
    observer.observe(strip.current);
    return () => observer.disconnect();
  }, []);
  // SlidingThumb scrolls the current tab into view.
  return (
    <nav ref={strip} className="seg settings-tabs" onScroll={fade} aria-label={i18n.t(label)}>
      <SlidingThumb />
      {tabs.map(([id, title]) => {
        const text = i18n.t(title);
        if (hrefFor)
          return (
            <a key={id} href={hrefFor(id)} aria-current={id === current ? 'page' : undefined}>
              {text}
            </a>
          );
        return onSelect ? (
          <button key={id} type="button" aria-pressed={id === current} onClick={() => onSelect(id)}>
            {text}
          </button>
        ) : (
          <a key={id} href={`#${id}`} aria-current={id === current ? 'page' : undefined}>
            {text}
          </a>
        );
      })}
    </nav>
  );
}

export function SettingsTabs({ current }: { current: SettingsView }) {
  return (
    <SectionTabs
      current={current}
      tabs={settings.filter(([id]) => canOpenPage(currentUser(), id))}
      label="Settings sections"
      hrefFor={(id) => `#settings/${id === 'settings' ? 'printers' : id}`}
    />
  );
}
