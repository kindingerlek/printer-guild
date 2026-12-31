import i18n from '../i18n';
import { useState } from 'react';
import { api } from '../api';
import { Button } from '../components/Button';
import { askConfirm } from '../components/ConfirmDialog';
import { Checkbox } from '../components/Checkbox';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { HintButton } from '../components/Tooltip';
import { moveWarning } from './folders';
import type { LibraryInfo, Place } from './folders';
import { ProjectChoice, choiceOf, chosenPlace, settlePlace } from './ProjectChoice';
import type { LibraryItem } from './types';

const url = (item: LibraryItem) => `/api/library/${encodeURIComponent(item.id)}`;
export const movable = (item: LibraryItem) => !!item.can?.move && (!item.access || item.access === 'owner');
const removable = (item: LibraryItem) => !!item.can?.edit && item.can.remove !== false;

// One file at a time; one that fails doesn't stop the rest.
export async function forEachItem<T extends { name: string }>(
  items: T[],
  run: (item: T) => Promise<unknown>,
  failure = '{{count}} files failed'
) {
  const failed: string[] = [];
  for (const item of items) {
    try {
      await run(item);
    } catch (err) {
      failed.push(`${item.name}: ${(err as Error).message}`);
    }
  }
  if (failed.length) throw new Error(`${i18n.t(failure, { count: failed.length })}. ${failed.slice(0, 3).join(' · ')}`);
}
export const moveItems = (items: LibraryItem[], place: Place) =>
  forEachItem(items, (item) => api(url(item), 'PATCH', place));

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

// Marks them all as tests or, when they all are, as not. A print file that is one because
// of its model is changed on the model, unless that is picked too.
export function testChange(items: LibraryItem[]) {
  const test = !items.length || !items.every((item) => item.isTest),
    targets = items.filter((item) => (test ? !item.isTest : item.test));
  return {
    label: test ? 'Mark as test' : 'Not a test',
    targets,
    denied: !items.every((item) => item.can?.edit)
      ? 'Not allowed for every selected file'
      : targets.length
        ? ''
        : 'These are tests because of their model. Change the model.',
    run: async (report: (message: string, bad?: boolean) => void) => {
      try {
        await forEachItem(targets, (item) => api(url(item), 'PATCH', { test }));
        report(i18n.t('{{count}} files updated', { count: targets.length }));
        return true;
      } catch (err) {
        report((err as Error).message, true);
        return false;
      }
    },
  };
}

type Task = 'move' | 'tag' | 'join';
export const canRemove = (items: LibraryItem[]) => items.every(removable);
export function BulkBar({
  items,
  folders = [],
  together = true,
  joining = '',
  clear,
  open,
  report,
}: {
  items: LibraryItem[];
  // Folders and projects, and whether all can go to the same place.
  folders?: string[];
  together?: boolean;
  // Why the files can't be versions of one, if so.
  joining?: string;
  clear: () => void;
  open: (task: Task | 'remove') => void;
  report: (message: string, bad?: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const edit = items.every((item) => item.can?.edit),
    move = items.every(movable) && together,
    drop = canRemove(items),
    test = testChange(items);
  const remove = async () => {
    if (folders.length) return open('remove');
    setBusy(true);
    await removeItems(items, report);
    setBusy(false);
  };
  const mark = async () => {
    setBusy(true);
    const ok = await test.run(report);
    setBusy(false);
    if (ok) clear();
  };
  const denied = i18n.t('Not allowed for every selected file'),
    filesOnly = folders.length ? i18n.t('Only for files') : '';
  return (
    <div className="lib-bulk" role="toolbar" aria-label={i18n.t(folders.length ? 'Selected items' : 'Selected files')}>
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
      <strong role="status">{i18n.t('{{count}} selected', { count: items.length + folders.length })}</strong>
      <HintButton
        size="small"
        disabled={busy || !move}
        hint={
          move ? '' : together ? denied : i18n.t('Files go in projects, and projects in folders. Move them separately.')
        }
        onClick={() => open('move')}
      >
        {i18n.t('Move…')}
      </HintButton>
      <HintButton
        size="small"
        disabled={busy || !edit || !!filesOnly}
        hint={filesOnly || (edit ? '' : denied)}
        onClick={() => open('tag')}
      >
        {i18n.t('Tag…')}
      </HintButton>
      <HintButton
        size="small"
        disabled={busy || !!filesOnly || !!test.denied}
        hint={filesOnly || (test.denied && i18n.t(test.denied))}
        onClick={() => void mark()}
      >
        {i18n.t(test.label)}
      </HintButton>
      {items.length > 1 && (
        <HintButton
          size="small"
          disabled={busy || !!filesOnly || !!joining}
          hint={filesOnly || (joining && i18n.t(joining))}
          onClick={() => open('join')}
        >
          {i18n.t('Join versions…')}
        </HintButton>
      )}
      <HintButton
        size="small"
        variant="danger"
        disabled={busy || !drop}
        hint={drop ? '' : denied}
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
  task: 'move' | 'tag';
  items: LibraryItem[];
  all: LibraryItem[];
  folders: string[];
  info: LibraryInfo;
  close: () => void;
  done: (message: string) => void;
}) {
  // Taken once: files changed by the first requests may leave the list.
  const [targets] = useState(items),
    [choice, setChoice] = useState(() => choiceOf()),
    [add, setAdd] = useState(''),
    [drop, setDrop] = useState(new Set<string>()),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const count = targets.length,
    present = [
      ...new Map(targets.flatMap((item) => (item.tags || []).map((tag) => [tag.toLowerCase(), tag]))).values(),
    ];
  const added = add
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
  const nothing = task === 'tag' && !added.length && !drop.size;
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      if (task === 'move') await moveItems(targets, await settlePlace(choice));
      else
        await forEachItem(targets, (item) =>
          api(url(item), 'PATCH', { tags: changeTags(item.tags || [], added, drop) })
        );
      done(i18n.t('{{count}} files updated', { count }));
      close();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  // Files with no project yet need one to move to.
  const placed = targets.some((item) => item.folder || item.sharedFolder);
  const warning = task === 'move' ? moveWarning(info, targets, all, chosenPlace(choice)?.share ? '' : choice.at) : '';
  const title = { move: 'Move {{count}} files', tag: 'Tag {{count}} files' }[task];
  return (
    <Modal
      size="small"
      title={i18n.t(title, { count })}
      onClose={close}
      busy={busy}
      dirty={task === 'move' ? !!choice.at : !nothing}
    >
      <Modal.Body className="form">
        {task === 'move' && (
          <ProjectChoice info={info} folders={folders} value={choice} change={setChoice} none={placed} />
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
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <Modal.Actions>
          <Modal.Cancel />
          <Button
            variant="primary"
            disabled={
              busy ||
              nothing ||
              (task === 'move' && !placed && !choice.at) ||
              (choice.at === '//new' && !choice.name.trim())
            }
            onClick={() => void save()}
          >
            {i18n.t(task === 'move' ? 'Move' : 'Save')}
          </Button>
        </Modal.Actions>
      </Modal.Body>
    </Modal>
  );
}
