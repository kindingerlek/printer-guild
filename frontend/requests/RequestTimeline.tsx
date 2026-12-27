import { useEffect, useState } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { Avatar } from '../components/Avatar';
import { DateTime } from '../components/DateTime';
import { PhotoGrid } from '../components/Photos';
import type { RequestItem } from '../types';
import { Markdown } from '../richtext/Markdown';

export interface TimelineEvent {
  kind: string;
  at: number;
  version: number;
  actor: string | null;
  actorId?: string | null;
  photos?: string[];
  note?: string;
  file?: string;
  cause?: string;
  from?: number | null;
  to?: number | null;
}
const titles: Record<string, string> = {
  entered: 'Entered the queue',
  left: 'Left the queue',
  moved: 'Moved in the queue',
  'dispatch-reserved': 'Print start requested',
  'dispatch-started': 'Printer accepted the start',
  'dispatch-uncertain': 'Start not confirmed',
  'dispatch-failed': 'Start failed',
  'dispatch-released': 'Start discarded',
  'print-started': 'Print started',
  'print-completed': 'Print completed',
  'print-failed': 'Print failed',
  'print-cancelled': 'Print cancelled',
};
const verdicts: Record<string, string> = {
  approved: 'Approved by {{name}}',
  rejected: 'Rejected by {{name}}',
  cancelled: 'Cancelled by {{name}}',
  reopened: 'Reopened by {{name}}',
};
const causes: Record<string, string> = {
  replaced: 'A new version replaced it',
  withdrawn: 'Removed from the queue',
  cancelled: 'Request cancelled',
  printing: 'Sent to print',
};

function Steps({ events }: { events: TimelineEvent[] }) {
  return (
    <ol className="request-timeline">
      {events.map((event, index) => (
        <li key={index}>
          <strong>{i18n.t(titles[event.kind])}</strong>
          <small>
            <DateTime value={event.at} />
            {[
              event.actor,
              event.kind === 'moved' && i18n.t('Position {{from}} to {{to}}', { from: event.from, to: event.to }),
              event.kind === 'left' && event.cause && causes[event.cause] && i18n.t(causes[event.cause]),
            ]
              .filter(Boolean)
              .map((text) => ` · ${text}`)}
          </small>
          {event.note && <p>{event.note}</p>}
        </li>
      ))}
    </ol>
  );
}

// Who approved, rejected or cancelled, and why.
function Decision({ event }: { event: TimelineEvent }) {
  const name = event.actor || i18n.t('Former member');
  return (
    <div className="request-verdict" data-kind={event.kind}>
      <p className="request-verdict-who">
        <Avatar name={name} id={event.actorId || undefined} />
        <strong>{i18n.t(verdicts[event.kind], { name })}</strong>
        <small>
          <DateTime value={event.at} focusable />
        </small>
      </p>
      {['approved', 'rejected'].includes(event.kind) && (
        <div className="request-verdict-why">
          <span>{i18n.t('Reason')}</span>
          {event.note ? <Markdown text={event.note} /> : <p>{i18n.t('No reason given')}</p>}
          <PhotoGrid photos={event.photos} />
        </div>
      )}
    </div>
  );
}

// One block per version, the latest first: what was sent, what was decided and,
// folded, what happened in the queue and on the printer.
export function TimelineList({ events }: { events: TimelineEvent[] }) {
  const versions = [...new Set(events.map((event) => event.version))].sort((a, b) => b - a);
  return (
    <ol className="request-versions">
      {versions.map((version, index) => {
        const own = events.filter((event) => event.version === version);
        const sent = own.find((event) => ['submitted', 'revised'].includes(event.kind));
        const decisions = own.filter((event) => verdicts[event.kind]);
        // Steps without a title are details of the one before them.
        const steps = own.filter((event) => event !== sent && !verdicts[event.kind] && titles[event.kind]);
        const last = steps[steps.length - 1];
        return (
          <li key={version}>
            <h4>
              {i18n.t('Version')} {version}
            </h4>
            {sent && (
              <>
                <p className="request-sent">
                  {i18n.t(sent.kind === 'submitted' ? 'Submitted by {{name}}' : 'New version submitted by {{name}}', {
                    name: sent.actor || i18n.t('Former member'),
                  })}{' '}
                  · <DateTime value={sent.at} focusable />
                  {sent.file && ` · ${sent.file}`}
                </p>
                {sent.note && <Markdown text={sent.note} />}
                <PhotoGrid photos={sent.photos} />
              </>
            )}
            {decisions.map((event, at) => (
              <Decision key={at} event={event} />
            ))}
            {!decisions.length && sent && (
              <p className="request-verdict" data-kind="none">
                {i18n.t(index ? 'Replaced before a decision' : 'Waiting for review')}
              </p>
            )}
            {last && (
              <details className="request-steps">
                <summary>
                  {i18n.t('Queue and printing')} · {i18n.t(titles[last.kind])} · <DateTime value={last.at} />
                </summary>
                <Steps events={steps} />
              </details>
            )}
          </li>
        );
      })}
    </ol>
  );
}

// Everything that happened to a request, read when its details are opened.
export function RequestTimeline({ item }: { item: RequestItem }) {
  const [events, setEvents] = useState<TimelineEvent[] | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setError('');
    api<TimelineEvent[]>(`/api/print-requests/${encodeURIComponent(item.id)}/timeline`)
      .then((list) => active && setEvents(list))
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [item]);
  return (
    <section className="request-review" aria-label={i18n.t('Timeline')}>
      <span className="request-detail-label">{i18n.t('Timeline')}</span>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      {!events && !error && <p role="status">{i18n.t('Loading…')}</p>}
      {events && <TimelineList events={events} />}
    </section>
  );
}
