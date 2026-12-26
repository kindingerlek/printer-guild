import i18n from '../i18n';
import { useState } from 'react';
import { api } from '../api';
import { Button } from '../components/Button';
import { Field, checkFields } from '../components/Field';
import { Modal } from '../components/Modal';
import { Select } from '../components/Select';
import { folderWarning, moveWarning, noInfo } from './folders';
import type { LibraryInfo } from './folders';
import type { LibraryItem } from './types';

// Not a folder's name: those can't have an empty part.
const NEW = '//new';

// As the server reads it: "Magnets / Oval" is "Magnets/Oval".
const tidy = (folder: string) =>
  folder
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/');

export function EditDialog({
  item,
  items,
  folders,
  info = noInfo,
  close,
}: {
  item: LibraryItem;
  items: LibraryItem[];
  folders: string[];
  info?: LibraryInfo;
  close: () => void;
}) {
  const mine = !item.access || item.access === 'owner';
  const ext = /\.[^.]+$/.exec(item.name)?.[0] || '';
  const initialName = ext ? item.name.slice(0, -ext.length) : item.name,
    initialTags = (item.tags || []).join(', ');
  const [name, setName] = useState(initialName),
    [tags, setTags] = useState(initialTags),
    [folder, setFolder] = useState(item.folder || ''),
    // Typing the name of one that doesn't exist yet.
    [newFolder, setNewFolder] = useState(false),
    [errors, setErrors] = useState<Partial<Record<'name' | 'folder', string>>>({}),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const warning = mine ? moveWarning(info, [item], items, tidy(folder)) : '';
  const selected = new Set(tags.split(',').map((tag) => tag.trim().toLowerCase()));
  const suggestions = [
    ...new Map(items.flatMap((entry) => (entry.tags || []).map((tag) => [tag.toLowerCase(), tag] as const))).values(),
  ]
    .filter((tag) => !selected.has(tag.toLowerCase()))
    .sort((a, b) => a.localeCompare(b));
  return (
    <Modal
      size="medium"
      title={i18n.t('Edit file')}
      subtitle={item.name}
      onClose={close}
      busy={busy}
      dirty={name !== initialName || tags !== initialTags || (mine && folder !== (item.folder || ''))}
    >
      <Modal.Body className="form">
        <form
          className="form"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            const missing = checkFields(event.currentTarget, ['name', 'folder']);
            setErrors(missing);
            if (Object.keys(missing).length) return;
            setBusy(true);
            setError('');
            try {
              await api(`/api/library/${encodeURIComponent(item.id)}`, 'PATCH', {
                name: `${name}${ext}`,
                ...(mine ? { folder } : {}),
                tags: tags.split(','),
              });
              close();
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          }}
        >
          <Field
            label={i18n.t('Name')}
            error={errors.name}
            help={
              !!item.sentTo?.length &&
              i18n.t('Copies already on a printer keep the old name there. The next Send or Print uploads this name.')
            }
          >
            {(control) => (
              <span className="lib-name-field">
                <input
                  {...control}
                  name="name"
                  required
                  maxLength={190}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  autoFocus
                />
                <span className="lib-ext">{ext}</span>
              </span>
            )}
          </Field>
          {mine && (
            <>
              <Field label={i18n.t('Folder')}>
                <Select
                  value={newFolder ? NEW : folder}
                  pick={(value) => {
                    setNewFolder(value === NEW);
                    setFolder(value === NEW ? '' : value);
                  }}
                  options={[
                    { id: '', text: i18n.t('No folder') },
                    ...[...new Set([...folders, ...(item.folder ? [item.folder] : [])])].map((id) => ({
                      id,
                      text: id,
                    })),
                    { id: NEW, text: i18n.t('New folder…') },
                  ]}
                />
              </Field>
              {newFolder && (
                <Field
                  label={i18n.t('Folder name')}
                  error={errors.folder}
                  help={i18n.t('Use / for a subfolder, like Magnets/Oval.')}
                >
                  <input
                    name="folder"
                    required
                    maxLength={300}
                    value={folder}
                    onChange={(event) => setFolder(event.target.value)}
                  />
                </Field>
              )}
              {warning && (
                <p className="dlg-hint warn" role="status">
                  {warning}
                </p>
              )}
            </>
          )}
          <Field label={i18n.t('Tags')} help={i18n.t('Separate tags with commas.')}>
            <input
              name="tags"
              placeholder={i18n.t('gifts, magnets, PETG')}
              value={tags}
              onChange={(event) => setTags(event.target.value)}
            />
          </Field>
          <div className="lib-tag-suggest">
            {suggestions.map((tag) => (
              <button
                key={tag}
                type="button"
                className="lib-tag"
                onClick={() => setTags([tags.trim().replace(/,$/, ''), tag].filter(Boolean).join(', '))}
              >
                + {tag}
              </button>
            ))}
          </div>
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <Modal.Actions>
            <Modal.Cancel />
            <Button variant="primary" type="submit" disabled={busy}>
              {i18n.t('Save')}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}
export function FolderDialog({
  existing,
  folder,
  folders = [],
  items = [],
  info = noInfo,
  close,
  saved,
  renaming,
}: {
  existing: string | null;
  folder: string;
  folders?: string[];
  items?: LibraryItem[];
  info?: LibraryInfo;
  close: () => void;
  saved: (folder: string) => void;
  // Told before the request, as the page can get the new list before the answer.
  renaming?: (from: string, to: string) => void;
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const parent = existing ? existing.split('/').slice(0, -1).join('/') : folder;
  const [name, setName] = useState(existing?.split('/').pop() || '');
  const warning =
    existing && name.trim() ? folderWarning(info, folders, items, existing, tidy([parent, name].join('/'))) : '';
  return (
    <Modal
      size="small"
      title={existing ? i18n.t('Rename folder') : i18n.t('New folder')}
      subtitle={parent ? i18n.t('Inside {{name}}.', { name: parent }) : i18n.t('At the top level.')}
      onClose={close}
      busy={busy}
    >
      <Modal.Body className="form">
        <form
          className="form"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            const missing = checkFields(event.currentTarget, ['folder']);
            setProblem(missing.folder);
            if (missing.folder) return;
            const path = [parent, name].filter(Boolean).join('/');
            setBusy(true);
            setError('');
            if (existing) renaming?.(existing, tidy(path));
            try {
              const result = await api<{ folder: string }>(
                '/api/library/folders',
                existing ? 'PATCH' : 'POST',
                existing ? { from: existing, to: path } : { folder: path }
              );
              saved(result.folder);
              close();
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          }}
        >
          <Field label={i18n.t('Folder name')} error={problem}>
            <input
              name="folder"
              required
              maxLength={300}
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          {warning && (
            <p className="dlg-hint warn" role="status">
              {warning}
            </p>
          )}
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <Modal.Actions>
            <Modal.Cancel />
            <Button variant="primary" type="submit" disabled={busy}>
              {i18n.t('Save')}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}
