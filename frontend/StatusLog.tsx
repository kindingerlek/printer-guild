import i18n from './i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { bytes } from './library/types';
import { Badge } from './components/Badge';
import { Button } from './components/Button';
import { DateTime } from './components/DateTime';
import type { HubStatus } from './hubStatus';

// `count` is how many times in a row it happened, `at` the last one.
export type LogEntry = { id: number; kind: 'error' | 'alert'; message: string; at: number; count: number };
type Saved = { entries: LogEntry[]; active: string[] };
const LIMIT = 50;
const empty: Saved = { entries: [], active: [] };
const storageKey = (user: string) => `statusLog:${user}`;

export function logged(entries: LogEntry[], kind: LogEntry['kind'], message: string, at: number): LogEntry[] {
  const [last, ...rest] = entries;
  if (last?.kind === kind && last.message === message) return [{ ...last, at, count: last.count + 1 }, ...rest];
  const id = Math.max(0, ...entries.map((entry) => entry.id)) + 1;
  return [{ id, kind, message, at, count: 1 }, ...entries].slice(0, LIMIT);
}

// What the status bar warns of now, by what it's about.
export function currentAlerts(
  printers: { id: string; name: string; status: string; online: boolean; error?: string }[],
  { diskFree, spoolmanOffline, overdue }: HubStatus,
  slicerOffline: boolean
): Record<string, string> {
  return Object.fromEntries(
    [
      ...printers
        .filter((printer) => printer.online && printer.status === 'error')
        .map((printer) => [`printer:${printer.id}`, `${printer.name}: ${printer.error || i18n.t('Error')}`]),
      diskFree !== undefined && [
        'disk',
        `${i18n.t('Little disk space left')}: ${i18n.t('Disk: {{size}} free', { size: bytes(diskFree) })}`,
      ],
      spoolmanOffline && ['spoolman', i18n.t('Spoolman isn’t answering. Roll weights may be out of date.')],
      slicerOffline && ['slicer', i18n.t('Slicer offline: models can’t be sliced until its service is running.')],
      ...(overdue || []).map((task) => [`overdue:${task}`, `${i18n.t('Maintenance overdue')}: ${task}`]),
    ].filter((entry) => !!entry)
  );
}

// The errors and alerts this browser tab has shown to the user. It outlives a
// reload, and goes with the tab.
export function useStatusLog(user: string | undefined, alerts: Record<string, string>, ready: boolean) {
  const [saved, setSaved] = useState<Saved>(empty),
    owner = useRef<string>(undefined);
  const change = useCallback((next: (saved: Saved) => Saved) => {
    setSaved((before) => {
      const after = next(before);
      try {
        if (owner.current) sessionStorage.setItem(storageKey(owner.current), JSON.stringify(after));
      } catch {
        /* storage unavailable */
      }
      return after;
    });
  }, []);
  useEffect(() => {
    owner.current = user;
    let found = empty;
    try {
      const kept = JSON.parse((user && sessionStorage.getItem(storageKey(user))) || 'null');
      if (Array.isArray(kept?.entries) && Array.isArray(kept.active)) found = kept;
    } catch {
      /* storage unavailable */
    }
    setSaved(found);
  }, [user]);
  const add = useCallback(
    (message: string) =>
      change((before) => ({ ...before, entries: logged(before.entries, 'error', message, Date.now()) })),
    [change]
  );
  // An alert is noted when it starts. The wait skips what comes and goes, and
  // what isn't known yet after a reload.
  const now = JSON.stringify(alerts);
  useEffect(() => {
    if (!user || !ready) return;
    const timer = setTimeout(() => {
      const current: Record<string, string> = JSON.parse(now);
      change((before) => ({
        entries: Object.entries(current)
          .filter(([key]) => !before.active.includes(key))
          .reduce((entries, [, message]) => logged(entries, 'alert', message, Date.now()), before.entries),
        active: Object.keys(current),
      }));
    }, 5000);
    return () => clearTimeout(timer);
  }, [user, ready, now, change]);
  const clear = useCallback(() => change((before) => ({ ...before, entries: [] })), [change]);
  return { entries: saved.entries, add, clear };
}

// The history, floating right above the status bar.
export function StatusLogPanel({
  entries,
  clear,
  close,
  bar,
  at,
}: {
  entries: LogEntry[];
  clear: () => void;
  close: () => void;
  bar: RefObject<HTMLElement | null>;
  at: number; // from the left, if there's room
}) {
  const panel = useRef<HTMLDivElement>(null),
    closing = useRef(close);
  closing.current = close;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      const target = event.target as Element;
      // What opens it also closes it.
      if (!panel.current?.contains(target) && !target.closest('[data-status-log]')) closing.current();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      closing.current();
      // The message it was opened from may be gone by now.
      (before?.isConnected ? before : bar.current?.querySelector<HTMLElement>('[data-status-log]'))?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [bar]);
  return (
    <div
      ref={panel}
      className="status-log"
      role="dialog"
      aria-label={i18n.t('Errors and alerts')}
      tabIndex={-1}
      style={{ left: `clamp(8px, ${at}px, calc(100% - min(680px, 100vw - 16px) - 8px))` }}
    >
      <header>
        <h3>{i18n.t('Errors and alerts')}</h3>
        {!!entries.length && (
          <Button
            size="small"
            variant="ghost"
            onClick={() => {
              clear();
              close();
            }}
          >
            {i18n.t('Clear history')}
          </Button>
        )}
      </header>
      {entries.length ? (
        <ol>
          {entries.map((entry) => (
            <li key={entry.id} className={entry.kind}>
              <p>{entry.message}</p>
              <span className="status-log-facts">
                <Badge tone={entry.kind === 'error' ? 'danger' : 'warn'}>
                  {i18n.t(entry.kind === 'error' ? 'Error' : 'Alert')}
                </Badge>
                <DateTime value={entry.at} />
                {entry.count > 1 && <span>{i18n.t('{{count}} times', { count: entry.count })}</span>}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="status-log-empty">{i18n.t('Errors and alerts will show here.')}</p>
      )}
    </div>
  );
}
