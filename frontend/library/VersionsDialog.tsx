import { FileDrop } from '../components/FileDrop';
import i18n from '../i18n';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { hubSettings } from '../hubSettings';
import { may } from '../permissions';
import { Button } from '../components/Button';
import { Badge } from '../components/Badge';
import { askConfirm } from '../components/ConfirmDialog';
import { DateTime } from '../components/DateTime';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { RowActions } from '../components/RowActions';
import { Hint } from '../components/Tooltip';
import { fullDate } from './fileFacts';
import { UploadProgress } from '../components/UploadProgress';
import type { UploadProgressState } from '../components/UploadProgress';
import { bytes, extensions } from './types';
import type { LibraryItem, LibraryVersion } from './types';

export function VersionEntry({
  item,
  version,
  busy,
  restore,
  pin,
  split,
  request,
}: {
  item: LibraryItem;
  version: LibraryVersion;
  busy: boolean;
  restore: (version: number) => void;
  pin: (version: number, pinned: boolean) => void;
  split?: (version: LibraryVersion) => void;
  request?: (version: number) => void;
}) {
  const url = `/api/library/${encodeURIComponent(item.id)}/versions/${version.version}`;
  return (
    <li className="lib-version" data-removed={version.removedAt ? 'true' : undefined}>
      {version.thumb ? (
        <img className="lib-thumb" src={`${url}/thumb`} alt="" loading="lazy" />
      ) : (
        <span className="lib-thumb empty">{/\.([^.]+)$/.exec(version.name)?.[1]?.toUpperCase()}</span>
      )}
      <div className="lib-version-text">
        <p>
          <strong>{i18n.t('Version {{number}}', { number: version.version })}</strong>
          {version.current && <Badge tone="ok">{i18n.t('Current')}</Badge>}
          {version.pinned && <Badge>{i18n.t('Pinned')}</Badge>}
        </p>
        {version.message && <p className="lib-version-message">{version.message}</p>}
        {version.originalName && (
          <p className="lib-version-message">{i18n.t('Was {{name}}', { name: version.originalName })}</p>
        )}
        {version.restoredFrom && (
          <p className="lib-version-message">
            {i18n.t('Restored from version {{number}}', { number: version.restoredFrom })}
          </p>
        )}
        <p className="lib-sub">
          <DateTime value={version.at} focusable /> · {version.by && <>{version.by} · </>}
          <Hint text={`SHA-256 ${version.sha256}`}>{version.name}</Hint> · {bytes(version.size)}
        </p>
        {version.removedAt ? (
          <p className="lib-sub">{i18n.t('File removed on {{date}}', { date: fullDate(version.removedAt) })}</p>
        ) : (
          version.expiresAt && (
            <p className="lib-sub">
              {i18n.t('File kept until {{date}}, unless pinned', { date: fullDate(version.expiresAt) })}
            </p>
          )
        )}
        {version.prints.map((print) => (
          <p className="lib-sub" key={print.id}>
            ↳ {print.name}
            {print.removedAt && ` · ${i18n.t('File removed on {{date}}', { date: fullDate(print.removedAt) })}`}
          </p>
        ))}
      </div>
      {!version.removedAt && (
        <RowActions
          label={i18n.t('More actions for version {{number}}', { number: version.version })}
          main={
            !version.current &&
            item.can?.addVersion && {
              label: i18n.t('Restore'),
              name: i18n.t('Restore version {{number}}', { number: version.version }),
              disabled: busy,
              run: () => restore(version.version),
            }
          }
          secondary={[
            {
              label: i18n.t('Download version {{number}}', { number: version.version }),
              href: `${url}/download`,
              icon: <path d="M12 4v11m-5-5 5 5 5-5M5 20h14" />,
            },
          ]}
          more={[
            request && { label: i18n.t('Request print…'), disabled: busy, run: () => request(version.version) },
            item.can?.edit && {
              label: i18n.t(version.pinned ? 'Unpin' : 'Pin'),
              disabled: busy,
              run: () => pin(version.version, !version.pinned),
            },
            split && {
              label: i18n.t('Split version…'),
              disabled: busy,
              run: () => split(version),
            },
          ]}
        />
      )}
    </li>
  );
}

export function VersionsDialog({
  item,
  close,
  request,
}: {
  item: LibraryItem;
  close: () => void;
  request: (version: number) => void;
}) {
  const [versions, setVersions] = useState<LibraryVersion[]>([]),
    [file, setFile] = useState<File | null>(null),
    [message, setMessage] = useState(''),
    [progress, setProgress] = useState<UploadProgressState>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0);
  const base = `/api/library/${encodeURIComponent(item.id)}`;
  useEffect(() => {
    let active = true;
    api<LibraryVersion[]>(`${base}/versions`)
      .then((list) => {
        if (active) setVersions(list);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [base, item.version, revision]);
  // The version on screen: the server refuses if someone replaced it meanwhile.
  const current = versions.find((version) => version.current)?.version ?? item.version;
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
      setRevision((n) => n + 1);
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const { versionDays } = hubSettings();
  return (
    <Modal
      size="large"
      title={i18n.t('Versions')}
      subtitle={item.name}
      onClose={close}
      busy={busy}
      dirty={!!file || !!message}
    >
      <Modal.Body>
        <p className="dlg-hint">
          {versionDays
            ? i18n.t(
                'A replaced version keeps its file for {{count}} days. After that the file and what was sliced from it are deleted, and only the history stays. Pin a version to keep it.',
                { count: versionDays }
              )
            : i18n.t('Replaced versions keep their files.')}
        </p>
        {item.can?.addVersion && (
          <form
            className="form lib-version-form"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!file) return setError(i18n.t('Choose a non-empty file'));
              const query = new URLSearchParams({ name: file.name, message, base: String(current) });
              if (await run(() => window.LibraryBridge.upload(`${base}/versions?${query}`, file, setProgress))) {
                setFile(null);
                setMessage('');
              }
            }}
          >
            <FileDrop
              key={revision}
              hint={i18n.t('New version')}
              accept={extensions}
              disabled={busy}
              onChange={setFile}
            />
            <Field label={i18n.t('What changed (optional)')}>
              <input
                value={message}
                maxLength={1000}
                disabled={busy}
                onChange={(event) => setMessage(event.target.value)}
              />
            </Field>
            <div>
              <Button variant="primary" type="submit" disabled={busy || !file}>
                {i18n.t('Upload version')}
              </Button>
            </div>
            <UploadProgress value={progress} />
          </form>
        )}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <ol className="lib-versions">
          {versions.map((version) => (
            <VersionEntry
              key={version.version}
              item={item}
              version={version}
              busy={busy}
              restore={(number) => void run(() => api(`${base}/versions/${number}/restore`, 'POST', { base: current }))}
              pin={(number, pinned) => void run(() => api(`${base}/versions/${number}/pin`, 'PUT', { pinned }))}
              split={
                item.can?.remove && versions.length > 1
                  ? (entry) =>
                      void askConfirm({
                        title: i18n.t('Split version {{number}}?', { number: entry.version }),
                        message: i18n.t(
                          'It becomes a file of its own in the same project, {{name}}, with its prints. Comments stay with {{file}}.',
                          { name: entry.originalName || entry.name, file: item.name }
                        ),
                        action: i18n.t('Split'),
                      }).then((yes) => yes && run(() => api(`${base}/versions/${entry.version}/split`, 'POST', {})))
                  : undefined
              }
              request={may('print:submit') ? request : undefined}
            />
          ))}
        </ol>
      </Modal.Body>
    </Modal>
  );
}
