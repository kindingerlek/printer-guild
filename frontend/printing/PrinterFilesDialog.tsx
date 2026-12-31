import i18n from '../i18n';
import { Fragment, useEffect, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import { api } from '../api';
import { may, mayPrintDirect } from '../permissions';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { SegmentedControl } from '../components/SegmentedControl';
import { Select } from '../components/Select';
import { UploadProgress } from '../components/UploadProgress';
import type { UploadProgressState } from '../components/UploadProgress';
import { Hint } from '../components/Tooltip';
import { useStored } from '../components/useStored';
import { noInfo, placeIn } from '../library/folders';
import type { Place } from '../library/folders';
import { ProjectDialog, firstChoice, placeQuery, placeText } from '../library/ProjectChoice';
import { Icon, scopeLabels } from '../library/LibrarySidebar';
import { canPrint, canSend, fit } from '../library/SendDialog';
import { extensions, folderOf, scopeOf, sortedBy } from '../library/types';
import type { LibraryItem, LibraryScope, LibrarySort, Printer } from '../library/types';
import { NewVersionDialog } from '../library/JoinDialog';
import type { Onto } from '../library/JoinDialog';
import {
  accepted,
  droppedFiles,
  inProjectOf,
  newVersions,
  projectNameFor,
  uploadFolder,
  uploadUrl,
} from '../library/uploads';
import type { Upload } from '../library/uploads';
import {
  baseOf,
  browseLibrary,
  browsePrinter,
  crumbsOf,
  libraryFolders,
  parentOf,
  printerFolders,
  sorted,
} from './browse';
import type { PrinterFile } from './browse';
import { FileExplorer } from './FileExplorer';
import type { Layout, Picked } from './FileExplorer';

interface Request {
  printerId: string;
  printerName: string;
}
declare global {
  interface Window {
    PrinterFilesBridge: {
      openPrint: (printerId: string, file: string, sent?: { id: string; content?: string }) => void;
    };
  }
}
type Source = 'printer' | 'library';
type Sent = { file: string; libraryId: string; model?: boolean };

const withIcon = (icon: ComponentProps<typeof Icon>['name'], text: string) => (
  <span className="fx-label">
    <Icon name={icon} />
    {text}
  </span>
);

const readLibrary = () => {
  const state = typeof window === 'undefined' ? undefined : window.LibraryBridge?.snapshot();
  return {
    items: state?.library || [],
    copies: state?.copies || [],
    folders: state?.folders || [],
    info: state?.info || noInfo,
    slicer: state?.slicer || { available: false, printers: [] },
  };
};
const readPrinter = (id: string): Printer | undefined =>
  typeof window === 'undefined' ? undefined : window.PrinterDashboard?.list().find((entry) => entry.id === id);

// A button with only an icon. `why` says what keeps it disabled.
function Action({
  icon,
  label,
  why,
  className = '',
  ...rest
}: Omit<ComponentProps<typeof Button>, 'children'> & {
  icon: ComponentProps<typeof Icon>['name'];
  label: string;
  why?: string;
}) {
  return (
    <Hint text={[label, rest.disabled && why].filter(Boolean).join('\n')} className={`fx-action ${className}`.trim()}>
      <Button {...rest} className="icon" aria-label={label}>
        <Icon name={icon} />
      </Button>
    </Hint>
  );
}

export function FileDialog({ request, close }: { request: Request; close: () => void }) {
  const { printerId, printerName } = request;
  const seesPrinter = may('printers:files'),
    seesLibrary = may('library:view'),
    canStart = may('print:start'),
    direct = mayPrintDirect();
  const [source, setSource] = useState<Source>(seesLibrary ? 'library' : 'printer'),
    [scope, setScope] = useState<LibraryScope>('mine'),
    [folder, setFolder] = useState(''),
    [query, setQuery] = useState(''),
    [picked, setPicked] = useState<Picked>(null);
  const [layout, setLayout] = useStored<Layout>('filesLayout', 'list', (value) => ['list', 'grid'].includes(value)),
    [sort, setSort] = useStored<LibrarySort>('filesSort', sortedBy('date'), (value) =>
      ['date', 'name', 'size'].includes(value.by)
    );
  const [library, setLibrary] = useState(readLibrary),
    [printer, setPrinter] = useState(() => readPrinter(printerId));
  const [files, setFiles] = useState<PrinterFile[] | null>(null),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false),
    [progress, setProgress] = useState<UploadProgressState>(null),
    [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null),
    // The folder files dragged in from the computer would go to.
    [over, setOver] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null),
    filePicker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const changed = () => setLibrary(readLibrary());
    const moved = () => setPrinter(readPrinter(printerId));
    window.addEventListener('hub:library', changed);
    window.addEventListener('hub:printers', moved);
    changed();
    moved();
    return () => {
      window.removeEventListener('hub:library', changed);
      window.removeEventListener('hub:printers', moved);
    };
  }, [printerId]);
  useEffect(() => {
    if (!seesPrinter) return;
    let active = true;
    api<PrinterFile[]>(`/api/printers/${encodeURIComponent(printerId)}/files`)
      .then((result) => {
        if (!active) return;
        setFiles(result);
        setError('');
      })
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [printerId, seesPrinter, revision]);

  // The dialog would start on its first button, which is the other tab.
  useEffect(() => body.current?.querySelector<HTMLElement>('.seg-full [aria-pressed="true"]')?.focus(), []);

  const { items, copies, folders, info, slicer } = library;
  const onPrinter = source === 'printer';
  const go = (path: string) => {
    setFolder(path);
    setQuery('');
    setPicked(null);
    setMessage(null);
  };
  // Picks a file that may only be listed in a moment, and scrolls to it then.
  const revealing = useRef(false);
  const reveal = (what: Picked) => {
    revealing.current = true;
    setPicked(what);
  };
  useEffect(() => {
    const row = revealing.current && body.current?.querySelector('.fx-entry.on');
    if (!row) return;
    revealing.current = false;
    row.scrollIntoView({ block: 'nearest' });
  });
  const show = (next: Source, nextScope: LibraryScope = scope) => {
    setSource(next);
    setScope(nextScope);
    go('');
  };

  // What keeps a library file from being used on this printer.
  const blocked = (item: LibraryItem) => {
    if (item.kind !== 'model') {
      const fits = fit(item, printerId);
      if (fits.ok) return '';
      return item.printerModel
        ? i18n.t('Sliced for {{model}}', { model: item.printerModel })
        : i18n.t('Sliced for another printer');
    }
    if (!slicer.available) return i18n.t('The slicer service is not running');
    if (!slicer.printers.includes(printerId)) return i18n.t('This printer has no slicer profile');
    return '';
  };
  const places = libraryFolders(scope, folders, info),
    known = onPrinter ? printerFolders(files || []) : places.map(({ path }) => path),
    // Back to the top when the open folder is gone.
    inside = known.includes(folder) ? folder : '';
  const found = onPrinter
    ? browsePrinter(files || [], inside, query, [...items, ...copies], printerId)
    : browseLibrary(items, places, scope, inside, query, blocked);
  const listing = { folders: sorted(found.folders, sort), files: sorted(found.files, sort) };
  const crumbs = onPrinter
    ? crumbsOf(inside, i18n.t('On the printer'))
    : crumbsOf(
        inside,
        i18n.t(scopeLabels[scope]),
        (path) => places.find((place) => place.path === path)?.name || baseOf(path)
      );
  const chosen = picked && 'file' in picked ? found.files.find((entry) => entry.id === picked.file) : undefined,
    item = chosen?.item;

  // ---- Uploads
  const canUpload = may('library:upload') && (!onPrinter || canStart);
  // A printer without folders takes files at the top only.
  const target = !onPrinter || printer?.capabilities?.folders ? inside : '';
  // The library takes them in a project, which is asked for when none is open.
  const targetName = (path: string) => {
    if (onPrinter) return path || printerName;
    const place = placeIn(info, scope, path);
    return place && placeText(info, place);
  };
  const [asking, setAsking] = useState<{ name: string; parent: string; then: (place: Place) => Promise<void> } | null>(
    null
  );
  const [versioning, setVersioning] = useState<{ found: Onto; send: (onto: Onto) => void } | null>(null);
  const add = (list: Upload[], into: string) => {
    const place = onPrinter ? { folder: into } : placeIn(info, scope, into),
      first = list.find(({ file }) => accepted(file.name));
    if (place || !first) return void upload(list, place || { folder: '' });
    setAsking({
      name: projectNameFor(first.file.name, first.path),
      parent: scope === 'mine' ? into : '',
      then: (chosen) => upload(inProjectOf(list, chosen.folder), chosen),
    });
  };
  // Models sent to a printer stay in the hub, in the project chosen.
  const file = async (models: LibraryItem[], place: Place) => {
    for (const { id } of models) await api(`/api/library/${encodeURIComponent(id)}`, 'PATCH', place);
    setScope(place.share ? 'shared' : 'mine');
    setFolder([place.share, place.folder].filter(Boolean).join('/'));
    reveal({ file: models[models.length - 1].id });
    setMessage({
      text: i18n.t('{{count}} files saved to {{folder}}', { count: models.length, folder: placeText(info, place) }),
      bad: false,
    });
  };
  // In the library it asks first when some look like new versions of files there.
  const upload = async (list: Upload[], into: Place) => {
    const found: Onto = onPrinter ? new Map() : newVersions(list, readLibrary().items, info, into);
    if (found.size) setVersioning({ found, send: (onto) => void store(list, into, onto) });
    else return store(list, into);
  };
  const store = async (list: Upload[], into: Place, onto?: Onto) => {
    const taken = list.filter(({ file }) => accepted(file.name)),
      saved: { name: string; result: LibraryItem | Sent }[] = [],
      failed: string[] = [];
    setMessage(null);
    setBusy(true);
    for (const entry of taken) {
      const { file, path } = entry;
      // Only the library makes folders; on a printer, files go in the open one.
      const folder = onPrinter ? into.folder : uploadFolder(into.folder, path);
      const params = `name=${encodeURIComponent(file.name)}${folder ? placeQuery({ ...into, folder }) : into.share ? placeQuery(into) : ''}`;
      try {
        const result = await window.LibraryBridge.upload(
          onPrinter
            ? `/api/printers/${encodeURIComponent(printerId)}/upload?${params}`
            : await uploadUrl(entry, { ...into, folder }, onto?.get(entry)),
          file,
          setProgress
        );
        saved.push({ name: file.name, result });
      } catch (err) {
        failed.push(`${file.name}: ${(err as Error).message}`);
      }
    }
    setBusy(false);
    setProgress(null);
    const skipped = list.length - taken.length,
      last = saved[saved.length - 1],
      parts: string[] = [];
    if (onPrinter) {
      const sent = saved.map(({ result }) => result as unknown as Sent),
        models = sent.filter((entry) => entry.model),
        prints = sent.filter((entry) => !entry.model);
      setRevision((value) => value + 1);
      if (prints.length)
        parts.push(
          i18n.t('{{count}} files sent to {{printer}}', {
            count: prints.length,
            printer: printerName,
          })
        );
      if (models.length) {
        // Models have to be sliced first, so carry on from the library.
        parts.push(i18n.t('{{count}} models saved to your library. Slice them to print.', { count: models.length }));
        const model = models[models.length - 1];
        if (seesLibrary) {
          // Asked for, as the page may not have them yet.
          const all = await api<LibraryItem[]>('/api/library').catch(() => readLibrary().items);
          const kept = all.filter((entry) => models.some((sent) => sent.libraryId === entry.id)),
            copy = kept.find((entry) => entry.id === model.libraryId),
            loose = kept.filter((entry) => scopeOf(entry) === 'loose');
          show('library', copy ? scopeOf(copy) : 'loose');
          if (copy) setFolder(folderOf(copy));
          reveal({ file: model.libraryId });
          if (loose.length)
            setAsking({
              name: projectNameFor(loose[0].name),
              parent: '',
              then: (place) => file(loose, place),
            });
        }
      } else if (prints.length) {
        go(parentOf(prints[prints.length - 1].file));
        reveal({ file: prints[prints.length - 1].file });
      }
    } else if (last) {
      const copy = last.result as LibraryItem;
      setScope(scopeOf(copy));
      go(folderOf(copy));
      reveal({ file: copy.id });
      parts.push(i18n.t('{{count}} files saved to {{folder}}', { count: saved.length, folder: placeText(info, into) }));
    }
    if (skipped)
      parts.push(i18n.t('{{count}} files skipped, as the library doesn’t take their type', { count: skipped }));
    if (failed.length) parts.push(failed.slice(0, 3).join(' · '));
    if (!list.length) parts.push(i18n.t('That folder has no files.'));
    setMessage({ text: parts.join(' · '), bad: !!failed.length || !saved.length });
  };
  const latest = useRef({ add, target, ready: false });
  latest.current = { add, target, ready: canUpload && !busy };
  // Files can be dropped anywhere on the dialog, or on a folder in the list.
  // Beside it nothing happens, instead of the browser opening the file.
  useEffect(() => {
    const at = (event: DragEvent) => {
      const { ready, target } = latest.current;
      if (!ready || !(event.target instanceof Element) || !body.current?.contains(event.target)) return null;
      return event.target.closest<HTMLElement>('[data-drop-folder]')?.dataset.dropFolder ?? target;
    };
    // The preview or a message on top of this one takes no files.
    const ours = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files');
    const drag = (event: DragEvent) => {
      if (!ours(event)) return;
      event.preventDefault();
      const folder = at(event);
      event.dataTransfer!.dropEffect = folder === null ? 'none' : 'copy';
      setOver(folder);
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setOver(null);
    };
    const drop = (event: DragEvent) => {
      setOver(null);
      if (!ours(event)) return;
      event.preventDefault();
      const folder = at(event);
      if (folder === null) return;
      droppedFiles(event.dataTransfer!).then(
        (list) => latest.current.add(list, folder),
        (err: Error) => setMessage({ text: err.message, bad: true })
      );
    };
    window.addEventListener('dragenter', drag);
    window.addEventListener('dragover', drag);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', drag);
      window.removeEventListener('dragover', drag);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);

  // ---- What to do with the file picked
  const model = item?.kind === 'model' && !onPrinter,
    ready = !!chosen && !chosen.blocked && !busy;
  // The printer still has the library's copy, so there's nothing to send.
  const there = onPrinter || (!!item?.sentTo?.includes(printerId) && !!files?.some((file) => file.name === item.name));
  const print = (file: string, sent?: { id: string; content?: string }) => {
    close();
    setTimeout(() => window.PrinterFilesBridge.openPrint(printerId, file, sent), 0);
  };
  const send = async (then: boolean) => {
    if (!item) return;
    setBusy(true);
    setMessage(null);
    setProgress({ percent: 100, message: i18n.t('Sending {{file}} on…', { file: item.name }) });
    try {
      const { content } = await api<{ content?: string }>(`/api/library/${encodeURIComponent(item.id)}/send`, 'POST', {
        printerId,
      });
      if (then) return print(item.name, { id: item.id, content });
      // Carry on from the printer's copy.
      setFiles(null);
      setRevision((value) => value + 1);
      show('printer');
      reveal({ file: item.name });
      setMessage({ text: i18n.t('Sent to {{name}}', { name: printerName }), bad: false });
    } catch (err) {
      setMessage({ text: (err as Error).message, bad: true });
    }
    setProgress(null);
    setBusy(false);
  };
  const problem = !chosen
    ? ''
    : chosen.blocked ||
      (model || there || !item || !canStart || (direct ? canPrint : canSend)(item, printer)
        ? ''
        : !printer?.online
          ? i18n.t('Printer offline')
          : canSend(item, printer)
            ? i18n.t('Busy: the file can be sent, but not printed now')
            : i18n.t('This printer can’t receive files'));
  const loading = onPrinter && !files && !error;
  const empty = !listing.folders.length && !listing.files.length;

  return (
    <Modal
      size="large"
      className="files-dialog"
      title={i18n.t('Browse files')}
      subtitle={printerName}
      onClose={close}
      // Nothing here is a change to lose.
      dirty={false}
      busy={busy}
    >
      <div className="dlg" ref={body}>
        {seesPrinter && seesLibrary && (
          <SegmentedControl<Source>
            className="seg-full"
            label={i18n.t('Where to look')}
            options={[
              { id: 'printer', label: withIcon('printer', i18n.t('On the printer')) },
              { id: 'library', label: withIcon('files', i18n.t('In the library')) },
            ]}
            value={source}
            onChange={(next) => !busy && next !== source && show(next)}
          />
        )}
        <div className="fx-tools">
          <input
            type="search"
            aria-label={i18n.t('Search')}
            placeholder={i18n.t('Search files and folders')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPicked(null);
            }}
          />
          {!onPrinter && (
            <Select<LibraryScope>
              label={i18n.t('Whose files')}
              value={scope}
              pick={(next) => show('library', next)}
              options={[
                { id: 'mine', text: i18n.t('My files'), icon: <Icon name="files" /> },
                { id: 'loose', text: i18n.t('To organize'), icon: <Icon name="loose" /> },
                { id: 'shared', text: i18n.t('Shared with me'), icon: <Icon name="people" /> },
              ]}
            />
          )}
          {layout === 'grid' && (
            <Select<LibrarySort['by']>
              label={i18n.t('Sort by')}
              value={sort.by}
              pick={(by) => setSort(sortedBy(by))}
              options={[
                { id: 'date', text: i18n.t('Modified'), icon: <Icon name="date" /> },
                { id: 'name', text: i18n.t('Name'), icon: <Icon name="name" /> },
                { id: 'size', text: i18n.t('Size'), icon: <Icon name="size" /> },
              ]}
            />
          )}
          <SegmentedControl<Layout>
            className="fx-layout"
            label={i18n.t('Layout')}
            options={[
              { id: 'list', label: <Icon name="list" />, hint: i18n.t('List') },
              { id: 'grid', label: <Icon name="grid" />, hint: i18n.t('Grid') },
            ]}
            value={layout}
            onChange={setLayout}
          />
          {canUpload && (
            <Action
              icon="upload"
              label={i18n.t('Upload files')}
              disabled={busy}
              onClick={() => filePicker.current?.click()}
            />
          )}
          <input
            ref={filePicker}
            type="file"
            hidden
            multiple
            accept={extensions}
            onChange={(event) => {
              const list = [...(event.target.files || [])];
              event.target.value = '';
              if (list.length)
                add(
                  list.map((file) => ({ file, path: '' })),
                  target
                );
            }}
          />
        </div>
        {/* The title already names the printer. */}
        {(!onPrinter || inside) && (
          <nav className="lib-crumbs fx-crumbs" aria-label={i18n.t('Folder')}>
            {crumbs.map(({ path, name }, index) => (
              <Fragment key={path}>
                {index > 0 && <span aria-hidden="true">/</span>}
                {index === crumbs.length - 1 ? (
                  <span aria-current="location">{name}</span>
                ) : (
                  <button
                    type="button"
                    data-drop-folder={path}
                    aria-label={onPrinter && !path ? name : undefined}
                    onClick={() => go(path)}
                  >
                    {onPrinter && !path ? (
                      <Hint text={name}>
                        <Icon name="printer" />
                      </Hint>
                    ) : (
                      name
                    )}
                  </button>
                )}
              </Fragment>
            ))}
          </nav>
        )}
        <div className="fx-area">
          <div className="fx-scroll">
            {loading ? (
              <p className="table-empty">{i18n.t('Loading…')}</p>
            ) : onPrinter && error ? (
              <p className="table-empty">{error}</p>
            ) : empty ? (
              <p className="table-empty">
                {query.trim()
                  ? i18n.t('Nothing matches. Try another search.')
                  : inside
                    ? i18n.t('This folder is empty.')
                    : onPrinter
                      ? i18n.t('No files on the printer yet.')
                      : scope === 'shared'
                        ? i18n.t('Nothing here has been shared with you.')
                        : scope === 'loose'
                          ? i18n.t('Nothing to organize. Files without a project are listed here.')
                          : i18n.t('You have no projects yet. Files go in one.')}
              </p>
            ) : (
              <FileExplorer
                listing={listing}
                layout={layout}
                items={items}
                sort={sort}
                setSort={setSort}
                picked={picked}
                pick={(what) => {
                  if (busy) return;
                  setPicked(what);
                  setMessage(null);
                }}
                open={(path) => !busy && go(path)}
                preview={(entry) => window.LibraryBridge.preview(entry)}
                drops={canUpload && (onPrinter ? !!printer?.capabilities?.folders : scope === 'mine')}
              />
            )}
          </div>
          {over !== null && (
            <div className="lib-drop" aria-hidden="true">
              <strong>
                {targetName(over)
                  ? i18n.t('Drop to upload to {{folder}}', { folder: targetName(over) })
                  : i18n.t('Drop to choose a project')}
              </strong>
            </div>
          )}
        </div>
        {message && (
          <p className={`fx-note ${message.bad ? 'bad' : 'ok'}`} role={message.bad ? 'alert' : 'status'}>
            <Icon name={message.bad ? 'warning' : 'check'} />
            <span>{message.text}</span>
          </p>
        )}
        {(problem || (!chosen && !message)) && (
          <p className={`fx-note${problem ? ' warn' : ''}`} role="status">
            <Icon name={problem ? 'warning' : 'info'} />
            <span>
              {problem ||
                (!canUpload
                  ? i18n.t('Pick a file.')
                  : onPrinter
                    ? i18n.t('Pick a file, or drag files here to send them. Models go to the library instead.')
                    : i18n.t('Pick a file, or drag files here to add them to the library.'))}
            </span>
          </p>
        )}
        <Modal.Actions>
          <UploadProgress value={progress} />
          <Action
            icon="eye"
            label={i18n.t('Preview')}
            disabled={!chosen || !item}
            why={chosen && i18n.t('Only files the hub has a copy of have a preview')}
            onClick={() => item && window.LibraryBridge.preview(item)}
          />
          {model
            ? may('library:slice') && (
                <Button
                  variant="primary"
                  disabled={!ready}
                  onClick={() => {
                    close();
                    setTimeout(() => window.LibraryBridge.slice(item!, printerId), 0);
                  }}
                >
                  {withIcon('slice', i18n.t('Slice…'))}
                </Button>
              )
            : canStart &&
              (there ? (
                direct && (
                  <Button
                    variant="primary"
                    disabled={!ready}
                    onClick={() => print(onPrinter ? chosen!.id : item!.name)}
                  >
                    {withIcon('print', i18n.t('Print…'))}
                  </Button>
                )
              ) : !direct ? (
                <Button
                  variant="primary"
                  disabled={!ready || !canSend(item!, printer)}
                  onClick={() => void send(false)}
                >
                  {withIcon('send', i18n.t('Only send'))}
                </Button>
              ) : (
                <>
                  <Action
                    icon="send"
                    label={i18n.t('Only send')}
                    disabled={!ready || !canSend(item!, printer)}
                    why={problem}
                    onClick={() => void send(false)}
                  />
                  <Button
                    variant="primary"
                    disabled={!ready || !canPrint(item!, printer)}
                    onClick={() => void send(true)}
                  >
                    {withIcon('print', i18n.t('Send and print…'))}
                  </Button>
                </>
              ))}
        </Modal.Actions>
        {versioning && (
          <NewVersionDialog found={versioning.found} close={() => setVersioning(null)} chosen={versioning.send} />
        )}
        {asking && (
          <ProjectDialog
            title={i18n.t('Choose a project')}
            hint={i18n.t('Files go in a project, which keeps a model, its print files and its tests together.')}
            info={info}
            folders={folders}
            start={firstChoice(info, asking.name, asking.parent)}
            close={() => setAsking(null)}
            chosen={asking.then}
          />
        )}
      </div>
    </Modal>
  );
}

export function PrinterFilesDialogHost() {
  const [request, setRequest] = useState<Request | null>(null),
    [key, setKey] = useState(0);
  useEffect(() => {
    const open = (event: Event) => {
      setRequest((event as CustomEvent<Request>).detail);
      setKey((value) => value + 1);
    };
    window.addEventListener('hub:open-printer-files', open);
    return () => window.removeEventListener('hub:open-printer-files', open);
  }, []);
  return request ? <FileDialog key={key} request={request} close={() => setRequest(null)} /> : null;
}
