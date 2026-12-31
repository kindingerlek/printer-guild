import i18n from '../i18n';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { hubSettings } from '../hubSettings';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { DateTime } from '../components/DateTime';
import { Field, checkFields } from '../components/Field';
import { Modal } from '../components/Modal';
import { useReorder } from '../components/Reorder';
import { Select } from '../components/Select';
import { commonName } from './similar';
import type { LibraryItem, LibraryVersion } from './types';
import type { Upload } from './uploads';

type Entry = LibraryVersion & { id: string };

// Makes several files versions of one: in which order, and under which name.
export function JoinDialog({
  items,
  close,
  done,
}: {
  items: LibraryItem[];
  close: () => void;
  done: (message: string) => void;
}) {
  // Taken once: joining takes them off the list.
  const [files] = useState(items),
    [entries, setEntries] = useState<Entry[] | null>(null),
    [moved, setMoved] = useState(false);
  const [first] = useState(() => commonName(files.map((file) => file.name))),
    [name, setName] = useState(first),
    [problem, setProblem] = useState<string>(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all(
      files.map(async ({ id }) =>
        (await api<LibraryVersion[]>(`/api/library/${encodeURIComponent(id)}/versions`)).map((entry) => ({
          ...entry,
          id,
        }))
      )
    ).then(
      (lists) => active && setEntries(lists.flat().sort((a, b) => a.at - b.at || a.version - b.version)),
      (err: Error) => active && setError(err.message)
    );
    return () => {
      active = false;
    };
  }, [files]);
  const keyOf = (entry: Entry) => `${entry.id}:${entry.version}`;
  const order = useReorder({
    items: entries || [],
    idOf: keyOf,
    nameOf: (entry) => entry.originalName || entry.name,
    disabled: busy,
    arrows: false,
    onDrop: (key, target) => {
      const next = [...entries!],
        [entry] = next.splice(
          next.findIndex((item) => keyOf(item) === key),
          1
        );
      next.splice(target, 0, entry);
      setEntries(next);
      setMoved(true);
    },
  });
  const last = entries?.[entries.length - 1],
    ext = /\.[^.]+$/.exec(last?.name || files[files.length - 1].name)?.[0] || '';
  return (
    <Modal
      size="medium"
      title={i18n.t('Join as versions')}
      subtitle={i18n.t('{{count}} files', { count: files.length })}
      onClose={close}
      busy={busy}
      dirty={moved || name !== first}
    >
      <Modal.Body className="form">
        <form
          className="form"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            const { name: missing } = checkFields(event.currentTarget, ['name']);
            setProblem(missing);
            if (missing || !entries) return;
            setBusy(true);
            setError('');
            try {
              const list = entries.map(({ id, version }) => ({ id, version }));
              const item = await api<LibraryItem>('/api/library/join', 'POST', { order: list, name: `${name}${ext}` });
              done(i18n.t('{{count}} files are now versions of {{name}}', { count: files.length, name: item.name }));
              close();
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          }}
        >
          <Field label={i18n.t('Name')} error={problem}>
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
          <p className="dlg-hint">
            {i18n.t('From the oldest to the current version. Older ones are pinned, so their files stay.')}
          </p>
          <ol className="lib-join" ref={order.list} aria-label={i18n.t('Versions')}>
            {entries?.map((entry, index) => (
              <li
                key={keyOf(entry)}
                ref={order.row(keyOf(entry))}
                className={order.dragging === keyOf(entry) ? 'is-dragging' : undefined}
              >
                {order.handle(entry, index)}
                <span className="lib-mark">v{index + 1}</span>
                <span className="lib-join-text">
                  <span>{entry.originalName || entry.name}</span>
                  <span className="lib-sub">
                    <DateTime value={entry.at} />
                    {entry.by && ` · ${entry.by}`}
                    {entry.removedAt && ` · ${i18n.t('File removed')}`}
                  </span>
                </span>
                {entry === last && <Badge tone="ok">{i18n.t('Current')}</Badge>}
              </li>
            ))}
            {order.marker}
          </ol>
          {order.hint}
          {order.status}
          {last?.removedAt && (
            <p className="dlg-hint warn" role="status">
              {i18n.t('The last one no longer has its file. Choose another as the current version.')}
            </p>
          )}
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <Modal.Actions>
            <Modal.Cancel />
            <Button variant="primary" type="submit" disabled={busy || !entries || !!last?.removedAt}>
              {i18n.t('Join')}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}

// Which of the files to upload are new versions of one in the project.
export type Onto = Map<Upload, LibraryItem>;
export function NewVersionDialog({
  found,
  close,
  chosen,
}: {
  found: Onto;
  close: () => void;
  chosen: (onto: Onto) => void;
}) {
  const { versionDays } = hubSettings();
  const [apart, setApart] = useState(new Set<Upload>());
  return (
    <Modal size="medium" title={i18n.t('New version or another file?')} onClose={close} dirty={!!apart.size}>
      <Modal.Body className="form">
        <p className="dlg-hint">{i18n.t('The project already has files with a similar name.')}</p>
        {[...found].map(([entry, item]) => (
          <Field
            key={`${entry.path}/${entry.file.name}`}
            label={entry.file.name}
            help={
              !apart.has(entry) &&
              (versionDays
                ? i18n.t(
                    'What it replaces keeps its file for {{count}} days, or for good if you pin it under Versions.',
                    { count: versionDays }
                  )
                : i18n.t('Replaced versions keep their files.'))
            }
          >
            <Select<'version' | 'file'>
              value={apart.has(entry) ? 'file' : 'version'}
              pick={(kind) => {
                const next = new Set(apart);
                if (kind === 'file') next.add(entry);
                else next.delete(entry);
                setApart(next);
              }}
              options={[
                { id: 'version', text: i18n.t('New version of {{name}}', { name: item.name }) },
                { id: 'file', text: i18n.t('Separate file') },
              ]}
            />
          </Field>
        ))}
        <Modal.Actions>
          <Modal.Cancel />
          <Button
            variant="primary"
            onClick={() => {
              close();
              chosen(new Map([...found].filter(([entry]) => !apart.has(entry))));
            }}
          >
            {i18n.t('Upload')}
          </Button>
        </Modal.Actions>
      </Modal.Body>
    </Modal>
  );
}
