import i18n from '../i18n';
import { useState } from 'react';
import { api } from '../api';
import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { Select } from '../components/Select';
import { sharedNames } from './folders';
import type { LibraryInfo } from './folders';
import { placeOf, projectKey } from './similar';
import { within } from './types';
import type { LibraryItem } from './types';

// Deletes a project: its owner's files go to another one, or are deleted too.
export function RemoveProjectDialog({
  project,
  info,
  items,
  close,
  done,
}: {
  project: string;
  info: LibraryInfo;
  items: LibraryItem[];
  close: () => void;
  done: (message: string) => void;
}) {
  const files = items.filter((item) => item.folder && within(item, project)),
    own = files.filter((item) => item.access === 'owner').length,
    returned = files.length - own,
    others = (info.projects || []).filter((entry) => entry !== project);
  const [task, setTask] = useState<'move' | 'delete'>(others.length ? 'move' : 'delete'),
    [to, setTo] = useState(others[0] || ''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const moves = !!own && task === 'move';
  return (
    <Modal size="small" title={i18n.t('Delete project')} subtitle={project} onClose={close} busy={busy} dirty={false}>
      <Modal.Body className="form">
        {!own && <p className="dlg-hint">{i18n.t('Its folders and sharing go with it. This can’t be undone.')}</p>}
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
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <Modal.Actions>
          <Modal.Cancel />
          <Button
            variant="danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await api('/api/library/folders', 'DELETE', {
                  folder: project,
                  ...(moves ? { to } : own ? { files: 'delete' } : {}),
                });
                done(i18n.t('Deleted the project {{name}}', { name: project }));
                close();
              } catch (err) {
                setError((err as Error).message);
                setBusy(false);
              }
            }}
          >
            {i18n.t('Delete project')}
          </Button>
        </Modal.Actions>
      </Modal.Body>
    </Modal>
  );
}

// Which model a print file sliced elsewhere is of.
export function LinkDialog({
  item,
  items,
  info,
  close,
}: {
  item: LibraryItem;
  items: LibraryItem[];
  info: LibraryInfo;
  close: () => void;
}) {
  const models = modelsNear(item, items, info),
    start = item.modelId || '';
  const [model, setModel] = useState(start),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  return (
    <Modal
      size="small"
      title={i18n.t('Link to a model')}
      subtitle={item.name}
      onClose={close}
      busy={busy}
      dirty={model !== start}
    >
      <Modal.Body className="form">
        <Field label={i18n.t('Model')} help={i18n.t('The file is listed below the model you choose.')}>
          <Select
            value={model}
            pick={setModel}
            options={[{ id: '', text: i18n.t('None') }, ...models.map(({ id, name }) => ({ id, text: name }))]}
          />
        </Field>
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <Modal.Actions>
          <Modal.Cancel />
          <Button
            variant="primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await api(`/api/library/${encodeURIComponent(item.id)}`, 'PATCH', { model: model || null });
                close();
              } catch (err) {
                setError((err as Error).message);
                setBusy(false);
              }
            }}
          >
            {i18n.t('Save')}
          </Button>
        </Modal.Actions>
      </Modal.Body>
    </Modal>
  );
}
// The models of a file's project.
export function modelsNear(item: LibraryItem, items: LibraryItem[], info: LibraryInfo) {
  const place = (entry: LibraryItem) => projectKey(info, placeOf(entry));
  const at = place(item);
  return at === null ? [] : items.filter((entry) => entry.kind === 'model' && place(entry) === at);
}

// Files that were shared on their own, from when that ended.
export function EndedShares({ info, report }: { info: LibraryInfo; report: (message: string, bad: boolean) => void }) {
  if (!info.ended?.length) return null;
  return (
    <section className="lib-ended" role="status">
      <p>
        <strong>{i18n.t('These files are no longer shared')}</strong>
      </p>
      <p className="dlg-hint">
        {i18n.t('Only projects and folders are shared now. Share the project of a file to open it again.')}
      </p>
      <ul>
        {info.ended.map((entry) => (
          <li key={entry.id}>
            {entry.name} <span className="lib-sub">{sharedNames(info, [entry])}</span>
          </li>
        ))}
      </ul>
      <Button
        size="small"
        onClick={() => void api('/api/library/ended-shares', 'DELETE').catch((err: Error) => report(err.message, true))}
      >
        {i18n.t('Got it')}
      </Button>
    </section>
  );
}
