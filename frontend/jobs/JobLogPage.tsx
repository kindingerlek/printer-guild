import { useCallback, useEffect, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { api } from '../api';
import { Badge } from '../components/Badge';
import { TestBadge } from '../library/TestBadge';
import { Button } from '../components/Button';
import { askConfirm } from '../components/ConfirmDialog';
import { DateTime } from '../components/DateTime';
import { FilterBar } from '../components/FilterBar';
import type { FilterChip } from '../components/FilterBar';
import { Modal } from '../components/Modal';
import { PageHeader } from '../components/PageHeader';
import { RowActions } from '../components/RowActions';
import type { IconAction } from '../components/RowActions';
import { Select } from '../components/Select';
import { SectionTabs } from '../components/SettingsTabs';
import { SortHeader } from '../components/SortHeader';
import type { Sort } from '../components/SortHeader';
import { Hint, IconButton, useTooltip } from '../components/Tooltip';
import { useStored } from '../components/useStored';
import i18n from '../i18n';
import { formatNumber } from '../number';
import { may, mayPrintDirect } from '../permissions';
import { AttemptDialog } from './AttemptDialog';
import { Facts } from './Facts';
import { FilamentAssessmentDialog } from './FilamentAssessmentDialog';
import {
  duration,
  filterJobs,
  hours,
  itemColumns,
  jobColumns,
  jobGrams,
  outcomeName,
  outcomeTone,
  endReason,
  printersOf,
  quantitiesOf,
  sortItems,
  sortJobs,
  summarizeJobs,
  visibleRows,
} from './model';
import type { ItemColumn, ItemTotal, Job, JobColumn, JobPrinter } from './model';
import { OutcomeDialog } from './OutcomeDialog';
import { PastPrintDialog } from './PastPrintDialog';

const periods = [
  ['all', 'All time'],
  ['today', 'Today'],
  ['7', 'Last 7 days'],
  ['30', 'Last 30 days'],
  ['month', 'This month'],
  ['year', 'This year'],
];
const printerStates: Record<string, string> = {
  preparing: 'Preparing',
  heating: 'Heating',
  printing: 'Printing',
  pausing: 'Pausing',
  paused: 'Paused',
  error: 'Error',
};
type Column<K extends string> = { by: K; label: string; className?: string; numeric?: boolean; startsDesc?: boolean };
// `fold-first` and `fold` are hidden in that order as the screen gets narrower.
const jobHeaders: Column<JobColumn>[] = [
  { by: 'started', label: 'Started', className: 'fold', startsDesc: true },
  { by: 'printer', label: 'Printer', className: 'fold-first' },
  { by: 'item', label: 'Item' },
  { by: 'outcome', label: 'Outcome' },
  { by: 'quantity', label: 'Items / plate', className: 'fold-first', numeric: true, startsDesc: true },
  { by: 'time', label: 'Print time', className: 'fold', numeric: true, startsDesc: true },
  { by: 'filament', label: 'Filament', className: 'fold', numeric: true, startsDesc: true },
];
const itemHeaders: Column<ItemColumn>[] = [
  { by: 'item', label: 'Item' },
  { by: 'printer', label: 'Printer', className: 'fold-first' },
  { by: 'items', label: 'Items', numeric: true, startsDesc: true },
  { by: 'plates', label: 'Plates', className: 'fold', numeric: true, startsDesc: true },
  { by: 'quantity', label: 'Items / plate', className: 'fold-first', numeric: true, startsDesc: true },
  { by: 'time', label: 'Print time', className: 'fold', numeric: true, startsDesc: true },
  { by: 'filament', label: 'Filament', className: 'fold', numeric: true, startsDesc: true },
  { by: 'failed', label: 'Failed / cancelled', className: 'fold-first', numeric: true, startsDesc: true },
  { by: 'last', label: 'Last printed', className: 'fold', startsDesc: true },
];

const testFilters = [
  ['', 'Prints and tests'],
  ['none', 'Without tests'],
  ['only', 'Only tests'],
] as const;
const firstPart = { earlier: 0, later: 0 };
// The print in an address such as #jobs/print/<id>.
function linkedPrint(): string {
  const id = /^#jobs\/print\/(.+)$/.exec(location.hash)?.[1];
  try {
    return id ? decodeURIComponent(id) : '';
  } catch {
    return '';
  }
}

interface SpoolUsage {
  spoolId: number;
  grams: number;
}
interface WaitingUsage {
  jobId: string;
  spools: SpoolUsage[];
  review: boolean;
}
type Dialog =
  { kind: 'attempt' | 'filament' | 'outcome'; job: Job } | { kind: 'item'; group: ItemTotal } | { kind: 'past' };

function reprint(job: Job, printers: JobPrinter[]): IconAction {
  const printer = printers.find((entry) => entry.id === job.printerId);
  const ready = !!printer && printer.online && ['idle', 'completed'].includes(printer.status);
  return {
    label: i18n.t('Reprint'),
    icon: <path d="M6 9V3h12v6M6 18H4V9h16v9h-2M6 14h12v7H6zM17 11h1" />,
    disabled: !ready,
    hint: !printer
      ? i18n.t('Printer not in the hub')
      : `${printer.name}: ${i18n.t(printer.online ? printerStates[printer.status] || 'Busy' : 'Offline')}`,
    run: () => window.PrinterFilesBridge.openPrint(job.printerId, job.file),
  };
}

const gramsText = (grams: number) =>
  grams >= 1000 ? `${formatNumber(grams / 1000, 2)} kg` : `${formatNumber(grams, 0)} g`;

// On a phone the whole row opens what was left out of it. Elsewhere, and with a
// keyboard, its button does.
const rowTap = (open: () => void) => (event: MouseEvent<HTMLTableRowElement>) => {
  const target = event.target as Element;
  if (!event.currentTarget.contains(target) || target.closest('button, a, [popover]')) return;
  if (matchMedia('(max-width: 600px)').matches) open();
};

function Name({ children }: { children: string }) {
  return (
    <Hint className="job-name" text={children} whenCut>
      <span>{children}</span>
    </Hint>
  );
}

function JobRow({
  job,
  usage,
  recording,
  record,
  printers,
  remove,
  mark,
  open,
}: {
  job: Job;
  usage?: WaitingUsage;
  recording: boolean;
  record: (job: Job, usage: SpoolUsage[]) => void;
  printers: JobPrinter[];
  remove: (job: Job) => void;
  mark: (job: Job) => void;
  open: (dialog: Dialog) => void;
}) {
  const ended = job.outcome !== 'printing',
    canEdit = may('history:manage') && ended;
  const printer = printers.find((entry) => entry.id === job.printerId);
  const slots = (job.filament || job.filamentPlan || []).map((entry) =>
    entry.slot == null
      ? i18n.t('unassigned {{grams}} g', { grams: Math.round(entry.grams) })
      : `${i18n.t('Slot')} ${entry.slot + 1}: ${Math.round(entry.grams)} g`
  );
  const used = jobGrams(job);
  const filament = used == null ? '—' : `${job.grams == null ? '~' : ''}${formatNumber(used, 0)} g`;
  const filamentHint = slots.length
    ? `${i18n.t(job.filament ? 'Used' : 'Planned')}: ${slots.join(', ')}`
    : i18n.t('No filament estimate for this job');
  const waiting = usage?.spools.reduce((sum, entry) => sum + entry.grams, 0) || 0;
  const details = () => open({ kind: 'attempt', job });
  return (
    <tr role="row" data-link={`#jobs/print/${encodeURIComponent(job.id)}`} onClick={rowTap(details)}>
      <td className="nowrap fold" role="cell">
        <DateTime value={job.startedAt} />
      </td>
      <td className="nowrap fold-first" role="cell">
        {job.printerName}
      </td>
      <td className="item" role="cell">
        <Name>{job.item}</Name>
        {job.endReason && <span className="lib-sub job-reason">{endReason(job.endReason)}</span>}
        {usage && (
          <span className="lib-sub job-reason">
            {i18n.t(usage.review ? 'Spoolman did not confirm the usage' : 'Usage not recorded in Spoolman')}
          </span>
        )}
        {/* Narrow screens: stands in for the columns hidden there. */}
        <div className="job-meta">
          <span className="fold-first">{job.printerName}</span>
          <span className="fold">
            <DateTime value={job.startedAt} />
          </span>
          {!!job.printSeconds && <span className="fold wide-only">{duration(job.printSeconds)}</span>}
          {job.quantitySet && (
            <span className="fold-first wide-only">
              {i18n.t('{{quantity}} per plate', { quantity: formatNumber(job.quantity) })}
            </span>
          )}
          {filament !== '—' && <span className="fold wide-only">{filament}</span>}
        </div>
      </td>
      <td className="job-result" role="cell">
        <Badge tone={outcomeTone(job.outcome)}>
          {outcomeName(job.outcome)}
          {!ended && ` ${Math.round(printer?.job?.progress ?? job.progress ?? 0)}%`}
        </Badge>
        {job.manual && <Badge className="wide-only">{i18n.t('manual')}</Badge>}
        {job.test && <TestBadge />}
      </td>
      <td className="num fold-first" role="cell">
        {job.quantitySet ? formatNumber(job.quantity) : '—'}
      </td>
      <td className="num nowrap fold" role="cell">
        {job.printSeconds ? duration(job.printSeconds) : '—'}
      </td>
      <td className="num nowrap fold" role="cell">
        <Hint text={filamentHint}>{filament}</Hint>
      </td>
      <td className="actions" role="cell">
        <RowActions
          label={i18n.t('More actions for {{name}}', { name: job.item })}
          main={{ label: i18n.t('Details'), run: details }}
          secondary={[
            !job.manual &&
              may('inventory:reconcile') && {
                label: i18n.t('Filament estimate'),
                icon: (
                  <>
                    <circle cx="12" cy="12" r="9" />
                    <circle cx="12" cy="12" r="3" />
                    <path d="M12 3v6m0 6v6M3 12h6m6 0h6" />
                  </>
                ),
                run: () => open({ kind: 'filament', job }),
              },
            !job.manual && ended && mayPrintDirect() && reprint(job, printers),
          ]}
          more={[
            usage?.review
              ? { label: i18n.t('Review usage'), run: () => open({ kind: 'filament', job }) }
              : usage && {
                  label: i18n.t('Record {{grams}} g', { grams: formatNumber(waiting, 1) }),
                  disabled: recording,
                  run: () => record(job, usage.spools),
                },
            canEdit && { label: i18n.t('Change outcome…'), run: () => open({ kind: 'outcome', job }) },
            may('history:manage') && {
              label: i18n.t(job.test ? 'Not a test' : 'Mark as test'),
              run: () => mark(job),
            },
            canEdit && { label: i18n.t('Delete'), danger: true, run: () => remove(job) },
          ]}
        />
      </td>
    </tr>
  );
}

function ItemRow({
  group,
  printers,
  show,
  open,
}: {
  group: ItemTotal;
  printers: JobPrinter[];
  show: () => void;
  open: (dialog: Dialog) => void;
}) {
  const printed = printersOf(group),
    quantities = quantitiesOf(group),
    grams = group.grams ? gramsText(group.grams) : '—';
  const details = () => open({ kind: 'item', group });
  return (
    <tr role="row" onClick={rowTap(details)}>
      <td className="item" role="cell">
        <Name>{group.item}</Name>
        <div className="job-meta">
          <span className="fold-first">{printed}</span>
          {group.last && (
            <span className="fold">
              <DateTime value={group.last.startedAt} />
            </span>
          )}
          <span className="fold wide-only">
            {i18n.t('Plates')}: {formatNumber(group.plates)}
          </span>
          {quantities && (
            <span className="fold-first wide-only">{i18n.t('{{quantity}} per plate', { quantity: quantities })}</span>
          )}
          <span className="fold wide-only">{hours(group.seconds)}</span>
          {!!group.grams && <span className="fold wide-only">{grams}</span>}
          {!!group.failed && (
            <span className="fold-first wide-only">
              {i18n.t('Failed / cancelled')}: {formatNumber(group.failed)}
            </span>
          )}
        </div>
      </td>
      <td className="fold-first" role="cell">
        {printed}
      </td>
      <td className="num strong job-result" role="cell" data-label={i18n.t('Items')}>
        {formatNumber(group.items)}
      </td>
      <td className="num fold" role="cell">
        {formatNumber(group.plates)}
      </td>
      <td className="num fold-first" role="cell">
        {quantities || '—'}
      </td>
      <td className="num fold" role="cell">
        {hours(group.seconds)}
      </td>
      <td className="num nowrap fold" role="cell">
        {grams}
      </td>
      <td className="num fold-first" role="cell">
        {group.failed ? formatNumber(group.failed) : '—'}
      </td>
      <td className="nowrap fold" role="cell">
        <DateTime value={group.last?.startedAt} />
      </td>
      <td className="actions" role="cell">
        <RowActions
          label={i18n.t('More actions for {{name}}', { name: group.item })}
          main={{ label: i18n.t('Show prints'), run: show }}
          secondary={[!!group.last && !group.last.manual && mayPrintDirect() && reprint(group.last, printers)]}
          more={[{ label: i18n.t('Details'), run: details }]}
        />
      </td>
    </tr>
  );
}

function ItemDialog({ group, close }: { group: ItemTotal; close: () => void }) {
  return (
    <Modal size="small" title={group.item} onClose={close} dirty={false}>
      <Modal.Body>
        <Facts
          list={[
            [i18n.t('Printer'), printersOf(group)],
            [i18n.t('Items'), formatNumber(group.items)],
            [i18n.t('Plates'), formatNumber(group.plates)],
            [i18n.t('Items / plate'), quantitiesOf(group)],
            [i18n.t('Print time'), hours(group.seconds)],
            [i18n.t('Filament'), !!group.grams && gramsText(group.grams)],
            [i18n.t('Failed / cancelled'), formatNumber(group.failed)],
            [i18n.t('Last printed'), group.last && <DateTime value={group.last.startedAt} focusable />],
          ]}
        />
      </Modal.Body>
    </Modal>
  );
}

function LogTable<K extends string>({
  columns,
  sort,
  setSort,
  children,
}: {
  columns: Column<K>[];
  sort: Sort<K>;
  setSort: (sort: Sort<K>) => void;
  children: ReactNode;
}) {
  return (
    <table className="table jobs-table" role="table">
      <thead role="rowgroup">
        <tr role="row">
          {columns.map(({ label, ...column }) => (
            <SortHeader key={column.by} {...column} label={i18n.t(label)} sort={sort} setSort={setSort} />
          ))}
          <th role="columnheader" aria-label={i18n.t('Actions')} />
        </tr>
      </thead>
      <tbody role="rowgroup">{children}</tbody>
    </table>
  );
}

// Phones have no column titles to sort by.
function SortChoice<K extends string>({
  columns,
  sort,
  setSort,
}: {
  columns: Column<K>[];
  sort: Sort<K>;
  setSort: (sort: Sort<K>) => void;
}) {
  return (
    <div className="jobs-sort">
      <Select
        label={i18n.t('Sort by')}
        value={sort.by}
        pick={(by) => setSort({ by, desc: !!columns.find((column) => column.by === by)?.startsDesc })}
        options={columns.map(({ by, label }) => ({ id: by, text: `${i18n.t('Sort by')}: ${i18n.t(label)}` }))}
      />
      <IconButton
        label={i18n.t(sort.desc ? 'Descending' : 'Ascending')}
        onClick={() => setSort({ ...sort, desc: !sort.desc })}
      >
        <path d={sort.desc ? 'M12 20V4M6 10l6-6 6 6' : 'M12 4v16M6 14l6 6 6-6'} />
      </IconButton>
    </div>
  );
}

function ExportLink() {
  const { props, tooltip } = useTooltip(i18n.t('The CSV has the whole log, whatever is filtered.'));
  return (
    <>
      <a {...props} className="btn ghost" href="/api/jobs.csv" download>
        {i18n.t('Export CSV')}
      </a>
      {tooltip}
    </>
  );
}

const validSort =
  <K extends string>(columns: readonly K[]) =>
  (sort: Sort<K>) =>
    columns.includes(sort.by) && typeof sort.desc === 'boolean';

export function JobLogPage() {
  const [jobs, setJobs] = useState<Job[]>([]),
    [loaded, setLoaded] = useState(false),
    [attempt, setAttempt] = useState(0),
    [printers, setPrinters] = useState<JobPrinter[]>(() => window.PrinterDashboard?.list() || []);
  const [period, setPeriod] = useState('all'),
    [printer, setPrinter] = useState(''),
    [tests, setTests] = useState(''),
    [search, setSearch] = useState('');
  const [jobSort, setJobSort] = useStored<Sort<JobColumn>>(
      'jobsSort',
      { by: 'started', desc: true },
      validSort(jobColumns)
    ),
    [itemSort, setItemSort] = useStored<Sort<ItemColumn>>(
      'jobItemsSort',
      { by: 'items', desc: true },
      validSort(itemColumns)
    );
  const [items, setItems] = useState(() => location.hash === '#jobs/items'),
    [linked, setLinked] = useState(linkedPrint),
    [parts, setParts] = useState(firstPart),
    [dialog, setDialog] = useState<Dialog | null>(null),
    [recording, setRecording] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true,
      receivedSnapshot = false;
    const pending = new Map<string, Job>();
    const all = (event: Event) => {
      receivedSnapshot = true;
      setLoaded(true);
      setError('');
      setJobs((event as CustomEvent<Job[]>).detail);
    };
    const one = (event: Event) => {
      const job = (event as CustomEvent<Job>).detail;
      pending.set(job.id, job);
      setJobs((previous) =>
        [job, ...previous.filter((entry) => entry.id !== job.id)].sort((a, b) => b.startedAt - a.startedAt)
      );
    };
    const updatePrinters = (event: Event) => setPrinters((event as CustomEvent<JobPrinter[]>).detail);
    const route = () => {
      setItems(location.hash === '#jobs/items');
      setDialog(null);
      const print = linkedPrint();
      setLinked(print);
      setParts(firstPart);
      // A link to one print shows it whatever was filtered before.
      if (!print) return;
      setPeriod('all');
      setPrinter('');
      setTests('');
      setSearch('');
    };
    window.addEventListener('hub:jobs', all);
    window.addEventListener('hub:job', one);
    window.addEventListener('hub:printers', updatePrinters);
    window.addEventListener('hashchange', route);
    api<Job[]>('/api/jobs')
      .then((data) => {
        if (active && !receivedSnapshot) {
          setLoaded(true);
          setJobs(
            [...pending.values(), ...data.filter((job) => !pending.has(job.id))].sort(
              (a, b) => b.startedAt - a.startedAt
            )
          );
        }
      })
      .catch((err: Error) => {
        if (active && !receivedSnapshot) setError(err.message);
      });
    setPrinters(window.PrinterDashboard?.list() || []);
    return () => {
      active = false;
      window.removeEventListener('hub:jobs', all);
      window.removeEventListener('hub:job', one);
      window.removeEventListener('hub:printers', updatePrinters);
      window.removeEventListener('hashchange', route);
    };
  }, [attempt]);
  const [usage, setUsage] = useState<Map<string, WaitingUsage>>(new Map());
  const loadUsage = useCallback(async () => {
    if (!may('inventory:reconcile')) return;
    const waiting = await api<WaitingUsage[]>('/api/spool-usage');
    setUsage(new Map(waiting.map((entry) => [entry.jobId, entry])));
  }, []);
  // Finished prints are normally recorded by the hub, which then announces a change.
  const outcomes = jobs.map((job) => job.id + job.outcome).join();
  useEffect(() => {
    loadUsage().catch((err: Error) => setError(err.message));
  }, [loadUsage, outcomes]);
  useEffect(() => {
    const refresh = () => void loadUsage().catch(() => {});
    window.addEventListener('hub:spoolman-change', refresh);
    return () => window.removeEventListener('hub:spoolman-change', refresh);
  }, [loadUsage]);
  async function record(job: Job, spools: SpoolUsage[]) {
    try {
      setError('');
      setNotice('');
      const debits = await api<{ status: string }[]>('/api/spool-usage', 'POST', {
        jobId: job.id,
        spools,
        soleWriter: true,
      });
      if (debits.some((debit) => debit.status === 'uncertain'))
        setError(i18n.t('Spoolman did not confirm the usage. Open the filament estimate to review it.'));
      else setNotice(i18n.t('Usage recorded in Spoolman.'));
    } catch (err) {
      setError((err as Error).message);
    }
    await loadUsage().catch(() => {});
  }
  async function askRecord(job: Job, spools: SpoolUsage[]) {
    const grams = formatNumber(
      spools.reduce((sum, entry) => sum + entry.grams, 0),
      1
    );
    const sure = await askConfirm({
      title: i18n.t('Record {{grams}} g in Spoolman?', { grams }),
      message: i18n.t(
        'Subtract the slicer’s estimate in Spoolman: {{spools}}. Only if nothing else records this print.',
        { spools: spools.map((entry) => `#${entry.spoolId} ${formatNumber(entry.grams)} g`).join(', ') }
      ),
      action: i18n.t('Record {{grams}} g', { grams }),
    });
    if (!sure) return;
    setRecording(true);
    await record(job, spools);
    setRecording(false);
  }
  async function remove(job: Job) {
    const sure = await askConfirm({
      title: i18n.t('Delete {{name}}?', { name: job.item }),
      message: i18n.t('This print leaves the job log and its totals. This can’t be undone.'),
      action: i18n.t('Delete'),
      danger: true,
    });
    if (!sure) return;
    try {
      setError('');
      await api(`/api/jobs/${encodeURIComponent(job.id)}`, 'DELETE');
    } catch (err) {
      setError((err as Error).message);
    }
  }
  async function mark(job: Job) {
    try {
      setError('');
      await api(`/api/jobs/${encodeURIComponent(job.id)}`, 'PATCH', { test: !job.test });
    } catch (err) {
      setError((err as Error).message);
    }
  }
  // Another filter or order starts the list over.
  const fresh =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setLinked('');
      setParts(firstPart);
    };
  const list = filterJobs(jobs, period, printer, search, tests),
    totals = summarizeJobs(list);
  const jobRows = sortJobs(list, jobSort),
    itemRows = sortItems(totals.rows, itemSort);
  const total = items ? itemRows.length : jobRows.length;
  const { from, to } = visibleRows(
    total,
    linked && !items ? jobRows.findIndex((job) => job.id === linked) : -1,
    parts.earlier,
    parts.later
  );
  const chips: FilterChip[] = [];
  if (period !== 'all')
    chips.push({
      key: 'period',
      label: i18n.t(periods.find(([id]) => id === period)![1]),
      remove: () => fresh(setPeriod)('all'),
    });
  if (printer)
    chips.push({
      key: 'printer',
      label: printers.find((entry) => entry.id === printer)?.name ?? printer,
      remove: () => fresh(setPrinter)(''),
    });
  if (tests)
    chips.push({
      key: 'tests',
      label: i18n.t(testFilters.find(([id]) => id === tests)![1]),
      remove: () => fresh(setTests)(''),
    });
  const filtered = !!chips.length || !!search.trim();
  const clear = () => {
    setPeriod('all');
    setPrinter('');
    setTests('');
    fresh(setSearch)('');
  };
  const canAdd = may('history:manage');
  // Follows the log, so an open dialog shows what changed.
  const current = (job: Job) => jobs.find((entry) => entry.id === job.id) || job;
  const close = () => setDialog(null);
  return (
    <>
      <PageHeader
        title={i18n.t('Job log')}
        actions={
          <>
            <ExportLink />
            {canAdd && <Button onClick={() => setDialog({ kind: 'past' })}>{i18n.t('Add past prints…')}</Button>}
          </>
        }
        tabs={
          <SectionTabs
            current={items ? 'items' : 'prints'}
            tabs={[
              ['prints', 'All prints'],
              ['items', 'By item'],
            ]}
            label="Show"
            hrefFor={(id) => (id === 'items' ? '#jobs/items' : '#jobs')}
          />
        }
      />
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <div className="tiles tiles-strip">
        {[
          [i18n.t('Items printed'), formatNumber(totals.items)],
          [i18n.t('Plates completed'), formatNumber(totals.plates)],
          [i18n.t('Print time'), hours(totals.seconds)],
          [i18n.t('Success rate'), totals.rate],
        ].map(([label, value]) => (
          <div className="tile" key={label}>
            <span className="k">{label}</span>
            <span className="tile-v">{value}</span>
          </div>
        ))}
      </div>
      <FilterBar
        search={{ value: search, onChange: fresh(setSearch), label: i18n.t('Item or file name') }}
        chips={chips}
        onClear={clear}
        count={loaded ? total : undefined}
      >
        <Select
          label={i18n.t('Period')}
          value={period}
          pick={fresh(setPeriod)}
          active={period !== 'all'}
          options={periods.map(([id, text]) => ({ id, text: i18n.t(text) }))}
        />
        <Select
          label={i18n.t('Printer')}
          value={printer}
          pick={fresh(setPrinter)}
          active={!!printer}
          options={[
            { id: '', text: i18n.t('All printers') },
            ...printers.map((entry) => ({ id: entry.id, text: entry.name })),
          ]}
        />
        <Select
          label={i18n.t('Tests')}
          value={tests}
          pick={fresh(setTests)}
          active={!!tests}
          options={testFilters.map(([id, text]) => ({ id, text: i18n.t(text) }))}
        />
        {items ? (
          <SortChoice columns={itemHeaders} sort={itemSort} setSort={fresh(setItemSort)} />
        ) : (
          <SortChoice columns={jobHeaders} sort={jobSort} setSort={fresh(setJobSort)} />
        )}
      </FilterBar>
      <div className="table-wrap">
        {from > 0 && (
          <div className="jobs-more">
            <Button onClick={() => setParts({ ...parts, earlier: parts.earlier + 1 })}>
              {i18n.t('Show previous rows')}
            </Button>
          </div>
        )}
        {items ? (
          <LogTable columns={itemHeaders} sort={itemSort} setSort={fresh(setItemSort)}>
            {itemRows.slice(from, to).map((group) => (
              <ItemRow
                key={group.item.toLowerCase()}
                group={group}
                printers={printers}
                open={setDialog}
                show={() => {
                  fresh(setSearch)(group.item);
                  location.hash = '#jobs';
                }}
              />
            ))}
          </LogTable>
        ) : (
          <LogTable columns={jobHeaders} sort={jobSort} setSort={fresh(setJobSort)}>
            {jobRows.slice(from, to).map((job) => (
              <JobRow
                key={job.id}
                job={job}
                usage={usage.get(job.id)}
                recording={recording}
                record={(...given) => void askRecord(...given)}
                printers={printers}
                remove={(gone) => void remove(gone)}
                mark={(job) => void mark(job)}
                open={setDialog}
              />
            ))}
          </LogTable>
        )}
        {!total && (
          <div className="table-empty">
            {!loaded ? (
              error ? (
                <Button
                  onClick={() => {
                    setError('');
                    setAttempt((count) => count + 1);
                  }}
                >
                  {i18n.t('Try again')}
                </Button>
              ) : (
                i18n.t('Loading…')
              )
            ) : filtered ? (
              <>
                <p>{i18n.t('No prints match these filters.')}</p>
                <Button onClick={clear}>{i18n.t('Clear filters')}</Button>
              </>
            ) : (
              <>
                <p>{i18n.t('No jobs yet. Prints are logged automatically while the hub is running.')}</p>
                {canAdd && <Button onClick={() => setDialog({ kind: 'past' })}>{i18n.t('Add past prints…')}</Button>}
              </>
            )}
          </div>
        )}
        {to < total && (
          <div className="jobs-more">
            <span>{i18n.t('Rows {{from}} to {{to}} of {{total}}', { from: from + 1, to, total })}</span>
            <Button onClick={() => setParts({ ...parts, later: parts.later + 1 })}>{i18n.t('Show more')}</Button>
          </div>
        )}
      </div>
      {dialog?.kind === 'attempt' && <AttemptDialog job={current(dialog.job)} close={close} />}
      {dialog?.kind === 'outcome' && <OutcomeDialog job={current(dialog.job)} close={close} />}
      {dialog?.kind === 'item' && <ItemDialog group={dialog.group} close={close} />}
      {dialog?.kind === 'filament' && (
        <FilamentAssessmentDialog
          job={current(dialog.job)}
          close={() => {
            close();
            void loadUsage().catch(() => {});
          }}
        />
      )}
      {dialog?.kind === 'past' && <PastPrintDialog jobs={jobs} printers={printers} close={close} added={setNotice} />}
    </>
  );
}
