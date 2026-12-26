import i18n from '../i18n';
import { useState } from 'react';
import { api, encodeFile } from '../api';
import { Button } from '../components/Button';
import { Field, checkFields } from '../components/Field';
import { Modal } from '../components/Modal';
import type { RequestItem } from '../types';
import type { LibraryItem } from './types';
import { RichText } from '../richtext/RichText';

// What to send for a request's file: a library file's current version, or an upload.
export async function requestFile(file: File | null, libraryId: string) {
  if (libraryId) {
    const item = window.LibraryBridge.snapshot().library.find((entry) => entry.id === libraryId);
    return { libraryId, ...(item?.version ? { libraryVersion: item.version } : {}) };
  }
  if (!file) throw new Error(i18n.t('Choose a non-empty file'));
  return { fileName: file.name, fileBase64: await encodeFile(file) };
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
