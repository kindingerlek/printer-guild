import { useEffect, useState } from 'react';
import i18n from '../i18n';
import { Button } from '../components/Button';
import type { PowerPrinter } from '../printers/PowerControls';
import { usePowerPhase, type PowerPhase } from '../printers/power-phase';

const ROTATE_MS = 90000;
export const powerMessages: Partial<Record<PowerPhase, string[]>> = {
  waking: [
    'Waking up the printer…',
    'Five more minutes, says the printer…',
    'Stretching the belts…',
    'Making coffee for the motors…',
    'Looking for its nozzle in the dark…',
    'Remembering which way is up on Z…',
    'Putting its slippers on the bed…',
  ],
  off: [
    'Fast asleep. Dreaming of perfect first layers.',
    'Off duty. Even robots need a rest.',
    'Zzz… no spaghetti here.',
  ],
  'turning-off': ['Brushing its nozzle before bed…'],
  greeting: ['It’s awake! The camera is opening its eyes…', 'Printer online. Fixing its hair for the camera…'],
  silent: ['It has power, but isn’t answering yet. Check its screen and network.'],
  offline: ['Printer offline'],
};

function PowerMessage({ messages }: { messages: string[] }) {
  const [index, setIndex] = useState(() => Math.floor(Math.random() * messages.length));
  useEffect(() => {
    if (messages.length < 2) return;
    const timer = setInterval(() => setIndex((value) => value + 1), ROTATE_MS);
    return () => clearInterval(timer);
  }, [messages]);
  return <span>{i18n.t(messages[index % messages.length])}</span>;
}

// Shown while there is no picture (styles.css hides it when there is one).
export function CameraEmpty({ printer, onReload }: { printer: PowerPrinter; onReload: () => Promise<boolean> }) {
  const phase = usePowerPhase(printer),
    messages = powerMessages[phase];
  const [busy, setBusy] = useState(false);
  const reload = async () => {
    setBusy(true);
    try {
      await onReload();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="cam-empty">
      {messages ? <PowerMessage key={phase} messages={messages} /> : <span>{i18n.t('No camera')}</span>}
      {/* Nothing to reload while the printer is off or starting; it connects by itself. */}
      {['online', 'offline', 'silent'].includes(phase) && (
        <Button size="small" disabled={busy} onClick={() => void reload()}>
          {busy ? i18n.t('Connecting…') : i18n.t('Reload camera')}
        </Button>
      )}
    </div>
  );
}
