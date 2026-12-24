import { useEffect, useState } from 'react';
import { api } from '../api';
import { Person } from '../components/Avatar';
import { Button } from '../components/Button';
import { FilterBar } from '../components/FilterBar';
import { Panel } from '../components/Panel';
import { PersonSelect } from '../components/PersonSelect';
import { useStored } from '../components/useStored';
import i18n from '../i18n';
import type { User } from '../types';
import { useNames } from './names';
import { ReversalDialog } from './ReversalDialog';
import type { Reversal } from './ReversalDialog';
import { reversibleParts } from './reversible';
import { StatementAmount } from './StatementAmount';
import {
  ActivityTable,
  entryText,
  newestFirst,
  Pagination,
  PhoneSort,
  SourceFilter,
  sourceLabel,
  validOrder,
} from './StatementEntries';
import type { ActivityOrder, Column } from './StatementEntries';
import { money, pageSize, type Entry } from './types';

type Statistics = {
  prints: number;
  completed: number;
  seconds: number;
  mg: number;
  cents: number;
  missingTime: number;
};
type Page = {
  entries: Entry[];
  balances?: { userId: string; username: string; count: number; cents: number }[];
  stats?: Statistics;
  options?: Record<string, string[]>;
};

function PrintSummary({ stats: s }: { stats: Statistics }) {
  const number = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 3 });
  const metrics = [
    ['Total prints', s.prints],
    ['Completed prints', s.completed],
    ['Printing time', Math.floor(s.seconds / 3600) + ' h ' + Math.floor((s.seconds % 3600) / 60) + ' min'],
    ['Material used', number.format(s.mg / 1000) + ' g'],
    ['Material cost', money(s.cents)],
  ] as const;
  return (
    <Panel>
      <Panel.Title>{i18n.t('Print summary')}</Panel.Title>
      <dl className="finance-metrics">
        {metrics.map(([key, value]) => (
          <div key={key}>
            <dt>{i18n.t(key)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="finance-caption">
        {i18n.t('Includes reconciled prints, even incomplete ones.')}{' '}
        {s.missingTime > 0 && (
          <>
            {i18n.t('Missing duration')} · {s.missingTime}
          </>
        )}
      </p>
    </Panel>
  );
}

// The server sorts and pages, but by internal codes and IDs in the other columns:
// their order wouldn't be the one of the names on screen.
const sortable: Column[] = ['createdAt', 'cents'];

// The server's order. It keeps what is owed as positive, the opposite of the amount shown.
export const serverOrder = ({ by, desc }: ActivityOrder) => ({
  sort: by,
  direction: desc === (by === 'cents') ? 'asc' : 'desc',
});

export function Ledger({
  general = false,
  partners = [],
  members = [],
  revision,
  balance,
  reverse,
}: {
  general?: boolean;
  partners?: User[];
  // Everyone whose entries can be reversed.
  members?: User[];
  revision: number;
  balance?: number | null;
  // Only for those who may.
  reverse?: (reversal: Reversal) => Promise<void>;
}) {
  // #statement/general/ID opens the statement of one partner.
  const [selected, setSelected] = useState<string[]>(() => {
    const id = general && typeof location !== 'undefined' && location.hash.split('/')[2];
    return id ? [decodeURIComponent(id)] : [];
  });
  const [kinds, setKinds] = useState<string[]>([]);
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useStored('statementSort', newestFirst, validOrder(sortable));
  const { by, desc } = sort;
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [reversing, setReversing] = useState<Entry | null>(null);
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ offset: String(offset), ...serverOrder({ by, desc }), options: '1' });
    if (general) {
      query.set('scope', 'general');
      for (const id of selected) query.append('partner', id);
    }
    for (const kind of kinds) query.append('kind', kind);
    setError('');
    api<Page>('/api/statement-page?' + query)
      .then((page) => {
        if (active) setData(page);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [general, selected, kinds, offset, revision, by, desc, attempt]);
  const details = data?.entries.map((row) => row.detail) || [];
  const hasFilament = details.some((d) => d && 'type' in d && d.type === 'filament');
  const names = useNames({
    prints: hasFilament,
    spools:
      hasFilament || details.some((d) => d && 'type' in d && d.type === 'transfer' && d.movement?.kind === 'spool'),
  });
  // Another order or filter starts again from the first page.
  function order(next: ActivityOrder) {
    setSort(next);
    setOffset(0);
  }
  function filterKinds(next: string[]) {
    setKinds(next);
    setOffset(0);
  }
  function filterPartners(next: string[]) {
    setSelected(next);
    setOffset(0);
  }
  const partnerName = (id: string) =>
    [...partners, ...members].find((p) => p.id === id)?.username ||
    data?.balances?.find((b) => b.userId === id)?.username ||
    i18n.t('Partner');
  const chips = [
    ...selected.map((id) => ({
      key: 'partner ' + id,
      label: partnerName(id),
      remove: () => filterPartners(selected.filter((other) => other !== id)),
    })),
    ...kinds.map((kind) => ({
      key: 'source ' + kind,
      label: sourceLabel(kind),
      remove: () => filterKinds(kinds.filter((other) => other !== kind)),
    })),
  ];
  const title = i18n.t(general ? 'General statement' : 'Account activity');
  return (
    <>
      <Panel className="finance-statement">
        <Panel.Header className="finance-card-head">
          <div>
            <Panel.Title>{title}</Panel.Title>
            {!general && <p>{i18n.t('Your expenses, payments and reversals')}</p>}
          </div>
          {!general && (
            <div className="finance-summary">
              <span>{i18n.t('Your balance')}</span>
              <strong>{balance == null ? '—' : <StatementAmount debtCents={balance} />}</strong>
              <p>
                {i18n.t(
                  'Only your side: payments you made, minus your shares of expenses (even ones you paid), filament used from others and purchases.'
                )}
              </p>
            </div>
          )}
        </Panel.Header>
        {error ? (
          <p role="alert">
            {error}{' '}
            <Button size="small" onClick={() => setAttempt((n) => n + 1)}>
              {i18n.t('Try again')}
            </Button>
          </p>
        ) : !data ? (
          <p role="status">{i18n.t('Loading…')}</p>
        ) : (
          <>
            {!!data.balances?.length && (
              <dl className="finance-metrics">
                {data.balances.map((b) => (
                  <div key={b.userId}>
                    <dt>
                      <Person name={b.username} id={b.userId} />
                      <span>
                        {b.count} {i18n.t('entries')}
                      </span>
                    </dt>
                    <dd>
                      <StatementAmount debtCents={b.cents} />
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <FilterBar
              chips={chips}
              onClear={() => {
                setSelected([]);
                filterKinds([]);
              }}
              actions={<PhoneSort sort={sort} setSort={order} />}
            >
              {general && (
                <PersonSelect
                  label={i18n.t('Filter by partner')}
                  placeholder={i18n.t('Partner')}
                  people={partners.filter((p) => !selected.includes(p.id))}
                  value=""
                  pick={(id) => filterPartners([...selected, id])}
                  active={!!selected.length}
                  disabled={partners.every((p) => selected.includes(p.id))}
                />
              )}
              <SourceFilter
                values={data.options?.kind || []}
                selected={kinds}
                add={(kind) => filterKinds([...kinds, kind])}
              />
            </FilterBar>
            <ActivityTable
              entries={data.entries.slice(0, pageSize)}
              general={general}
              sort={sort}
              setSort={order}
              sortable={sortable}
              names={names}
              canReverse={(row) => reversibleParts(row, members).length > 0}
              onReverse={reverse && setReversing}
              empty={chips.length ? i18n.t('No entries match these filters.') : undefined}
            />
            <Pagination offset={offset} hasNext={data.entries.length > pageSize} onChange={setOffset} label={title} />
          </>
        )}
      </Panel>
      {data?.stats && <PrintSummary stats={data.stats} />}
      {reverse && reversing && (
        <ReversalDialog
          entry={reversing}
          name={entryText(reversing, names)}
          parts={reversibleParts(reversing, members)}
          close={() => setReversing(null)}
          submit={reverse}
        />
      )}
    </>
  );
}
