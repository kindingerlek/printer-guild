import { useId, useRef, useState } from 'react';
import { Avatar, Person } from '../components/Avatar';
import i18n from '../i18n';
import { ChartSection, grams, SectionPrints, useEnlarged, type SectionPrint } from './SectionChart';
import type { InventorySpool } from './SpoolDialog';
import type { Report } from './SpoolsPage';

type Consumed = NonNullable<Report['consumed']>;
type User = { key: string; id?: string; name: string; mg: number; prints: SectionPrint[] };

// How much each person printed from a spool, the biggest use first.
export function freeShares(id: number, consumed: Consumed = []): User[] {
  const people = new Map<string, User>();
  for (const r of consumed) {
    if (r.spool !== id) continue;
    const key = r.others ? 'others' : (r.consumer ?? 'unknown');
    const person = people.get(key) ?? {
      key,
      id: r.consumer ?? undefined,
      name: r.others ? i18n.t('Other people') : r.consumerName || i18n.t('Not identified'),
      mg: 0,
      prints: [],
    };
    person.mg += r.mg;
    if (r.job) person.prints.push({ job: r.job, mg: r.mg, created: r.created, print: r.print });
    people.set(key, person);
  }
  return [...people.values()].sort((a, b) => b.mg - a.mg);
}

// A spool that is free to use has no shares: who used it, then what is left for anyone.
export function FreeUse({ spool, consumed }: { spool: InventorySpool; consumed?: Consumed }) {
  const people = freeShares(spool.id, consumed);
  const left = Math.round((spool.remaining_weight ?? 0) * 1000);
  const [selected, setSelected] = useState<string>();
  const detailId = useId();
  const chart = useRef<HTMLDivElement>(null);
  const enlarged = useEnlarged(chart, [...people.map((p) => p.mg), left].join());
  const toggle = (key: string) => setSelected(selected === key ? undefined : key);
  const person = people.find((p) => p.key === selected);
  const initial = spool.initial_weight ?? spool.filament.weight;
  if (!people.length && left <= 0) return <p className="finance-caption">{i18n.t('No consumption recorded yet.')}</p>;
  return (
    <>
      <div className="free-chart" ref={chart}>
        {people.map((p) => (
          <ChartSection
            key={p.key}
            tone="own"
            mg={p.mg}
            name={p.name}
            open={selected === p.key}
            controls={detailId}
            toggle={() => toggle(p.key)}
          >
            {p.id && <Avatar name={p.name} id={p.id} />}
            <span className="chart-name">{p.name}</span>
            <strong>({grams(p.mg)})</strong>
          </ChartSection>
        ))}
        {left > 0 && (
          <ChartSection
            tone="left"
            mg={left}
            name={i18n.t('Free filament')}
            open={selected === 'free'}
            controls={detailId}
            toggle={() => toggle('free')}
          >
            <span className="chart-name">{i18n.t('Free filament')}</span>
            <strong>({grams(left)})</strong>
          </ChartSection>
        )}
      </div>
      {person && (
        <div className="section-detail" id={detailId}>
          <p className="section-facts">
            {person.id ? <Person name={person.name} id={person.id} /> : <span>{person.name}</span>}
            <span>
              {i18n.t('Consumption')} <strong>{grams(person.mg)}</strong>
            </span>
          </p>
          <SectionPrints key={person.key} prints={person.prints} />
        </div>
      )}
      {selected === 'free' && left > 0 && (
        <div className="section-detail" id={detailId}>
          <p className="section-facts">
            <span>
              {i18n.t('Free filament')} <strong>{grams(left)}</strong>
            </span>
            {initial != null && (
              <span>
                {i18n.t('Initial weight (g)')} {initial.toLocaleString(i18n.language)}
              </span>
            )}
          </p>
        </div>
      )}
      {enlarged && <p className="finance-caption">{i18n.t('Small areas are enlarged for reading.')}</p>}
    </>
  );
}
