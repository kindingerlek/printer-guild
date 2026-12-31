import i18n from '../i18n';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '../api';
import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { Select } from '../components/Select';
import { forEachItem, moveItems } from './BulkActions';
import { parentOf } from './dragging';
import { folderWarning, isProject, moveWarning, projectOf } from './folders';
import type { LibraryInfo, Place } from './folders';
import { ProjectChoice, choiceOf, settlePlace } from './ProjectChoice';
import { ProjectExplorer } from './ProjectExplorer';
import { within } from './types';
import type { LibraryItem } from './types';

const inside = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);
// Without those that go along with another one.
export const topmost = (paths: string[]) =>
  paths.filter((path) => !paths.some((other) => other !== path && inside(path, other)));

// Where these can go together: folders and projects in a folder, and files and the
// folders of a project in a project. Null when they can't.
export function destinationOf(info: LibraryInfo, paths: string[], files: LibraryItem[]) {
  const ofProject = (path: string) => !!projectOf(info, path) && !isProject(info, 'mine', path);
  if (paths.every(ofProject)) return 'project';
  return files.length || paths.some(ofProject) ? null : 'folder';
}

// What to know before folders go to another one, in words, or ''.
export function moveNotes(
  info: LibraryInfo,
  folders: string[],
  items: LibraryItem[],
  paths: string[],
  destination: string
) {
  const moving = paths.filter((path) => parentOf(path) !== destination),
    names = moving.map((path) => path.split('/').pop()!),
    to = (name: string) => [destination, name].filter(Boolean).join('/');
  return [
    ...new Set([
      ...names
        .filter((name) => folders.includes(to(name)))
        .map((name) =>
          i18n.t('{{folder}} already has a folder named {{name}}. The two become one.', {
            folder: destination || i18n.t('My files'),
            name,
          })
        ),
      ...names
        .filter((name, index) => names.indexOf(name) !== index)
        .map((name) => i18n.t('Those named {{name}} become one.', { name })),
      ...moving.map((path, index) => folderWarning(info, folders, items, path, to(names[index]))),
    ]),
  ]
    .filter(Boolean)
    .join(' ');
}

type Props = {
  paths: string[];
  files: LibraryItem[];
  items: LibraryItem[];
  folders: string[];
  info: LibraryInfo;
  close: () => void;
  done: (message: string) => void;
};

function Actions({
  action,
  danger,
  ready = true,
  busy,
  error,
  run,
  children,
}: {
  action: string;
  danger?: boolean;
  ready?: boolean;
  busy: boolean;
  error: string;
  run: () => void;
  children: ReactNode;
}) {
  return (
    <Modal.Body className="form">
      {children}
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      <Modal.Actions>
        <Modal.Cancel />
        <Button variant={danger ? 'danger' : 'primary'} disabled={busy || !ready} onClick={run}>
          {action}
        </Button>
      </Modal.Actions>
    </Modal.Body>
  );
}
// Runs a task and closes, or stays open with what went wrong.
function useTask(close: () => void) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await task();
      close();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return { busy, error, run };
}
const heading = (paths: string[], files: LibraryItem[], one: string, many: string) => {
  const count = paths.length + files.length;
  return count === 1 && paths.length
    ? { title: i18n.t(one), subtitle: paths[0] }
    : { title: i18n.t(many, { count }), subtitle: undefined };
};

// Moves folders and projects, with files of the same project.
export function MoveFoldersDialog({
  move,
  ...props
}: Props & {
  // Moves those not there yet.
  move: (paths: string[], destination: string) => Promise<void>;
}) {
  const { items, folders, info, close, done } = props;
  // Taken once: what the first requests change may leave the list.
  const [paths] = useState(() => topmost(props.paths)),
    [files] = useState(() => props.files.filter((file) => !props.paths.some((path) => within(file, path)))),
    [kind] = useState(() => destinationOf(info, paths, files));
  const [start] = useState(() => {
    const now = new Set([...paths.map(parentOf), ...files.map((file) => file.folder || '')]);
    return now.size === 1 ? [...now][0] : null;
  });
  const [folder, setFolder] = useState(start),
    [choice, setChoice] = useState(() => choiceOf(start || '')),
    { busy, error, run } = useTask(close),
    // Those a failed attempt did move.
    moved = useRef(new Set<string>());
  const open = folders.filter((path) => !paths.some((moving) => inside(path, moving)));
  const at = kind === 'folder' ? folder : choice.at,
    fresh = at === '//new',
    ready = fresh ? !!choice.name.trim() : at !== null && at !== start && (kind === 'folder' || !!at);
  const notes =
    ready && !fresh
      ? [moveNotes(info, folders, items, paths, at!), files.length ? moveWarning(info, files, items, at!) : '']
          .filter((text, index, all) => text && all.indexOf(text) === index)
          .join(' ')
      : '';
  const save = async () => {
    const place: Place = kind === 'folder' ? { folder: folder! } : await settlePlace(choice);
    // Asked again, it's the project already made.
    if (fresh) setChoice(choiceOf(place.folder));
    const left = paths.filter((path) => !moved.current.has(path));
    await forEachItem(
      left.map((path) => ({ name: path })),
      async ({ name }) => {
        await move([name], place.folder);
        moved.current.add(name);
      },
      '{{count}} items failed'
    );
    if (files.length) await moveItems(files, place);
    done(
      i18n.t('{{count}} items moved to {{folder}}', {
        count: paths.length + files.length,
        folder: place.folder || i18n.t('My files'),
      })
    );
  };
  return (
    <Modal
      size="small"
      {...heading(
        paths,
        files,
        isProject(info, 'mine', paths[0]) ? 'Move project' : 'Move folder',
        'Move {{count}} items'
      )}
      onClose={close}
      busy={busy}
      dirty={at !== (kind === 'folder' ? start : start || '')}
    >
      <Actions action={i18n.t('Move')} ready={ready} busy={busy} error={error} run={() => void run(save)}>
        {kind === 'folder' ? (
          <Field
            label={i18n.t('Inside the folder')}
            help={folder !== null && i18n.t('Chosen: {{name}}', { name: folder || i18n.t('My files') })}
          >
            {(control) => (
              <ProjectExplorer
                control={control}
                expanded
                places={[
                  { id: '', name: i18n.t('None, at the top level'), parent: null, path: '', pick: true },
                  ...open
                    .filter((path) => !projectOf(info, path))
                    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }))
                    .map((path) => ({
                      id: path,
                      name: path.split('/').pop()!,
                      parent: parentOf(path) || null,
                      path,
                      pick: true,
                    })),
                ]}
                value={folder}
                pick={setFolder}
              />
            )}
          </Field>
        ) : (
          <ProjectChoice info={info} folders={open} value={choice} change={setChoice} withShared={false} />
        )}
        {notes && (
          <p className="dlg-hint warn" role="status">
            {notes}
          </p>
        )}
      </Actions>
    </Modal>
  );
}

