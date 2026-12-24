import i18n from './i18n';

// A moment, or a day without a time such as "2026-12-03", which is the same day everywhere.
export type DateValue = number | string | Date | null | undefined;

const MINUTE = 60_000,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR;
const NEAR_DAYS = 7;

function read(value: DateValue): { date: Date; dayOnly: boolean } | null {
  if (value == null) return null;
  const day = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (day) {
    const [year, month, number] = day.slice(1).map(Number);
    // Local midnight: `new Date(value)` would be midnight in UTC.
    const date = new Date(year, month - 1, number);
    const exists = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === number;
    return exists ? { date, dayOnly: true } : null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : { date, dayOnly: false };
}

// Days on the calendar, not periods of 24 hours: a day can have 23 or 25.
const dayNumber = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY;

// "2 hours ago", "tomorrow", "Dec 3, 4:19 PM"; "—" without a valid date.
export function formatDate(value: DateValue, now: number | Date = Date.now()): string {
  const parsed = read(value);
  if (!parsed) return '—';
  const { date, dayOnly } = parsed;
  const today = new Date(now);
  const days = dayNumber(date) - dayNumber(today);
  if (Math.abs(days) <= NEAR_DAYS) {
    const relative = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' });
    const away = date.getTime() - today.getTime();
    if (dayOnly || (days && Math.abs(away) >= DAY)) return relative.format(days, 'day');
    if (Math.abs(away) < MINUTE) return relative.format(0, 'second');
    const [size, unit] = Math.abs(away) < HOUR ? ([MINUTE, 'minute'] as const) : ([HOUR, 'hour'] as const);
    return relative.format(Math.trunc(away / size), unit);
  }
  return date.toLocaleString(i18n.language, {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== today.getFullYear() && { year: 'numeric' }),
    ...(!dayOnly && { hour: 'numeric', minute: '2-digit' }),
  });
}

// Everything, for tooltips and exports: "Thursday, December 3, 2026 at 4:19 PM".
export function formatFullDate(value: DateValue): string {
  const parsed = read(value);
  if (!parsed) return '—';
  return parsed.date.toLocaleString(i18n.language, {
    dateStyle: 'full',
    ...(!parsed.dayOnly && { timeStyle: 'short' }),
  });
}

// For the `dateTime` attribute; null without a valid date.
export function machineDate(value: DateValue): string | null {
  const parsed = read(value);
  if (!parsed) return null;
  return parsed.dayOnly ? (value as string) : parsed.date.toISOString();
}
