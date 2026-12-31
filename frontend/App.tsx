import { forgetPreviews } from './gcode/previewCache';
import { useTranslation } from 'react-i18next';
import { followPushes } from './highlight';
import i18n from './i18n';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { RequestsPage } from './RequestsPage';
import { MyRequestsPage } from './requests/MyRequestsPage';
import { RequestDetailPage } from './requests/RequestDetailPage';
import { SpoolsPage } from './spools/SpoolsPage';
import { StatementPage } from './finance/StatementPage';
import { TimelapsesPage } from './timelapses/TimelapsesPage';
import { StoragePage } from './storage/StoragePage';
import { ProfilesPage } from './profiles/ProfilesPage';
import { UsersPage } from './account/UsersPage';
import { AccountPage } from './account/AccountPage';
import { PrintersPage } from './printers/PrintersPage';
import { PrinterFilesDialogHost } from './printing/PrinterFilesDialog';
import { PrintDialogHost } from './printing/PrintDialog';
import { JobLogPage } from './jobs/JobLogPage';
import { LibraryPage } from './library/LibraryPage';
import { ControlPage } from './control/ControlPage';
import { HomeAssistantPage } from './settings/HomeAssistantPage';
import type { HubSettings } from './hubSettings';
import { GeneralSettings } from './settings/GeneralSettings';
import { PrinterSettings } from './settings/PrinterSettings';
import { SlicerConnectionPage } from './settings/SlicerConnectionPage';
import { SharedDialogHost } from './dialogs/SharedDialogs';
import { SliceDialogHost } from './dialogs/SliceDialog';
import { PreviewDialogHost } from './dialogs/PreviewDialog';
import { can, canOpen, firstView } from './permissions';
import type { User } from './types';
import { Avatar } from './components/Avatar';
import { ConfirmDialogHost } from './components/ConfirmDialog';
import { MenuBar } from './components/MenuBar';
import { NoAccess } from './components/NoAccess';
import { PageHeader } from './components/PageHeader';
import { SettingsTabs, canOpenPage, settingsViews, type SettingsView } from './components/SettingsTabs';
import { MaintenancePage } from './maintenance/MaintenancePage';
import { NotificationBell } from './notifications/NotificationBell';
import { PushPrompt } from './notifications/PushPrompt';
import { api } from './api';
import { busyStatuses, duration } from './control/types';
import { useTooltip } from './components/Tooltip';
import { bytes } from './library/types';
import { StatusLogPanel, currentAlerts, useStatusLog, type LogEntry } from './StatusLog';
import { useHubStatus, useUploads, type HubStatus, type Upload } from './hubStatus';

