import i18n from '../i18n';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Button } from '../components/Button';
import { askConfirm } from '../components/ConfirmDialog';
import { Checkbox } from '../components/Checkbox';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { Select } from '../components/Select';
import { HintButton } from '../components/Tooltip';
import { moveWarning } from './folders';
import type { LibraryInfo } from './folders';
import { ShareFields } from './ShareDialog';
import type { Person } from './ShareDialog';
import type { LibraryItem, ShareLevel } from './types';

const url = (item: LibraryItem) => `/api/library/${encodeURIComponent(item.id)}`;
export const movable = (item: LibraryItem) => !!item.can?.edit && (!item.access || item.access === 'owner');

// One file at a time; one that fails doesn't stop the rest.
export async function forEachItem(items: LibraryItem[], run: (item: LibraryItem) => Promise<unknown>) {
  const failed: string[] = [];
  for (const item of items) {
    try {
      await run(item);
    } catch (err) {
      failed.push(`${item.name}: ${(err as Error).message}`);
    }
  }
  if (failed.length)
    throw new Error(`${i18n.t('{{count}} files failed', { count: failed.length })}. ${failed.slice(0, 3).join(' · ')}`);
}
export const moveItems = (items: LibraryItem[], folder: string) =>
  forEachItem(items, (item) => api(url(item), 'PATCH', { folder }));

// The tags of one file after adding some and removing others, ignoring case.
export function changeTags(current: string[], add: string[], remove: Set<string>) {
  const kept = current.filter((tag) => !remove.has(tag.toLowerCase())),
    known = new Set(kept.map((tag) => tag.toLowerCase()));
  return [...kept, ...add.filter((tag) => !known.has(tag.toLowerCase()))];
}

// Asks first. Says how it went, or nothing when the answer was no.
export async function removeItems(items: LibraryItem[], report: (message: string, bad?: boolean) => void) {
  if (
    !(await askConfirm({
      message: i18n.t(
        'Delete {{count}} selected files? Models lose all their versions, but their sliced print files stay unless selected too. Copies on printers stay.',
        { count: items.length }
      ),
      action: i18n.t('Delete'),
      danger: true,
    }))
  )
    return;
  try {
    await forEachItem(items, (item) => api(url(item), 'DELETE'));
    report(i18n.t('{{count}} files deleted', { count: items.length }));
  } catch (err) {
    report((err as Error).message, true);
  }
}

