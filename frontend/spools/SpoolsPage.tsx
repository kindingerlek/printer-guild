import { FilterBar } from '../components/FilterBar';
import { PageHeader } from '../components/PageHeader';
import { Select } from '../components/Select';
import { compareValues } from '../components/SortHeader';
import { useStored } from '../components/useStored';
import { everySpool, findSpools, inventoryOrders, type InventoryOrder } from './inventory';
import { FilamentInventory } from './FilamentInventory';
import { PendingUsage } from './PendingUsage';
import { SpoolUsage } from './SpoolUsage';
import { SpoolDetails, SpoolStock, SpoolSummary } from './SpoolDetails';
import { ExpenseDialog } from '../finance/ExpenseDialog';
import { ExpenseHistory } from '../finance/ExpenseHistory';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { SectionTabs } from '../components/SettingsTabs';
import { SpoolDialog, type InventorySpool } from './SpoolDialog';
import { useEffect, useRef, useState } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { may } from '../permissions';
import type { User } from '../types';
import { Panel } from '../components/Panel';
import { useCurrency } from '../currency';

type Total = { spool: number; consumer: string; consumerName: string; mg: number; cents: number };
export type Report = {
  contributions?: { spool: number; revision: number; shares: number | null; cents: number }[];
  expenses?: { spool: number; member: string; memberName: string; cents: number }[];
  reserves: {
    spool: number;
    owner: string;
    ownerName: string;
    paid: number;
    initial: number;
    capacity: number;
    remaining: number;
  }[];
  totals: Total[];
  usage: (Total & {
    job: string;
    owner: string;
    ownerName: string;
    created: number;
    request?: string;
    version?: number;
    // Missing on someone else's print; without a title once it's gone from the log.
    print?: { title?: string; file?: string; printer?: string; own: boolean; listed: boolean };
    free?: boolean; // closed without charging anyone
    partner?: boolean; // whether the consumer has a statement
  })[];
  // What was printed with the spools that are free to use. Who sees only their own
  // costs gets everyone else's as one amount, with `others`.
  consumed?: {
    spool: number;
    mg: number;
    others?: boolean;
    job?: string;
    consumer?: string | null; // null while nobody said who the print was for
    consumerName?: string;
    created?: number;
    print?: Report['usage'][number]['print'];
  }[];
  pending: {
    job: string;
    spool: number;
    grams: number;
    consumer?: string;
    consumerName?: string;
    matches?: string[]; // requests that asked for this print
    print?: {
      item: string;
      file: string;
      printer: string;
      startedAt: number;
      endedAt?: number;
      seconds?: number;
      outcome: string;
      library?: { id: string; version: number } | null;
      request?: { id: string; title: string; version: number; fileName: string } | null;
    } | null;
  }[];
  requests: {
    id: string;
    title: string;
    version: number;
    owner_id?: string;
    ownerName: string;
    fileName: string;
    created: number;
  }[];
};

type Section = 'filaments' | 'usage' | 'expenses';
const sectionFromHash = () => (typeof location === 'undefined' ? '' : location.hash.slice(1).split('/')[1]) || '';
// #spools/filaments/4 opens that spool.
const spoolFromHash = () => {
  const id = typeof location === 'undefined' ? undefined : /^#spools\/filaments\/(\d+)$/.exec(location.hash)?.[1];
  return id && 'spool-' + id;
};

