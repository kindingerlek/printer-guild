import { Person } from '../components/Avatar';
import { SpoolFacts } from './SpoolFacts';
import { useState } from 'react';
import type { User } from '../types';
import { Button } from '../components/Button';
import { DateTime } from '../components/DateTime';
import { compareValues, SortHeader, type Sort } from '../components/SortHeader';
import { SortPicker } from '../components/SortPicker';
import { useInlineFields } from './useInlineFields';
import { api } from '../api';
import { formatMoney } from '../currency';
import i18n from '../i18n';
import { DetailSections } from './DetailSections';
import { SpoolDialog, spoolFields, type InventorySpool } from './SpoolDialog';
import type { Report } from './SpoolsPage';
import { SpoolReserves } from './SpoolReserves';
import { Markdown } from '../richtext/Markdown';

type Figures = Pick<Report, 'reserves' | 'totals' | 'expenses' | 'contributions'> &
  Partial<Pick<Report, 'usage' | 'consumed'>>;
// The address to open, when what was typed is a link.
export function linkOf(text = '') {
  const typed = /^www\./i.test(text) ? `https://${text}` : text;
  if (!/^https?:\/\/\S+$/i.test(typed) || !URL.canParse(typed)) return null;
  return new URL(typed);
}
export function PurchasePlace({ text }: { text?: string }) {
  const link = linkOf(text);
  return link ? (
    <a className="purchase-link" href={link.href} target="_blank" rel="noopener noreferrer">
      {i18n.t('Open {{site}}', { site: link.hostname.replace(/^www\./, '') })}
    </a>
  ) : null;
}
const number = (n: number) => n.toLocaleString(i18n.language, { maximumFractionDigits: 4 });

type CostColumn = 'name' | 'paid' | 'mg' | 'material' | 'expenses' | 'total';
const columns: [CostColumn, string][] = [
  ['name', 'Partner'],
  ['paid', 'Contribution'],
  ['mg', 'Consumed (g)'],
  ['material', 'Material cost'],
  ['expenses', 'Allocated expenses'],
  ['total', 'Total spent'],
];

