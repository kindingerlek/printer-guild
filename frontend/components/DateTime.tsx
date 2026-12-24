import { useSyncExternalStore } from 'react';
import { formatDate, formatFullDate, machineDate } from '../dates';
import type { DateValue } from '../dates';
import { useTooltip } from './Tooltip';

// One timer for every date on the page, so "2 minutes ago" doesn't go stale.
let minutes = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  timer ??= setInterval(() => {
    minutes++;
    listeners.forEach((notify) => notify());
  }, 60_000);
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    clearInterval(timer);
    timer = undefined;
  };
}
const snapshot = () => minutes;

// A date as people read it, with the full one in the tooltip. `focusable` also
// opens the tooltip from the keyboard: leave it out in rows, where each date
// would be one more Tab stop, and show the full date in the row's details.
export function DateTime({
  value,
  now,
  focusable = false,
  className,
}: {
  value: DateValue;
  now?: number | Date;
  focusable?: boolean;
  className?: string;
}) {
  useSyncExternalStore(subscribe, snapshot, snapshot);
  const machine = machineDate(value);
  const { props, tooltip } = useTooltip(machine && formatFullDate(value));
  if (!machine) return <span className={className}>—</span>;
  return (
    <>
      <time {...props} dateTime={machine} className={className} tabIndex={focusable ? 0 : undefined}>
        {formatDate(value, now)}
      </time>
      {tooltip}
    </>
  );
}
