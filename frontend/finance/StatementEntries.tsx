import { Fragment, useState } from 'react';
import { Person } from '../components/Avatar';
import { Button } from '../components/Button';
import { DateTime } from '../components/DateTime';
import { FilterBar } from '../components/FilterBar';
import { RowActions } from '../components/RowActions';
import { Select } from '../components/Select';
import { compareValues, SortHeader } from '../components/SortHeader';
import type { Sort } from '../components/SortHeader';
import { useStored } from '../components/useStored';
import { formatFullDate, machineDate } from '../dates';
import type { DateValue } from '../dates';
import i18n from '../i18n';
import { formatNumber } from '../number';
import { currentUser, may } from '../permissions';
import { TransferDetails } from './AssetTransfers';
import { ExpenseDetails } from './ExpenseHistory';
import { categoryName, expenseText } from './labels';
import { noNames } from './names';
import type { Names } from './names';
import { StatementAmount } from './StatementAmount';
import type { Entry } from './types';
import { pageSize } from './types';

export function Pagination({
  offset,
  hasNext,
  onChange,
  label,
}: {
  offset: number;
  hasNext: boolean;
  onChange: (offset: number) => void;
  label: string;
}) {
  return (
    <nav className="finance-pagination" aria-label={label}>
      <Button size="small" disabled={!offset} onClick={() => onChange(Math.max(0, offset - pageSize))}>
        {i18n.t('Previous')}
      </Button>
      <span aria-live="polite">
        {i18n.t('Page')} {Math.floor(offset / pageSize) + 1}
      </span>
      <Button size="small" disabled={!hasNext} onClick={() => onChange(offset + pageSize)}>
        {i18n.t('Next')}
      </Button>
    </nav>
  );
}

// Expenses and filament come with their parts, so they can be shown in the person's
// language and with names instead of IDs.
export function entryText(row: Entry, names: Names = noNames) {
  const { detail } = row;
  if (!detail) return row.description;
  if (!('type' in detail)) return detail.expense ? expenseText(detail) : row.description;
  if (detail.type === 'filament')
    return [
      names.print(detail.job) || i18n.t('Print job'),
      names.spool(detail.spool),
      formatNumber(detail.mg / 1000) + ' g',
    ].join(' · ');
  if (detail.type === 'transfer' && detail.movement?.kind === 'spool') return names.spool(detail.movement.asset);
  if (detail.type === 'transfer') return detail.movement?.label || row.description;
  return row.description;
}

export function sourceLabel(kind: string) {
  return (
    (
      {
        advance: i18n.t('Paid for others'),
        transfer: i18n.t('Asset purchase'),
        maintenance: i18n.t('Maintenance'),
        part: i18n.t('Replacement part'),
        filament: i18n.t('Filament'),
        expense: i18n.t('Shared expense'),
        payment: i18n.t('Payment'),
        reversal: i18n.t('Reversal'),
      } as Record<string, string>
    )[kind] || categoryName(kind)
  );
}

// Each choice adds one more source, shown as a chip below the bar.
export function SourceFilter({
  values,
  selected,
  add,
}: {
  values: string[];
  selected: string[];
  add: (value: string) => void;
}) {
  const options = [...new Set(values)]
    .filter((value) => !selected.includes(value))
    .map((id) => ({ id, text: sourceLabel(id) }))
    .sort((a, b) => compareValues(a.text, b.text));
  return (
    <Select
      label={i18n.t('Filter by source')}
      placeholder={i18n.t('Source')}
      options={options}
      value=""
      pick={add}
      active={!!selected.length}
      disabled={!options.length}
    />
  );
}

export type Column = 'createdAt' | 'kind' | 'description' | 'cents';
export type ActivityOrder = Sort<Column>;
export const newestFirst: ActivityOrder = { by: 'createdAt', desc: true };

const orders: [string, ActivityOrder][] = [
  ['Newest first', newestFirst],
  ['Oldest first', { by: 'createdAt', desc: false }],
  ['Lowest amount first', { by: 'cents', desc: false }],
  ['Highest amount first', { by: 'cents', desc: true }],
];
const orderId = ({ by, desc }: ActivityOrder) => `${by}:${desc}`;

// Phones have no column titles to sort by.
export function PhoneSort({ sort, setSort }: { sort: ActivityOrder; setSort: (sort: ActivityOrder) => void }) {
  return (
    <Select
      className="statement-sort"
      label={i18n.t('Sort by')}
      placeholder={i18n.t('Sort by')}
      options={orders.map(([text, order]) => ({ id: orderId(order), text: i18n.t(text) }))}
      value={orderId(sort)}
      pick={(id) => setSort(orders.find(([, order]) => orderId(order) === id)![1])}
    />
  );
}