type ContributionProps = { spool: InventorySpool; report: Figures; users: User[]; reload: () => void };
function PartnerCosts({ spool, report, users, reload }: ContributionProps) {
  const id = spool.id;
  const [adding, setAdding] = useState(false);
  const [sent, setSent] = useState(false);
  const [sort, setSort] = useState<Sort<CostColumn>>({ by: 'name', desc: false });
  const summary = report.contributions?.find((r) => r.spool === id);
  const members = new Map<string, { name: string; paid: number; mg: number; material: number; expenses: number }>();
  function member(key: string, name: string) {
    if (!members.has(key)) members.set(key, { name, paid: 0, mg: 0, material: 0, expenses: 0 });
    return members.get(key)!;
  }
  for (const r of report.reserves) if (r.spool === id) member(r.owner, r.ownerName).paid += r.paid;
  for (const r of report.totals)
    if (r.spool === id) {
      const m = member(r.consumer, r.consumerName);
      m.mg += r.mg;
      m.material += r.cents;
    }
  for (const r of report.expenses ?? []) if (r.spool === id) member(r.member, r.memberName).expenses += r.cents;
  const rows = Array.from(members, ([key, m]) => [key, { ...m, total: m.material + m.expenses }] as const).sort(
    ([, a], [, b]) => compareValues(a[sort.by], b[sort.by], sort.desc)
  );
  return (
    <div className="filament-costs">
      <div className="filament-costs-heading">
        <strong>{i18n.t('Contributions and spending by partner')}</strong>
        {!adding && (
          <Button
            size="small"
            disabled={!users.length || spool.free}
            onClick={() => {
              setSent(false);
              setAdding(true);
            }}
          >
            {i18n.t('Add contributions')}
          </Button>
        )}
      </div>
      {spool.free && (
        <p className="finance-caption">
          {i18n.t('This spool is free to use. It has no shares, and nobody owes anything for printing with it.')}
        </p>
      )}
      {sent && <p role="status">{i18n.t('Sent to the owners. Follow it under Statement → Ownership transfers.')}</p>}
      {adding && (
        <SpoolDialog
          users={users}
          link={spool}
          existing={summary}
          current={report.reserves.filter((r) => r.spool === id)}
          close={() => setAdding(false)}
          registered={(_id, waiting) => {
            setAdding(false);
            setSent(!!waiting);
            reload();
          }}
        />
      )}
      {adding ? null : !members.size ? (
        <p className="finance-caption">{i18n.t('No contributions or spending yet.')}</p>
      ) : (
        <>
          {rows.length > 1 && (
            <SortPicker
              columns={columns.map(([by, label]) => ({ by, label: i18n.t(label), startsDesc: by !== 'name' }))}
              sort={sort}
              setSort={setSort}
            />
          )}
          <div className="table-wrap">
            <table className="table finance-table">
              <thead>
                <tr>
                  {columns.map(([by, label]) => (
                    <SortHeader
                      key={by}
                      by={by}
                      label={i18n.t(label)}
                      sort={sort}
                      setSort={setSort}
                      startsDesc={by !== 'name'}
                      numeric={by !== 'name'}
                    />
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(([key, m]) => (
                  <tr key={key}>
                    {columns.map(([by, label]) => (
                      <td key={by} data-label={i18n.t(label)} className={by === 'name' ? undefined : 'num'}>
                        {by === 'name' ? (
                          <Person name={m.name} id={key} />
                        ) : by === 'mg' ? (
                          number(m.mg / 1000)
                        ) : (
                          formatMoney(m[by])
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

// What is left of a spool, for the line with its name.
export function SpoolStock({ spool }: { spool: InventorySpool }) {
  const initial = spool.initial_weight ?? spool.filament.weight;
  const remaining = spool.remaining_weight;
  return (
    <div className="spool-stock">
      {initial != null && initial > 0 && remaining != null && (
        <progress aria-label={i18n.t('Remaining weight (g)')} value={remaining} max={initial} />
      )}
      <span>
        {remaining != null ? number(remaining) : '—'}
        {initial != null && ' / ' + number(initial)} g
      </span>
    </div>
  );
}

// For people who don't manage the inventory, and for spools that left it, which come without `spool`.
export function SpoolSummary({
  id,
  report,
  addExpense,
  spool,
  saved,
  repriced,
}: {
  id: number;
  report: Figures;
  addExpense?: () => void;
  spool?: InventorySpool;
  saved?: (updated: InventorySpool) => void;
  repriced?: () => void;
}) {
  const initial = spool?.initial_weight ?? spool?.filament.weight;
  return (
    <section id="spool-details" className="filament-panel" aria-label={i18n.t('Spool details') + ' #' + id}>
      <DetailSections
        kind="spool"
        id={id}
        sections={[
          ...(spool && saved
            ? [
                {
                  id: 'general',
                  label: 'General information',
                  content: (
                    <>
                      <SpoolFacts spool={spool} saved={saved} repriced={repriced} />
                      <dl className="filament-properties">
                        {(
                          [
                            ['Remaining weight (g)', spool.remaining_weight != null && number(spool.remaining_weight)],
                            ['Initial weight (g)', initial != null && number(initial)],
                            ['Location', spool.location],
                          ] as const
                        ).map(([label, value]) => (
                          <div key={label}>
                            <dt>{i18n.t(label)}</dt>
                            <dd>{value || '—'}</dd>
                          </div>
                        ))}
                      </dl>
                    </>
                  ),
                },
              ]
            : []),
          {
            id: 'usage',
            label: 'Consumption and shares',
            content: <SpoolReserves id={id} report={report} addExpense={addExpense} spool={spool} />,
          },
        ]}
      />
    </section>
  );
}

export function SpoolDetails({
  spool,
  report,
  saved,
  users,
  buyers = users,
  locations = [],
  reload,
  addExpense,
}: ContributionProps & {
  addExpense?: () => void;
  buyers?: User[];
  locations?: (string | undefined)[]; // those in the inventory
  saved: (updated: InventorySpool) => void;
}) {
  const f = spool.filament;
  const initial = spool.initial_weight ?? f.weight;
  const remaining = spool.remaining_weight;
  const original = spoolFields(spool);
  const { editable } = useInlineFields(original, async (key, value) => {
    saved(
      await api<InventorySpool>('/api/spoolman/spools/' + spool.id, 'PATCH', { ...original, [key]: value, original })
    );
  });
  const fields = [
    ['initialWeight', 'Initial weight (g)', 'number', initial],
    ['remainingWeight', 'Remaining weight (g)', 'number', remaining],
    ['spoolWeight', 'Empty spool weight (g)', 'number', spool.spool_weight ?? f.spool_weight],
    ['location', 'Location', 'text', spool.location],
    ['firstUsed', 'First used', 'date', spool.first_used],
    ['lastUsed', 'Last used', 'date', spool.last_used],
    ['lotNumber', 'Lot number', 'text', spool.lot_nr],
    ['purchase', 'Where it was bought', 'text', spool.purchase],
    ['comment', 'Notes', 'textarea', spool.comment],
  ] as const;
  const general = (
    <>
      <SpoolFacts spool={spool} buyers={buyers} saved={saved} repriced={reload}>
        {!spool.free && (
          <div>
            <span>{i18n.t('Total contributions')}</span>
            <strong>
              {formatMoney(report.reserves.filter((r) => r.spool === spool.id).reduce((sum, r) => sum + r.paid, 0))}
            </strong>
          </div>
        )}
      </SpoolFacts>
      <dl className="filament-properties">
        {fields.map(([key, label, type, value]) => (
          <div key={key} className={key === 'comment' || key === 'purchase' ? 'filament-wide' : ''}>
            <dt>{i18n.t(label)}</dt>
            <dd>
              {editable(
                key,
                label,
                typeof value === 'number' ? (
                  number(value)
                ) : type === 'date' && value ? (
                  <DateTime value={value.slice(0, 10)} />
                ) : type === 'textarea' && value ? (
                  <Markdown text={value} />
                ) : (
                  value
                ),
                type,
                key === 'purchase' ? { maxLength: 1000 } : key === 'location' ? { known: locations } : undefined
              )}
              {key === 'purchase' && <PurchasePlace text={spool.purchase} />}
            </dd>
          </div>
        ))}
      </dl>
      <p className="finance-caption">
        {i18n.t('Weights and other details do not change contributions or past usage. The price does.')}
      </p>
    </>
  );
  const usage = (
    <>
      <SpoolReserves id={spool.id} report={report} addExpense={addExpense} spool={spool} />
      <PartnerCosts spool={spool} report={report} users={users} reload={reload} />
    </>
  );
  return (
    <section id="spool-details" className="filament-panel" aria-label={i18n.t('Spool details') + ' #' + spool.id}>
      <DetailSections
        kind="spool"
        id={spool.id}
        sections={[
          { id: 'general', label: 'General information', content: general },
          { id: 'usage', label: 'Consumption and shares', content: usage },
        ]}
      />
    </section>
  );
}
