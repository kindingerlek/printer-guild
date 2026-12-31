import i18n from '../i18n';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '../api';
import { Button } from '../components/Button';
import { Field, checkFields } from '../components/Field';
import { Modal } from '../components/Modal';
import { folderWarning, moveWarning, noInfo, projectOf } from './folders';
import type { LibraryInfo } from './folders';
import { ProjectChoice, choiceOf, chosenPlace, placeText, settlePlace } from './ProjectChoice';
import type { LibraryItem } from './types';

// As the server reads it: "Magnets / Oval" is "Magnets/Oval".
const tidy = (folder: string) =>
  folder
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/');

// One change to one file, saved by its own button.
function FileDialog({
  title,
  action = 'Save',
  item,
  dirty,
  ready = true,
  check = () => true,
  save,
  close,
  children,
}: {
  title: string;
  action?: string;
  item: LibraryItem;
  dirty: boolean;
  ready?: boolean;
  // Whether the fields are filled in; it shows what is wrong.
  check?: (form: HTMLFormElement) => boolean;
  save: () => Promise<unknown>;
  close: () => void;
  children: ReactNode;
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  return (
    <Modal size="small" title={i18n.t(title)} subtitle={item.name} onClose={close} busy={busy} dirty={dirty}>
      <Modal.Body className="form">
        <form
          className="form"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            if (!ready || !check(event.currentTarget)) return;
            if (!dirty) return close();
            setBusy(true);
            setError('');
            try {
              await save();
              close();
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          }}
        >
          {children}
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <Modal.Actions>
            <Modal.Cancel />
            <Button variant="primary" type="submit" disabled={busy || !ready}>
              {i18n.t(action)}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}
const change = (item: LibraryItem, body: object) => api(`/api/library/${encodeURIComponent(item.id)}`, 'PATCH', body);

export function RenameDialog({ item, close }: { item: LibraryItem; close: () => void }) {
  const ext = /\.[^.]+$/.exec(item.name)?.[0] || '',
    before = ext ? item.name.slice(0, -ext.length) : item.name;
  const [name, setName] = useState(before),
    [problem, setProblem] = useState<string>();
  return (
    <FileDialog
      title="Rename file"
      action="Rename"
      item={item}
      dirty={name !== before}
      check={(form) => {
        const { name: missing } = checkFields(form, ['name']);
        setProblem(missing);
        return !missing;
      }}
      save={() => change(item, { name: `${name}${ext}` })}
      close={close}
    >
      <Field
        label={i18n.t('Name')}
        error={problem}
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
              onChange={(event) => {
                setName(event.target.value);
                setProblem(undefined);
              }}
              autoFocus
            />
            <span className="lib-ext">{ext}</span>
          </span>
        )}
      </Field>
    </FileDialog>
  );
}

export function MoveDialog({
  item,
  items,
  folders,
  info = noInfo,
  close,
  done,
}: {
  item: LibraryItem;
  items: LibraryItem[];
  folders: string[];
  info?: LibraryInfo;
  close: () => void;
  done: (message: string) => void;
}) {
  const mine = !item.access || item.access === 'owner',
    start =
      item.folder ||
      (item.sharedFolder && `share:${[item.sharedFolder.id, item.sharedFolder.path].filter(Boolean).join('/')}`) ||
      '';
  const [choice, setChoice] = useState(() => choiceOf(start)),
    [errors, setErrors] = useState<{ projectName?: string }>({});
  const warning = moveWarning(info, [item], items, chosenPlace(choice)?.share ? '' : choice.at);
  return (
    <FileDialog
      title="Move file"
      action="Move"
      item={item}
      dirty={choice.at !== start}
      ready={choice.at !== start}
      check={(form) => {
        const missing = checkFields(form, ['projectName']);
        setErrors(missing);
        return !missing.projectName;
      }}
      save={async () => {
        const place = await settlePlace(choice);
        await change(item, place);
        done(
          i18n.t('Moved {{name}} to {{folder}}', {
            name: item.name,
            folder: placeText(info, place) || i18n.t('To organize'),
          })
        );
      }}
      close={close}
    >
      <ProjectChoice
        info={info}
        folders={[...new Set([...folders, ...(item.folder ? [item.folder] : [])])]}
        value={choice}
        change={setChoice}
        // Not for a file that has none yet.
        none={mine && !!start}
        // What someone else added stays in the project.
        only={mine ? undefined : projectOf(info, item.folder || '') || undefined}
        errors={errors}
      />
      {warning && (
        <p className="dlg-hint warn" role="status">
          {warning}
        </p>
      )}
    </FileDialog>
  );
}

export function TagDialog({ item, items, close }: { item: LibraryItem; items: LibraryItem[]; close: () => void }) {
  const before = (item.tags || []).join(', '),
    [tags, setTags] = useState(before);
  const selected = new Set(tags.split(',').map((tag) => tag.trim().toLowerCase()));
  const suggestions = [
    ...new Map(items.flatMap((entry) => (entry.tags || []).map((tag) => [tag.toLowerCase(), tag] as const))).values(),
  ]
    .filter((tag) => !selected.has(tag.toLowerCase()))
    .sort((a, b) => a.localeCompare(b));
  return (
    <FileDialog
      title="Tag file"
      item={item}
      dirty={tags !== before}
      save={() => change(item, { tags: tags.split(',') })}
      close={close}
    >
      <Field label={i18n.t('Tags')} help={i18n.t('Separate tags with commas.')}>
        <input
          name="tags"
          placeholder={i18n.t('gifts, magnets, PETG')}
          value={tags}
          onChange={(event) => setTags(event.target.value)}
          autoFocus
        />
      </Field>
      {!!suggestions.length && (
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
      )}
    </FileDialog>
  );
}

export function FolderDialog({
  existing,
  project = false,
  folder,
  folders = [],
  items = [],
  info = noInfo,
  close,
  saved,
  renaming,
}: {
  existing: string | null;
  // It's a project, or is going to be one.
  project?: boolean;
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
      title={i18n.t(
        project ? (existing ? 'Rename project' : 'New project') : existing ? 'Rename folder' : 'New folder'
      )}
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
                existing ? { from: existing, to: path } : { folder: path, ...(project ? { project } : {}) }
              );
              saved(result.folder);
              close();
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          }}
        >
          <Field
            label={i18n.t(project ? 'Project name' : 'Folder name')}
            error={problem}
            help={
              !existing &&
              i18n.t(
                project
                  ? 'Keeps a model, its print files and its tests together.'
                  : projectOf(info, folder)
                    ? 'To group files of this project.'
                    : 'Only for organizing projects. Files go in a project.'
              )
            }
          >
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
