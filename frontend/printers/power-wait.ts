import i18n from '../i18n';

type Printer = { id: string; online: boolean };
const pending = new Map<string, { target: boolean; previous: boolean; timer: ReturnType<typeof setTimeout> }>();
const listeners = new Set<() => void>();
const update = () => listeners.forEach((listener) => listener());
export const subscribePowerWait = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const powerWaiting = (id: string) => pending.has(id);
function finish(id: string) {
  const wait = pending.get(id);
  if (!wait) return;
  clearTimeout(wait.timer);
  pending.delete(id);
  update();
}
if (typeof window !== 'undefined')
  window.addEventListener('hub:printers', (event) => {
    const printers = (event as CustomEvent<Printer[]>).detail;
    for (const printer of printers) {
      const wait = pending.get(printer.id);
      if (!wait) continue;
      if (wait.previous !== printer.online && wait.target === printer.online) finish(printer.id);
      else wait.previous = printer.online;
    }
  });
export function beginPowerWait(id: string, name: string, target: boolean, before: boolean) {
  finish(id);
  // Account for a status update that arrived while the request was in flight.
  const current = window.PrinterDashboard.list().find((printer: Printer) => printer.id === id);
  if (before !== target && current?.online === target) return;
  const timer = setTimeout(() => {
    finish(id);
    window.dispatchEvent(
      new CustomEvent('hub:persistent-notice', {
        detail: { message: i18n.t('{{name}} did not respond in time', { name }), bad: true },
      })
    );
  }, 120000);
  pending.set(id, { target, previous: current?.online ?? before, timer });
  update();
}
