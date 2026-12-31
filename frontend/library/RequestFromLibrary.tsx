import i18n from '../i18n';
import { useState } from 'react';
import { api } from '../api';
import { hubSettings } from '../hubSettings';
import { Button } from '../components/Button';
import { Field, checkFields } from '../components/Field';
import { Modal } from '../components/Modal';
import type { RequestItem } from '../types';
import type { LibraryItem } from './types';
import { RichText } from '../richtext/RichText';

// What to send for a request with its file: a library file's current version, or an
// upload, which goes as a form so neither side has to hold all of it.
export function requestBody(values: Record<string, unknown>, file: File | null, libraryId: string) {
  if (libraryId) {
    const item = window.LibraryBridge.snapshot().library.find((entry) => entry.id === libraryId);
    return { ...values, libraryId, ...(item?.version ? { libraryVersion: item.version } : {}) };
  }
  if (!file?.size) throw new Error(i18n.t('Choose a non-empty file'));
  // The hub refuses it too, but only after it was sent.
  const { requestMb } = hubSettings();
  if (file.size > requestMb * 1024 * 1024)
    throw new Error(i18n.t('Files over {{size}} MB can’t be sent for review', { size: requestMb }));
  const form = new FormData();
  for (const [name, value] of Object.entries(values))
    form.set(name, typeof value === 'object' ? JSON.stringify(value) : String(value));
  form.set('file', file);
  return form;
}

export function LibraryRequestDialog({
  item,
  version,
  close,
}: {
  item: LibraryItem;
  version: number;
  close: () => void;
}) {
  const [error, setError] = useState(''),
    [errors, setErrors] = useState<Partial<Record<'title' | 'notes', string>>>({}),
    [busy, setBusy] = useState(false);
  return (
    <Modal size="medium" title={i18n.t('Request print')} onClose={close} busy={busy}>
      <Modal.Body className="form">
        <p className="dlg-hint">
          {i18n.t('{{name}}, version {{number}}. The request keeps this version even if the library file changes.', {
            name: item.name,
            number: version,
          })}
        </p>
        <form
          className="form"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            const missing = checkFields(event.currentTarget, ['title', 'notes']);
            setErrors(missing);
            if (Object.keys(missing).length) return;
            const data = new FormData(event.currentTarget);
            setBusy(true);
            setError('');
            try {
              const created = await api<RequestItem>('/api/print-requests', 'POST', {
                title: data.get('title'),
                notes: data.get('notes'),
                libraryId: item.id,
                libraryVersion: version,
              });
              location.hash = `#request/${encodeURIComponent(created.id)}`;
              close();
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          }}
        >
          <Field label={i18n.t('Title')} error={errors.title}>
            <input
              name="title"
              required
              maxLength={120}
              defaultValue={item.name.replace(/\.[^.]+$/, '').slice(0, 120)}
              autoFocus
            />
          </Field>
          <Field label={i18n.t('Notes')} error={errors.notes}>
            <RichText name="notes" rows={3} maxLength={4000} />
          </Field>
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <Modal.Actions>
            <Modal.Cancel />
            <Button variant="primary" type="submit" disabled={busy}>
              {i18n.t('Submit for review')}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}