type Task = 'move' | 'tag' | 'share';
export function BulkBar({
  items,
  clear,
  open,
  report,
}: {
  items: LibraryItem[];
  clear: () => void;
  open: (task: Task) => void;
  report: (message: string, bad?: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const edit = items.every((item) => item.can?.edit),
    move = items.every(movable),
    share = items.every((item) => item.can?.share);
  const remove = async () => {
    setBusy(true);
    await removeItems(items, report);
    setBusy(false);
  };
  const denied = i18n.t('Not allowed for every selected file');
  return (
    <div className="lib-bulk" role="toolbar" aria-label={i18n.t('Selected files')}>
      <HintButton
        variant="ghost"
        size="small"
        className="icon"
        hint={i18n.t('Clear selection')}
        aria-label={i18n.t('Clear selection')}
        disabled={busy}
        onClick={clear}
      >
        ✕
      </HintButton>
      <strong role="status">{i18n.t('{{count}} selected', { count: items.length })}</strong>
      <HintButton size="small" disabled={busy || !move} hint={move ? '' : denied} onClick={() => open('move')}>
        {i18n.t('Move…')}
      </HintButton>
      <HintButton size="small" disabled={busy || !edit} hint={edit ? '' : denied} onClick={() => open('tag')}>
        {i18n.t('Tag…')}
      </HintButton>
      <HintButton size="small" disabled={busy || !share} hint={share ? '' : denied} onClick={() => open('share')}>
        {i18n.t('Share…')}
      </HintButton>
      <HintButton
        size="small"
        variant="danger"
        disabled={busy || !edit}
        hint={edit ? '' : denied}
        onClick={() => void remove()}
      >
        {i18n.t('Delete…')}
      </HintButton>
    </div>
  );
}

export function BulkDialog({
  task,
  items,
  all,
  folders,
  info,
  close,
  done,
}: {
  task: Task;
  items: LibraryItem[];
  all: LibraryItem[];
  folders: string[];
  info: LibraryInfo;
  close: () => void;
  done: (message: string) => void;
}) {
  // Taken once: files changed by the first requests may leave the list.
  const [targets] = useState(items),
    [folder, setFolder] = useState(''),
    [add, setAdd] = useState(''),
    [drop, setDrop] = useState(new Set<string>()),
    [people, setPeople] = useState<Person[] | null>(null),
    [everyone, setEveryone] = useState<ShareLevel | ''>(''),
    [users, setUsers] = useState<Record<string, ShareLevel>>({}),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (task !== 'share') return;
    let active = true;
    api<Person[]>('/api/library/people')
      .then((list) => active && setPeople(list))
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [task]);
  const count = targets.length,
    present = [
      ...new Map(targets.flatMap((item) => (item.tags || []).map((tag) => [tag.toLowerCase(), tag]))).values(),
    ];
  const added = add
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
  const nothing =
    task === 'tag' ? !added.length && !drop.size : task === 'share' && !everyone && !Object.keys(users).length;
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      if (task === 'move') await moveItems(targets, folder);
      else if (task === 'tag')
        await forEachItem(targets, (item) =>
          api(url(item), 'PATCH', { tags: changeTags(item.tags || [], added, drop) })
        );
      else
        await forEachItem(targets, (item) =>
          api(`${url(item)}/shares`, 'PUT', {
            everyone: everyone || item.shares?.everyone || null,
            users: { ...item.shares?.users, ...users },
          })
        );
      done(i18n.t('{{count}} files updated', { count }));
      close();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  const warning = task === 'move' ? moveWarning(info, targets, all, folder) : '';
  const title = { move: 'Move {{count}} files', tag: 'Tag {{count}} files', share: 'Share {{count}} files' }[task];
  return (
    <Modal
      size={task === 'share' ? 'medium' : 'small'}
      title={i18n.t(title, { count })}
      onClose={close}
      busy={busy}
      dirty={task === 'move' ? !!folder : !nothing}
    >
      <Modal.Body className="form">
        {task === 'move' && (
          <Field label={i18n.t('Folder')}>
            <Select
              value={folder}
              pick={setFolder}
              options={[{ id: '', text: i18n.t('No folder') }, ...folders.map((id) => ({ id, text: id }))]}
            />
          </Field>
        )}
        {warning && (
          <p className="dlg-hint warn" role="status">
            {warning}
          </p>
        )}
        {task === 'tag' && (
          <>
            <Field label={i18n.t('Add tags')} help={i18n.t('Separate tags with commas.')}>
              <input
                value={add}
                placeholder={i18n.t('gifts, magnets, PETG')}
                onChange={(event) => setAdd(event.target.value)}
              />
            </Field>
            {!!present.length && (
              <fieldset className="lib-tag-drop">
                <legend>{i18n.t('Remove tags')}</legend>
                {present.map((tag) => (
                  <Checkbox
                    key={tag.toLowerCase()}
                    label={tag}
                    checked={drop.has(tag.toLowerCase())}
                    onChange={() => {
                      const next = new Set(drop);
                      if (!next.delete(tag.toLowerCase())) next.add(tag.toLowerCase());
                      setDrop(next);
                    }}
                  />
                ))}
              </fieldset>
            )}
          </>
        )}
        {task === 'share' && (
          <>
            <p className="dlg-hint">
              {i18n.t(
                'Adds to who each file is already shared with. To stop sharing, open the file’s own Share… menu.'
              )}
            </p>
            {people && (
              <ShareFields
                people={people}
                everyone={everyone}
                users={users}
                none={i18n.t('Don’t change')}
                change={(nextEveryone, nextUsers) => {
                  setEveryone(nextEveryone);
                  setUsers(nextUsers);
                }}
              />
            )}
          </>
        )}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <Modal.Actions>
          <Modal.Cancel />
          <Button variant="primary" disabled={busy || nothing} onClick={() => void save()}>
            {i18n.t(task === 'move' ? 'Move' : 'Save')}
          </Button>
        </Modal.Actions>
      </Modal.Body>
    </Modal>
  );
}
