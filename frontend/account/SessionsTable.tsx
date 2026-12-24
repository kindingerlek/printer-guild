import { useState } from 'react';
import i18n from '../i18n';
import { DateTime } from '../components/DateTime';
import { RowActions } from '../components/RowActions';
import { compareValues, SortHeader } from '../components/SortHeader';
import type { Sort } from '../components/SortHeader';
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
const columns: Column[] = ['device', 'address', 'created', 'seen'];
const address = (ip: string) => ip?.replace(/^::ffff:/, '') || '';
const sortValue: Record<Column, (s: Session) => string | number> = {
  device: (s) => device(s.userAgent),
  address: (s) => address(s.ip),
  created: (s) => s.createdAt,
  seen: (s) => s.lastSeen,
};

export function SessionsTable({ sessions, signOut }: { sessions: Session[]; signOut: (id: string) => void }) {
  // The last used first.
  const [sort, setSort] = useStored<Sort<Column>>('sessions-sort', { by: 'seen', desc: true }, (saved) =>
    columns.includes(saved.by)
  );
  // Which rows show everything on a phone.
  const [open, setOpen] = useState<string[]>([]);
  const toggle = (id: string) => setOpen((now) => (now.includes(id) ? now.filter((o) => o !== id) : [...now, id]));
  const rows = [...sessions].sort((a, b) => compareValues(sortValue[sort.by](a), sortValue[sort.by](b), sort.desc));
  return (
    <div className="table-wrap flat">
      <table className="table card-table session-table" role="table">
        <thead role="rowgroup">
          <tr role="row">
            <SortHeader by="device" label={i18n.t('Device')} sort={sort} setSort={setSort} />
            <SortHeader by="address" label={i18n.t('Address')} sort={sort} setSort={setSort} />
            <SortHeader by="created" label={i18n.t('Signed in')} sort={sort} setSort={setSort} startsDesc />
            <SortHeader by="seen" label={i18n.t('Last active')} sort={sort} setSort={setSort} startsDesc />
            <th role="columnheader"></th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((s) => {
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
  );
}