type Hub = {
  version: string;
  released?: string;
  development?: { branch: string; worktree: string };
  settings?: HubSettings;
  pushPrompt?: boolean;
};
type ChromeState = {
  user: User | null;
  hub: Hub | null;
  slicer: { available: boolean; engine?: string; version?: string; step?: boolean; error?: string | null } | null;
  live: boolean;
};
type Notice = { id: number; message: string; bad: boolean; persistent?: boolean };
type Notification = { id: number; message: string; bad: boolean };
declare global {
  interface Window {
    HubChrome: { snapshot: () => ChromeState; update: (patch: Partial<ChromeState>) => void };
  }
}
const views = [
  'printers',
  'control',
  'library',
  'jobs',
  'timelapses',
  'account',
  'general',
  'settings',
  'users',
  'storage',
  'profiles',
  'slicer-bridge',
  'home-assistant',
  'spools',
  'maintenance',
  'statement',
  'requests',
  'my-requests',
  'request',
  'queue',
];
const currentView = () => {
  const [root, section] = (location.hash.slice(1) || 'printers').split('/');
  if (root === 'settings' && section) {
    const view = section === 'printers' ? 'settings' : section;
    return views.includes(view) ? view : 'settings';
  }
  if (root === 'request-new') return 'my-requests'; // opens the form there
  return views.includes(root) ? root : 'printers';
};
function useHubDetails(state: ChromeState) {
  const { t } = useTranslation();
  const date = state.hub?.released
    ? new Date(`${state.hub.released}T12:00:00`).toLocaleDateString(i18n.language, { dateStyle: 'medium' })
    : '';
  const slicer = !state.slicer
    ? ''
    : !state.slicer.available
      ? t('Slicer: not reachable')
      : state.slicer.engine === 'pancake'
        ? t('Slicer: PancakeSlicer')
        : t('Slicer: OrcaSlicer {{version}}, STEP files {{support}}', {
            version: state.slicer.version || '?',
            support: t(state.slicer.step ? 'supported' : 'not supported (old slicer image)'),
          });
  const roleLabels: Record<string, string> = {
    admin: 'Admin',
    operator: 'Operator',
    member: 'Member',
    viewer: 'Viewer',
  };
  const role = state.user?.role === 'operator' ? '' : t(roleLabels[state.user?.role || ''] || '');
  return { date, slicer, role };
}
type StatusPrinter = {
  id: string;
  name: string;
  status: string;
  online: boolean;
  error?: string;
  job?: { file?: string; progress?: number; remaining?: number };
};
// Each version's release has its changelog.
const RELEASES = 'https://github.com/kindingerlek/printer-guild/releases/tag';
const StatusIcon = ({ path }: { path: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={path} />
  </svg>
);
// What it means shows above it when pointed at.
function StatusItem({
  tip,
  href,
  className,
  children,
}: {
  tip: string;
  href?: string;
  className?: string;
  children: ReactNode;
}) {
  const { props, tooltip } = useTooltip(tip);
  return (
    <>
      {href ? (
        <a
          {...props}
          href={href}
          className={className}
          {...(href.startsWith('https:') && { target: '_blank', rel: 'noopener noreferrer' })}
        >
          {children}
        </a>
      ) : (
        <span {...props} className={className}>
          {children}
        </span>
      )}
      {tooltip}
    </>
  );
}
// Gives a message the room it needs: hides whole items under it, those that matter
// less first, and moves none. What still doesn't fit is cut short.
function fitNotice(bar: HTMLElement) {
  const items = [...bar.querySelectorAll<HTMLElement>('.status-left > *, .status-right > *')];
  for (const item of items) item.style.visibility = '';
  const notice = bar.querySelector<HTMLElement>('.status-notice'),
    rest = bar.querySelector<HTMLElement>('.status-rest');
  if (!notice || !rest) return;
  notice.style.width = '';
  notice.style.maxWidth = 'none';
  const need = Math.ceil(notice.getBoundingClientRect().width),
    edge = bar.getBoundingClientRect(),
    boxes = items.map((item) => ({ item, box: item.getBoundingClientRect() })).filter(({ box }) => box.width),
    left = boxes.filter(({ item }) => item.parentElement!.matches('.status-left')).map(({ box }) => box),
    warnings = boxes.filter(({ item }) => item.matches('.status-right > .warn')).map(({ box }) => box.left);
  // On a phone only the connection stays beside a message.
  const phone = getComputedStyle(rest).display === 'contents',
    first = left[0].left,
    after = phone ? left[0].right : rest.getBoundingClientRect().left,
    version = phone || !left[1] ? after : left[1].left,
    end = edge.right - (phone ? 0 : 8),
    beforeWarnings = phone ? end : Math.min(end, ...warnings);
  const places = [
      [after, beforeWarnings],
      [version, beforeWarnings],
      [after, end],
      [version, end],
      [first, end],
    ],
    [from, to] = places.find(([from, to]) => to - from >= need) || places[places.length - 1],
    start = Math.max(edge.left, from),
    stop = Math.min(to, start + need),
    // The color goes on to the next item that stays, or the end.
    next = phone ? [] : boxes.map(({ box }) => box.left - 2).filter((left) => left >= stop - 3),
    fill = Math.max(stop, Math.min(to, ...next));
  notice.style.left = `${start - (phone ? edge : rest.getBoundingClientRect()).left}px`;
  notice.style.width = `${fill - start}px`;
  for (const { item, box } of boxes) if (box.right > start + 1 && box.left < stop - 1) item.style.visibility = 'hidden';
}
// One line at the bottom of the screen. On phones and tablets it also has what
// the header has no room for.
export function StatusLine({
  state,
  summary,
  view,
  printers,
  status = {},
  uploads = [],
  notice = null,
  onDismissNotice,
  log,
  clearLog = () => {},
}: {
  state: ChromeState;
  summary: string;
  view: string;
  printers: StatusPrinter[];
  status?: HubStatus;
  uploads?: Upload[];
  notice?: Notice | null; // takes the free space in the middle, so nothing moves
  onDismissNotice?: () => void;
  log?: LogEntry[]; // the errors and alerts so far, which open above the bar
  clearLog?: () => void;
}) {
  const { t } = useTranslation();
  const { date, slicer, role } = useHubDetails(state);
  const { user, hub, live } = state;
  const bar = useRef<HTMLElement>(null),
    // Where it opens from, in pixels from the left, while it is.
    [logAt, setLogAt] = useState<number | null>(null);
  const toggleLog = (event: MouseEvent<HTMLElement>) =>
    setLogAt(logAt === null ? event.currentTarget.getBoundingClientRect().left : null);
  // After every change, as any of them can change the room there is.
  useLayoutEffect(() => {
    if (bar.current) fitNotice(bar.current);
  });
  useEffect(() => {
    const fit = () => bar.current && fitNotice(bar.current);
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  if (!user) return null;
  const development = hub?.development,
    worktree = development?.worktree.split(/[\\/]/).pop(),
    running = printers.filter((printer) => printer.online && printer.job && busyStatuses.includes(printer.status)),
    failed = printers.filter((printer) => printer.online && printer.status === 'error'),
    // Said in full where it gets in the way.
    noSlicing = view === 'library' && can(user, 'library:slice') && !!state.slicer && !state.slicer.available;
  const online = printers.filter((printer) => printer.online).length,
    // Green with every printer connected, blue with some, gray with none.
    reach = !live || (printers.length && !online) ? 'none' : online < printers.length ? 'some' : 'all';
  const control = (printer: StatusPrinter) =>
    canOpen(user, 'control') ? `#control/${encodeURIComponent(printer.id)}` : undefined;
  const link = (page: string, hash = `#${page}`) => (canOpen(user, page) ? hash : undefined);
  const { queue, reviews, overdue, diskFree, spoolmanOffline, slicing = [] } = status;
  const lines = (...parts: (string | false | null | undefined | 0)[]) => parts.filter(Boolean).join('\n');
  return (
    <footer ref={bar} className={`status-line${notice ? ' has-notice' : ''}`}>
      <div className="status-items">
        <div className="status-left">
          <StatusItem
            className={`status-live ${reach}`}
            tip={
              !live
                ? t('No connection to the server. Trying again…')
                : lines(...printers.map(({ name, online }) => `${name}: ${online ? t('Connected') : t('Offline')}`)) ||
                  t('Live connection to server')
            }
          >
            {!live ? t('Connecting…') : reach === 'none' ? t('Disconnected') : t('Connected')}
            {live && !!printers.length && <strong>{`${online}/${printers.length}`}</strong>}
          </StatusItem>
          {hub && (
            <StatusItem
              className="status-version"
              // A development build has no release of its own.
              href={development ? undefined : `${RELEASES}/v${encodeURIComponent(hub.version)}`}
              tip={lines(
                development && `${t('Branch')}: ${development.branch}`,
                development && `${t('Worktree')}: ${development.worktree}`,
                `${t('Version')}: ${hub.version}`,
                date && t('released {{date}}', { date }),
                !development && t('Open the release notes on GitHub')
              )}
            >
              <StatusIcon
                path={
                  development
                    ? 'M7 8v8M7 8a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM7 21a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM17 10a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM17 10c0 4-10 2-10 6'
                    : 'M4 4h8l8.500 8.500-8 8L4 12zM8.200 8.200v.1'
                }
              />
              <span>
                {development ? [development.branch, worktree].filter(Boolean).join(' · ') : `v${hub.version}`}
              </span>
            </StatusItem>
          )}
        </div>
        <div className="status-rest">
          {notice && (
            <StatusItem key={notice.id} className={`status-notice${notice.bad ? ' bad' : ''}`} tip={notice.message}>
              <span role={notice.bad ? 'alert' : 'status'}>{notice.message}</span>
              {notice.bad && log && (
                <button
                  type="button"
                  className="status-notice-open"
                  data-status-log
                  aria-label={t('Errors and alerts')}
                  aria-expanded={logAt !== null}
                  onClick={toggleLog}
                />
              )}
              {notice.persistent && (
                <button type="button" className="status-notice-close" aria-label={t('Close')} onClick={onDismissNotice}>
                  ×
                </button>
              )}
            </StatusItem>
          )}
          {/* From the right end: what matters most first, as a message covers the other end. */}
          <div className="status-right">
            {log && (
              <StatusItem tip={t('Errors and alerts')} className="status-log-item">
                <button
                  type="button"
                  data-status-log
                  aria-label={
                    log.length ? t('Errors and alerts: {{count}}', { count: log.length }) : t('Errors and alerts')
                  }
                  aria-expanded={logAt !== null}
                  onClick={toggleLog}
                >
                  <StatusIcon path="M12 4 2.500 20h19zM12 10v4.500M12 17.200v.1" />
                  {log.length || null}
                </button>
              </StatusItem>
            )}
            {failed.map((printer) => (
              <StatusItem
                key={printer.id}
                className="warn"
                href={control(printer)}
                tip={lines(printer.name, printer.error || t('Error'))}
              >
                <StatusIcon path="M12 4 2.500 20h19zM12 10v4.500M12 17.200v.1" />
                {printer.name}: {t('Error')}
              </StatusItem>
            ))}
            {diskFree !== undefined && (
              <StatusItem
                className="warn"
                href={link('storage', '#settings/storage')}
                tip={t('Little disk space left')}
              >
                <StatusIcon path="M4 6h16v12H4zM4 13h16M16 15.500v.1" />
                {t('Disk: {{size}} free', { size: bytes(diskFree) })}
              </StatusItem>
            )}
            {spoolmanOffline && (
              <StatusItem
                className="warn"
                href={link('spools')}
                tip={t('Spoolman isn’t answering. Roll weights may be out of date.')}
              >
                <StatusIcon path="M12 4 2.500 20h19zM12 10v4.500M12 17.200v.1" />
                {t('Spoolman offline')}
              </StatusItem>
            )}
            {!!overdue?.length && (
              <StatusItem className="warn" href={link('maintenance')} tip={lines(...overdue)}>
                <StatusIcon path="M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" />
                {t('{{count}} maintenance overdue', { count: overdue.length })}
              </StatusItem>
            )}
            {summary && <span className="status-narrow">{summary}</span>}
            {uploads.map(({ id, name, percent }) => (
              <StatusItem
                key={`upload-${id}`}
                className="status-task"
                tip={lines(name, `${t('Progress')}: ${percent}%`)}
              >
                <StatusIcon path="M12 16V4M7 9l5-5 5 5M4 20h16" />
                <span className="status-name">{name}</span> {percent}%
              </StatusItem>
            ))}
            {slicing.map(({ id, name, printer }) => (
              <StatusItem
                key={`slice-${id}`}
                className="status-task"
                tip={lines(name, `${t('Slicing for')} ${printer}`, t('It’s saved to the library when it’s ready.'))}
              >
                <StatusIcon path="M12 3l9 5-9 5-9-5zM3 12.500l9 5 9-5M3 17l9 5 9-5" />
                {t('Slicing')} <span className="status-name">{name}</span>
              </StatusItem>
            ))}
            {running.map((printer) => {
              const { file, progress, remaining } = printer.job!,
                percent = `${Math.floor(progress || 0)}%`,
                paused = printer.status === 'paused',
                left = !paused && !!remaining && t('{{time}} left', { time: duration(remaining) }),
                ends =
                  left &&
                  new Date(Date.now() + remaining! * 1000).toLocaleString(i18n.language, {
                    weekday: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  });
              return (
                <StatusItem
                  key={printer.id}
                  href={control(printer)}
                  tip={lines(
                    file || printer.name,
                    `${t('Progress')}: ${percent}`,
                    paused ? t('Paused') : left,
                    ends && `${t('Finishes')} ${ends}`
                  )}
                >
                  <StatusIcon path="M7 3h10v7l-3.500 4.500h-3L7 10zM7 7h10M4 20h16" />
                  {[`${printer.name} ${percent}`, paused ? t('Paused') : left].filter(Boolean).join(' · ')}
                </StatusItem>
              );
            })}
            {queue && (
              <StatusItem
                className={queue.count ? undefined : 'status-empty'}
                href={link('queue')}
                tip={lines(t('Print queue'), queue.next && t('Next: {{title}}', { title: queue.next }))}
              >
                <StatusIcon path="M4 6h16M4 12h16M4 18h10" />
                {queue.count ? t('{{count}} in the queue', { count: queue.count }) : t('Queue empty')}
              </StatusItem>
            )}
            {!!reviews && (
              <StatusItem href={link('requests', '#requests/pending')} tip={t('Print requests waiting for a decision')}>
                <StatusIcon path="M4 4h16v16H4zM8 12.500l3 3 5-6.500" />
                {t('{{count}} to review', { count: reviews })}
              </StatusItem>
            )}
            <span className="status-narrow">{[user.username, role].filter(Boolean).join(' · ')}</span>
            {date && <span className="status-narrow">{date}</span>}
            {slicer && (
              <StatusItem className={noSlicing ? 'warn' : undefined} tip={lines(slicer, state.slicer?.error)}>
                {noSlicing ? t('Slicer offline: models can’t be sliced until its service is running.') : slicer}
              </StatusItem>
            )}
          </div>
        </div>
      </div>
      {logAt !== null && log && (
        <StatusLogPanel entries={log} clear={clearLog} close={() => setLogAt(null)} at={logAt} bar={bar} />
      )}
    </footer>
  );
}
function AccountMenu({ user, role, view }: { user: User; role: string; view: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <div className="account-menu" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="me"
        aria-label={t('Your account')}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(!open)}
      >
        <Avatar id={user.id} name={user.username} src={user.avatarUrl} />
        <span className="me-name">{user.username}</span>
        <span className="me-role">{role}</span>
      </button>
      {open && (
        <div id={menuId} className="account-menu-panel">
          <a href="#account" aria-current={view === 'account' ? 'page' : undefined} onClick={() => setOpen(false)}>
            {t('Your account')}
          </a>
          <button
            type="button"
            onClick={async () => {
              setOpen(false);
              await api('/api/auth/logout', 'POST', {}).catch(() => {});
              await forgetPreviews();
              location.replace('/login');
            }}
          >
            {t('Sign out')}
          </button>
        </div>
      )}
    </div>
  );
}

export function Header({ view, state }: { view: string; state: ChromeState }) {
  const { t } = useTranslation();
  const { role } = useHubDetails(state);
  // "#settings" opens the printers, or the general settings for those who only manage them.
  const settings = settingsViews.find((id) => id !== 'general' && canOpen(state.user, id));
  return (
    <header className="topbar">
      <div className="brand">
        <span className="logo" aria-hidden="true" />
        <div className="brand-text">
          <h1>Printer Guild</h1>
        </div>
      </div>
      <MenuBar
        label={t('Views')}
        groups={[
          canOpen(state.user, 'printers') && {
            id: 'production',
            label: t('Production'),
            icon: <path d="M4 20h16M6 20V4h12v16M6 8h12M12 8v3m-1.5 0h3M9 20v-4h6v4" />,
            href: '#printers',
            current: ['printers', 'control'].includes(view),
          },
          canOpen(state.user, 'library') && {
            id: 'library',
            label: t('Library'),
            icon: <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9" />,
            href: '#library',
            current: view === 'library',
          },
          {
            id: 'management',
            label: t('Management'),
            icon: <path d="M9 4h6v3H9zM9 5.5H6V20h12V5.5h-3M9 11h6M9 15h6" />,
            items: [
              {
                id: 'my-requests',
                label: t('My requests'),
                icon: <path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h4" />,
                current: view === 'my-requests' || (view === 'request' && !canOpen(state.user, 'requests')),
              },
              {
                id: 'queue',
                label: t('Print queue'),
                icon: <path d="M4 6h11M4 12h11M4 18h7M19 5v13m-3-3l3 3 3-3" />,
                current: view === 'queue',
              },
              {
                id: 'requests',
                label: t('Request review'),
                icon: <path d="M9 4h6v3H9zM9 5.5H6V20h12V5.5h-3M9 13.5l2 2 4-4" />,
                current: view === 'requests' || view === 'request',
              },
              {
                id: 'jobs',
                label: t('Job log'),
                icon: <path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4M12 8v4l3 2" />,
                current: view === 'jobs',
              },
              {
                id: 'timelapses',
                label: t('Timelapses'),
                icon: <path d="M4 6h11v12H4zM15 10.5l5-3v9l-5-3" />,
                current: view === 'timelapses',
              },
              {
                id: 'spools',
                label: t('Spools'),
                icon: (
                  <>
                    <circle cx="12" cy="12" r="8" />
                    <circle cx="12" cy="12" r="2.5" />
                  </>
                ),
                current: view === 'spools',
              },
              {
                id: 'maintenance',
                label: t('Maintenance'),
                icon: (
                  <path d="M14.5 6.5a4 4 0 0 1 5-1l-2.7 2.7 1.5 1.5L21 7a4 4 0 0 1-5.5 5L8 19.5 4.5 16 12 8.5a4 4 0 0 1 2.5-2z" />
                ),
                current: view === 'maintenance',
              },
              {
                id: 'statement',
                label: t('Statement'),
                icon: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" />,
                current: view === 'statement',
              },
            ].filter(({ id }) => canOpen(state.user, id)),
          },
          ...(settings
            ? [
                {
                  id: 'settings',
                  label: t('Settings'),
                  icon: (
                    <>
                      <path d="M4 7h9m4 0h3M4 17h3m4 0h9" />
                      <circle cx="15" cy="7" r="2" />
                      <circle cx="9" cy="17" r="2" />
                    </>
                  ),
                  href: `#${settings}`,
                  current: settingsViews.includes(view),
                },
              ]
            : []),
        ]
          .filter((group) => !!group)
          .filter((group) => !('items' in group) || !!group.items?.length)}
      />
      {state.user && <NotificationBell />}
      {state.user && <AccountMenu user={state.user} role={role} view={view} />}
    </header>
  );
}
export function App() {
  useTranslation();
  const [route, setRoute] = useState(currentView),
    [hash, setHash] = useState(() => location.hash),
    [chrome, setChrome] = useState<ChromeState>(() => window.HubChrome.snapshot()),
    [printers, setPrinters] = useState(() => window.PrinterDashboard.list()),
    [notifications, setNotifications] = useState<Notification[]>([]),
    [notice, setNotice] = useState<Notice | null>(null),
    [persistentNotices, setPersistentNotices] = useState<Notice[]>([]);
  const view =
    hash === '#settings' && !canOpenPage(chrome.user, 'settings') && canOpenPage(chrome.user, 'general')
      ? 'general'
      : route;
  const status = useHubStatus(chrome.user?.id, chrome.live),
    uploads = useUploads();
  const slicerOffline = can(chrome.user, 'library:slice') && !!chrome.slicer && !chrome.slicer.available,
    log = useStatusLog(chrome.user?.id, currentAlerts(printers, status, slicerOffline), chrome.live),
    addToLog = useRef(log.add);
  addToLog.current = log.add;
  useEffect(() => {
    if (chrome.user?.locale) void i18n.changeLanguage(chrome.user.locale);
  }, [chrome.user?.locale]);
  useEffect(() => {
    const follow = () => {
      setRoute(currentView());
      setHash(location.hash);
    };
    const updateChrome = () => setChrome(window.HubChrome.snapshot());
    const updatePrinters = (event: Event) => setPrinters((event as CustomEvent<typeof printers>).detail);
    const notify = (event: Event) => {
      const data = (event as CustomEvent<{ message: string; bad: boolean }>).detail,
        id = Date.now() + Math.random();
      if (data.bad) addToLog.current(data.message);
      setNotifications((old) => [...old, { ...data, id }]);
      setTimeout(() => setNotifications((old) => old.filter((item) => item.id !== id)), 4000);
    };
    const updateNotice = (event: Event) => {
      const data = (event as CustomEvent<Omit<Notice, 'id'> | null>).detail;
      if (data?.bad) addToLog.current(data.message);
      setNotice(data && { ...data, id: Date.now() + Math.random() });
    };
    const persistentNotice = (event: Event) => {
      const data = (event as CustomEvent<Omit<Notice, 'id'>>).detail;
      if (data.bad) addToLog.current(data.message);
      setPersistentNotices((old) => [...old, { ...data, id: Date.now() + Math.random(), persistent: true }]);
    };
    window.addEventListener('hub:persistent-notice', persistentNotice);
    window.addEventListener('hub:notice', updateNotice);
    window.addEventListener('hashchange', follow);
    window.addEventListener('hub:chrome', updateChrome);
    window.addEventListener('hub:printers', updatePrinters);
    window.addEventListener('hub:toast', notify);
    follow();
    updateChrome();
    setPrinters(window.PrinterDashboard.list());
    return () => {
      window.removeEventListener('hub:persistent-notice', persistentNotice);
      window.removeEventListener('hub:notice', updateNotice);
      window.removeEventListener('hashchange', follow);
      window.removeEventListener('hub:chrome', updateChrome);
      window.removeEventListener('hub:printers', updatePrinters);
      window.removeEventListener('hub:toast', notify);
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), notice.bad ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(followPushes, []);
  // Pinned titles go below the header, whose height depends on the screen.
  useEffect(() => {
    const header = document.querySelector<HTMLElement>('.topbar');
    if (!header) return;
    const measure = () => {
      const height = getComputedStyle(header).position === 'sticky' ? header.offsetHeight : 0;
      document.documentElement.style.setProperty('--topbar-h', `${height}px`);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);
  // Without a page in the address, start on one the user can open.
  useEffect(() => {
    if (chrome.user && !location.hash && !canOpen(chrome.user, 'printers'))
      location.hash = `#${firstView(chrome.user)}`;
  }, [chrome.user]);
  // Requests used to be one page for everyone.
  useEffect(() => {
    if (chrome.user && view === 'requests' && !canOpen(chrome.user, 'requests')) location.replace('#my-requests');
  }, [chrome.user, view]);
  const printing = printers.filter((p) => ['preparing', 'printing', 'heating', 'pausing'].includes(p.status)).length,
    paused = printers.filter((p) => p.status === 'paused').length,
    offline = printers.filter((p) => !p.online).length;
  const summary =
    chrome.user && !can(chrome.user, 'printers:view')
      ? ''
      : printers.length || chrome.live
        ? [
            i18n.t('{{count}} printers', { count: printers.length }),
            i18n.t('{{count}} printing', { count: printing }),
            paused && i18n.t('{{count}} paused', { count: paused }),
            offline && i18n.t('{{count}} offline', { count: offline }),
          ]
            .filter(Boolean)
            .join(' · ')
        : i18n.t('Connecting…');
  // Until the user is known, only the page's place is shown.
  const show = (name: string, place = false) =>
    view === name && (chrome.user ? canOpenPage(chrome.user, name) : place || name === 'account');
  return (
    <>
      <Header view={view} state={chrome} />
      {chrome.user && <PushPrompt asks={chrome.hub?.pushPrompt !== false} key={chrome.user.id} user={chrome.user.id} />}
      <StatusLine
        state={chrome}
        summary={summary}
        view={view}
        printers={printers}
        status={status}
        uploads={uploads}
        notice={persistentNotices[0] || notice}
        onDismissNotice={() => setPersistentNotices((old) => old.slice(1))}
        log={log.entries}
        clearLog={log.clear}
      />
      {!!chrome.user && !canOpenPage(chrome.user, view) && (
        <section className="view page">
          <NoAccess />
        </section>
      )}
      <main id="grid" className="grid view" data-view="printers" hidden={!show('printers', true)} aria-live="polite">
        <div id="fork-printers">{canOpen(chrome.user, 'printers') && <PrintersPage />}</div>
      </main>
      <section className="view page" data-view="requests" hidden={!show('requests', true)}>
        <div id="fork-requests">{show('requests') && <RequestsPage />}</div>
      </section>
      <section className="view page narrow" data-view="request" hidden={!show('request', true)}>
        {show('request') && <RequestDetailPage key={hash} />}
      </section>
      <section className="view page" data-view="my-requests" hidden={!show('my-requests', true)}>
        {show('my-requests') && <MyRequestsPage />}
      </section>
      <section className="view page" data-view="queue" hidden={!show('queue', true)}>
        {show('queue') && <RequestsPage mode="queue" />}
      </section>
      <section className="view page" data-view="spools" hidden={!show('spools', true)}>
        {show('spools') && <SpoolsPage />}
      </section>
      <section className="view page" data-view="maintenance" hidden={!show('maintenance', true)}>
        {show('maintenance') && <MaintenancePage />}
      </section>
      <section className="view page" data-view="statement" hidden={!show('statement', true)}>
        <div id="fork-statement">{show('statement') && <StatementPage />}</div>
      </section>
      <section className="view ctl" data-view="control" hidden={!show('control', true)}>
        <div id="fork-control">{canOpen(chrome.user, 'control') && <ControlPage />}</div>
      </section>
      <section className="view page" data-view="library" hidden={!show('library', true)}>
        <div id="fork-library">{canOpen(chrome.user, 'library') && <LibraryPage />}</div>
      </section>
      <section className="view page" data-view="jobs" hidden={!show('jobs', true)}>
        <div id="fork-jobs">{canOpen(chrome.user, 'jobs') && <JobLogPage />}</div>
      </section>
      <section className="view page narrow" data-view="account" hidden={!show('account', true)}>
        <div id="fork-account">{show('account') && <AccountPage />}</div>
      </section>
      <section className="view page" data-view="timelapses" hidden={!show('timelapses', true)}>
        <div id="fork-timelapses">{show('timelapses') && <TimelapsesPage />}</div>
      </section>
      {/* One heading for all of them, so changing tabs doesn't draw it again. */}
      <section
        className="view page narrow"
        data-view="settings"
        hidden={!settingsViews.some((name) => show(name, true))}
      >
        <PageHeader title={i18n.t('Settings')} tabs={<SettingsTabs current={view as SettingsView} />} />
        <div className="settings-body" key={view}>
          {show('general') && <GeneralSettings />}
          {show('settings') && <PrinterSettings />}
          {show('storage') && <StoragePage />}
          {show('profiles') && <ProfilesPage />}
          {show('slicer-bridge') && <SlicerConnectionPage />}
          {show('home-assistant') && <HomeAssistantPage />}
          {show('users') && <UsersPage />}
        </div>
      </section>
      <PrinterFilesDialogHost />
      <SharedDialogHost />
      <PrintDialogHost />
      <SliceDialogHost />
      <PreviewDialogHost />
      <ConfirmDialogHost />
      <div className="toasts" role="status">
        {notifications.map((item) => (
          <div key={item.id} className={`toast${item.bad ? ' bad' : ''}`}>
            {item.message}
          </div>
        ))}
      </div>
    </>
  );
}
