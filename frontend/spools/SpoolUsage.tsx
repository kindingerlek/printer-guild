import { useState } from 'react';
import { Avatar } from '../components/Avatar';
import { FilterBar, type FilterChip } from '../components/FilterBar';
import { Select, type SelectOption } from '../components/Select';
import i18n from '../i18n';
import { may } from '../permissions';
import type { Spools } from './ChargeParts';
import {
  describeCharges,
  everyCharge,
  findCharges,
  periods,
  type ChargeView,
  type Period,
  type Usage,
} from './charges';
import { ConsumptionSummary } from './ConsumptionSummary';
import { FilamentColor } from './FilamentInventory';
import { SpoolCharges } from './SpoolCharges';

// Kept while the app is open, so coming back from a print or a spool finds the same rows.
let lastView = everyCharge;

function Choice({
  label,
  all,
  value,
  options,
  pick,
}: {
  label: string;
  all: string;
  value: string;
  options: Map<string, SelectOption>;
  pick: (value: string) => void;
}) {
  if (options.size < 2 && !value) return null;
  const sorted = [...options.values()].sort((a, b) => a.text.localeCompare(b.text, i18n.language, { numeric: true }));
  return (
    <Select
      label={i18n.t(label)}
      options={[{ id: '', text: i18n.t(all) }, ...sorted]}
      value={value}
      pick={pick}
      active={!!value}
    />
  );
}

const person = (id: string, name: string): SelectOption => ({ id, text: name, icon: <Avatar id={id} name={name} /> });

// Who used which filament and what it cost: added up, then one by one, under the same filters.
export function SpoolUsage({ usage, ...spools }: Spools & { usage: Usage[] }) {
  const { rolls } = spools;
  const [view, setView] = useState(lastView);
  function change(next: Partial<ChargeView>) {
    lastView = { ...view, offset: 0, ...next };
    setView(lastView);
  }
  const all = describeCharges(usage, rolls);
  const found = findCharges(all, view);
  const colors = new Map(rolls.map((s) => [s.id, s.filament]));
  const choices = {
    spool: new Map(
      all.map((r) => {
        const filament = colors.get(r.spool);
        const text = [r.roll, '#' + r.spool].filter(Boolean).join(' · ');
        const icon = filament && <FilamentColor filament={filament} />;
        return [String(r.spool), { id: String(r.spool), text, icon }];
      })
    ),
    consumer: new Map(all.map((r) => [r.consumer, person(r.consumer, r.consumerName)])),
    owner: new Map(all.map((r) => [r.owner, person(r.owner, r.ownerName)])),
  };
  const chips: FilterChip[] = [
    ...(
      [
        ['spool', 'Spool'],
        ['consumer', 'Consumer'],
        ['owner', 'Reserve owner'],
      ] as const
    )
      .filter(([key]) => view[key])
      .map(([key, label]) => ({
        key,
        label: `${i18n.t(label)}: ${choices[key].get(view[key])?.text ?? view[key]}`,
        remove: () => change({ [key]: '' }),
      })),
    ...(view.period === 'all'
      ? []
      : [{ key: 'period', label: i18n.t(periods[view.period]), remove: () => change({ period: 'all' }) }]),
  ];
  // Its own filter only marks the row, so another one can be picked. Without access to
  // everyone's costs, other people's use is known just in part and isn't added up.
  const added = findCharges(all, { ...view, [view.by]: '' }).filter((r) => may('costs:view', 'all') || r.print?.own);
  return (
    <>
      <FilterBar
        search={{
          value: view.query,
          onChange: (query) => change({ query }),
          label: i18n.t('Search spools, prints and people'),
        }}
        chips={chips}
        onClear={() => change({ ...everyCharge, sort: view.sort, desc: view.desc, by: view.by, sum: view.sum })}
        count={found.length}
      >
        <Choice
          label="Spool"
          all="All spools"
          value={view.spool}
          options={choices.spool}
          pick={(spool) => change({ spool })}
        />
        <Choice
          label="Consumer"
          all="All consumers"
          value={view.consumer}
          options={choices.consumer}
          pick={(consumer) => change({ consumer })}
        />
        <Choice
          label="Reserve owner"
          all="All owners"
          value={view.owner}
          options={choices.owner}
          pick={(owner) => change({ owner })}
        />
        <Select
          label={i18n.t('Period')}
          options={(['all', '7', '30', 'month', 'year'] as Period[]).map((id) => ({ id, text: i18n.t(periods[id]) }))}
          value={view.period}
          pick={(period) => change({ period })}
          active={view.period !== 'all'}
        />
      </FilterBar>
      <ConsumptionSummary rows={added} view={view} change={change} {...spools} />
      <SpoolCharges found={found} view={view} change={change} {...spools} />
    </>
  );
}
