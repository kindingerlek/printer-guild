import { Person } from '../components/Avatar';
import i18n from '../i18n';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { SpaceLine, spaceText } from '../library/Space';
import type { Space } from '../library/Space';
import { bytes } from '../library/types';
import { formatNumber } from '../number';
import { SortHeader, compareValues } from '../components/SortHeader';
import type { Sort } from '../components/SortHeader';
import { useStored } from '../components/useStored';

interface Storage {
  printFiles: { count: number; bytes: number };
  models: { count: number; bytes: number };
  timelapses: { count: number; bytes: number };
  maintenance?: { count: number; bytes: number };
  photos?: { count: number; bytes: number };
  failures?: { count: number; bytes: number };
  requests?: { count: number; bytes: number };
  other: { bytes: number };
  total: number;
  disk: { size: number; free: number } | null;
  // The signed-in user's own.
  library?: Space;
  users?: ({ id: string; username: string | null; count: number; bytes: number } & Space)[];
}
type StorageRow = { name: string; href?: string; count: number | null; size: number };
type KindColumn = 'name' | 'count' | 'size';
type UserColumn = KindColumn | 'quota';
type StorageUser = NonNullable<Storage['users']>[number];

const isSort =
  <K extends string>(columns: readonly K[]) =>
  (value: Sort<K>) =>
    columns.includes(value.by) && typeof value.desc === 'boolean';
const kindColumns = ['name', 'count', 'size'] as const;
const kindSort = isSort<KindColumn>(kindColumns),
  userSort = isSort<UserColumn>([...kindColumns, 'quota']);

