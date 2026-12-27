import i18n from '../i18n';
import { useState } from 'react';
import { api } from '../api';
import { requestBody } from '../library/RequestFromLibrary';
import { LibraryFileSelect } from './LibraryFileSelect';
import { Button } from '../components/Button';
import { checkFields, Field } from '../components/Field';
import { FileDrop } from '../components/FileDrop';
import { Modal } from '../components/Modal';
import { RequestSubmitButton } from '../components/RequestSubmitButton';
import type { RequestItem } from '../types';
import { RichText } from '../richtext/RichText';

export function NewRequestDialog({
  close,
  created,
  from,
}: {
  close: () => void;
  created: (item: RequestItem) => void;
  from?: RequestItem; // printed before: starts with its details and file
}) {
  const [title, setTitle] = useState(from?.title ?? ''),
    [notes, setNotes] = useState(from?.notes ?? ''),
    [sameFile, setSameFile] = useState(!!from),
    [file, setFile] = useState<File | null>(null),
    [libraryId, setLibraryId] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [titleError, setTitleError] = useState<string>();
  return (
    <Modal size="medium" title={i18n.t('New request')} titleId="new-request-title" onClose={close} busy={busy}>
      <Modal.Body>
        <form
          className="form request-form"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            const errors = checkFields(event.currentTarget, ['title']);
            setTitleError(errors.title);
            if (errors.title) return;
            setBusy(true);
            setError('');
            try {
              const item = await api<RequestItem>(
                '/api/print-requests',
                'POST',
                from && sameFile
                  ? { title, notes, requestId: from.id, requestVersion: from.version }
                  : requestBody({ title, notes }, file, libraryId)
              );
              close();
              created(item);
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label={i18n.t('Title')} error={titleError}>
            <input
              name="title"
              required
              maxLength={120}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              autoFocus
            />
          </Field>
          <Field label={i18n.t('Notes')}>
            <RichText rows={3} maxLength={4000} value={notes} onChange={(event) => setNotes(event.target.value)} />
          </Field>
          {from && sameFile ? (
            <div className="request-same-file">
              <span>
                <span className="request-detail-label">{i18n.t('Same file as before')}</span>
                <span className="request-model-name">{from.fileName}</span>
              </span>
              <Button variant="ghost" disabled={busy} onClick={() => setSameFile(false)}>
                {i18n.t('Use another file')}
              </Button>
            </div>
          ) : (
            <>
              {!libraryId && <FileDrop onChange={setFile} hint={i18n.t('Choose one file')} touchHint="" />}
              <LibraryFileSelect
                value={libraryId}
                change={(id) => {
                  setLibraryId(id);
                  setFile(null);
                }}
              />
            </>
          )}
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <Modal.Actions>
            <Modal.Cancel />
            <RequestSubmitButton busy={busy}>{i18n.t('Submit for review')}</RequestSubmitButton>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}
