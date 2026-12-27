import i18n from '../i18n';
import { useState } from 'react';
import { api } from '../api';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { mayPrintDirect } from '../permissions';
import type { LibraryItem, Printer } from './types';

export const fit = (item: LibraryItem, id: string) => item.fits?.[id] || { ok: true, unknown: true };
export function suggested(item: LibraryItem, printers: Printer[]) {
  const model = (item.printerModel || '').toLowerCase();
  return (
    printers.find((p) => fit(item, p.id).ok && !fit(item, p.id).unknown) ||
    printers.find(
      (p) =>
        model &&
        p.model &&
        (model.includes(p.model.toLowerCase()) || p.model.toLowerCase().includes(model)) &&
        fit(item, p.id).ok
    ) ||
    printers.find((p) => model.includes('kobra') && p.type === 'anycubic' && fit(item, p.id).ok) ||
    printers.find(
      (p) =>
        (model.includes('flashforge') || model.includes('adventurer')) && p.type === 'flashforge' && fit(item, p.id).ok
    ) ||
    printers.find((p) => fit(item, p.id).ok)
  );
}
export const canSend = (item: LibraryItem, printer?: Printer) =>
  !!printer && fit(item, printer.id).ok && printer.online && !!printer.capabilities?.files;
export const canPrint = (item: LibraryItem, printer?: Printer) =>
  canSend(item, printer) && ['idle', 'completed'].includes(printer!.status);

// Copies the file to a printer if needed. With `print`, the print dialog follows.
// Returns which content that dialog should find there.
export async function sendItem(item: LibraryItem, printer: Printer, print: boolean) {
  if (!print || !(item.sentTo || []).includes(printer.id))
    return api<{ content?: string }>(`/api/library/${encodeURIComponent(item.id)}/send`, 'POST', {
      printerId: printer.id,
    });
  return { content: item.sha256 };
}

export function SendDialog({
  item,
  printers,
  close,
  sent,
}: {
  item: LibraryItem;
  printers: Printer[];
  close: () => void;
  sent: (printer: Printer, print: boolean, content?: string) => void;
}) {
  const [selected, setSelected] = useState(() => suggested(item, printers)?.id || ''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const printer = printers.find((entry) => entry.id === selected),
    direct = mayPrintDirect();
  const send = async (print: boolean) => {
    if (!printer) return;
    setBusy(true);
    setError('');
    try {
      const { content } = await sendItem(item, printer, print);
      close();
      sent(printer, print, content);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal
      size="small"
      title={i18n.t('Choose a printer')}
      subtitle={item.name}
      onClose={close}
      busy={busy}
      dirty={false}
    >
      <Modal.Body className="form">
        <div className="lib-printers" role="radiogroup" aria-label={i18n.t('Choose a printer')}>
          {printers.map((entry) => {
            const fits = fit(item, entry.id);
            return (
              <label key={entry.id} className="check">
                <input
                  type="radio"
                  name="printer"
                  checked={selected === entry.id}
                  disabled={!fits.ok || busy}
                  onChange={() => setSelected(entry.id)}
                />
                <span>
                  {fits.ok ? entry.name : i18n.t('{{name}} (sliced for another printer)', { name: entry.name })}
                  {!fits.ok && item.printerModel && (
                    <span className="lib-sub">{i18n.t('Sliced for {{model}}', { model: item.printerModel })}</span>
                  )}
                  {fits.ok && !(direct ? canPrint : canSend)(item, entry) && (
                    <span className="lib-sub">
                      {!entry.online
                        ? i18n.t('Printer offline')
                        : canSend(item, entry)
                          ? i18n.t('Busy: the file can be sent, but not printed now')
                          : i18n.t('This printer can’t receive files')}
                    </span>
                  )}
                </span>
              </label>
            );
          })}
        </div>
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <Modal.Actions>
          <Modal.Cancel />
          <Button
            variant={direct ? undefined : 'primary'}
            disabled={busy || !canSend(item, printer)}
            onClick={() => void send(false)}
          >
            {busy && !direct ? i18n.t('Sending…') : i18n.t('Only send')}
          </Button>
          {direct && (
            <Button variant="primary" disabled={busy || !canPrint(item, printer)} onClick={() => void send(true)}>
              {busy ? i18n.t('Sending…') : i18n.t('Print…')}
            </Button>
          )}
        </Modal.Actions>
      </Modal.Body>
    </Modal>
  );
}
