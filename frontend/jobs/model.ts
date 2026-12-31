import { compareValues } from '../components/SortHeader';
import type { Sort, SortValue } from '../components/SortHeader';
import i18n from '../i18n';
import { formatNumber } from '../number';
import type { BadgeTone } from '../components/Badge';

export interface Job {
  id: string;
  item: string;
  file: string;
  printerId: string;
  printerName: string;
  startedAt: number;
  outcome: string;
  quantity: number;
  quantitySet?: boolean;
  manual?: boolean;
  test?: boolean;
  endReason?: string;
  progress?: number;
  printSeconds?: number;
  grams?: number | null;
  filament?: Filament[];
  filamentPlan?: Filament[];
}
interface Filament {
  slot?: number | null;
  grams: number;
}
export interface JobPrinter {
  id: string;
  name: string;
  online: boolean;
  status: string;
  job?: { progress?: number };
}
export interface ItemTotal {
  item: string;
  printers: Set<string>;
  items: number;
  plates: number;
  seconds: number;
  grams: number;
  failed: number;
  last: Job | null;
  quantities: Set<number>;
}
export function periodStart(period: string, now = new Date()): number {
  if (period === 'today') return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (period === 'month') return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  if (period === 'year') return new Date(now.getFullYear(), 0, 1).getTime();
  return /^\d+$/.test(period) ? now.getTime() - Number(period) * 86400000 : 0;
}
export function filterJobs(jobs: Job[], period: string, printer: string, search: string, tests = ''): Job[] {
  const since = periodStart(period),
    query = search.trim().toLowerCase();
  return jobs.filter(
    (job) =>
      job.startedAt >= since &&
      (!printer || job.printerId === printer) &&
      (!tests || !!job.test === (tests === 'only')) &&
      (!query || job.item.toLowerCase().includes(query) || job.file.toLowerCase().includes(query))
  );
}
export function summarizeJobs(jobs: Job[]) {
  const groups = new Map<string, ItemTotal>();
  for (const job of jobs) {
    const key = job.item.toLowerCase();
    const group = groups.get(key) || {
      item: job.item,
      printers: new Set<string>(),
      items: 0,
      plates: 0,
      seconds: 0,
      grams: 0,
      failed: 0,
      last: null,
      quantities: new Set<number>(),
    };
    if (['completed', 'failed', 'cancelled'].includes(job.outcome)) group.printers.add(job.printerName);
    if (job.outcome === 'completed') {
      group.items += job.quantity;
      group.plates++;
      group.seconds += job.printSeconds || 0;
      group.grams += job.grams || 0;
      group.quantities.add(job.quantity);
      if (!group.last || job.startedAt > group.last.startedAt) group.last = job;
    } else if (job.outcome === 'failed' || job.outcome === 'cancelled') {
      group.failed++;
      group.seconds += job.printSeconds || 0;
      group.grams += job.grams || 0;
    }
    groups.set(key, group);
  }
  const completed = jobs.filter((job) => job.outcome === 'completed');
  const failed = jobs.filter((job) => job.outcome === 'failed' || job.outcome === 'cancelled').length;
  return {
    rows: [...groups.values()]
      .filter((group) => group.plates || group.failed)
      .sort((a, b) => b.items - a.items || b.plates - a.plates),
    items: completed.reduce((sum, job) => sum + job.quantity, 0),
    plates: completed.length,
    seconds: jobs.reduce((sum, job) => sum + (job.outcome === 'printing' ? 0 : job.printSeconds || 0), 0),
    rate: completed.length + failed ? `${Math.round((completed.length / (completed.length + failed)) * 100)}%` : '—',
  };
}
export const hours = (seconds: number) => `${formatNumber(seconds / 3600, 1)}h`;
export function duration(seconds: number) {
  const value = Math.max(0, Math.round(seconds)),
    h = Math.floor(value / 3600),
    m = Math.floor((value % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

export const outcomes = ['completed', 'cancelled', 'failed', 'unknown'] as const;
const outcomeNames: Record<string, string> = {
  completed: 'Completed',
  cancelled: 'Cancelled',
  failed: 'Failed',
  unknown: 'Unknown',
  printing: 'Printing',
};
export const outcomeName = (outcome: string) => i18n.t(outcomeNames[outcome] || 'Unknown');
export const outcomeTone = (outcome: string): BadgeTone =>
  (({ completed: 'ok', printing: 'info', failed: 'danger' }) as Record<string, BadgeTone>)[outcome] || 'neutral';

// Why a print ended, in the person's language. The hub keeps it in English, as lib/jobs.js
// writes it: "<reason> (at 43%, layer 57 of 240)". A printer's own message stays as it came.
export function endReason(text: string): string {
  const [, reason, progress, layer, total] = text.match(/^(.*) \(at (\d+)%(?:, layer (\d+)(?: of (\d+))?)?\)$/s) || [];
  if (!reason) return text;
  const file = reason.match(/^Printer moved on to (.*)$/s)?.[1];
  const place = [
    `${progress}%`,
    layer && (total ? i18n.t('layer {{layer}} of {{total}}', { layer, total }) : i18n.t('layer {{layer}}', { layer })),
  ].filter(Boolean);
  return i18n.t('{{reason}} (at {{place}})', {
    reason: file ? i18n.t('Printer moved on to {{file}}', { file }) : i18n.t(reason),
    place: place.join(', '),
  });
}

// Grams used or, before that is known, planned.
export const jobGrams = (job: Job) =>
  job.grams ?? (job.filamentPlan ? job.filamentPlan.reduce((sum, entry) => sum + entry.grams, 0) : null);

export const jobColumns = ['started', 'printer', 'item', 'outcome', 'quantity', 'time', 'filament'] as const;
export type JobColumn = (typeof jobColumns)[number];
const jobValues: Record<JobColumn, (job: Job) => SortValue> = {
  started: (job) => job.startedAt,
  printer: (job) => job.printerName,
  item: (job) => job.item,
  outcome: (job) => outcomeName(job.outcome),
  quantity: (job) => (job.quantitySet ? job.quantity : null),
  time: (job) => job.printSeconds || null,
  filament: jobGrams,
};
export const sortJobs = (jobs: Job[], { by, desc }: Sort<JobColumn>) =>
  [...jobs].sort((a, b) => compareValues(jobValues[by](a), jobValues[by](b), desc));

export const itemColumns = [
  'item',
  'printer',
  'items',
  'plates',
  'quantity',
  'time',
  'filament',
  'failed',
  'last',
] as const;
export type ItemColumn = (typeof itemColumns)[number];
export const printersOf = (group: ItemTotal) => [...group.printers].join(', ');
export const quantitiesOf = (group: ItemTotal) => [...group.quantities].sort((a, b) => a - b).join(', ');
const itemValues: Record<ItemColumn, (group: ItemTotal) => SortValue> = {
  item: (group) => group.item,
  printer: printersOf,
  items: (group) => group.items,
  plates: (group) => group.plates,
  quantity: (group) => (group.quantities.size ? Math.min(...group.quantities) : null),
  time: (group) => group.seconds,
  filament: (group) => group.grams || null,
  failed: (group) => group.failed || null,
  last: (group) => group.last?.startedAt,
};
export const sortItems = (groups: ItemTotal[], { by, desc }: Sort<ItemColumn>) =>
  [...groups].sort((a, b) => compareValues(itemValues[by](a), itemValues[by](b), desc));

// Long lists are drawn in parts of this many rows.
export const PART = 25;
// Which rows to draw: the first part, or the one around a linked print, and
// however many parts were asked for before and after it.
export function visibleRows(total: number, linked: number, earlier: number, later: number) {
  const start = linked < PART ? 0 : linked - 5;
  return { from: Math.max(0, start - earlier * PART), to: Math.min(total, start + (1 + later) * PART) };
}
