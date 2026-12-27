import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { beginPowerWait, powerWaiting, subscribePowerWait } from './power-wait';
import i18n from '../i18n';
import { api } from '../api';
import { can } from '../permissions';
import type { User } from '../types';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { Hint } from '../components/Tooltip';
import { AutomationButtons, type AutomationButton } from './AutomationButtons';
import { DeviceIcon } from './DeviceButtons';

export interface PowerPrinter {
  id: string;
  name: string;
  online: boolean;
  temps?: Record<string, { cur?: number; target?: number }>;
  job?: { file?: string } | null;
  // Set by the hub when Home Assistant buttons are configured (lib/home-actions.js).
  power?: {
    on: boolean;
    reported?: 'on' | 'off' | null; // what Home Assistant last said, and since when
    since?: number | null;
    active: boolean;
    scheduled: boolean;
    error: string | null;
  } | null;
  automations?: AutomationButton[];
}

export function PowerOffDialog({
  printer,
  user,
  busy,
  error,
  onClose,
  onPick,
}: {
  printer: PowerPrinter;
  user: User | null;
  busy: boolean;
  error: string;
  onClose: () => void;
  onPick: (body: { action: 'off'; confirm: boolean } | { action: 'after-print' }) => void;
}) {
  // Kept from when it opened: a print that starts meanwhile must not turn an
  // answer about an idle printer into one about a running print.
  const [active] = useState(!!printer.power?.active);
  const hot = (printer.temps?.nozzle?.cur ?? 0) > 50,
    mayNow = !active || can(user, 'printers:power-off-active');
  return (
    <Modal size="small" title={i18n.t('Turn off {{name}}?', { name: printer.name })} onClose={onClose} busy={busy}>
      <Modal.Body>
        <p className="dlg-hint">
          {active
            ? i18n.t('A print is running. Turning the printer off now ruins it and stops the cooling fans.')
            : hot
              ? i18n.t('The nozzle is still hot. Turning the printer off now also stops its cooling fan.')
              : i18n.t('Home Assistant will be asked to switch the power off.')}
        </p>
        {active && !mayNow && <p className="dlg-hint">{i18n.t('You can only turn it off after the print.')}</p>}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <Modal.Actions>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {i18n.t('Keep on')}
          </Button>
          {mayNow && (
            <Button variant="danger" disabled={busy} onClick={() => onPick({ action: 'off', confirm: active })}>
              {active ? i18n.t('Turn off now and lose the print') : i18n.t('Turn off now')}
            </Button>
          )}
          {printer.online && (active || hot) && (
            <Button variant="primary" disabled={busy} onClick={() => onPick({ action: 'after-print' })}>
              {active ? i18n.t('Turn off after the print') : i18n.t('Turn off once it cools')}
            </Button>
          )}
        </Modal.Actions>
      </Modal.Body>
    </Modal>
  );
}

// Every button for a printer, on its card and its control page: first the ones
// for the device, starting with power and ending with the automations, then the
// print's own (`actions`), which come and go. Messages from Home Assistant go below.
export function PowerControls({
  printer,
  user,
  actions,
  children,
}: {
  printer: PowerPrinter;
  user: User | null;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false),
    [running, setRunning] = useState<string[]>([]),
    [asking, setAsking] = useState(false),
    [error, setError] = useState('');
  const waiting = useSyncExternalStore(
    subscribePowerWait,
    () => powerWaiting(printer.id),
    () => false
  );
  const { power, automations = [] } = printer,
    mayOff = !!power && can(user, 'printers:power-off'),
    shownAutomations = can(user, 'printers:automations') ? automations : [];
  const run = async (body: { action: string; confirm?: boolean }) => {
    setBusy(true);
    setError('');
    const { action } = body;
    const immediate = action === 'on' || action === 'off';
    try {
      await api(`/api/printers/${encodeURIComponent(printer.id)}/power`, 'POST', body);
      setAsking(false);
      if (immediate) beginPowerWait(printer.id, printer.name, action === 'on', printer.online);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  // Apart from the power button, so that nothing else on the card changes for a moment.
  const runAutomation = async (id: string) => {
    if (running.includes(id)) return;
    setRunning((old) => [...old, id]);
    let problem = '';
    try {
      await api(`/api/printers/${encodeURIComponent(printer.id)}/automation`, 'POST', { id });
    } catch (err) {
      problem = (err as Error).message;
    }
    setError(problem);
    setRunning((old) => old.filter((other) => other !== id));
  };
  const on = !!power?.on,
    mayOn = !!power && can(user, 'printers:power-on'),
    showPower = mayOn || mayOff;
  return (
    <>
      <div className="printer-actions">
        <div className="device-actions">
          {showPower && (
            <Hint
              className="hint-box"
              text={
                waiting
                  ? i18n.t('Please wait, the printer is starting')
                  : on
                    ? i18n.t('Power is on. Click to turn it off.')
                    : i18n.t('Power is off. Click to turn it on.')
              }
            >
              <button
                type="button"
                className="device-btn act-power"
                role="switch"
                aria-checked={on}
                aria-label={i18n.t('Printer power')}
                disabled={busy || waiting || !(on ? mayOff : mayOn)}
                onClick={() => {
                  if (!on) return void run({ action: 'on' });
                  setError('');
                  setAsking(true);
                }}
              >
                {busy || waiting ? <span className="power-spinner" aria-hidden="true" /> : <DeviceIcon name="power" />}
              </button>
            </Hint>
          )}
          {children}
          {!!shownAutomations.length && (
            <AutomationButtons
              printer={printer.name}
              buttons={shownAutomations}
              running={running}
              run={(id) => void runAutomation(id)}
            />
          )}
        </div>
        <div className="actions">{actions}</div>
      </div>
      {power?.scheduled && (
        <p className="dlg-hint power-scheduled">
          {power.active
            ? i18n.t('Turns off after the print, once the nozzle cools.')
            : i18n.t('Turns off once the nozzle cools.')}{' '}
          {mayOff && (
            <Button size="small" disabled={busy} onClick={() => void run({ action: 'keep-on' })}>
              {i18n.t('Keep on')}
            </Button>
          )}
        </p>
      )}
      {power?.error && <p className="err">{i18n.t(power.error)}</p>}
      {error && !asking && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      {asking && (
        <PowerOffDialog
          printer={printer}
          user={user}
          busy={busy}
          error={error}
          onClose={() => setAsking(false)}
          onPick={(body) => void run(body)}
        />
      )}
    </>
  );
}