// What deleting these does to each, projects first and then folders from the inside out.
export function removalOf(info: LibraryInfo, paths: string[], files: LibraryItem[], items: LibraryItem[]) {
  const projects = paths.filter((path) => isProject(info, 'mine', path)),
    gone = (path: string) => projects.some((project) => inside(path, project));
  const theirs = items.filter((item) => item.folder && projects.some((project) => within(item, project)));
  return {
    projects,
    plain: paths.filter((path) => !gone(path)).sort((a, b) => b.split('/').length - a.split('/').length),
    files: files.filter((file) => !file.folder || !gone(file.folder)),
    own: theirs.filter((item) => item.access === 'owner').length,
    returned: theirs.filter((item) => item.access !== 'owner').length,
    others: (info.projects || []).filter((project) => !projects.includes(project)),
  };
}

// Deletes folders, projects and files, asking once what happens to what is in the projects.
export function RemoveManyDialog(props: Props) {
  const { items, folders, info, close, done } = props;
  const [{ projects, plain, files, own, returned, others }] = useState(() =>
      removalOf(info, props.paths, props.files, items)
    ),
    [notes] = useState(() =>
      [...new Set(plain.map((path) => folderWarning(info, folders, items, path, parentOf(path))))]
        .filter(Boolean)
        .join(' ')
    ),
    [unshared] = useState(() => info.mine.some((share) => plain.includes(share.folder)));
  const [task, setTask] = useState<'move' | 'delete'>(others.length ? 'move' : 'delete'),
    [to, setTo] = useState(others[0] || ''),
    { busy, error, run } = useTask(close),
    removed = useRef(new Set<string>());
  const moves = !!own && task === 'move',
    count = props.paths.length + props.files.length;
  const remove = async () => {
    const targets = [
      ...files.map((file) => ({
        key: file.id,
        name: file.name,
        send: () => api(`/api/library/${encodeURIComponent(file.id)}`, 'DELETE'),
      })),
      ...[...projects, ...plain].map((folder) => ({
        key: `folder:${folder}`,
        name: folder,
        send: () =>
          api('/api/library/folders', 'DELETE', {
            folder,
            ...(!projects.includes(folder) ? {} : moves ? { to } : own ? { files: 'delete' } : {}),
          }),
      })),
    ];
    await forEachItem(
      targets.filter(({ key }) => !removed.current.has(key)),
      async ({ key, send }) => {
        await send();
        removed.current.add(key);
      },
      '{{count}} items failed'
    );
    done(i18n.t('{{count}} items deleted', { count }));
  };
  return (
    <Modal size="small" title={i18n.t('Delete {{count}} items', { count })} onClose={close} busy={busy} dirty={false}>
      <Actions action={i18n.t('Delete')} danger busy={busy} error={error} run={() => void run(remove)}>
        {!!projects.length && (
          <p className="dlg-hint">
            {i18n.t('{{count}} projects are deleted, with their folders and sharing. This can’t be undone.', {
              count: projects.length,
            })}
          </p>
        )}
        {!!own && (
          <Field label={i18n.t('What happens to your {{count}} files', { count: own })}>
            <Select<'move' | 'delete'>
              value={task}
              pick={setTask}
              options={[
                { id: 'move', text: i18n.t('Move them to another project'), disabled: !others.length },
                { id: 'delete', text: i18n.t('Delete them') },
              ]}
            />
          </Field>
        )}
        {moves && (
          <Field label={i18n.t('Move to')} help={i18n.t('Whoever can open that project will be able to open them.')}>
            <Select value={to} pick={setTo} options={others.map((id) => ({ id, text: id }))} />
          </Field>
        )}
        {!!own && !moves && (
          <p className="dlg-hint warn">
            {i18n.t('The files are deleted with all their versions. Copies on printers stay.')}
          </p>
        )}
        {!!returned && (
          <p className="dlg-hint">
            {i18n.t('{{count}} files added by others go back to them, to organize.', { count: returned })}
          </p>
        )}
        {!!plain.length && (
          <p className="dlg-hint">
            {[
              i18n.t('{{count}} folders are removed, and what is in them moves up a level.', { count: plain.length }),
              unshared && i18n.t('Its sharing ends too.'),
              notes,
            ]
              .filter(Boolean)
              .join(' ')}
          </p>
        )}
        {!!files.length && (
          <p className="dlg-hint warn">
            {i18n.t('{{count}} selected files are deleted with all their versions. Copies on printers stay.', {
              count: files.length,
            })}
          </p>
        )}
      </Actions>
    </Modal>
  );
}
