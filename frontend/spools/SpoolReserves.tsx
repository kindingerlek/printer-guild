import { useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Avatar, Person } from '../components/Avatar';
import { Button } from '../components/Button';
import { formatMoney } from '../currency';
import i18n from '../i18n';
import { FreeUse } from './FreeUse';
import { ChartSection, grams, SectionPrints, useEnlarged, type SectionPrint, type Tone } from './SectionChart';
import type { InventorySpool } from './SpoolDialog';
import type { Report } from './SpoolsPage';

type Figures = Pick<Report, 'reserves'> & Partial<Pick<Report, 'usage' | 'consumed'>>;

// What each owner has left of a spool, what they printed from it and what other
// people's prints took, in milligrams. Together they are the owner's area.
export function reserveShares(id: number, report: Figures) {
  return report.reserves
    .filter((r) => r.spool === id)
    .map((r) => {
      const others = new Map<string, { name: string; mg: number }>();
      let own = 0;
      for (const u of report.usage ?? []) {
        if (u.spool !== id || u.owner !== r.owner) continue;
        if (u.consumer === r.owner) own += u.mg;
        else {
          const taken = others.get(u.consumer) ?? { name: u.consumerName, mg: 0 };
          taken.mg += u.mg;
          others.set(u.consumer, taken);
        }
      }
      const taken = Array.from(others.values()).reduce((sum, o) => sum + o.mg, 0);
      return { ...r, own, taken, others, total: r.remaining + own + taken };
    })
    .sort((a, b) => b.total - a.total);
}

const sections: { tone: Tone; label: string; size: (s: Share) => number }[] = [
  { tone: 'left', label: 'Available balance', size: (s) => s.remaining },
  { tone: 'own', label: 'From own share', size: (s) => s.own },
  { tone: 'others', label: 'Used by others', size: (s) => s.taken },
];
type Share = ReturnType<typeof reserveShares>[number];

// Everything someone printed with a spool, from their own share and from those of others.
export function usedBy(person: string, spool: number, usage: Report['usage']) {
  const prints = new Map<string, SectionPrint>();
  let total = 0;
  for (const u of usage) {
    if (u.spool !== spool || u.consumer !== person) continue;
    total += u.mg;
    const print = prints.get(u.job);
    prints.set(u.job, { ...u, mg: u.mg + (print?.mg ?? 0) });
  }
  return { total, prints: [...prints.values()] };
}

function Fact({ label, mg, children }: { label: string; mg: number; children?: ReactNode }) {
  return (
    <span>
      {i18n.t(label)} <strong>{grams(mg)}</strong>
      {children}
    </span>
  );
}

function Detail({
  id,
  share,
  tone,
  left,
  usage,
}: {
  id: string;
  share: Share;
  tone: Tone;
  left: number;
  usage: Report['usage'];
}) {
  const used = usedBy(share.owner, share.spool, usage);
  const taken = usage
    .filter((u) => u.spool === share.spool && u.owner === share.owner && u.consumer !== u.owner)
    .map((u) => ({ ...u, who: u.consumerName }));
  return (
    <div className="section-detail" id={id}>
      <p className="section-facts">
        <Person name={share.ownerName} id={share.owner} />
        {tone === 'left' && (
          <>
            <Fact label="Available balance" mg={share.remaining}>
              {left > share.remaining && ` (${Math.round((100 * share.remaining) / left)}%)`}
            </Fact>
            <Fact label="Initial share" mg={share.initial} />
            <span>
              {i18n.t('Contribution')} {formatMoney(share.paid)}
            </span>
          </>
        )}
        {tone === 'own' && (
          <>
            <Fact label="Total usage" mg={used.total} />
            <Fact label="Initial share" mg={share.initial} />
          </>
        )}
        {tone === 'others' && (
          <>
            <Fact label="Used by others" mg={share.taken} />
            {share.others.size > 1 &&
              Array.from(share.others, ([key, o]) => (
                <span key={key}>
                  {o.name} {grams(o.mg)}
                </span>
              ))}
          </>
        )}
      </p>
      {tone !== 'left' && <SectionPrints prints={tone === 'own' ? used.prints : taken} />}
    </div>
  );
}

export function SpoolReserves({
  id,
  report,
  addExpense,
  spool,
}: {
  id: number;
  report: Figures;
  addExpense?: () => void;
  spool?: InventorySpool;
}) {
  const shares = reserveShares(id, report);
  const shown = shares.filter((s) => s.total > 0);
  const empty = shares.filter((s) => !(s.total > 0));
  const [selected, setSelected] = useState<{ owner: string; tone: Tone }>();
  const detailId = useId();
  const chart = useRef<HTMLUListElement>(null);
  const enlarged = useEnlarged(chart, shown.map((s) => [s.remaining, s.own, s.taken].join()).join());
  const left = shares.reduce((sum, s) => sum + s.remaining, 0);
  const biggest = shown[0]?.total ?? 0;
  const detail = shown.find((s) => s.owner === selected?.owner);
  const free = !!spool?.free && !shares.length;
  return (
    <div className="spool-reserves">
      <div className="filament-costs-heading">
        <strong>
          {i18n.t(free ? 'Consumption by person' : 'Filament reserves')}
          {shares.length > 0 && ' · ' + grams(left)}
        </strong>
        {addExpense && (
          <Button size="small" onClick={addExpense}>
            {i18n.t('Add expense')}
          </Button>
        )}
      </div>
      {free && <FreeUse spool={spool} consumed={report.consumed} />}
      {!free && !shares.length && <p className="finance-caption">{i18n.t('No reserves on this spool.')}</p>}
      {shown.length > 0 && (
        <>
          <ul className="reserve-chart" ref={chart}>
            {shown.map((s) => (
              <li key={s.owner} style={{ flexGrow: s.total }}>
                <span className="reserve-owner">
                  <Avatar name={s.ownerName} id={s.owner} />
                  <span className="chart-name">{s.ownerName}</span>
                </span>
                <div className="reserve-bar" style={{ '--part': s.total / biggest } as CSSProperties}>
                  {sections.map(({ tone, label, size }) => {
                    const open = selected?.owner === s.owner && selected.tone === tone;
                    return (
                      size(s) > 0 && (
                        <ChartSection
                          key={tone}
                          tone={tone}
                          mg={size(s)}
                          name={`${s.ownerName}, ${i18n.t(label)}`}
                          open={open}
                          controls={detailId}
                          toggle={() => setSelected(open ? undefined : { owner: s.owner, tone })}
                        >
                          <strong>{grams(size(s))}</strong>
                          <span className="chart-label">{i18n.t(label)}</span>
                        </ChartSection>
                      )
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
          {detail && selected && sections.some((x) => x.tone === selected.tone && x.size(detail) > 0) && (
            <Detail
              key={selected.owner + selected.tone}
              id={detailId}
              share={detail}
              tone={selected.tone}
              left={left}
              usage={report.usage ?? []}
            />
          )}
          <p className="reserve-legend">
            {sections.map(({ tone, label }) => (
              <span key={tone} className={`reserve-key chart-${tone}`}>
                {i18n.t(label)}
              </span>
            ))}
          </p>
          {enlarged && <p className="finance-caption">{i18n.t('Small areas are enlarged for reading.')}</p>}
        </>
      )}
      {empty.length > 0 && (
        <p className="finance-caption">
          {i18n.t('No balance')}: {empty.map((s) => s.ownerName).join(', ')}
        </p>
      )}
    </div>
  );
}
