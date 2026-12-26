import { Avatar } from '../components/Avatar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { describeNotification } from '../../lib/notification-text';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { DateTime } from '../components/DateTime';
import { checkFields, Field } from '../components/Field';
import { openItem } from '../highlight';
import { SegmentedControl } from '../components/SegmentedControl';
import { useTooltip } from '../components/Tooltip';
import { RowActions } from '../components/RowActions';

export interface Notice {
  id: number;
  type: string;
  params: Record<string, any>;
  link: string;
  at: number;
  read: boolean;
  pending: boolean;
  resolved: boolean;
  archived: boolean;
  snoozedUntil: number | null;
}
type Filter = 'inbox' | 'pending' | 'snoozed' | 'archived';
type List = { today: string; unread: number; pending: number; snoozed: number; items: Notice[] };
const filters: [Filter, string][] = [
  ['inbox', 'Inbox'],
  ['pending', 'Action needed'],
  ['snoozed', 'Snoozed'],
  ['archived', 'Archived'],
];
const empty: Record<Filter, string> = {
  inbox: 'No notifications.',
  pending: 'Nothing needs your action.',
  snoozed: 'Nothing is snoozed.',
  archived: 'Nothing is archived.',
};
const HOUR = 3600 * 1000;
function tomorrow() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return d.getTime();
}

// Push messages of this type that this browser is still showing.
async function closePushed(type: string) {
  const registration = await navigator.serviceWorker?.getRegistration();
  for (const shown of (await registration?.getNotifications()) || []) if (shown.data?.type === type) shown.close();
}

export function NoticeRow({
  notice: n,
  today,
  act,
  follow = () => {},
}: {
  notice: Notice;
  today: string;
  act: (action: string, until?: number) => void;
  follow?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [snoozing, setSnoozing] = useState(false);
  const [missing, setMissing] = useState<string>();
  // Opened from an icon or from ⋯, the choices get the focus.
  const choices = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (snoozing) choices.current?.querySelector('button')?.focus();
  }, [snoozing]);
  const { title, body } = describeNotification(n, {
    t: (key, values) => t(key, values || {}),
    today,
    locale: i18n.language,
  });
  const snooze = (until: number) => {
    setSnoozing(false);
    act('snooze', until);
  };
  const who = ['by', 'owner', 'from', 'to'].find((field) => typeof n.params[field] === 'string' && n.params[field]);
  // The date is an element of its own, so it goes where the words put it.
  const [back, rest = ''] = t('Comes back {{date}}', { date: '\u0000' }).split('\u0000');
  return (
    <li className={`notice${n.read ? '' : ' unread'}`}>
      <a
        href={n.link}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey) return; // opens elsewhere
          event.preventDefault();
          follow();
          openItem(n.link);
        }}
      >
        <strong>
          {who && <Avatar name={String(n.params[who])} id={n.params[who + 'Id'] as string} />}
          {title}
        </strong>
        <span>{body}</span>
      </a>
      <p className="notice-states">
        <DateTime value={n.at} />
        {!n.read && <span className="visually-hidden">{t('Not seen')}</span>}
        {n.pending && <Badge tone="warn">{t('Action needed')}</Badge>}
        {n.resolved && <Badge tone="ok">{t('Resolved')}</Badge>}
        {n.snoozedUntil && (
          <span>
            {back}
            <DateTime value={n.snoozedUntil} />
            {rest}
          </span>
        )}
      </p>
      <div className="notice-actions">
        <RowActions
          label={t('More actions for {{name}}', { name: title })}
          secondary={[
            n.snoozedUntil
              ? {
                  label: t('Stop snoozing'),
                  run: () => act('unsnooze'),
                  icon: (
                    <path d="M12 7v5l3 2M4 4l16 16M8 4.9A8.5 8.5 0 0 1 19.6 15.8M17.5 18.5A8.5 8.5 0 0 1 5.5 6.5" />
                  ),
                }
              : !n.resolved && {
                  label: t('Snooze'),
                  run: () => setSnoozing(!snoozing),
                  icon: (
                    <>
                      <circle cx="12" cy="12" r="8.5" />
                      <path d="M12 7v5l3 2" />
                    </>
                  ),
                },
            {
              label: t(n.archived ? 'Move to inbox' : 'Archive'),
              run: () => act(n.archived ? 'unarchive' : 'archive'),
              icon: <path d={`M4 4h16v4H4zM5.5 8v12h13V8${n.archived ? 'M12 17v-6m-3 3l3-3 3 3' : 'M10 12h4'}`} />,
            },
          ]}
          more={[{ label: t('Mute ones like this'), run: () => act('mute') }]}
        />
      </div>
      {snoozing && (
        <div className="notice-snooze" ref={choices} role="group" aria-label={t('Snooze')}>
          <Button size="small" onClick={() => snooze(Date.now() + HOUR)}>
            {t('1 hour')}
          </Button>
          <Button size="small" onClick={() => snooze(tomorrow())}>
            {t('Tomorrow')}
          </Button>
          <Button size="small" onClick={() => snooze(Date.now() + 7 * 24 * HOUR)}>
            {t('1 week')}
          </Button>
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              const found = checkFields(e.currentTarget, ['until'] as const);
              setMissing(found.until);
              const at = new Date(String(new FormData(e.currentTarget).get('until'))).getTime();
              if (at) snooze(at);
            }}
          >
            <Field label={t('Snooze until')} error={missing}>
              <input type="datetime-local" name="until" required />
            </Field>
            <Button size="small" type="submit">
              {t('Snooze')}
            </Button>
          </form>
        </div>
      )}
    </li>
  );
}

