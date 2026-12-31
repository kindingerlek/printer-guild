import i18n from '../i18n';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { DateTime } from '../components/DateTime';

export type ActivityEvent = {
  at: number;
  by?: string | null;
  action: string;
  name?: string;
  folder?: string;
  from?: string | number;
  to?: string;
  version?: number;
  message?: string;
  printer?: string;
  outcome?: string;
  tags?: string[];
  count?: number;
};
const outcomes: Record<string, string> = {
  printing: 'Printing',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  unknown: 'Unknown',
};

export function activityText(event: ActivityEvent) {
  const root = i18n.t('To organize'),
    { name, folder } = event;
  switch (event.action) {
    case 'added':
      return i18n.t('Added {{name}}', { name });
    case 'sliced':
      return i18n.t('Sliced {{name}}', { name });
    case 'sliced-to':
      return i18n.t('Sliced {{name}} into {{to}}', { name, to: event.to });
    case 'version':
      return i18n.t('Added version {{number}} of {{name}}', { number: event.version, name });
    case 'restored':
      return i18n.t('Restored version {{from}} of {{name}} as version {{number}}', {
        from: event.from,
        number: event.version,
        name,
      });
    case 'joined':
      return i18n.t('Joined {{count}} files as versions of {{name}}', { count: event.count, name });
    case 'split':
      return i18n.t('Split version {{number}} of {{name}} into {{to}}', { number: event.version, name, to: event.to });
    case 'printed':
      return i18n.t('Printed {{name}} on {{printer}}', { name, printer: event.printer });
    case 'sent':
      return i18n.t('Sent {{name}} to {{printer}}', { name, printer: event.printer });
    case 'renamed':
      return i18n.t('Renamed {{from}} to {{to}}', { from: event.from, to: event.to });
    case 'moved':
      return i18n.t('Moved {{name}} from {{from}} to {{to}}', { name, from: event.from || root, to: event.to || root });
    case 'taken-over':
      return i18n.t('{{name}}, added by {{from}}, passed to the project’s owner', {
        name,
        from: event.from || i18n.t('Former member'),
      });
    case 'tagged':
      return event.tags?.length
        ? i18n.t('Tagged {{name}}: {{tags}}', { name, tags: event.tags.join(', ') })
        : i18n.t('Removed the tags of {{name}}', { name });
    case 'shared':
      return i18n.t('Changed the sharing of {{name}}', { name });
    case 'deleted':
      return i18n.t('Deleted {{name}}', { name });
    case 'folder-created':
      return i18n.t('Created the folder {{name}}', { name: folder });
    case 'folder-renamed':
      // The same name in another place.
      if (String(event.from).split('/').pop() === event.to?.split('/').pop())
        return i18n.t('Moved the folder {{from}} to {{to}}', { from: event.from, to: event.to });
      return i18n.t('Renamed the folder {{from}} to {{to}}', { from: event.from, to: event.to });
    case 'folder-shared':
      return i18n.t('Changed the sharing of the folder {{name}}', { name: folder });
    case 'folder-removed':
      return i18n.t('Removed the folder {{name}}', { name });
    default:
      return event.action;
  }
}

export function ActivityList({ events }: { events: ActivityEvent[] }) {
  if (!events.length) return <p className="dlg-hint">{i18n.t('No activity yet.')}</p>;
  return (
    <ol className="lib-activity">
      {events.map((event, index) => (
        <li key={index}>
          <p>{activityText(event)}</p>
          {event.message && <p className="lib-version-message">“{event.message}”</p>}
          <p className="lib-sub">
            {[
              event.by || (event.action === 'printed' ? '' : i18n.t('Former member')),
              event.outcome && i18n.t(outcomes[event.outcome] || event.outcome),
            ]
              .filter(Boolean)
              .map((text) => `${text} · `)}
            <DateTime value={event.at} focusable />
          </p>
        </li>
      ))}
    </ol>
  );
}

// `stamp` changes when the library does, to ask again.
export function Activity({ url, stamp }: { url: string; stamp: unknown }) {
  const [loaded, setLoaded] = useState<{ url: string; events: ActivityEvent[] } | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<ActivityEvent[]>(url)
      .then((events) => {
        if (!active) return;
        setLoaded({ url, events });
        setError('');
      })
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [url, stamp]);
  if (error)
    return (
      <p className="err" role="alert">
        {error}
      </p>
    );
  if (loaded?.url !== url) return <p className="dlg-hint">{i18n.t('Loading…')}</p>;
  return <ActivityList events={loaded.events} />;
}
