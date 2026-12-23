import i18n from '../i18n';
import { Fragment, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { may } from '../permissions';
import { Button } from '../components/Button';
import { askConfirm } from '../components/ConfirmDialog';
import { UploadProgress } from '../components/UploadProgress';
import type { UploadProgressState } from '../components/UploadProgress';
import { EditDialog, FolderDialog } from './LibraryDialogs';
import { BulkBar, BulkDialog, movable, moveItems, removeItems } from './BulkActions';
import { ContextMenu } from './ContextMenu';
import type { MenuAt } from './ContextMenu';
import { FileDetails, FolderDetails, covers } from './DetailsPanel';
import type { DetailsTab, Hold } from './DetailsPanel';
import type { FileContext } from './fileActions';
import { folderFacts, madeFor } from './fileFacts';
import { FolderRow, LibraryRow } from './LibraryRows';
import { Icon, LibrarySidebar, scopeLabels } from './LibrarySidebar';
import { LibraryToolbar } from './LibraryToolbar';
import { LibraryRequestDialog } from './RequestFromLibrary';
import { fuzzyMatch } from './fuzzy';
import { NewButton } from './NewButton';
import type { MenuAction } from './RowMenu';
import { SendDialog } from './SendDialog';
import { FolderShareDialog, ShareDialog } from './ShareDialog';
import { folderWarning, moveWarning, noInfo, sharedNames, sharesOver } from './folders';
import type { LibraryInfo } from './folders';
import { SortHeader } from './SortHeader';
import { StorageMeter } from './Space';
import { accepted, droppedFiles, pickedFiles, picksFolders, uploadFolder } from './uploads';
import type { Upload } from './uploads';
import { VersionsDialog } from './VersionsDialog';
import {
  bytes,
  exactFirst,
  extensions,
  folderOf,
  groupItems,
  inScope,
  selectItems,
  sortGroups,
  sortKeys,
  within,
} from './types';
import type { LibraryItem, LibraryKind, LibraryScope, LibrarySort, Printer, Slicer } from './types';

// Remembered in this browser, when it allows that.
function useStored<T>(key: string, initial: T, valid: (value: T) => boolean): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      return saved !== null && valid(saved) ? saved : initial;
    } catch {
      return initial;
    }
  });
  return [
    value,
    (next) => {
      setValue(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* storage unavailable */
      }
    },
  ];
}
const toggled = (set: Set<string>, value: string) => {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
};

