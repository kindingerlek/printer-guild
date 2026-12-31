import i18n from '../i18n';
import type { ReactNode } from 'react';
import type { QueueItem } from '../types';
import { CardHead, CardText } from '../components/PrintCard';
import { EmptyThumb, Thumbnail } from '../components/RequestCard';
import { useReorder } from '../components/Reorder';

type Props = {
  items: QueueItem[];
  canReorder: boolean;
  pendingId: string | null;
  disabled: boolean;
  onDrop: (id: string, target: number) => void;
  actions?: (item: QueueItem) => ReactNode;
  notify?: (message: string, error?: boolean) => void;
  onDragStateChange?: (dragging: boolean, dropped: boolean) => void;
};

export function moveQueueItem(items: QueueItem[], id: string, target: number): QueueItem[] {
  const source = items.findIndex((item) => item.id === id);
  if (source < 0 || !Number.isInteger(target) || target < 0 || target >= items.length || source === target)
    return items;
  const next = [...items],
    [item] = next.splice(source, 1);
  next.splice(target, 0, item);
  return next.map((entry, index) => ({ ...entry, position: index + 1 }));
}

export function ApprovedQueue({
  items,
  canReorder,
  pendingId,
  disabled,
  onDrop,
  onDragStateChange,
  notify,
  actions,
}: Props) {
  const order = useReorder({
    items,
    idOf: (item) => item.id,
    nameOf: (item) => item.title || i18n.t('request'),
    disabled,
    pending: !!pendingId,
    saves: true,
    onDrop,
    onDragStateChange,
  });
  return (
    <>
      {items.length ? (
        <ol className="approved-queue" ref={order.list} aria-label={i18n.t('Print queue')}>
          {items.map((item, index) => {
            const key = item.id || `private-${item.position}`,
              isPending = !!item.id && pendingId === item.id;
            return (
              <li
                key={key}
                ref={order.row(item.id)}
                className={`request-card approved-queue-item${item.id && order.dragging === item.id ? ' is-dragging' : ''}${isPending ? ' is-pending' : ''}`}
                aria-busy={isPending || undefined}
              >
                <CardHead
                  title={
                    <span className="request-title">
                      {item.title || i18n.t('Another member’s request')}
                      {item.mine && ` ${i18n.t('(yours)')}`}
                    </span>
                  }
                  owner={item.ownerName || item.request?.ownerName}
                  ownerId={item.ownerId || item.request?.ownerId}
                  actions={actions?.(item)}
                />
                <div className="card-body">
                  {canReorder && order.handle(item, index)}
                  <span className="queue-picture">
                    <span className="queue-position">{index + 1}</span>
                    {item.request ? (
                      <Thumbnail item={item.request} notify={notify || (() => {})} />
                    ) : (
                      <span className="request-thumb" aria-hidden="true">
                        <EmptyThumb />
                      </span>
                    )}
                  </span>
                  <CardText
                    file={item.request?.fileName}
                    version={item.request?.version}
                    date={item.request?.createdAt}
                    estimate={item.estimate}
                    material={[item.material, item.filament].filter(Boolean).join(' · ')}
                    grams={item.grams}
                    notes={item.request?.notes}
                  />
                  {isPending && <span className="queue-saving">{i18n.t('Saving…')}</span>}
                </div>
              </li>
            );
          })}
          {order.marker}
        </ol>
      ) : (
        <p>{i18n.t('No approved requests in the queue.')}</p>
      )}
      {canReorder && order.hint}
      {order.status}
    </>
  );
}