export function SpoolsPage() {
  const admin = may('costs:spools'),
    stock = admin && may('inventory:manage'),
    canRegister = may('spools:register'),
    canExpense = may('costs:expenses');
  const [view, setView] = useState(everySpool);
  const [order, setOrder] = useStored<InventoryOrder>('spoolOrder', 'name', (value) => value in inventoryOrders);
  const [section, setSection] = useState(sectionFromHash);
  useEffect(() => {
    const route = () => {
      setSection(sectionFromHash());
      const linked = spoolFromHash();
      if (linked) {
        setView(everySpool); // so that it is on the list
        setExpanded(linked);
      }
    };
    window.addEventListener('hashchange', route);
    return () => window.removeEventListener('hashchange', route);
  }, []);
  const newSpool = useRef<number | undefined>(undefined);
  const [expanded, setExpanded] = useState(spoolFromHash);
  function disclosure(row: string) {
    return {
      'aria-expanded': expanded === row,
      'aria-controls': expanded === row ? 'spool-details' : undefined,
      onClick: () => setExpanded((current) => (current === row ? undefined : row)),
    };
  }
  const [expense, setExpense] = useState<string>();
  useCurrency();
  const [buyers, setBuyers] = useState<User[]>([]);
  const users = buyers.filter((u) => u.partner);
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision((value) => value + 1);
  const [usersError, setUsersError] = useState('');
  useEffect(() => {
    if (!admin && !canRegister) return;
    let active = true;
    // Without the ownership of spools there are no shares to give, only a buyer to name.
    api<User[]>(admin ? '/api/members' : '/api/spoolman/buyers')
      .then((list) => {
        if (active) setBuyers(list);
      })
      .catch((e: Error) => {
        if (active) setUsersError(e.message);
      });
    return () => {
      active = false;
    };
  }, [admin, canRegister]);
  const [dialog, setDialog] = useState<{ preset?: InventorySpool['filament'] }>();
  const [inventory, setInventory] = useState<InventorySpool[]>([]);
  const [rolls, setRolls] = useState<InventorySpool[]>([]);
  const [inventoryLoaded, setInventoryLoaded] = useState(false);
  const [inventoryError, setInventoryError] = useState('');
  useEffect(() => {
    let active = true;
    let version = 0;
    function refresh() {
      const current = ++version;
      api<{ configured: boolean; spools: InventorySpool[] }>('/api/spool-accounts/spools')
        .then((result) => {
          if (!active || current !== version) return;
          setRolls(result.spools);
          setInventory(result.spools.filter((s) => !s.archived && !s.hidden));
          setInventoryLoaded(result.configured);
          setInventoryError(result.configured ? '' : i18n.t('Spoolman is not configured'));
        })
        .catch((e) => {
          if (active && current === version) setInventoryError(e.message);
        });
    }
    refresh();
    window.addEventListener('hub:spoolman-change', refresh);
    return () => {
      window.removeEventListener('hub:spoolman-change', refresh);
      active = false;
    };
  }, [revision]);
  const [report, setReport] = useState<Report>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<Report>('/api/spool-accounts')
      .then((data) => {
        if (active) {
          setReport(data);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [revision]);
  function details(id: number, data: Report, spool?: InventorySpool) {
    const addExpense = canExpense ? () => setExpense(String(id)) : undefined;
    const saved = (updated: InventorySpool) =>
      setInventory((list) => list.map((item) => (item.id === updated.id ? updated : item)));
    if (!stock || !spool)
      return (
        <SpoolSummary id={id} report={data} addExpense={addExpense} spool={spool} saved={saved} repriced={reload} />
      );
    return (
      <SpoolDetails
        spool={spool}
        report={data}
        buyers={users.length ? users : buyers.filter((u) => u.role !== 'viewer')}
        users={users}
        locations={inventory.map((s) => s.location)}
        reload={reload}
        addExpense={addExpense}
        saved={saved}
      />
    );
  }
  async function save(body: object) {
    setBusy(true);
    setError('');
    try {
      await api('/api/spool-accounts', 'POST', body);
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const pending = admin ? (report?.pending.length ?? 0) : 0;
  const tabs: [Section, string][] = [
    ['filaments', 'Filaments'],
    ['usage', pending ? `${i18n.t('Consumption')} (${pending})` : 'Consumption'],
    ['expenses', 'Expenses'],
  ];
  // Archived spools, or all of them while Spoolman is away, still hold reserves.
  const others =
    report && (inventoryLoaded || inventoryError)
      ? Array.from(new Set(report.reserves.filter((r) => r.remaining > 0).map((r) => r.spool))).filter(
          (id) => !inventory.some((s) => s.id === id)
        )
      : [];
  const shown = findSpools(inventory, view, order);
  const choice = (
    key: 'material' | 'location',
    label: string,
    all: string,
    value: (s: InventorySpool) => string | undefined
  ) => {
    const found = [...new Set(inventory.map(value).filter((text): text is string => !!text))];
    if (found.length < 2 && !view[key]) return null;
    return (
      <Select
        label={i18n.t(label)}
        value={view[key]}
        pick={(id) => setView({ ...view, [key]: id })}
        active={!!view[key]}
        options={[
          { id: '', text: i18n.t(all) },
          ...found.sort((a, b) => compareValues(a, b)).map((text) => ({ id: text, text })),
        ]}
      />
    );
  };
  const tab = (tabs.find(([id]) => id === section) ?? tabs[0])[0];
  return (
    <>
      <PageHeader
        title={i18n.t('Spools')}
        description={i18n.t('Track filament reserves, consumption and charges by owner.')}
        actions={
          canRegister && (
            <Button
              variant="primary"
              disabled={busy || !!inventoryError || !buyers.length}
              onClick={() => setDialog({})}
            >
              {i18n.t('Register spool')}
            </Button>
          )
        }
        tabs={<SectionTabs current={tab} tabs={tabs} label="Spool sections" hrefFor={(id) => `#spools/${id}`} />}
      />
      {expense && (
        <ExpenseDialog
          initial={{ kind: 'spool', id: expense }}
          close={() => setExpense(undefined)}
          registered={() => {
            setExpense(undefined);
            reload();
          }}
        />
      )}
      {admin && !users.length && !usersError && report && (
        <p className="finance-caption">{i18n.t('To share costs, mark partners in Settings → Users.')}</p>
      )}
      {usersError && <p role="alert">{usersError}</p>}
      {!report && !error && <p role="status">{i18n.t('Loading…')}</p>}
      {error && <p role="alert">{error}</p>}
      {canRegister && dialog && (
        <SpoolDialog
          {...dialog}
          users={users}
          buyers={buyers}
          locations={inventory.map((s) => s.location)}
          close={() => setDialog(undefined)}
          registered={(id) => {
            if (id) {
              newSpool.current = id;
              setView(everySpool);
              setExpanded('spool-' + id);
              if (tab !== 'filaments') location.hash = '#spools/filaments';
            }
            setDialog(undefined);
            reload();
          }}
        />
      )}
      {inventoryError && <p role="alert">{inventoryError}</p>}
      {tab === 'filaments' && report && inventoryLoaded && !inventoryError && !inventory.length && !others.length && (
        <p className="finance-caption">{i18n.t('No spools in stock yet.')}</p>
      )}
      {tab === 'filaments' && report && inventory.length > 1 && (
        <FilterBar
          search={{
            value: view.query,
            onChange: (query) => setView({ ...view, query }),
            label: i18n.t('Search filaments, spools and locations'),
          }}
          chips={(['material', 'location'] as const)
            .filter((key) => view[key])
            .map((key) => ({ key, label: view[key], remove: () => setView({ ...view, [key]: '' }) }))}
          onClear={() => setView(everySpool)}
          count={shown.length}
        >
          {choice('material', 'Material', 'All materials', (s) => s.filament.material)}
          {choice('location', 'Location', 'All locations', (s) => s.location)}
          <Select<InventoryOrder>
            label={i18n.t('Sort by')}
            value={order}
            pick={setOrder}
            options={(Object.keys(inventoryOrders) as InventoryOrder[]).map((id) => ({
              id,
              text: i18n.t(inventoryOrders[id]),
            }))}
          />
        </FilterBar>
      )}
      {tab === 'filaments' && report && inventory.length > 0 && !shown.length && (
        <div className="table-wrap">
          <p className="table-empty">{i18n.t('No spools match these filters.')}</p>
        </div>
      )}
      {tab === 'filaments' && report && shown.length > 0 && (
        <Panel>
          <Panel.Header>
            <Panel.Title>{i18n.t('Filaments')} · Spoolman</Panel.Title>
          </Panel.Header>
          <FilamentInventory
            inventory={shown}
            saved={
              stock
                ? (filament) =>
                    setInventory((list) =>
                      list.map((item) => (item.filament.id === filament.id ? { ...item, filament } : item))
                    )
                : undefined
            }
            add={canRegister && buyers.length ? (preset) => setDialog({ preset }) : undefined}
          >
            {(s) => {
              const row = 'spool-' + s.id;

              return (
                <div key={row}>
                  <div className="finance-debt-row inventory-row" data-link={`#spools/filaments/${s.id}`}>
                    <button
                      type="button"
                      className="inventory-details"
                      ref={(node) => {
                        if (node && newSpool.current === s.id) {
                          newSpool.current = undefined;
                          node.focus({ preventScroll: true });
                          node.scrollIntoView({ block: 'nearest' });
                        }
                      }}
                      {...disclosure(row)}
                    >
                      <strong>{i18n.t('Spool number', { id: s.id })}</strong>
                      {s.location && <small className="finance-caption">{s.location}</small>}
                    </button>
                    {(s.private || s.free) && (
                      <span className="spool-badges">
                        {s.private && <Badge>{i18n.t('Private')}</Badge>}
                        {s.free && <Badge tone="ok">{i18n.t('Free to use')}</Badge>}
                      </span>
                    )}
                    <SpoolStock spool={s} />
                  </div>
                  {expanded === row && details(s.id, report, s)}
                </div>
              );
            }}
          </FilamentInventory>
        </Panel>
      )}
      {tab === 'filaments' && report && others.length > 0 && (
        <Panel>
          <Panel.Header>
            <Panel.Title>{i18n.t('Other spools with reserves')}</Panel.Title>
          </Panel.Header>
          {others.map((id) => {
            const row = 'spool-' + id;
            return (
              <div key={id}>
                <div className="finance-debt-row inventory-row" data-link={`#spools/filaments/${id}`}>
                  <button type="button" className="inventory-details" {...disclosure(row)}>
                    <strong>{i18n.t('Spool number', { id })}</strong>
                  </button>
                </div>
                {expanded === row && details(id, report)}
              </div>
            );
          })}
        </Panel>
      )}
      {tab === 'usage' && report && !pending && !report.totals.length && !report.usage.length && (
        <p className="finance-caption">{i18n.t('No consumption recorded yet.')}</p>
      )}
      {tab === 'usage' && report && pending > 0 && (
        <Panel>
          <Panel.Header>
            <Panel.Title>{i18n.t('Confirmed usage awaiting assignment')}</Panel.Title>
          </Panel.Header>
          <Panel.Description>
            {i18n.t('Say who used the filament of prints that have no linked request.')}
          </Panel.Description>
          {report.pending.map((p) => (
            <PendingUsage
              key={p.job + ':' + p.spool}
              usage={p}
              spool={inventory.find((s) => s.id === p.spool)}
              requests={report.requests}
              users={users}
              busy={busy}
              confirm={(assignment) => void save({ action: 'close', job: p.job, spool: p.spool, ...assignment })}
            />
          ))}
        </Panel>
      )}
      {tab === 'usage' && !!report?.usage.length && (
        <SpoolUsage
          usage={report.usage}
          rolls={rolls}
          listed={(id) => inventory.some((s) => s.id === id) || others.includes(id)}
        />
      )}
      {tab === 'expenses' && <ExpenseHistory revision={revision} spools />}
    </>
  );
}
