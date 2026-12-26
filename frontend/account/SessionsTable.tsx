import { useState } from 'react';
import i18n from '../i18n';
import { Button } from '../components/Button';
import { DateTime } from '../components/DateTime';
import { RowActions } from '../components/RowActions';
import { compareValues, SortHeader } from '../components/SortHeader';
import type { Sort } from '../components/SortHeader';
import { SortPicker } from '../components/SortPicker';
import { Badge } from '../components/Badge';
import { Hint } from '../components/Tooltip';
import { useStored } from '../components/useStored';

export interface Session {
  id: string;
  createdAt: number;
  lastSeen: number;
  ip: string;
  userAgent: string;
  current: boolean;
}

function device(ua: string) {
  if (!ua) return 'Unknown';
  const os = /iPhone|iPad/.test(ua)
    ? ua.includes('iPad')
      ? 'iPad'
      : 'iPhone'
    : /Android/.test(ua)
      ? 'Android'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X/.test(ua)
          ? 'Mac'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : /curl/.test(ua)
            ? 'curl'
            : '';
  return [browser, os].filter(Boolean).join(' on ') || ua.slice(0, 40);
}

type Column = 'device' | 'address' | 'created' | 'seen';
const columns: { by: Column; label: string; startsDesc?: boolean }[] = [
  { by: 'device', label: 'Device' },
  { by: 'address', label: 'Address' },
  { by: 'created', label: 'Signed in', startsDesc: true },
  { by: 'seen', label: 'Last active', startsDesc: true },
];
const address = (ip: string) => ip?.replace(/^::ffff:/, '') || '';
const sortValue: Record<Column, (s: Session) => string | number> = {
  device: (s) => device(s.userAgent),
  address: (s) => address(s.ip),
  created: (s) => s.createdAt,
  seen: (s) => s.lastSeen,
};

const FEW = 5; // the rest wait behind a button

export function SessionsTable({ sessions, signOut }: { sessions: Session[]; signOut: (id: string) => void }) {
  // The last used first.
  const [sort, setSort] = useStored<Sort<Column>>('sessions-sort', { by: 'seen', desc: true }, (saved) =>
    columns.some(({ by }) => by === saved.by)
  );
  // Which rows show everything on a phone.
  const [open, setOpen] = useState<string[]>([]);
  const toggle = (id: string) => setOpen((now) => (now.includes(id) ? now.filter((o) => o !== id) : [...now, id]));
  const rows = [...sessions].sort((a, b) => compareValues(sortValue[sort.by](a), sortValue[sort.by](b), sort.desc));
  const [all, setAll] = useState(false);
  const shownRows = all ? rows : rows.slice(0, FEW);
  const headers = columns.map((column) => ({ ...column, label: i18n.t(column.label) }));
  return (
    <>
      {rows.length > 1 && <SortPicker columns={headers} sort={sort} setSort={setSort} />}
      <div className="table-wrap flat">
        <table className="table card-table session-table" role="table">
          <thead role="rowgroup">
            <tr role="row">
              {headers.map((column) => (
                <SortHeader key={column.by} {...column} sort={sort} setSort={setSort} />
              ))}
              <th role="columnheader"></th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {shownRows.map((s) => {
              const name = device(s.userAgent),
                shown = open.includes(s.id);
              return (
                <tr role="row" key={s.id} data-open={shown || undefined}>
                  <td className="strong" role="cell">
                    <Hint text={s.userAgent || name}>
                      <span className="wide-only">{name}</span>
                      <button type="button" className="row-expand" aria-expanded={shown} onClick={() => toggle(s.id)}>
                        {name}
                      </button>
                    </Hint>
                    {s.current && <Badge className="account-tag">{i18n.t('This device')}</Badge>}
                  </td>
                  <td className="nowrap phone-more" role="cell" data-label={i18n.t('Address')}>
                    {address(s.ip) || '—'}
                  </td>
                  <td className="nowrap phone-more" role="cell" data-label={i18n.t('Signed in')}>
                    <DateTime value={s.createdAt} />
                  </td>
                  <td className="nowrap" role="cell" data-label={i18n.t('Last active')}>
                    <DateTime value={s.lastSeen} />
                  </td>
                  <td className="actions" role="cell">
                    <RowActions
                      label={i18n.t('More actions for {{name}}', { name })}
                      main={!s.current && { label: i18n.t('Sign out'), run: () => signOut(s.id) }}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > FEW && (
        <Button size="small" variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? i18n.t('Show fewer') : i18n.t('Show all ({{count}})', { count: rows.length })}
        </Button>
      )}
    </>
  );
}
