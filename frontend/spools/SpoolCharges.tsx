import type { ReactNode } from 'react';
import { Person } from '../components/Avatar';
import { DateTime } from '../components/DateTime';
import { Panel } from '../components/Panel';
import { SortButton, type Sort } from '../components/SortHeader';
import { SortPicker } from '../components/SortPicker';
import { Hint } from '../components/Tooltip';
import { formatMoney as money } from '../currency';
import { Pagination } from '../finance/StatementEntries';
import { pageSize } from '../finance/types';
import i18n from '../i18n';
import { may } from '../permissions';
import { ItemLink, SpoolName, type Spools } from './ChargeParts';
import {
  chargeHint,
  columns,
  costHint,
  grams,
  numeric,
  startsDesc,
  type Charge,
  type ChargeView,
  type Column,
} from './charges';

// What shares a column, one per line.
const headings: Column[][] = [['date'], ['spool'], ['print'], ['consumer', 'owner'], ['grams'], ['cost', 'charge']];
// One of the two values in a column, saying which one it is.
function PairLine({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <span data-label={label}>
      <Hint className="charge-value" text={hint}>
        {children}
      </Hint>
    </span>
  );
}

export function SpoolCharges({
  found,
  view,
  change,
  ...spools
}: Spools & { found: Charge[]; view: ChargeView; change: (next: Partial<ChargeView>) => void }) {
  const sort: Sort<Column> = { by: view.sort, desc: view.desc };
  const setSort = (next: Sort<Column>) => change({ sort: next.by, desc: next.desc });
  const start = Math.min(view.offset, Math.max(0, Math.ceil(found.length / pageSize) - 1) * pageSize);
  const sum = (value: (r: Charge) => number) => found.reduce((total, r) => total + value(r), 0);
  const label = Object.fromEntries(columns.map(([id, name]) => [id, i18n.t(name)])) as Record<Column, string>;
  return (
    <Panel>
      <Panel.Header>
        <Panel.Title>{i18n.t('Original charges by owner')}</Panel.Title>
      </Panel.Header>
      <SortPicker
        columns={columns.map(([by]) => ({ by, label: label[by], startsDesc: startsDesc(by) }))}
        sort={sort}
        setSort={setSort}
      />
      <div className="table-wrap">
        <table className="table finance-table charges-table" role="table">
          <thead role="rowgroup">
            <tr role="row">
              {headings.map((ids) => (
                <th
                  key={ids[0]}
                  role="columnheader"
                  className={numeric.includes(ids[0]) ? 'num' : undefined}
                  aria-sort={ids.includes(sort.by) ? (sort.desc ? 'descending' : 'ascending') : undefined}
                >
                  {ids.map((id) => (
                    <SortButton
                      key={id}
                      by={id}
                      label={label[id]}
                      sort={sort}
                      setSort={setSort}
                      startsDesc={startsDesc(id)}
                      paired={ids.length > 1}
                    />
                  ))}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {found.slice(start, start + pageSize).map((r) => {
              return (
                <tr role="row" key={JSON.stringify([r.job, r.spool, r.owner])}>
                  <td role="cell" data-label={label.date}>
                    <DateTime value={r.created} />
                  </td>
                  <td role="cell" data-label={label.spool}>
                    <SpoolName id={r.spool} {...spools} />
                  </td>
                  <td role="cell" data-label={label.print}>
                    <span className="charge-item">
                      <Hint text={r.print?.file || ''}>
                        {r.print?.listed ? (
                          <ItemLink to={`#jobs/print/${encodeURIComponent(r.job)}`}>{r.title}</ItemLink>
                        ) : (
                          r.title
                        )}
                      </Hint>
                      <small>
                        {r.print?.printer}
                        {r.request && may('requests:view', r.print?.own ? 'own' : 'all') && (
                          <>
                            {r.print?.printer && ' · '}
                            <ItemLink to={`#request/${encodeURIComponent(r.request)}`}>
                              {i18n.t('Request')} v{r.version}
                            </ItemLink>
                          </>
                        )}
                      </small>
                    </span>
                  </td>
                  <td role="cell" className="charge-pair">
                    <PairLine label={label.consumer} hint={i18n.t('Consumer hint')}>
                      <Person name={r.consumerName} id={r.consumer} />
                    </PairLine>
                    <PairLine label={label.owner} hint={i18n.t('Reserve owner hint')}>
                      <Person name={r.ownerName} id={r.owner} />
                    </PairLine>
                  </td>
                  <td role="cell" className="num" data-label={label.grams}>
                    {grams(r.mg)}
                  </td>
                  <td role="cell" className="charge-pair num">
                    <PairLine label={label.cost} hint={i18n.t(r.free ? 'Not charged hint' : 'Print cost hint')}>
                      {r.free ? i18n.t('No charge') : money(r.cents)}
                    </PairLine>
                    <PairLine
                      label={label.charge}
                      hint={
                        r.free
                          ? i18n.t('Not charged hint')
                          : i18n.t(r.owner === r.consumer ? 'Own filament hint' : 'Print charge hint')
                      }
                    >
                      {r.free ? i18n.t('No charge') : money(r.charge)}
                    </PairLine>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {found.length > 1 && (
            <tfoot role="rowgroup">
              <tr role="row">
                <th role="rowheader" colSpan={4}>
                  {i18n.t('Total')}
                </th>
                <td role="cell" className="num" data-label={label.grams}>
                  {grams(sum((r) => r.mg))}
                </td>
                <td role="cell" className="charge-pair num">
                  <PairLine label={label.cost} hint={costHint('list')}>
                    {money(sum((r) => r.cents))}
                  </PairLine>
                  <PairLine label={label.charge} hint={chargeHint('list')}>
                    {money(sum((r) => r.charge))}
                  </PairLine>
                </td>
              </tr>
            </tfoot>
          )}
        </table>
        {!found.length && <p className="table-empty">{i18n.t('No charges match these filters.')}</p>}
      </div>
      {found.length > pageSize && (
        <Pagination
          label={i18n.t('Charge pages')}
          offset={start}
          hasNext={start + pageSize < found.length}
          onChange={(offset) => change({ offset })}
        />
      )}
    </Panel>
  );
}
