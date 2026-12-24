import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import i18n from '../i18n';
import { RequestCard, stage, stageLabels, type StageId } from '../components/RequestCard';
import { Button } from '../components/Button';
import { FilterBar } from '../components/FilterBar';
import { Select } from '../components/Select';
import { Pagination } from '../finance/StatementEntries';
import { pageSize } from '../finance/types';
import type { RequestItem, User } from '../types';

type Filter = StageId | 'all';
const stageIds = Object.keys(stageLabels) as StageId[];
// Kept while the app is open, so coming back from a request finds the same place.
type Place = { filter: Filter; offset: number };
const places = new Map<string, Place>();
// A link can open the list on one status: #requests/pending.
const linked = (id: string): Filter | null => {
  const [page, name] = (typeof location === 'undefined' ? '' : location.hash.slice(1)).split('/');
  return id === 'request-list' && page === 'requests' && stageIds.includes(name as StageId) ? (name as StageId) : null;
};

export function RequestList({
  id = 'request-list',
  items,
  user,
  refresh,
  notify,
  repeated,
  empty,
}: {
  id?: 'request-list' | 'my-request-list';
  items: RequestItem[];
  user: User;
  refresh: () => Promise<void>;
  notify: (message: string, error?: boolean) => void;
  repeated?: (created: RequestItem) => void;
  empty?: ReactNode; // instead of the list, before the first request
}) {
  const [{ filter, offset }, setPlace] = useState<Place>(() => {
    const place = places.get(id) || { filter: 'all', offset: 0 },
      wanted = linked(id);
    return wanted && wanted !== place.filter ? { filter: wanted, offset: 0 } : place;
  });
  const top = useRef<HTMLDivElement>(null);
  function go(next: Place) {
    places.set(id, next);
    setPlace(next);
  }
  useEffect(() => {
    const follow = () => {
      const wanted = linked(id);
      if (wanted) go({ filter: wanted, offset: 0 });
    };
    if (linked(id)) places.set(id, { filter, offset });
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [id]);
  // Picking another status leaves the link's, so the same link works again.
  function pick(name: Filter) {
    if (linked(id)) history.replaceState(history.state, '', '#requests');
    go({ filter: name, offset: 0 });
  }
  const counts = new Map<Filter, number>([['all', items.length]]);
  for (const item of items) counts.set(stage(item), (counts.get(stage(item)) || 0) + 1);
  const found = filter === 'all' ? items : items.filter((item) => stage(item) === filter);
  // Reviewing the last request of a page leaves it empty: show the one before.
  const start = Math.min(offset, Math.max(0, Math.ceil(found.length / pageSize) - 1) * pageSize);
  useEffect(() => {
    if (items.length && start !== offset) go({ filter, offset: start });
  }, [items.length, filter, offset, start]);
  if (!items.length) return <>{empty ?? <p>{i18n.t('No requests yet.')}</p>}</>;
  const statusName = (name: Filter) => i18n.t(name === 'all' ? 'All requests' : stageLabels[name]);
  const options = (['all', ...stageIds] as Filter[])
    .filter((name) => name === 'all' || name === filter || counts.has(name))
    .map((name) => ({ id: name, text: statusName(name), trailing: String(counts.get(name) || 0) }));
  return (
    <div className="request-list form-width" ref={top}>
      <FilterBar
        count={found.length}
        chips={filter === 'all' ? [] : [{ key: 'status', label: statusName(filter), remove: () => pick('all') }]}
        onClear={() => pick('all')}
      >
        <Select
          label={i18n.t('Filter by status')}
          className="request-status-filter"
          value={filter}
          pick={pick}
          options={options}
          searchable={false}
          detailed
        />
      </FilterBar>
      <div id={id}>
        {!found.length && (
          <p>
            {i18n.t('No requests with this status.')}{' '}
            <Button size="small" onClick={() => pick('all')}>
              {i18n.t('Clear filters')}
            </Button>
          </p>
        )}
        {found.slice(start, start + pageSize).map((item) => (
          <RequestCard key={item.id} item={item} user={user} refresh={refresh} notify={notify} repeated={repeated} />
        ))}
      </div>
      {found.length > pageSize && (
        <Pagination
          label={i18n.t('Request pages')}
          offset={start}
          hasNext={start + pageSize < found.length}
          onChange={(next) => {
            go({ filter, offset: next });
            top.current?.scrollIntoView({ block: 'start' });
          }}
        />
      )}
    </div>
  );
}