function KindsTable({ rows, total }: { rows: StorageRow[]; total: number }) {
  const [sort, setSort] = useStored<Sort<KindColumn>>('storage-sort', { by: 'size', desc: true }, kindSort);
  const value = (row: StorageRow) => (sort.by === 'name' ? i18n.t(row.name) : row[sort.by]);
  const sorted = [...rows].sort((a, b) => compareValues(value(a), value(b), sort.desc));
  return (
    <div className="table-wrap">
      <table className="table storage-table">
        <thead>
          <tr>
            <SortHeader by="name" label={i18n.t('What')} sort={sort} setSort={setSort} />
            <SortHeader by="count" label={i18n.t('Items')} sort={sort} setSort={setSort} numeric startsDesc />
            <SortHeader by="size" label={i18n.t('Size on disk')} sort={sort} setSort={setSort} numeric startsDesc />
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={row.name}>
              <td>{row.href ? <a href={row.href}>{i18n.t(row.name)}</a> : i18n.t(row.name)}</td>
              <td className="num">{formatNumber(row.count)}</td>
              <td className="num nowrap">{bytes(row.size)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>{i18n.t('Total')}</td>
            <td className="num nowrap strong">{bytes(total)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function UsersTable({ users }: { users: StorageUser[] }) {
  const [sort, setSort] = useStored<Sort<UserColumn>>('storage-users-sort', { by: 'size', desc: true }, userSort);
  const value = (user: StorageUser) =>
    ({ name: user.username, count: user.count, size: user.bytes, quota: user.quota })[sort.by];
  const sorted = [...users].sort((a, b) => compareValues(value(a), value(b), sort.desc));
  return (
    <div className="table-wrap">
      <table className="table storage-table storage-users">
        <thead>
          <tr>
            <SortHeader by="name" label={i18n.t('Library by user')} sort={sort} setSort={setSort} />
            <SortHeader by="count" label={i18n.t('Items')} sort={sort} setSort={setSort} numeric startsDesc />
            <SortHeader by="size" label={i18n.t('Size on disk')} sort={sort} setSort={setSort} numeric startsDesc />
            <SortHeader by="quota" label={i18n.t('Library limit')} sort={sort} setSort={setSort} startsDesc />
          </tr>
        </thead>
        <tbody>
          {sorted.map((user) => (
            <tr key={user.id}>
              <td>{user.username ? <Person name={user.username} id={user.id} /> : i18n.t('No owner')}</td>
              <td className="num" data-label={i18n.t('Items')}>
                {formatNumber(user.count)}
              </td>
              <td className="num nowrap">{bytes(user.bytes)}</td>
              <td>{user.quota === null ? '—' : spaceText(user)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function StoragePage() {
  const [storage, setStorage] = useState<Storage | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<Storage>('/api/storage')
      .then((s) => {
        if (active) setStorage(s);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  const disk = storage?.disk,
    used = disk ? Math.max(0, disk.size - disk.free) : 0,
    other = storage ? Math.max(0, used - storage.total) : 0;
  const rows: StorageRow[] = storage
    ? [
        { name: 'Print files', href: '#library', count: storage.printFiles.count, size: storage.printFiles.bytes },
        { name: 'Models', href: '#library', count: storage.models.count, size: storage.models.bytes },
        { name: 'Timelapses', href: '#timelapses', count: storage.timelapses.count, size: storage.timelapses.bytes },
        {
          name: 'Maintenance attachments',
          href: '#maintenance',
          count: storage.maintenance?.count ?? 0,
          size: storage.maintenance?.bytes ?? 0,
        },
        {
          name: 'Photos in comments and requests',
          count: storage.photos?.count ?? 0,
          size: storage.photos?.bytes ?? 0,
        },
        {
          name: 'Files of print requests',
          href: '#requests',
          count: storage.requests?.count ?? 0,
          size: storage.requests?.bytes ?? 0,
        },
        {
          name: 'Pictures of possible failures',
          href: '#jobs',
          count: storage.failures?.count ?? 0,
          size: storage.failures?.bytes ?? 0,
        },
        { name: 'Everything else (settings, job log)', count: null, size: storage.other.bytes },
      ]
    : [];
  return (
    <div className="page-sections">
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      {disk && storage && (
        <div className="disk-summary">
          <div className="tiles tiles-strip disk-tiles">
            {[
              [i18n.t('In use'), used],
              [i18n.t('Free'), disk.free],
              [i18n.t('Disk size'), disk.size],
            ].map(([label, value]) => (
              <div className="tile" key={label}>
                <span className="k">{label}</span>
                <span className="tile-v">{bytes(value as number)}</span>
              </div>
            ))}
          </div>
          <div
            className="disk-meter"
            role="img"
            aria-label={i18n.t('{{used}} in use, {{percent}}% of {{size}}. {{free}} free.', {
              used: bytes(used),
              percent: Math.round((used / disk.size) * 100),
              size: bytes(disk.size),
              free: bytes(disk.free),
            })}
          >
            <span className="disk-hub" style={{ width: `${(storage.total / disk.size) * 100}%` }} />
            <span className="disk-other" style={{ width: `${(other / disk.size) * 100}%` }} />
          </div>
          <ul className="disk-legend">
            <li>
              <span className="disk-key disk-hub" />
              Printer Guild <strong>{bytes(storage.total)}</strong>
            </li>
            <li>
              <span className="disk-key disk-other" />
              {i18n.t('Everything else on this disk')} <strong>{bytes(other)}</strong>
            </li>
            <li>
              <span className="disk-key disk-none" />
              {i18n.t('Free')} <strong>{bytes(disk.free)}</strong>
            </li>
          </ul>
        </div>
      )}
      {!storage && !error && <p role="status">{i18n.t('Loading…')}</p>}
      {storage && <KindsTable rows={rows} total={storage.total} />}
      {storage?.library && <SpaceLine space={storage.library} />}
      {!!storage?.users?.length && <UsersTable users={storage.users} />}
      <p className="dlg-hint">
        {i18n.t("Measured on the disk that holds the hub's data. In Docker, that's the disk behind its volume.")}
      </p>
    </div>
  );
}
