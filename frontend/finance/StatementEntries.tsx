import { Fragment, useState } from 'react';
import { Person } from '../components/Avatar';
import { Button } from '../components/Button';
import { DateTime } from '../components/DateTime';
import { FilterBar } from '../components/FilterBar';
import { RowActions } from '../components/RowActions';
import { Select } from '../components/Select';
import { compareValues, SortHeader } from '../components/SortHeader';
import type { Sort } from '../components/SortHeader';
import { SortPicker } from '../components/SortPicker';
import type { SortColumn } from '../components/SortPicker';
import { useStored } from '../components/useStored';
import { formatFullDate, machineDate } from '../dates';
import type { DateValue } from '../dates';
import * as text from '../../lib/statement-text';
import type { Column } from '../../lib/statement-text';
import i18n from '../i18n';
import { currentUser, may } from '../permissions';
import { TransferDetails } from './AssetTransfers';
import { ExpenseDetails } from './ExpenseHistory';
import { expenseText, sourceLabel, translate } from './labels';
import { noNames } from './names';
import type { Names } from './names';
import { StatementAmount } from './StatementAmount';
import { money, Entry } from './types';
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

const words = (names: Names = noNames) => ({ t: translate, language: i18n.language, names });

// Expenses and filament come with their parts, so they can be shown in the person's
// language and with names instead of IDs.
export const entryText = (row: Entry, names?: Names) => text.entryText(row, words(names));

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

export type { Column };
export type ActivityOrder = Sort<Column>;
export const newestFirst: ActivityOrder = { by: 'createdAt', desc: true };

// The titles of the table, all of which sort it.
const activityColumns = (general: boolean): SortColumn<Column>[] => [
  { by: 'createdAt', label: i18n.t('Date'), startsDesc: true },
  ...(general ? [{ by: 'partner' as const, label: i18n.t('Partner') }] : []),
  { by: 'kind', label: i18n.t('Source') },
  { by: 'description', label: i18n.t('Description') },
  { by: 'cents', label: i18n.t('Amount') },
];

export function ActivityTable({
  entries,
  general = false,
  sort,
  setSort,
  names,
  canReverse,
  onReverse,
  empty = i18n.t('No entries yet.'),
}: {
  entries: Entry[];
  general?: boolean;
  sort?: ActivityOrder;
  setSort?: (sort: ActivityOrder) => void;
  names?: Names;
  canReverse?: (row: Entry) => boolean;
  // With it, rows get a menu.
  onReverse?: (row: Entry) => void;
  empty?: string;
}) {
  const [expanded, setExpanded] = useState('');
  const headings = activityColumns(general);
  const columns = 4 + Number(general) + Number(!!onReverse);

  return (
    <>
      {sort && setSort && entries.length > 0 && <SortPicker columns={headings} sort={sort} setSort={setSort} />}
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
              {headings.map(({ by, label, startsDesc }) =>
                sort && setSort ? (
                  <SortHeader
                    key={by}
                    by={by}
                    label={label}
                    sort={sort}
                    setSort={setSort}
                    startsDesc={startsDesc}
                    numeric={by === 'cents'}
                  />
                ) : (
                  <th key={by} role="columnheader" className={by === 'cents' ? 'num' : undefined}>
                    {label}
                  </th>
                )
              )}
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
              const described = entryText(row, names);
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
                          {described}
                        </button>
                      ) : (
                        described
                      )}
                    </td>
                    <td role="cell" data-label={i18n.t('Amount')} className="num finance-amount">
                      {row.kind === 'advance' ? '—' : <StatementAmount debtCents={row.cents} />}
                    </td>
                    {onReverse && (
                      <td role="cell" className="finance-actions" onClick={(event) => event.stopPropagation()}>
                        <RowActions
                          label={i18n.t('More actions for {{name}}', { name: described })}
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

// Sorts and filters a list that is all here.
export const arrange = (entries: Entry[], kinds: string[], order: ActivityOrder) =>
  text.sortEntries(
    entries.filter((row) => !kinds.length || kinds.includes(row.kind)),
    order,
    words()
  );

export const validOrder =
  (general = false) =>
  (sort: ActivityOrder) =>
    typeof sort?.desc === 'boolean' && activityColumns(general).some(({ by }) => by === sort.by);

// A whole list of expenses, with its filter, order and pages.
export function ExpenseList({ entries, label, empty }: { entries: Entry[]; label: string; empty: string }) {
  const [kinds, setKinds] = useState<string[]>([]);
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useStored('expensesSort', newestFirst, validOrder());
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
          {d.type === 'adjustment' && (
            <>
              <p>
                {i18n.t('Consumer')} · {row.username} · {i18n.t('Spool owner')} · {d.owner}
              </p>
              <p>
                {i18n.t('Price of the spool')} · {d.oldCents == null ? i18n.t('Not recorded') : money(d.oldCents)} →{' '}
                {money(d.newCents)}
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
