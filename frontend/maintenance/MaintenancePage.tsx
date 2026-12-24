import { Person } from '../components/Avatar';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { may } from '../permissions';
import { formatMoney, useCurrency } from '../currency';
import { Button } from '../components/Button';
import { askConfirm } from '../components/ConfirmDialog';
import { DateTime } from '../components/DateTime';
import { FilterBar } from '../components/FilterBar';
import { PageHeader } from '../components/PageHeader';
import { RowActions } from '../components/RowActions';
import { Select } from '../components/Select';
import { SectionTabs } from '../components/SettingsTabs';
import { SortHeader } from '../components/SortHeader';
import type { Sort } from '../components/SortHeader';
import { useStored } from '../components/useStored';
import { leaveEditor } from './editGuard';
import { Due, PlanDetails, RecordDetails, StatusBadge, timeLeft } from './Details';
import { MeterPanel } from './MeterPanel';
import { PlanDialog } from './PlanDialog';
import { ReasonDialog } from './ReasonDialog';
import { RecordDialog } from './RecordDialog';
import {
  describeSchedule,
  newRequestId,
  planColumns,
  recordColumns,
  recordStatus,
  sortPlans,
  sortRecords,
} from './model';
import type { MaintenanceRecord, Overview, Plan, PlanColumn, RecordColumn } from './model';

type Tab = 'overdue' | 'upcoming' | 'done';
type Dialog =
  | { kind: 'plan'; plan?: Plan }
  | { kind: 'record'; plan?: Plan }
  | { kind: 'skip'; plan: Plan; requestId: string }
  | { kind: 'undo'; record: MaintenanceRecord };
const planSort: Sort<PlanColumn> = { by: 'due', desc: false };
const recordSort: Sort<RecordColumn> = { by: 'date', desc: true };
const storedSort =
  <K extends string>(columns: K[]) =>
  (sort: Sort<K>) =>
    columns.includes(sort.by) && typeof sort.desc === 'boolean';
const closePanel = () => {
  location.hash = '#maintenance';
};
const planTab = (plan: Pick<Plan, 'status'>): Tab => (plan.status === 'overdue' ? 'overdue' : 'upcoming');
const selection = () => {
  const [root, kind, id] = location.hash.slice(1).split('/');
  return root === 'maintenance' && id && (kind === 'plan' || kind === 'record') ? { kind, id } : null;
};