export function NotificationBell() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>('inbox');
  const [list, setList] = useState<List>();
  const [error, setError] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const latest = useRef(0);
  const shown = useRef(new Map<number, number>());
  const load = useCallback(() => {
    const mine = ++latest.current;
    api<List>(`/api/notifications?filter=${filter}`)
      .then((data) => {
        if (mine !== latest.current) return;
        setList(data);
        setError('');
      })
      .catch((e: Error) => {
        if (mine === latest.current) setError(e.message);
      });
  }, [filter]);
  useEffect(() => {
    load();
    window.addEventListener('hub:notifications', load);
    return () => {
      latest.current++;
      window.removeEventListener('hub:notifications', load);
    };
  }, [load]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      // An open row menu closes first, by itself.
      if (event.key !== 'Escape' || root.current?.querySelector(':popover-open')) return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  const send = async (path: string, body: object) => {
    try {
      await api(`/api/notifications/${path}`, 'POST', body);
      load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };
  const mute = async (n: Notice) => {
    if (!(await send(String(n.id), { action: 'mute' }))) return;
    const message = t('Muted. You can turn it back on in the notification settings.');
    window.dispatchEvent(new CustomEvent('hub:toast', { detail: { message } }));
    await closePushed(n.type).catch(() => {});
  };
  // Closing the panel marks what it showed as seen, except what needs an action.
  useEffect(() => {
    if (!open) return;
    return () => {
      const items = Array.from(shown.current, ([id, at]) => ({ id, at }));
      shown.current.clear();
      if (items.length) void send('seen', { items });
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    for (const n of list?.items || [])
      if (!n.read && !n.pending && !n.archived && !n.snoozedUntil) shown.current.set(n.id, n.at);
  }, [open, list]);
  const unread = list?.unread || 0;
  // Nothing to say once the panel, with that name, is open.
  const name = useTooltip(open ? null : t('Notifications'));
  return (
    <div className="bell" ref={root}>
      <button
        {...name.props}
        type="button"
        ref={button}
        className="bell-button"
        aria-expanded={open}
        aria-label={unread ? t('Notifications, {{count}} not seen', { count: unread }) : t('Notifications')}
        onClick={() => {
          name.hide();
          setFilter('inbox');
          setOpen(!open);
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3a6 6 0 0 0-6 6v4l-2 3.5h16L18 13V9a6 6 0 0 0-6-6Zm-2.5 15.5a2.5 2.5 0 0 0 5 0" />
        </svg>
        {!!unread && <span className="bell-count">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {name.tooltip}
      {open && (
        <section className="bell-panel" aria-label={t('Notifications')}>
          <header>
            <h3>{t('Notifications')}</h3>
          </header>
          <SegmentedControl
            className="bell-filters"
            label={t('Filter notifications')}
            value={filter}
            onChange={setFilter}
            options={filters.map(([id, label]) => {
              const count = id === 'pending' || id === 'snoozed' ? list?.[id] : 0;
              // A no-break space, so the count stays with the last word.
              const text = count ? (
                <>
                  {t(label)}
                  {'\u00a0'}
                  <span className="count">{count}</span>
                </>
              ) : (
                t(label)
              );
              return { id, label: text };
            })}
          />
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          {list && !list.items.length && <p className="finance-empty">{t(empty[filter])}</p>}
          <ul className="notices">
            {list?.items.map((n) => (
              <NoticeRow
                key={n.id}
                notice={n}
                today={list.today}
                act={(action, until) => void (action === 'mute' ? mute(n) : send(String(n.id), { action, until }))}
                follow={() => setOpen(false)}
              />
            ))}
          </ul>
          <footer>
            <a
              href="#account/notifications"
              onClick={(event) => {
                event.preventDefault();
                setOpen(false);
                openItem('#account/notifications');
              }}
            >
              {t('Notification settings')}
            </a>
          </footer>
        </section>
      )}
    </div>
  );
}
