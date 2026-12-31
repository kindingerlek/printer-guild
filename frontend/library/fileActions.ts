import i18n from '../i18n';
import { useState } from 'react';
import { api } from '../api';
import { may, mayPrintDirect } from '../permissions';
import { askConfirm } from '../components/ConfirmDialog';
import type { MenuAction } from '../components/RowMenu';
import { openInPancake } from './openInPancake';
import { canPrint, fit, sendItem, suggested } from './SendDialog';
import { isSlice } from './types';
import type { LibraryItem, Printer, Slicer } from './types';

export type FileContext = {
  items: LibraryItem[];
  printers: Printer[];
  slicer: Slicer;
  details: (item: LibraryItem) => void;
  edit: (item: LibraryItem, task: 'rename' | 'move' | 'tag') => void;
  versions: (item: LibraryItem) => void;
  link: (item: LibraryItem) => void;
  request: (item: LibraryItem) => void;
  send: (item: LibraryItem) => void;
  report: (message: string, bad?: boolean) => void;
};

// What the signed-in user can do with a file, for its row, menus and details.
export function useFileActions(item: LibraryItem, context: FileContext) {
  const { printers, slicer, details, edit, versions, link, request, send, report } = context;
  const [busy, setBusy] = useState(false);
  const model = item.kind === 'model',
    mine = !item.access || item.access === 'owner',
    allowed = may(model ? 'library:slice' : 'print:start'),
    direct = mayPrintDirect();
  const blocked = model
    ? slicer.available
      ? ''
      : i18n.t('The slicer service is not running')
    : printers.some((entry) => fit(item, entry.id).ok)
      ? ''
      : i18n.t('Not sliced for any of your printers');
  // With a single printer that is ready there is nothing to choose.
  const print = async () => {
    if (!direct) return send(item);
    const only = printers.length === 1 ? suggested(item, printers) : undefined;
    if (!only || !canPrint(item, only)) return send(item);
    setBusy(true);
    try {
      const { content } = await sendItem(item, only, true);
      window.PrinterFilesBridge.openPrint(only.id, item.name, { id: item.id, content });
    } catch (err) {
      report((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  const start = () => {
    if (blocked) report(blocked, true);
    else if (model) window.LibraryBridge.slice(item);
    else if (!busy) void print();
  };
  const preview = () => window.LibraryBridge.preview(item);
  const remove = async () => {
    if (
      !(await askConfirm({
        message: model
          ? i18n.t('Delete {{name}} and all its versions? Its sliced print files stay in the library.', {
              name: item.name,
            })
          : i18n.t('Delete {{name}} from the hub library? Copies already on printers stay there.', { name: item.name }),
        action: i18n.t('Delete'),
        danger: true,
      }))
    )
      return;
    try {
      await api(`/api/library/${encodeURIComponent(item.id)}`, 'DELETE');
    } catch (err) {
      report((err as Error).message, true);
    }
  };
  const change = async (body: object) => {
    try {
      await api(`/api/library/${encodeURIComponent(item.id)}`, 'PATCH', body);
    } catch (err) {
      report((err as Error).message, true);
    }
  };
  const takeOut = async () => {
    const message = i18n.t('{{name}} goes back to {{owner}}, to organize. You may no longer be able to open it.', {
      name: item.name,
      owner: item.ownerName || i18n.t('Former member'),
    });
    if (await askConfirm({ message, action: i18n.t('Take out') })) await change({ folder: '' });
  };
  const label = model ? i18n.t('Slice…') : direct ? i18n.t('Print…') : i18n.t('Send to printer…');
  const actions: MenuAction[] = [
    ...(allowed ? [{ label, run: start }] : []),
    ...(model && allowed && slicer.available && slicer.engine === 'pancake'
      ? [
          {
            label: i18n.t('Open in PancakeSlicer'),
            run: () => void openInPancake(item.id).catch((err: Error) => report(err.message, true)),
          },
        ]
      : []),
    { label: i18n.t('Preview'), run: preview },
    { label: i18n.t('View details'), run: () => details(item) },
    { label: i18n.t('Download'), href: `/api/library/${encodeURIComponent(item.id)}/download` },
    ...(item.can?.versions && !isSlice(item) ? [{ label: i18n.t('Versions…'), run: () => versions(item) }] : []),
    ...(may('print:submit') ? [{ label: i18n.t('Request print…'), run: () => request(item) }] : []),
    ...(item.can?.edit
      ? [
          { label: i18n.t('Rename…'), run: () => edit(item, 'rename') },
          ...(item.can.move ? [{ label: i18n.t('Move…'), run: () => edit(item, 'move') }] : []),
          { label: i18n.t('Tag…'), run: () => edit(item, 'tag') },
          ...(item.can.link && (item.folder || item.sharedFolder)
            ? [{ label: i18n.t('Link to a model…'), run: () => link(item) }]
            : []),
          // What a model passes on is changed on the model.
          ...(item.test
            ? [{ label: i18n.t('Not a test'), run: () => void change({ test: false }) }]
            : item.isTest
              ? []
              : [{ label: i18n.t('Mark as test'), run: () => void change({ test: true }) }]),
          ...(item.can.move && !mine ? [{ label: i18n.t('Take out of the project…'), run: () => void takeOut() }] : []),
          ...(item.can.remove !== false ? [{ label: i18n.t('Delete…'), run: () => void remove(), danger: true }] : []),
        ]
      : []),
  ];
  return { model, mine, allowed, blocked, busy, label, start, preview, actions };
}