// A row that shows its details right below it, like in the statement.
function Row({
  kind,
  id,
  title,
  columns,
  details,
  className = '',
  children,
}: {
  kind: 'plan' | 'record';
  id: string;
  title: string;
  columns: number;
  details?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const open = details !== undefined;
  return (
    <Fragment>
      <tr
        id={`maintenance-${id}`}
        role="row"
        data-link={`#maintenance/${kind}/${id}`}
        className={`finance-expandable ${className}`}
        onClick={() => {
          location.hash = open ? '#maintenance' : `#maintenance/${kind}/${id}`;
        }}
      >
        <td className="maintenance-title" role="cell" data-label={i18n.t('Maintenance')}>
          <button type="button" className="finance-toggle" aria-expanded={open}>
            {title}
          </button>
        </td>
        {children}
      </tr>
      {open && (
        <tr role="row">
          <td className="finance-detail" role="cell" colSpan={columns}>
            {details}
          </td>
        </tr>
      )}
    </Fragment>
  );
}
type Expansion = { selected?: string; details?: ReactNode };

// The rows that were just completed: marked, then they leave.
type Completing = Record<string, 'checked' | 'leaving'>;
type PlanActions = {
  complete: (plan: Plan) => void;
  act: (action: 'skip' | 'edit' | 'archive', plan: Plan) => void;
};

export function PlanTable({
  plans,
  selected,
  details,
  actions,
  completing = {},
  sort = planSort,
  setSort = () => {},
}: {
  plans: Plan[];
  actions?: PlanActions;
  completing?: Completing;
  sort?: Sort<PlanColumn>;
  setSort?: (sort: Sort<PlanColumn>) => void;
} & Expansion) {
  const column = (by: PlanColumn, label: string) => (
    <SortHeader
      by={by}
      label={i18n.t(label)}
      sort={sort}
      setSort={setSort}
      className={by === 'schedule' ? 'maintenance-schedule' : undefined}
    />
  );
  return (
    <div className="table-wrap">
      <table className="table finance-table maintenance-table" role="table">
        <thead role="rowgroup">
          <tr role="row">
            {column('title', 'Maintenance')}
            {column('printer', 'Printer')}
            {column('due', 'Due')}
            {column('schedule', 'Schedule')}
            {column('status', 'Status')}
            {actions && (
              <th className="maintenance-tools" role="columnheader">
                <span className="visually-hidden">{i18n.t('Actions')}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {sortPlans(plans, sort).map((p) => (
            <Row
              key={p.id}
              kind="plan"
              id={p.id}
              title={p.title}
              columns={actions ? 6 : 5}
              className={completing[p.id] || ''}
              details={selected === p.id ? details : undefined}
            >
              <td className="maintenance-printer" role="cell" data-label={i18n.t('Printer')}>
                {p.printerName}
              </td>
              <td className="maintenance-due" role="cell" data-label={i18n.t('Due')}>
                <span>
                  <Due dueDate={p.dueDate} dueHours={p.dueHours} />
                  <small className="finance-entry-id">
                    {[timeLeft(p), !!p.missed && i18n.t('{{count}} cycles missed', { count: p.missed })]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
              </td>
              <td className="maintenance-schedule" role="cell" data-label={i18n.t('Schedule')}>
                {describeSchedule(p)}
              </td>
              <td className="maintenance-state" role="cell" data-label={i18n.t('Status')}>
                <StatusBadge status={p.status} />
              </td>
              {actions && (
                <td
                  className="maintenance-tools"
                  role="cell"
                  data-label={i18n.t('Actions')}
                  onClick={(e) => e.stopPropagation()}
                >
                  {p.status !== 'ended' && (
                    <RowActions
                      label={i18n.t('More actions for {{name}}', { name: p.title })}
                      main={{
                        label: i18n.t('Mark done today'),
                        disabled: !!completing[p.id],
                        run: () => actions.complete(p),
                      }}
                      secondary={[
                        {
                          label: i18n.t('Skip'),
                          hint: i18n.t('It is being recorded.'),
                          disabled: !!completing[p.id],
                          run: () => actions.act('skip', p),
                          icon: <path d="M5 5l9 7-9 7zM18 5v14" />,
                        },
                        {
                          label: i18n.t('Edit'),
                          hint: i18n.t('It is being recorded.'),
                          disabled: !!completing[p.id],
                          run: () => actions.act('edit', p),
                          icon: <path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" />,
                        },
                      ]}
                      more={[
                        {
                          label: i18n.t('End plan'),
                          danger: true,
                          disabled: !!completing[p.id],
                          run: () => actions.act('archive', p),
                        },
                      ]}
                    />
                  )}
                </td>
              )}
            </Row>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function RecordTable({
  records,
  selected,
  details,
  sort = recordSort,
  setSort = () => {},
}: {
  records: MaintenanceRecord[];
  sort?: Sort<RecordColumn>;
  setSort?: (sort: Sort<RecordColumn>) => void;
} & Expansion) {
  const column = (by: RecordColumn, label: string) => (
    <SortHeader
      by={by}
      label={i18n.t(label)}
      sort={sort}
      setSort={setSort}
      startsDesc={by === 'date' || by === 'cost'}
      numeric={by === 'cost'}
    />
  );
  return (
    <div className="table-wrap">
      <table className="table finance-table maintenance-table maintenance-records" role="table">
        <thead role="rowgroup">
          <tr role="row">
            {column('title', 'Maintenance')}
            {column('printer', 'Printer')}
            {column('date', 'Date')}
            {column('by', 'By')}
            {column('cost', 'Cost')}
            {column('status', 'Status')}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {sortRecords(records, sort).map((r) => (
            <Row
              key={r.id}
              kind="record"
              id={r.id}
              title={r.title}
              columns={6}
              details={selected === r.id ? details : undefined}
            >
              <td className="maintenance-printer" role="cell" data-label={i18n.t('Printer')}>
                {r.printerName}
              </td>
              <td className="maintenance-date" role="cell" data-label={i18n.t('Date')}>
                <DateTime value={r.doneOn} />
              </td>
              <td className="maintenance-by" role="cell" data-label={i18n.t('By')}>
                <Person name={r.actor} id={r.actorId} />
              </td>
              <td className="maintenance-cost num" role="cell" data-label={i18n.t('Cost')}>
                {r.totalCents ? formatMoney(r.totalCents) : '—'}
              </td>
              <td className="maintenance-state" role="cell" data-label={i18n.t('Status')}>
                <StatusBadge status={recordStatus(r)} />
              </td>
            </Row>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Records = { records: MaintenanceRecord[]; more: boolean };

export function MaintenancePage() {
  useCurrency();
  const manage = may('maintenance:manage');
  const [data, setData] = useState<Overview>();
  const [tab, setTab] = useState<Tab>();
  const [printer, setPrinter] = useState('');
  const [records, setRecords] = useState<Records & { query: string }>();
  const [byPlan, setByPlan] = useStored('maintenanceSort', planSort, storedSort(planColumns));
  const [byRecord, setByRecord] = useStored('maintenanceDoneSort', recordSort, storedSort(recordColumns));
  const [dialog, setDialog] = useState<Dialog>();
  const [selected, setSelected] = useState(selection);
  const [detail, setDetail] = useState<{ plan?: Plan; record?: MaintenanceRecord }>({});
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [refused, setRefused] = useState('');
  const [completing, setCompleting] = useState<Completing>({});
  // While rows are leaving, the news of it must not redraw the table.
  const leaving = useRef(0);
  const reload = useCallback(() => {
    if (!leaving.current) setRevision((n) => n + 1);
  }, []);

  useEffect(() => {
    const route = () => setSelected(selection());
    window.addEventListener('hashchange', route);
    window.addEventListener('hub:maintenance', reload);
    window.addEventListener('hub:job', reload);
    return () => {
      window.removeEventListener('hashchange', route);
      window.removeEventListener('hub:maintenance', reload);
      window.removeEventListener('hub:job', reload);
    };
  }, [reload]);
  useEffect(() => {
    let active = true;
    api<Overview>('/api/maintenance')
      .then((d) => {
        if (!active || leaving.current) return;
        setData(d);
        setError('');
        setCompleting({});
        // Start on what needs attention.
        setTab((current) => current ?? (d.plans.some((p) => p.status === 'overdue') ? 'overdue' : 'upcoming'));
      })
      .catch((e: Error) => {
        if (!active) return;
        setError(e.message);
        setCompleting({});
      });
    return () => {
      active = false;
    };
  }, [revision]);
  const query = `/api/maintenance/records?printer=${encodeURIComponent(printer)}`;
  useEffect(() => {
    if (tab !== 'done') return;
    let active = true;
    api<Records>(query)
      .then((r) => active && setRecords({ ...r, query }))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [tab, query, revision]);
  function showMore() {
    if (!records) return;
    api<Records>(`${records.query}&offset=${records.records.length}`)
      .then((r) =>
        // Dropped if the list was reloaded or this part already arrived meanwhile.
        setRecords((now) =>
          now === records ? { query: now.query, records: [...now.records, ...r.records], more: r.more } : now
        )
      )
      .catch((e: Error) => setError(e.message));
  }
  // The server lists the newest first; any other order needs the whole list.
  const newestFirst = byRecord.by === 'date' && byRecord.desc;
  useEffect(() => {
    if (tab === 'done' && !newestFirst && records?.more && records.query === query) showMore();
  }, [tab, newestFirst, records, query]);
  useEffect(() => {
    if (!selected) return setDetail({});
    let active = true;
    const path = `/api/maintenance/${selected.kind}s/${encodeURIComponent(selected.id)}`;
    api<Plan | MaintenanceRecord>(path)
      .then((item) => {
        if (!active) return;
        setDetail({ [selected.kind]: item });
        // A link from the bell or from the history may point to another tab.
        setTab(selected.kind === 'record' ? 'done' : planTab(item as Plan));
        setPrinter((current) => (current && current !== item.printer ? '' : current));
      })
      .catch((e: Error) => {
        if (!active) return;
        setError(e.message);
        closePanel();
      });
    return () => {
      active = false;
    };
  }, [selected?.kind, selected?.id, revision]);

  const shown = (data?.plans || []).filter((p) => !printer || p.printer === printer);
  const overdue = shown.filter((p) => p.status === 'overdue');
  const upcoming = shown.filter((p) => p.status !== 'overdue');
  const listed = tab === 'overdue' ? overdue : upcoming;
  const done = () => {
    setDialog(undefined);
    reload();
  };
  async function complete(plan: Plan) {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const mark = (state: Completing[string]) => setCompleting((all) => ({ ...all, [plan.id]: state }));
    leaving.current++;
    setRefused('');
    mark('checked');
    if (selected?.id === plan.id) closePanel();
    try {
      await Promise.all([
        api(`/api/maintenance/plans/${plan.id}/complete`, 'POST', {
          requestId: newRequestId(),
          revision: plan.revision,
        }),
        wait(500),
      ]);
      mark('leaving');
      const message = i18n.t('Maintenance recorded');
      window.dispatchEvent(new CustomEvent('hub:toast', { detail: { message } }));
      await wait(300);
    } catch (e) {
      setRefused((e as Error).message);
      setCompleting(({ [plan.id]: _, ...others }) => others);
    }
    leaving.current--;
    reload();
  }
  async function endPlan(plan: Plan) {
    const ok = await askConfirm({
      title: i18n.t('End the plan for {{title}}?', { title: plan.title }),
      message: i18n.t('It won’t come due again. What was done stays in the history.'),
      action: i18n.t('End plan'),
      danger: true,
    });
    if (!ok) return;
    setRefused('');
    try {
      await api(`/api/maintenance/plans/${plan.id}/archive`, 'POST', { revision: plan.revision });
      closePanel();
    } catch (e) {
      setRefused((e as Error).message);
    }
    reload();
  }
  const actions: PlanActions | undefined = manage
    ? {
        complete: (plan) => void complete(plan),
        act: (action, plan) => {
          if (action === 'archive') return void endPlan(plan);
          setDialog(action === 'edit' ? { kind: 'plan', plan } : { kind: 'skip', plan, requestId: newRequestId() });
        },
      }
    : undefined;
  const plan = detail.plan?.id === selected?.id ? detail.plan : undefined;
  const record = detail.record?.id === selected?.id ? detail.record : undefined;
  const loaded = plan?.id ?? record?.id;
  useEffect(() => {
    if (loaded) document.getElementById(`maintenance-${loaded}`)?.scrollIntoView({ block: 'nearest' });
  }, [loaded]);
  // Ended plans and older records aren't listed, but can still be opened by a link.
  const planRows = plan && planTab(plan) === tab && !listed.some((p) => p.id === plan.id) ? [plan, ...listed] : listed;
  const details = plan ? (
    <PlanDetails
      plan={plan}
      revision={revision}
      complete={manage ? () => setDialog({ kind: 'record', plan }) : undefined}
    />
  ) : record ? (
    <RecordDetails
      key={record.id}
      record={record}
      today={data?.today || ''}
      changed={(r) => setDetail({ record: r })}
      undo={() => setDialog({ kind: 'undo', record })}
    />
  ) : (
    <p role="status">{i18n.t('Loading…')}</p>
  );
  const recordRows =
    records && record && !records.records.some((r) => r.id === record.id)
      ? [record, ...records.records]
      : records?.records || [];
  const chosen = data?.printers.find((p) => p.id === printer);
  const pickPrinter = (id: string) =>
    void leaveEditor(() => {
      closePanel();
      setPrinter(id);
    });
  const canAdd = manage && !!data?.printers.length;
  const empty = (text: string, add?: { label: string; dialog: Dialog }) => (
    <div className="finance-empty maintenance-empty">
      <p>{i18n.t(text)}</p>
      {printer ? (
        <Button size="small" onClick={() => pickPrinter('')}>
          {i18n.t('Clear filters')}
        </Button>
      ) : (
        add &&
        canAdd && (
          <Button size="small" onClick={() => setDialog(add.dialog)}>
            {i18n.t(add.label)}
          </Button>
        )
      )}
    </div>
  );
  return (
    <div className="page-sections">
      <PageHeader
        title={i18n.t('Maintenance')}
        description={i18n.t('What each printer needs, what is late and what was done.')}
        actions={
          canAdd && (
            <>
              <Button aria-label={i18n.t('Record maintenance')} onClick={() => setDialog({ kind: 'record' })}>
                <span className="label-wide">{i18n.t('Record maintenance')}</span>
                <span className="label-short">{i18n.t('Record action')}</span>
              </Button>
              <Button
                variant="primary"
                aria-label={i18n.t('Schedule maintenance')}
                onClick={() => setDialog({ kind: 'plan' })}
              >
                <span className="label-wide">{i18n.t('Schedule maintenance')}</span>
                <span className="label-short">{i18n.t('Schedule action')}</span>
              </Button>
            </>
          )
        }
        tabs={
          data &&
          tab && (
            <SectionTabs
              current={tab}
              label="Maintenance status"
              onSelect={(next) =>
                void leaveEditor(() => {
                  closePanel();
                  setTab(next);
                })
              }
              tabs={[
                ['overdue', `${i18n.t('Overdue')} (${overdue.length})`],
                ['upcoming', `${i18n.t('Upcoming')} (${upcoming.length})`],
                ['done', i18n.t('Carried out maintenance')],
              ]}
            />
          )
        }
      />
      {(refused || error) && (
        <p className="err" role="alert">
          {refused || error}
        </p>
      )}
      {!data && !error && <p role="status">{i18n.t('Loading…')}</p>}
      {!data && error && (
        <div>
          <Button onClick={reload}>{i18n.t('Try again')}</Button>
        </div>
      )}
      {data && tab && (
        <>
          <div>
            <FilterBar
              chips={
                chosen && [
                  { key: 'printer', label: `${i18n.t('Printer')}: ${chosen.name}`, remove: () => pickPrinter('') },
                ]
              }
              onClear={() => pickPrinter('')}
              count={
                !chosen ? undefined : tab !== 'done' ? planRows.length : records?.more ? undefined : recordRows.length
              }
            >
              <Select
                label={i18n.t('Printer')}
                value={printer}
                pick={pickPrinter}
                active={!!printer}
                options={[
                  { id: '', text: i18n.t('All printers') },
                  ...data.printers.map((p) => ({ id: p.id, text: p.name })),
                ]}
              />
            </FilterBar>
            {tab !== 'done' &&
              (planRows.length ? (
                <PlanTable
                  plans={planRows}
                  selected={selected?.id}
                  details={details}
                  actions={actions}
                  completing={completing}
                  sort={byPlan}
                  setSort={setByPlan}
                />
              ) : tab === 'overdue' ? (
                empty('Nothing is overdue.')
              ) : (
                empty('No maintenance scheduled.', { label: 'Schedule maintenance', dialog: { kind: 'plan' } })
              ))}
            {tab === 'done' && records && (
              <>
                {recordRows.length ? (
                  <RecordTable
                    records={recordRows}
                    selected={selected?.id}
                    details={details}
                    sort={byRecord}
                    setSort={setByRecord}
                  />
                ) : (
                  empty('No maintenance recorded yet.', { label: 'Record maintenance', dialog: { kind: 'record' } })
                )}
                {records.more && <Button onClick={showMore}>{i18n.t('Show more')}</Button>}
              </>
            )}
          </div>
          <MeterPanel printers={data.printers.filter((p) => !printer || p.id === printer)} />
        </>
      )}
      {data && dialog?.kind === 'plan' && (
        <PlanDialog
          overview={data}
          plan={dialog.plan}
          printer={printer}
          close={() => setDialog(undefined)}
          saved={() => {
            done();
            if (!dialog.plan) setTab('upcoming');
          }}
        />
      )}
      {data && dialog?.kind === 'record' && (
        <RecordDialog
          overview={data}
          plan={dialog.plan}
          printer={printer}
          close={() => setDialog(undefined)}
          saved={() => {
            done();
            closePanel();
            setTab('done');
          }}
        />
      )}
      {dialog?.kind === 'skip' && (
        <ReasonDialog
          title={i18n.t('Skip {{title}}?', { title: dialog.plan.title })}
          hint={i18n.t('It moves on to the next date and stays in the history as skipped.')}
          confirm={i18n.t('Skip')}
          close={() => setDialog(undefined)}
          submit={async (notes) => {
            await api(`/api/maintenance/plans/${dialog.plan.id}/skip`, 'POST', {
              requestId: dialog.requestId,
              revision: dialog.plan.revision,
              notes,
            });
            done();
          }}
        />
      )}
      {dialog?.kind === 'undo' && (
        <ReasonDialog
          title={i18n.t('Undo {{title}}?', { title: dialog.record.title })}
          hint={i18n.t('It stays in the history as undone, and its plan goes back to when it was due.')}
          confirm={i18n.t('Undo')}
          close={() => setDialog(undefined)}
          submit={async (reason) => {
            await api(`/api/maintenance/records/${dialog.record.id}/void`, 'POST', { reason });
            done();
          }}
        />
      )}
    </div>
  );
}