export function ActivityTable({
  entries,
  general = false,
  sort,
  setSort,
  sortable = ['createdAt', 'kind', 'description', 'cents'],
  names,
  canReverse,
  onReverse,
  empty = i18n.t('No entries yet.'),
}: {
  entries: Entry[];
  general?: boolean;
  sort?: ActivityOrder;
  setSort?: (sort: ActivityOrder) => void;
  sortable?: Column[];
  names?: Names;
  canReverse?: (row: Entry) => boolean;
  // With it, rows get a menu.
  onReverse?: (row: Entry) => void;
  empty?: string;
}) {
  const [expanded, setExpanded] = useState('');
  const heading = (by: Column, label: string) =>
    sort && setSort && sortable.includes(by) ? (
      <SortHeader
        by={by}
        label={label}
        sort={sort}
        setSort={setSort}
        startsDesc={by === 'createdAt'}
        numeric={by === 'cents'}
      />
    ) : (
      <th role="columnheader" className={by === 'cents' ? 'num' : undefined}>
        {label}
      </th>
    );
  const columns = 4 + Number(general) + Number(!!onReverse);

  return (
    <>
      <div className="table-wrap">
        <table className={`table finance-table statement-table${general ? ' general' : ''}`} role="table">
          <colgroup>
            <col style={{ width: 190 }} />
            {general && <col style={{ width: '18%' }} />}
            <col style={{ width: 140 }} />
            <col />
            <col className="amount" style={{ width: 130 }} />
            {onReverse && <col style={{ width: 64 }} />}
          </colgroup>
          <thead role="rowgroup">
            <tr role="row">
              {heading('createdAt', i18n.t('Date'))}
              {general && <th role="columnheader">{i18n.t('Partner')}</th>}
              {heading('kind', i18n.t('Source'))}
              {heading('description', i18n.t('Description'))}
              {heading('cents', i18n.t('Amount'))}
              {onReverse && (
                <th role="columnheader">
                  <span className="visually-hidden">{i18n.t('Actions')}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {entries.map((row) => {
              const id = row.userId + ':' + row.id;
              const open = expanded === id;
              const toggle = () => setExpanded(open ? '' : id);
              const text = entryText(row, names);
              return (
                <Fragment key={id}>
                  <tr
                    className={`finance-entry-row${row.detail ? ' finance-expandable' : ''}`}
                    role="row"
                    onClick={row.detail ? toggle : undefined}
                  >
                    <td className="finance-date" role="cell" data-label={i18n.t('Date')}>
                      <DateTime value={row.createdAt} />
                    </td>
                    {general && (
                      <td className="finance-people" role="cell" data-label={i18n.t('Partner')}>
                        {row.partnerNames?.length ? (
                          row.partnerNames.map((name, i) => (
                            <Person key={i} name={name} id={row.partnerIds?.split(',')[i] || row.userId} />
                          ))
                        ) : (
                          <Person name={row.username} id={row.userId} />
                        )}
                      </td>
                    )}
                    <td className="finance-source" role="cell" data-label={i18n.t('Source')}>
                      {sourceLabel(row.kind)}
                    </td>
                    <td className="finance-description" role="cell" data-label={i18n.t('Description')}>
                      {row.detail ? (
                        <button type="button" className="finance-toggle" aria-expanded={open}>
                          {text}
                        </button>
                      ) : (
                        text
                      )}
                    </td>
                    <td role="cell" data-label={i18n.t('Amount')} className="num finance-amount">
                      {row.kind === 'advance' ? '—' : <StatementAmount debtCents={row.cents} />}
                    </td>
                    {onReverse && (
                      <td role="cell" className="finance-actions" onClick={(event) => event.stopPropagation()}>
                        <RowActions
                          label={i18n.t('More actions for {{name}}', { name: text })}
                          more={[canReverse?.(row) && { label: i18n.t('Reverse'), run: () => onReverse(row) }]}
                        />
                      </td>
                    )}
                  </tr>
                  {open && row.detail && (
                    <tr role="row">
                      <td className="finance-detail" role="cell" colSpan={columns}>
                        <EntryDetails row={row} names={names} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {!entries.length && <p className="finance-empty">{empty}</p>}
    </>
  );
}

// Sorts and filters a list that is all here. `cents` is what is owed, so the
// amount shown is its opposite.
export function arrange(entries: Entry[], kinds: string[], { by, desc }: ActivityOrder) {
  const value = (row: Entry) =>
    ({ createdAt: row.createdAt, kind: sourceLabel(row.kind), description: entryText(row), cents: -row.cents })[by];
  return entries
    .filter((row) => !kinds.length || kinds.includes(row.kind))
    .sort((a, b) => compareValues(value(a), value(b), desc) || b.createdAt - a.createdAt);
}

export const validOrder = (columns: Column[]) => (sort: ActivityOrder) =>
  columns.includes(sort?.by) && typeof sort.desc === 'boolean';

// A whole list of expenses, with its filter, order and pages.
export function ExpenseList({ entries, label, empty }: { entries: Entry[]; label: string; empty: string }) {
  const [kinds, setKinds] = useState<string[]>([]);
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useStored(
    'expensesSort',
    newestFirst,
    validOrder(['createdAt', 'kind', 'description', 'cents'])
  );
  if (!entries.length) return <p className="finance-empty">{empty}</p>;
  const found = arrange(entries, kinds, sort);
  const start = offset < found.length ? offset : 0;
  const filter = (next: string[]) => {
    setKinds(next);
    setOffset(0);
  };
  const order = (next: ActivityOrder) => {
    setSort(next);
    setOffset(0);
  };
  return (
    <>
      <FilterBar
        count={found.length}
        chips={kinds.map((kind) => ({
          key: kind,
          label: sourceLabel(kind),
          remove: () => filter(kinds.filter((other) => other !== kind)),
        }))}
        onClear={() => filter([])}
        actions={<PhoneSort sort={sort} setSort={order} />}
      >
        <SourceFilter
          values={entries.map((row) => row.kind)}
          selected={kinds}
          add={(kind) => filter([...kinds, kind])}
        />
      </FilterBar>
      <ActivityTable
        entries={found.slice(start, start + pageSize)}
        sort={sort}
        setSort={order}
        empty={i18n.t('No entries match these filters.')}
      />
      {found.length > pageSize && (
        <Pagination offset={start} hasNext={start + pageSize < found.length} onChange={setOffset} label={label} />
      )}
    </>
  );
}

// Details have the whole date: touch screens can't open the tooltip of the short one.
export const FullDate = ({ value }: { value: DateValue }) => (
  <time dateTime={machineDate(value) || undefined}>{formatFullDate(value)}</time>
);

function RequestLink({ id, version, own }: { id: string; version: number | null; own: boolean }) {
  const text = `${i18n.t('Print request')} v${version}`;
  return may('requests:view', own ? 'own' : 'all') ? (
    <a href={`#request/${encodeURIComponent(id)}`}>{text}</a>
  ) : (
    <>{text}</>
  );
}

export function EntryDetails({ row, names = noNames }: { row: Entry; names?: Names }) {
  const d = row.detail;
  if (!d) return null;
  if (!('type' in d)) return <ExpenseDetails item={d} />;
  return (
    <div className="finance-receipt">
      {d.type === 'transfer' ? (
        <TransferDetails movement={d.movement} names={names} embedded />
      ) : (
        <>
          <strong>
            {entryText(row, names)} · <StatementAmount debtCents={row.cents} />
          </strong>
          {d.type === 'payment' && (
            <>
              <p>
                {i18n.t('Paid by')} {row.username} · {i18n.t('Paid to')} {d.recipient || i18n.t('Unknown')}
              </p>
              {d.number != null && (
                <p>
                  {d.label} · {i18n.t('Installment')} #{d.number} · {i18n.t('Due date')} <FullDate value={d.due} />
                  <small className="finance-entry-id">transfer:{d.transfer}</small>
                </p>
              )}
              {d.reversedAt != null && (
                <p>
                  {i18n.t('Reversal')} · <FullDate value={d.reversedAt} /> · {d.reversal}
                </p>
              )}
            </>
          )}
          {d.type === 'reversal' && (
            <>
              <p>
                {i18n.t('Partner')} · {row.username}
              </p>
              <p>
                {i18n.t('Original entry')} · {expenseText(d)} · <StatementAmount debtCents={d.cents} /> ·{' '}
                <FullDate value={d.created} />
                <small className="finance-entry-id">{d.id}</small>
              </p>
            </>
          )}
          {d.type === 'filament' && (
            <>
              <p>
                {i18n.t('Consumer')} · {row.username} · {i18n.t('Reserve owner')} · {d.owner}
              </p>
              {d.request && (
                <p>
                  <RequestLink id={d.request} version={d.version} own={row.userId === currentUser()?.id} />
                </p>
              )}
            </>
          )}
          <p>
            {i18n.t('Recorded by')} {d.actor} · <FullDate value={row.createdAt} />
          </p>
        </>
      )}
      <small className="finance-entry-id">{row.id}</small>
    </div>
  );
}
