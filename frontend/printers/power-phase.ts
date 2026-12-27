import { useEffect, useState, useSyncExternalStore } from 'react';
import { powerTarget, subscribePowerWait } from './power-wait';
import type { PowerPrinter } from './PowerControls';

export type PowerPhase = 'off' | 'turning-off' | 'waking' | 'silent' | 'greeting' | 'offline' | 'online';
export const WAKING_MS = 3 * 60000; // after this, a printer with power should have answered
export const GREETING_MS = 20000; // time for the camera to open once the printer answers

// Where a printer is between its plug and its first answer. `target` is what
// someone here just asked the plug to become; `onlineAt` is when it came online.
export function powerPhase(
  printer: Pick<PowerPrinter, 'online' | 'power'>,
  target: boolean | undefined,
  onlineAt: number | null,
  now: number
): PowerPhase {
  const { online, power } = printer;
  // The hub takes a printer offline when its plug is, so one online answered after that.
  if (power?.reported === 'off' && !online) return target ? 'waking' : 'off';
  if (target === false) return 'turning-off';
  if (online) return onlineAt != null && now - onlineAt < GREETING_MS ? 'greeting' : 'online';
  if (target) return 'waking';
  if (power?.reported === 'on') return power.since && now - power.since < WAKING_MS ? 'waking' : 'silent';
  return 'offline';
}

export function usePowerPhase(printer: PowerPrinter): PowerPhase {
  const target = useSyncExternalStore(
    subscribePowerWait,
    () => powerTarget(printer.id),
    () => undefined
  );
  const [now, setNow] = useState(() => Date.now()),
    [seen, setSeen] = useState<{ online: boolean; at: number | null }>({ online: printer.online, at: null });
  // Only a printer seen coming online is greeted, not one that already was.
  if (seen.online !== printer.online) setSeen({ online: printer.online, at: printer.online ? Date.now() : null });
  const phase = powerPhase(printer, target, seen.at, Math.max(now, Date.now())),
    passing = phase === 'waking' || phase === 'greeting';
  useEffect(() => {
    if (!passing) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [passing]);
  return phase;
}