export function LibraryPage() {
  const snapshot = () => window.LibraryBridge?.snapshot();
  const [items, setItems] = useState<LibraryItem[]>(() => snapshot()?.library || []),
    [folders, setFolders] = useState<string[]>(() => snapshot()?.folders || []),
    [info, setInfo] = useState<LibraryInfo>(() => snapshot()?.info || noInfo),
    [slicer, setSlicer] = useState<Slicer>(() => snapshot()?.slicer || { available: false, printers: [] });
  const [printers, setPrinters] = useState<Printer[]>(() => window.PrinterDashboard?.list() || []),
    [folder, setFolder] = useState(''),
    [tags, setTags] = useState(new Set<string>()),
    [query, setQuery] = useState('');
  const [kind, setKind] = useStored<LibraryKind>('libKind', 'all', (value) =>
      ['all', 'model', 'print'].includes(value)
    ),
    [sort, setSort] = useStored<LibrarySort>('libSort', { by: 'date', desc: true }, (value) =>
      sortKeys.includes(value.by)
    );
  const [expanded, setExpanded] = useState(new Set<string>()),
    [selection, setSelection] = useState(new Set<string>()),
    [bulk, setBulk] = useState<'move' | 'tag' | 'share' | null>(null),
    [sending, setSending] = useState(''),
    [placesOpen, setPlacesOpen] = useState(false);
  const page = useRef<HTMLDivElement>(null),
    known = useRef<Set<string> | null>(null);
  const [editing, setEditing] = useState<LibraryItem | null>(null),
    [folderDialog, setFolderDialog] = useState<string | null | false>(false),
    // The folder files dragged in from the computer would go to.
    [over, setOver] = useState<string | null>(null),
    [uploading, setUploading] = useState(false),
    [message, setMessage] = useState(''),
    [bad, setBad] = useState(false),
    [free, setFree] = useState<number | null>(null);
  const canUpload = may('library:upload'),
    canFolder = may('library:manage'),
    canShare = may('library:share'),
    seesAll = may('library:view', 'all');
  const [scope, setScope] = useState<LibraryScope>('mine'),
    [versions, setVersions] = useState(''),
    [sharing, setSharing] = useState(''),
    [sharingFolder, setSharingFolder] = useState(''),
    [request, setRequest] = useState<{ id: string; version: number } | null>(null);
  // What the details are about; without one, the folder on screen.
  const [active, setActive] = useState<{ file: string } | { folder: string } | null>(null),
    [detailsOpen, setDetailsOpen] = useState(false),
    [pinned, setPinned] = useState(false),
    // What the details stay on, wherever the page goes.
    [locked, setLocked] = useState<{ file: string } | { scope: LibraryScope; folder: string } | null>(null),
    [tab, setTab] = useState<DetailsTab>('details'),
    [menu, setMenu] = useState<MenuAt | null>(null);
  const filePicker = useRef<HTMLInputElement>(null),
    folderPicker = useRef<HTMLInputElement>(null);
  // Looked up each time, so an open dialog follows live updates.
  const find = (id: string) => items.find((item) => item.id === id);
  const [progress, setProgress] = useState<UploadProgressState>(null);
  useEffect(() => {
    const changed = () => {
      const state = snapshot();
      if (state) {
        // Something was just sliced: show it under its model.
        const before = known.current,
          sliced = before ? state.library.filter((item) => item.modelId && !before.has(item.id)) : [];
        if (sliced.length) setExpanded((previous) => new Set([...previous, ...sliced.map((item) => item.modelId!)]));
        known.current = new Set(state.library.map((item) => item.id));
        setItems([...state.library]);
        setFolders([...state.folders]);
        setInfo(state.info || noInfo);
        setSlicer(state.slicer);
      }
    };
    const updatePrinters = (event: Event) => setPrinters((event as CustomEvent<Printer[]>).detail);
    window.addEventListener('hub:library', changed);
    window.addEventListener('hub:printers', updatePrinters);
    changed();
    setPrinters(window.PrinterDashboard?.list() || []);
    return () => {
      window.removeEventListener('hub:library', changed);
      window.removeEventListener('hub:printers', updatePrinters);
    };
  }, []);
  // Every folder of a place, by path. Those shared by others start with an id.
  const placesOf = (of: LibraryScope) =>
    of === 'mine'
      ? folders.map((path) => ({ path, name: path.split('/').pop()!, owner: null as string | null }))
      : of === 'shared'
        ? info.shared.flatMap((entry) =>
            ['', ...entry.folders].map((path) => ({
              path: [entry.id, path].filter(Boolean).join('/'),
              name: path.split('/').pop() || entry.name,
              owner: path ? null : entry.ownerName,
            }))
          )
        : [];
  const root = scope === 'shared' ? info.shared.find((entry) => folder.split('/')[0] === entry.id) : undefined;
  const gone =
    scope === 'shared'
      ? !root || (folder !== root.id && !root.folders.includes(folder.slice(root.id.length + 1)))
      : !folders.includes(folder);
  // The folder moved or renamed last. The list from before can still come in for
  // a moment after that, so the open folder follows it instead of closing.
  const relocated = useRef<{ from: string; to: string } | null>(null);
  useEffect(() => {
    if (!folder || !gone) return;
    const last = scope === 'mine' ? relocated.current : null;
    if (last && (folder === last.from || folder.startsWith(`${last.from}/`)))
      return setFolder(last.to + folder.slice(last.from.length));
    const wait = last && (folder === last.to || folder.startsWith(`${last.to}/`)) ? 3000 : 0;
    const timer = setTimeout(() => {
      relocated.current = null;
      setFolder('');
    }, wait);
    return () => clearTimeout(timer);
  }, [scope, folder, gone]);
  const closeDetails = () => {
    setDetailsOpen(false);
    setPinned(false);
    setLocked(null);
  };
  // A locked folder is followed the same way. Without what they were locked on,
  // the details close.
  const lost =
    !!locked &&
    ('file' in locked
      ? !find(locked.file)
      : !!locked.folder && !placesOf(locked.scope).some(({ path }) => path === locked.folder));
  useEffect(() => {
    if (!locked || !lost) return;
    const last = 'folder' in locked && locked.scope === 'mine' ? relocated.current : null,
      path = 'folder' in locked ? locked.folder : '';
    if (last && (path === last.from || path.startsWith(`${last.from}/`)))
      return setLocked({ scope: 'mine', folder: last.to + path.slice(last.from.length) });
    const wait = last && (path === last.to || path.startsWith(`${last.to}/`)) ? 3000 : 0;
    const timer = setTimeout(() => {
      setLocked(null);
      if (!pinned) setDetailsOpen(false);
    }, wait);
    return () => clearTimeout(timer);
  }, [locked, lost, pinned]);
  // What is free on the disk changes along with what the library takes.
  const used = info.space?.used;
  useEffect(() => {
    let active = true;
    api<{ disk?: { free: number } }>('/api/storage')
      .then((data) => active && setFree(data.disk?.free ?? null))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [used]);
  const report = (text: string, error = false) => {
    setMessage(text);
    setBad(error);
  };
  const go = (nextScope: LibraryScope, nextFolder = '') => {
    if ((nextScope !== scope || nextFolder !== folder) && (covers() || !(pinned || locked))) closeDetails();
    setScope(nextScope);
    setFolder(nextFolder);
    setTags(new Set());
    setSelection(new Set());
    setPlacesOpen(false);
    setActive(null);
    setMenu(null);
    setMessage('');
  };
  // One of the user's folders is somewhere else now: what is open, picked or
  // locked stays so.
  const follow = (from: string, to: string) => {
    const moved = (path: string) =>
      path === from || path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
    setFolders((current) => [...new Set(current.map(moved))]);
    setLocked((current) =>
      current && 'folder' in current && current.scope === 'mine'
        ? { scope: 'mine', folder: moved(current.folder) }
        : current
    );
    if (scope !== 'mine') return;
    setFolder(moved);
    setActive((current) => (current && 'folder' in current ? { folder: moved(current.folder) } : current));
  };
  const toggleTag = (tag: string) => setTags((previous) => toggled(previous, tag.toLowerCase()));
  // A search looks in the folders inside too. Otherwise those are listed instead.
  const searching = !!query.trim() || !!tags.size;
  const scoped = items.filter((item) => inScope(item, scope)),
    inFolder = selectItems(scoped, folder, new Set(), ''),
    searched = searching ? inFolder : inFolder.filter((item) => folderOf(item) === folder),
    matching = selectItems(searched, '', tags, query).filter(
      (item) => kind === 'all' || (item.kind === 'model') === (kind === 'model')
    ),
    groups = exactFirst(
      sortGroups(groupItems(scoped, folder, tags, query, kind, !searching), sort, ({ item, prints }) =>
        madeFor(item, prints, printers)
      ),
      query
    );
  const places = placesOf(scope);
  const below = places.filter(({ path }) => (folder ? path.startsWith(`${folder}/`) : true));
  const listed = tags.size
    ? []
    : searching
      ? below.filter(({ name }) => fuzzyMatch([name], query))
      : below.filter(({ path }) => path.split('/').slice(0, -1).join('/') === folder);
  const sortedFolders = listed
    .map((entry) => ({
      ...entry,
      match: fuzzyMatch([entry.name], query),
      facts: folderFacts(scoped.filter((item) => within(item, entry.path))),
    }))
    .sort((a, b) => {
      const close = Number(a.match?.exact === false) - Number(b.match?.exact === false);
      if (close) return close;
      const by =
        sort.by === 'date'
          ? (a.facts.modified || 0) - (b.facts.modified || 0)
          : sort.by === 'size'
            ? a.facts.size - b.facts.size
            : 0;
      const names = a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
      return sort.by === 'name' ? (sort.desc ? -names : names) : (sort.desc ? -by : by) || names;
    });
  const isOpen = (group: (typeof groups)[number]) => group.forced || expanded.has(group.item.id);
  // Only rows on screen count as selected, so nothing out of sight is changed.
  const rows = groups.flatMap((group) => [group.item, ...(isOpen(group) ? group.prints : [])]),
    selectable = rows.filter((item) => item.can?.edit || item.can?.share),
    picked = selectable.filter((item) => selection.has(item.id));
  const tagNames = new Map<string, string>();
  for (const item of inFolder)
    for (const tag of item.tags || []) if (!tagNames.has(tag.toLowerCase())) tagNames.set(tag.toLowerCase(), tag);
  for (const tag of tags) if (!tagNames.has(tag)) tagNames.set(tag, tag);
  const into = scope === 'mine' ? folder : '';
  const folderLabel = (path: string) => path || i18n.t('My files');
  const upload = async (list: Upload[], target: string) => {
    const files = list.filter(({ file }) => accepted(file.name)),
      before = new Set(items.map((item) => item.id)),
      failed: string[] = [];
    let saved = 0,
      known = 0,
      hidden = false;
    setMessage('');
    setUploading(true);
    for (const { file, path } of files) {
      const destination = uploadFolder(target, path);
      try {
        const item = await window.LibraryBridge.upload(
          `/api/library?name=${encodeURIComponent(file.name)}${destination ? `&folder=${encodeURIComponent(destination)}` : ''}`,
          file,
          setProgress
        );
        // The same file again gives the one that's here, wherever it is.
        if (before.has(item.id)) known += 1;
        else saved += 1;
        before.add(item.id);
        hidden ||= kind !== 'all' && (item.kind === 'model') !== (kind === 'model');
      } catch (err) {
        failed.push(`${file.name}: ${(err as Error).message}`);
      }
    }
    setUploading(false);
    if (saved) {
      if (scope !== 'mine') go('mine');
      if (hidden) setKind('all');
    }
    const skipped = list.length - files.length;
    report(
      [
        saved === 1 && list.length === 1
          ? i18n.t('Saved {{file}} to {{folder}}', {
              file: files[0].file.name,
              folder: folderLabel(uploadFolder(target, files[0].path)),
            })
          : !!saved && i18n.t('{{count}} files saved to {{folder}}', { count: saved, folder: folderLabel(target) }),
        !!known && i18n.t('{{count}} files were already in your library', { count: known }),
        !!skipped && i18n.t('{{count}} files skipped, as the library doesn’t take their type', { count: skipped }),
        !!failed.length &&
          `${i18n.t('{{count}} files failed', { count: failed.length })}. ${failed.slice(0, 3).join(' · ')}`,
        !list.length && i18n.t('That folder has no files.'),
      ]
        .filter(Boolean)
        .join(' · '),
      !!failed.length || (!saved && !known)
    );
  };
  const latest = useRef(upload);
  latest.current = upload;
  const busy = useRef(uploading);
  busy.current = uploading;
  const current = useRef(into);
  current.current = into;
  // Files from the computer can be dropped on the list, or on a folder in it or
  // beside it, while no dialog is open.
  useEffect(() => {
    if (!canUpload) return;
    const ours = (event: DragEvent) =>
      !!event.dataTransfer?.types.includes('Files') &&
      !!page.current?.offsetParent &&
      !document.querySelector('dialog[open]');
    const target = (event: DragEvent) => {
      const at = event.target instanceof Element && page.current?.contains(event.target) ? event.target : null;
      const row = at?.closest<HTMLElement>('[data-drop-folder]');
      return row ? row.dataset.dropFolder! : at?.closest('.lib-main') ? current.current : null;
    };
    const drag = (event: DragEvent) => {
      if (!ours(event)) return;
      event.preventDefault();
      const folder = busy.current ? null : target(event);
      event.dataTransfer!.dropEffect = folder === null ? 'none' : 'copy';
      // Shown from the moment files come in, so it's clear where they can go.
      setOver(busy.current ? null : (folder ?? current.current));
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setOver(null);
    };
    const drop = (event: DragEvent) => {
      setOver(null);
      if (!ours(event) || event.defaultPrevented) return;
      event.preventDefault();
      const folder = target(event);
      if (folder === null || busy.current) return;
      droppedFiles(event.dataTransfer!).then(
        (list) => latest.current(list, folder),
        (err: Error) => report(err.message, true)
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
  }, [canUpload]);
  const move = async (ids: string[], destination: string) => {
    const moving = items.filter((item) => ids.includes(item.id));
    const warning = moveWarning(info, moving, items, destination);
    if (warning && !(await askConfirm({ message: warning, action: i18n.t('Move'), title: i18n.t('Move anyway?') })))
      return;
    try {
      await moveItems(moving, destination);
      setSelection(new Set());
    } catch (err) {
      report((err as Error).message, true);
    }
  };
  const moveFolder = async (from: string, destination: string) => {
    const name = from.split('/').pop()!,
      to = [destination, name].filter(Boolean).join('/');
    const message = [
      folders.includes(to) &&
        i18n.t('{{folder}} already has a folder named {{name}}. The two become one.', {
          folder: folderLabel(destination),
          name,
        }),
      folderWarning(info, folders, items, from, to),
    ]
      .filter(Boolean)
      .join(' ');
    if (message && !(await askConfirm({ message, action: i18n.t('Move'), title: i18n.t('Move anyway?') }))) return;
    try {
      // Set first: the new list can come in before the answer does.
      relocated.current = { from, to };
      await api('/api/library/folders', 'PATCH', { from, to });
      follow(from, to);
      report(i18n.t('Moved {{name}} to {{folder}}', { name, folder: folderLabel(destination) }));
    } catch (err) {
      relocated.current = null;
      report((err as Error).message, true);
    }
  };
  const removeFolder = async (value: string) => {
    const count = items.filter((item) => inScope(item, 'mine') && within(item, value)).length,
      parent = value.split('/').slice(0, -1).join('/') || i18n.t('no folder');
    const shared = info.mine.some((share) => share.folder === value);
    if (
      !(await askConfirm({
        message: [
          count
            ? i18n.t('Remove the folder {{name}}? Its {{count}} file(s) move to {{parent}}. No files are deleted.', {
                name: value,
                count,
                parent,
              })
            : i18n.t('Remove the folder {{name}}?', { name: value }),
          shared && i18n.t('Its sharing ends too.'),
          folderWarning(info, folders, items, value, value.split('/').slice(0, -1).join('/')),
        ]
          .filter(Boolean)
          .join(' '),
        action: i18n.t('Remove folder'),
        danger: true,
      }))
    )
      return;
    try {
      await api('/api/library/folders', 'DELETE', { folder: value });
    } catch (err) {
      report((err as Error).message, true);
    }
  };
  const filtered = !!query.trim() || !!tags.size || kind !== 'all';
  const crumbs = !folder
    ? []
    : folder.split('/').map((name, index, parts) => ({
        key: parts.slice(0, index + 1).join('/'),
        name: root && !index ? root.name : name,
      }));
  const place = crumbs[crumbs.length - 1]?.name || i18n.t(scopeLabels[scope]);
  const audience = into ? sharesOver(info, into) : [];
  const pickFiles = () => filePicker.current?.click();
  const addActions: MenuAction[] = [
    ...(canUpload && !uploading
      ? [
          { label: i18n.t('Upload files'), run: pickFiles },
          ...(picksFolders() ? [{ label: i18n.t('Upload folder'), run: () => folderPicker.current?.click() }] : []),
        ]
      : []),
    ...(canFolder ? [{ label: i18n.t('New folder'), run: () => setFolderDialog(null) }] : []),
  ];
  const showDetails = (what: typeof active) => {
    setActive(what);
    setDetailsOpen(true);
  };
  // What can be done with a folder, besides opening it.
  const ownFolderActions = (path: string, of = scope): MenuAction[] =>
    of !== 'mine' || !path
      ? []
      : [
          ...(canShare ? [{ label: i18n.t('Share folder…'), run: () => setSharingFolder(path) }] : []),
          ...(canFolder
            ? [
                { label: i18n.t('Rename folder…'), run: () => setFolderDialog(path) },
                { label: i18n.t('Remove folder…'), run: () => void removeFolder(path), danger: true },
              ]
            : []),
        ];
  const context: FileContext = {
    items,
    printers,
    slicer,
    details: (item) => showDetails({ file: item.id }),
    edit: setEditing,
    versions: (item) => setVersions(item.id),
    share: (item) => setSharing(item.id),
    request: (item) => setRequest({ id: item.id, version: item.version || 1 }),
    send: (item) => setSending(item.id),
    report,
  };
  const activeFile = active && 'file' in active ? find(active.file) : undefined,
    activeFolder = active && 'folder' in active ? places.find(({ path }) => path === active.folder) : undefined;
  const hold: Hold = {
    pinned,
    locked: !!locked,
    pin: () => setPinned(!pinned),
    // Unlocked, it goes to what is picked in the list by now, or the open folder.
    lock: () =>
      setLocked(locked ? null : activeFile ? { file: activeFile.id } : { scope, folder: activeFolder?.path ?? folder }),
  };
  const shownFile = locked ? ('file' in locked ? find(locked.file) : undefined) : activeFile;
  const bulkActions = (): MenuAction[] => [
    ...(picked.every(movable) ? [{ label: i18n.t('Move…'), run: () => setBulk('move') }] : []),
    ...(picked.every((item) => item.can?.edit) ? [{ label: i18n.t('Tag…'), run: () => setBulk('tag') }] : []),
    ...(picked.every((item) => item.can?.share) ? [{ label: i18n.t('Share…'), run: () => setBulk('share') }] : []),
    ...(picked.every((item) => item.can?.edit)
      ? [{ label: i18n.t('Delete…'), run: () => void removeItems(picked, report), danger: true }]
      : []),
    { label: i18n.t('Clear selection'), run: () => setSelection(new Set()) },
  ];
  const row = (item: LibraryItem, more: Partial<Parameters<typeof LibraryRow>[0]> = {}) => {
    const selected = picked.includes(item);
    return (
      <LibraryRow
        key={item.id}
        item={item}
        context={context}
        selected={selected}
        select={selectable.includes(item) ? () => setSelection((previous) => toggled(previous, item.id)) : undefined}
        active={activeFile === item}
        dragging={selected ? picked.filter(movable).map((entry) => entry.id) : undefined}
        showFolder={searching}
        query={query}
        tags={tags}
        toggleTag={toggleTag}
        menu={(at) => {
          if (selected && picked.length > 1)
            return setMenu({ ...at, label: i18n.t('Selected files'), actions: bulkActions() });
          setActive({ file: item.id });
          setMenu(at);
        }}
        {...more}
      />
    );
  };
  // The folder locked or picked, or else the one on screen.
  const folderDetails = () => {
    const kept = locked && 'folder' in locked ? locked : null,
      of = kept?.scope ?? scope,
      path = kept?.folder ?? activeFolder?.path ?? folder,
      all = placesOf(of),
      files = items.filter((item) => inScope(item, of) && (!path || within(item, path))),
      above = path.split('/').slice(0, -1).join('/'),
      shareRoot = of === 'shared' ? info.shared.find((entry) => entry.id === path.split('/')[0]) : undefined;
    return (
      <FolderDetails
        tab={tab}
        setTab={setTab}
        hold={hold}
        name={all.find((entry) => entry.path === path)?.name ?? (path.split('/').pop() || i18n.t(scopeLabels[of]))}
        place={
          path
            ? [i18n.t(scopeLabels[of]), shareRoot ? above.replace(shareRoot.id, shareRoot.name) : above]
                .filter(Boolean)
                .join('/')
            : ''
        }
        owner={of === 'mine' ? i18n.t('Me') : shareRoot ? shareRoot.ownerName || i18n.t('Former member') : ''}
        facts={folderFacts(files)}
        subfolders={all.filter((entry) => !path || entry.path.startsWith(`${path}/`)).length}
        shares={of === 'mine' && path ? sharesOver(info, path) : []}
        info={info}
        open={of === scope && path === folder ? undefined : () => go(of, path)}
        actions={ownFolderActions(path, of)}
        activity={of === 'mine' ? `/api/library/folders/activity?folder=${encodeURIComponent(path)}` : undefined}
        stamp={items}
        close={closeDetails}
      />
    );
  };
  const fileTypes = i18n.t(
    'Print files (.gcode, .gx, .bgcode, sliced .3mf) or models to slice (.stl, .obj, .step, .3mf projects), up to 512 MB each.'
  );
  return (
    <div className="lib-page" ref={page}>
      <header className="lib-head">
        <h2 className="lib-crumbs">
          {crumbs.length ? (
            <button type="button" onClick={() => go(scope)}>
              {i18n.t(scopeLabels[scope])}
            </button>
          ) : (
            <span>{place}</span>
          )}
          {crumbs.map(({ key, name }, index) => (
            <Fragment key={key}>
              <span aria-hidden="true">/</span>
              {index === crumbs.length - 1 ? (
                <span>{name}</span>
              ) : (
                <button type="button" onClick={() => go(scope, key)}>
                  {name}
                </button>
              )}
            </Fragment>
          ))}
        </h2>
        <div className="lib-head-actions">
          <NewButton actions={addActions} upload={canUpload ? pickFiles : undefined} disabled={uploading} />
        </div>
        <input
          ref={filePicker}
          type="file"
          hidden
          multiple
          accept={extensions}
          onChange={(event) => {
            const files = [...(event.target.files || [])];
            event.target.value = '';
            if (files.length)
              void upload(
                files.map((file) => ({ file, path: '' })),
                into
              );
          }}
        />
        <input
          ref={folderPicker}
          type="file"
          hidden
          webkitdirectory=""
          onChange={(event) => {
            const files = pickedFiles([...(event.target.files || [])]);
            event.target.value = '';
            if (files.length) void upload(files, into);
          }}
        />
        <button
          type="button"
          className="btn lib-places"
          aria-expanded={placesOpen}
          aria-controls="lib-places"
          onClick={() => setPlacesOpen(!placesOpen)}
        >
          <span>{place}</span> <span aria-hidden="true">▾</span>
        </button>
      </header>
      {!!audience.length && (
        <p className="dlg-hint">
          {i18n.t('Everything in this folder is open to: {{names}}.', { names: sharedNames(info, audience) })}
        </p>
      )}
      <UploadProgress value={progress} />
      {message && (
        <p className={bad ? 'err' : 'dlg-hint'} role={bad ? 'alert' : 'status'}>
          {message}
        </p>
      )}
      <div className={`lib-layout${detailsOpen ? ' with-details' : ''}`}>
        <LibrarySidebar
          id="lib-places"
          open={placesOpen}
          items={items}
          folders={folders}
          info={info}
          scope={scope}
          folder={folder}
          seesAll={seesAll}
          canFolder={canFolder}
          canUpload={canUpload}
          share={canShare ? setSharingFolder : undefined}
          go={go}
          move={(what, destination) =>
            void ('ids' in what ? move(what.ids, destination) : moveFolder(what.folder, destination))
          }
          create={() => setFolderDialog(null)}
          rename={setFolderDialog}
          remove={(value) => void removeFolder(value)}
        >
          {info.space && <StorageMeter space={info.space} disk={free} />}
        </LibrarySidebar>
        <div className="lib-explorer">
          {picked.length ? (
            <BulkBar items={picked} clear={() => setSelection(new Set())} open={setBulk} report={report} />
          ) : (
            <LibraryToolbar
              query={query}
              setQuery={setQuery}
              kind={kind}
              setKind={setKind}
              tagNames={[...tagNames.values()].sort((a, b) => a.localeCompare(b))}
              tags={tags}
              toggleTag={toggleTag}
            >
              {' '}
              <Button
                className="icon lib-info"
                title={i18n.t('Details')}
                aria-label={i18n.t('Details')}
                aria-expanded={detailsOpen}
                aria-controls="lib-details"
                onClick={() => (detailsOpen ? closeDetails() : setDetailsOpen(true))}
              >
                <Icon name="info" />
              </Button>
            </LibraryToolbar>
          )}
          <div className="lib-body">
            <div
              className="lib-main"
              onContextMenu={(event) => {
                // Text fields keep the browser's own menu.
                if ((event.target as Element).closest('input, select, .row-menu')) return;
                event.preventDefault();
                setMenu({
                  x: event.clientX,
                  y: event.clientY,
                  label: i18n.t('Actions for folder {{name}}', { name: place }),
                  actions: [
                    ...addActions,
                    { label: i18n.t('View details'), run: () => showDetails(null) },
                    ...ownFolderActions(folder).slice(0, canShare ? 1 : 0),
                  ],
                });
              }}
            >
              {groups.length || sortedFolders.length ? (
                <div className="table-wrap">
                  <table className="table lib-table">
                    <thead>
                      <tr>
                        <th className="lib-check">
                          {!!selectable.length && (
                            <input
                              type="checkbox"
                              aria-label={i18n.t('Select all')}
                              checked={picked.length === selectable.length}
                              ref={(input) => {
                                if (input) input.indeterminate = !!picked.length && picked.length < selectable.length;
                              }}
                              onChange={() =>
                                setSelection(
                                  new Set(picked.length === selectable.length ? [] : selectable.map((item) => item.id))
                                )
                              }
                            />
                          )}
                        </th>
                        <SortHeader by="name" label={i18n.t('Name')} sort={sort} setSort={setSort} />
                        <SortHeader
                          className="lib-made-for"
                          by="printer"
                          label={i18n.t('Printer')}
                          sort={sort}
                          setSort={setSort}
                        />
                        <SortHeader
                          className="lib-date"
                          by="date"
                          label={i18n.t('Modified')}
                          sort={sort}
                          setSort={setSort}
                        />
                        <SortHeader
                          className="num lib-size"
                          by="size"
                          label={i18n.t('Size')}
                          sort={sort}
                          setSort={setSort}
                        />
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedFolders.map(({ path, name, owner, facts, match }) => {
                        const own = scope === 'mine',
                          details = () => showDetails({ folder: path });
                        return (
                          <FolderRow
                            key={path}
                            name={name}
                            match={match}
                            drop={own && canUpload ? path : undefined}
                            accepts={own && canFolder ? path : undefined}
                            facts={facts}
                            shared={own && info.mine.some((share) => share.folder === path)}
                            owner={owner}
                            active={activeFolder?.path === path}
                            actions={[
                              { label: i18n.t('Open'), run: () => go(scope, path) },
                              { label: i18n.t('View details'), run: details },
                              ...ownFolderActions(path),
                            ]}
                            open={() => go(scope, path)}
                            details={details}
                            menu={(at) => {
                              setActive({ folder: path });
                              setMenu(at);
                            }}
                            move={(what, destination) =>
                              void ('ids' in what ? move(what.ids, destination) : moveFolder(what.folder, destination))
                            }
                          />
                        );
                      })}
                      {groups.map((group) => (
                        <Fragment key={group.item.id}>
                          {row(group.item, {
                            prints: group.prints,
                            expanded: isOpen(group),
                            toggle: group.forced
                              ? undefined
                              : () => setExpanded((previous) => toggled(previous, group.item.id)),
                          })}
                          {isOpen(group) && group.prints.map((item) => row(item, { child: true }))}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="table-wrap">
                  <p className="table-empty">
                    {filtered
                      ? i18n.t('Nothing matches. Try another search, type or tag.')
                      : scope === 'shared' && !folder
                        ? i18n.t('Nothing here has been shared with you.')
                        : scope === 'others'
                          ? i18n.t('Nobody else has files here.')
                          : folder
                            ? i18n.t('This folder is empty.')
                            : i18n.t('You have no files yet.')}
                  </p>
                  {scope === 'mine' && !filtered && canUpload && (
                    <p className="dlg-hint lib-empty-hint">
                      {i18n.t('Drag files here or use New.')} {fileTypes}
                    </p>
                  )}
                </div>
              )}
              {!!inFolder.length && (
                <p className="storage-line">
                  {filtered
                    ? i18n.t('Showing {{shown}} of {{items}}', {
                        shown: matching.length,
                        items: i18n.t('{{count}} files', { count: searched.length }),
                      })
                    : i18n.t('{{count}} files', { count: inFolder.length })}
                </p>
              )}
              {over !== null && (
                <div className="lib-drop" aria-hidden="true">
                  <strong>{i18n.t('Drop to upload to {{folder}}', { folder: folderLabel(over) })}</strong>
                </div>
              )}
            </div>
            {detailsOpen &&
              (shownFile ? (
                <FileDetails
                  tab={tab}
                  setTab={setTab}
                  hold={hold}
                  item={shownFile}
                  context={context}
                  info={info}
                  openPlace={(item) =>
                    go(inScope(item, 'mine') ? 'mine' : inScope(item, 'shared') ? 'shared' : 'others', folderOf(item))
                  }
                  close={closeDetails}
                />
              ) : (
                folderDetails()
              ))}
          </div>
        </div>
      </div>
      {menu && <ContextMenu at={menu} close={() => setMenu(null)} />}
      {bulk && (
        <BulkDialog
          task={bulk}
          items={picked}
          all={items}
          folders={folders}
          info={info}
          close={() => setBulk(null)}
          done={(text) => {
            report(text);
            setSelection(new Set());
          }}
        />
      )}
      {find(sending) && (
        <SendDialog
          item={find(sending)!}
          printers={printers}
          close={() => setSending('')}
          sent={(printer, print) => {
            if (print) window.PrinterFilesBridge.openPrint(printer.id, find(sending)!.name);
            else report(i18n.t('Sent to {{name}}', { name: printer.name }));
          }}
        />
      )}
      {find(versions) && (
        <VersionsDialog
          item={find(versions)!}
          close={() => setVersions('')}
          request={(version) => {
            setRequest({ id: versions, version });
            setVersions('');
          }}
        />
      )}
      {find(sharing) && <ShareDialog item={find(sharing)!} close={() => setSharing('')} />}
      {folders.includes(sharingFolder) && (
        <FolderShareDialog folder={sharingFolder} info={info} close={() => setSharingFolder('')} />
      )}
      {request && find(request.id) && (
        <LibraryRequestDialog item={find(request.id)!} version={request.version} close={() => setRequest(null)} />
      )}
      {editing && (
        <EditDialog item={editing} items={items} folders={folders} info={info} close={() => setEditing(null)} />
      )}
      {folderDialog !== false && (
        <FolderDialog
          renaming={(from, to) => {
            relocated.current = { from, to };
          }}
          existing={folderDialog}
          folder={into}
          folders={folders}
          items={items}
          info={info}
          close={() => setFolderDialog(false)}
          saved={(value) => {
            if (folderDialog) {
              relocated.current = { from: folderDialog, to: value };
              return follow(folderDialog, value);
            }
            // A new folder shows in the list, picked.
            setFolders((current) => (current.includes(value) ? current : [...current, value]));
            if (scope !== 'mine') go('mine');
            setActive({ folder: value });
          }}
        />
      )}
      {!slicer.available && may('library:slice') && inFolder.some((item) => item.kind === 'model') && (
        <p className="slicer-status off" title={slicer.error || ''}>
          {i18n.t('Slicer offline: models can’t be sliced until its service is running.')}
        </p>
      )}
    </div>
  );
}
