import i18n from '../i18n';
import { Chevron } from '../components/Chevron';
import { Fragment, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { hubSettings } from '../hubSettings';
import { may } from '../permissions';
import { Checkbox } from '../components/Checkbox';
import { Hint, HintButton } from '../components/Tooltip';
import { askConfirm } from '../components/ConfirmDialog';
import { UploadProgress } from '../components/UploadProgress';
import type { UploadProgressState } from '../components/UploadProgress';
import { useStored } from '../components/useStored';
import { FolderDialog, MoveDialog, RenameDialog, TagDialog } from './LibraryDialogs';
import { MoveFoldersDialog, RemoveManyDialog, destinationOf, moveNotes, topmost } from './BulkFolders';
import { BulkBar, BulkDialog, canRemove, movable, moveItems, removeItems, testChange } from './BulkActions';
import type { Dragged, Move } from './dragging';
import { ContextMenu } from './ContextMenu';
import type { MenuAt } from './ContextMenu';
import { FileDetails, FolderDetails, covers } from './DetailsPanel';
import type { DetailsTab, Hold } from './DetailsPanel';
import type { FileContext } from './fileActions';
import { ProjectDialog, firstChoice, placeText, placeQuery } from './ProjectChoice';
import type { Choice } from './ProjectChoice';
import { EndedShares, LinkDialog, RemoveProjectDialog } from './ProjectDialogs';
import { folderFacts, madeFor } from './fileFacts';
import { FolderRow, LibraryRow, TestsRow } from './LibraryRows';
import { Icon, LibrarySidebar, scopeLabels } from './LibrarySidebar';
import { LibraryToolbar } from './LibraryToolbar';
import { LibraryRequestDialog } from './RequestFromLibrary';
import { fuzzyMatch } from './fuzzy';
import { NewButton } from './NewButton';
import type { MenuAction } from '../components/RowMenu';
import { SendDialog } from './SendDialog';
import { FolderShareDialog } from './ShareDialog';
import { folderWarning, isProject, moveWarning, noInfo, placeIn, projectOf, sharedNames, sharesOver } from './folders';
import type { LibraryInfo, Place } from './folders';
import { SortHeader } from './SortHeader';
import { StorageMeter } from './Space';
import {
  accepted,
  droppedFiles,
  inProjectOf,
  projectNameFor,
  pickedFiles,
  picksFolders,
  newVersions,
  uploadFolder,
  uploadUrl,
} from './uploads';
import type { Upload } from './uploads';
import { JoinDialog, NewVersionDialog } from './JoinDialog';
import type { Onto } from './JoinDialog';
import { joinProblem } from './similar';
import { VersionsDialog } from './VersionsDialog';
import {
  bytes,
  exactFirst,
  extensions,
  folderOf,
  groupItems,
  inScope,
  isSlice,
  ofKind,
  scopeOf,
  selectItems,
  sortGroups,
  sortKeys,
  splitTests,
  within,
} from './types';
import type { LibraryItem, LibraryKind, LibraryScope, LibrarySort, Printer, Slicer } from './types';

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
      ['all', 'model', 'print', 'test'].includes(value)
    ),
    [sort, setSort] = useStored<LibrarySort>('libSort', { by: 'date', desc: true }, (value) =>
      sortKeys.includes(value.by)
    );
  const [expanded, setExpanded] = useState(new Set<string>()),
    [selection, setSelection] = useState(new Set<string>()),
    [bulk, setBulk] = useState<'move' | 'tag' | 'join' | null>(null),
    [sending, setSending] = useState(''),
    [placesOpen, setPlacesOpen] = useState(false);
  const page = useRef<HTMLDivElement>(null),
    known = useRef<Set<string> | null>(null);
  const [editing, setEditing] = useState<{ item: LibraryItem; task: 'rename' | 'move' | 'tag' } | null>(null),
    [folderDialog, setFolderDialog] = useState<{ existing: string | null; project: boolean; at?: string } | null>(null),
    [removing, setRemoving] = useState(''),
    // Folders to move or delete, with the files picked beside them.
    [folderTask, setFolderTask] = useState<{ task: 'move' | 'remove'; paths: string[]; files: LibraryItem[] } | null>(
      null
    ),
    [linking, setLinking] = useState(''),
    // Files waiting for a project to go in.
    [versioning, setVersioning] = useState<{ found: Onto; send: (onto: Onto) => void } | null>(null),
    [asking, setAsking] = useState<{ what: Upload[] | string[]; start: Choice } | null>(null),
    [testsOpen, setTestsOpen] = useState(false),
    // Where files dragged in from the computer would go, '' if that has to be asked.
    [over, setOver] = useState<string | null>(null),
    [uploading, setUploading] = useState(false),
    [message, setMessage] = useState(''),
    [free, setFree] = useState<number | null>(null);
  const canUpload = may('library:upload'),
    canFolder = may('library:manage'),
    canShare = may('library:share'),
    seesAll = may('library:view', 'all');
  const [scope, setScope] = useState<LibraryScope>('mine'),
    [versions, setVersions] = useState(''),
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
    folderPicker = useRef<HTMLInputElement>(null),
    pickingFor = useRef<string>(undefined);
  // Looked up each time, so an open dialog follows live updates.
  const find = (id: string) => items.find((item) => item.id === id);
  const [progress, setProgress] = useState<UploadProgressState>(null);
  useEffect(() => {
    const changed = () => {
      const state = snapshot();
      if (state) {
        // Something was just sliced: show it under its model.
        const before = known.current,
          sliced = before ? state.library.filter((item) => isSlice(item) && !before.has(item.id)) : [];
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
  // What went wrong shows in the status bar, which keeps a history of it.
  const report = (text: string, error = false) => {
    setMessage(error ? '' : text);
    window.dispatchEvent(new CustomEvent('hub:notice', { detail: error ? { message: text, bad: true } : null }));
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
    setInfo((current) => ({ ...current, projects: current.projects?.map(moved) }));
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
    matching = selectItems(searched, '', tags, query).filter((item) => ofKind(item, kind)),
    allGroups = exactFirst(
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
  const into = scope === 'mine' ? folder : '',
    here = placeIn(info, scope, folder);
  // In a project the tests are apart, unless something is looked for.
  const apart = !!folder && !searching && kind === 'all',
    { tests, rest: groups } = apart ? splitTests(allGroups) : { tests: [], rest: allGroups },
    shownGroups = testsOpen ? [...groups, ...tests] : groups;
  const isOpen = (group: (typeof groups)[number]) => group.forced || expanded.has(group.item.id);
  // Only rows on screen count as selected, so nothing out of sight is changed.
  const rows = shownGroups.flatMap((group) => [group.item, ...(isOpen(group) ? group.prints : [])]),
    selectable = rows.filter((item) => item.can?.edit || item.can?.move),
    picked = selectable.filter((item) => selection.has(item.id));
  const folderKey = (path: string) => `folder:${path}`,
    ownFolders = scope === 'mine' && canFolder ? sortedFolders.map(({ path }) => path) : [],
    pickedFolders = ownFolders.filter((path) => selection.has(folderKey(path))),
    chosen = picked.length + pickedFolders.length,
    choices = selectable.length + ownFolders.length,
    together = !pickedFolders.length || !!destinationOf(info, topmost(pickedFolders), picked);
  const joining = joinProblem(picked, info);
  const startBulk = (task: 'move' | 'tag' | 'join' | 'remove') =>
    (task === 'move' || task === 'remove') && pickedFolders.length
      ? setFolderTask({ task, paths: pickedFolders, files: picked })
      : task !== 'remove' && setBulk(task);
  // A drag takes all that is selected, when it can go together.
  const dragged = together
    ? { ids: picked.filter(movable).map((item) => item.id), folders: topmost(pickedFolders) }
    : undefined;
  const tagNames = new Map<string, string>();
  for (const item of inFolder)
    for (const tag of item.tags || []) if (!tagNames.has(tag.toLowerCase())) tagNames.set(tag.toLowerCase(), tag);
  for (const tag of tags) if (!tagNames.has(tag)) tagNames.set(tag, tag);
  const folderLabel = (path: string) => path || i18n.t('My files');
  const folderOfPlace = ({ folder, share }: Place) => [share, folder].filter(Boolean).join('/');
  // A project just made may not be in the list from the hub yet.
  const learn = ({ folder, share }: Place) => {
    if (share || !folder) return;
    // The hub's list may have come in meanwhile, so each looks at what is there by then.
    const withIt = (list: string[]) => (list.includes(folder) ? list : [...list, folder].sort());
    if (!folders.includes(folder)) relocated.current = { from: '', to: folder };
    setFolders(withIt);
    setInfo((current) => ({ ...current, projects: withIt(current.projects || []) }));
  };
  // Asks first when some look like new versions of files that are there.
  const upload = (list: Upload[], target: Place) => {
    const found = newVersions(list, items, info, target);
    if (found.size) setVersioning({ found, send: (onto) => void send(list, target, onto) });
    else return send(list, target);
  };
  const send = async (list: Upload[], target: Place, onto?: Onto) => {
    const files = list.filter(({ file }) => accepted(file.name)),
      before = new Set(items.map((item) => item.id)),
      failed: string[] = [];
    let saved = 0,
      renewed: LibraryItem | null = null,
      versions = 0,
      known = 0,
      hidden = false;
    setMessage('');
    setUploading(true);
    for (const entry of files) {
      const { file, path } = entry,
        earlier = onto?.get(entry);
      try {
        const item = await window.LibraryBridge.upload(
          await uploadUrl(entry, { ...target, folder: uploadFolder(target.folder, path) }, earlier),
          file,
          setProgress
        );
        // The same file again gives the one that's here, wherever it is.
        if (earlier) {
          renewed = item;
          versions += 1;
        } else if (before.has(item.id)) known += 1;
        else saved += 1;
        before.add(item.id);
        hidden ||= !ofKind(item, kind);
      } catch (err) {
        failed.push(`${file.name}: ${(err as Error).message}`);
      }
    }
    setUploading(false);
    if (saved || versions) {
      if (!here) go(target.share ? 'shared' : 'mine', folderOfPlace(target));
      if (hidden) setKind('all');
    }
    const skipped = list.length - files.length;
    report(
      [
        saved === 1 && list.length === 1
          ? i18n.t('Saved {{file}} to {{folder}}', {
              file: files[0].file.name,
              folder: placeText(info, { ...target, folder: uploadFolder(target.folder, files[0].path) }),
            })
          : !!saved &&
            i18n.t('{{count}} files saved to {{folder}}', {
              count: saved,
              folder: placeText(info, target),
            }),
        versions === 1 && renewed
          ? i18n.t('Added version {{number}} of {{name}}', { number: renewed.version, name: renewed.name })
          : !!versions && i18n.t('{{count}} new versions added', { count: versions }),
        !!known && i18n.t('{{count}} files were already in your library', { count: known }),
        !!skipped && i18n.t('{{count}} files skipped, as the library doesn’t take their type', { count: skipped }),
        !!failed.length &&
          `${i18n.t('{{count}} files failed', { count: failed.length })}. ${failed.slice(0, 3).join(' · ')}`,
        !list.length && i18n.t('That folder has no files.'),
      ]
        .filter(Boolean)
        .join(' · '),
      !!failed.length || (!saved && !versions && !known)
    );
  };
  // Files need a project: the open one, or else one that is asked for.
  const add = (list: Upload[], place: Place | null, parent = into) => {
    if (place || !list.some(({ file }) => accepted(file.name))) return void upload(list, place || { folder: '' });
    const { file, path } = list.find((entry) => accepted(entry.file.name))!;
    setAsking({ what: list, start: firstChoice(info, projectNameFor(file.name, path), parent) });
  };
  // A folder in the list, or else the open one.
  const landing = (path?: string) =>
    path === undefined ? { place: here, parent: into } : { place: placeIn(info, 'mine', path), parent: path };
  const latest = useRef({ add, landing, label: (place: Place) => placeText(info, place) });
  latest.current = { add, landing, label: (place) => placeText(info, place) };
  const busy = useRef(uploading);
  busy.current = uploading;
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
      return row || at?.closest('.lib-main') ? latest.current.landing(row?.dataset.dropFolder) : null;
    };
    const drag = (event: DragEvent) => {
      if (!ours(event)) return;
      event.preventDefault();
      const to = busy.current ? null : target(event);
      event.dataTransfer!.dropEffect = to ? 'copy' : 'none';
      // Shown from the moment files come in, so it's clear where they can go.
      const { place } = to || latest.current.landing();
      setOver(busy.current ? null : place ? latest.current.label(place) : '');
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setOver(null);
    };
    const drop = (event: DragEvent) => {
      setOver(null);
      if (!ours(event) || event.defaultPrevented) return;
      event.preventDefault();
      const to = target(event);
      if (!to || busy.current) return;
      droppedFiles(event.dataTransfer!).then(
        (list) => latest.current.add(list, to.place, to.parent),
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
  const move = async (ids: string[], to: Place) => {
    const moving = items.filter((item) => ids.includes(item.id));
    const warning = moveWarning(info, moving, items, to.share ? '' : to.folder);
    if (warning && !(await askConfirm({ message: warning, action: i18n.t('Move'), title: i18n.t('Move anyway?') })))
      return;
    try {
      await moveItems(moving, to);
      setSelection(new Set());
    } catch (err) {
      report((err as Error).message, true);
    }
  };
  const relocate: Move = (what, destination) => {
    if (what.folders?.length) return void moveDragged(what, destination || '');
    const place = destination === null ? { folder: '' } : placeIn(info, 'mine', destination);
    if (place) void move(what.ids || [], place);
    else setAsking({ what: what.ids || [], start: firstChoice(info, '', destination || '') });
  };
  // Throws at the first that fails. Those already there stay.
  const moveFolders = async (paths: string[], destination: string) => {
    for (const from of paths) {
      const to = [destination, from.split('/').pop()!].filter(Boolean).join('/');
      if (to === from) continue;
      try {
        // Set first: the new list can come in before the answer does.
        relocated.current = { from, to };
        await api('/api/library/folders', 'PATCH', { from, to });
        follow(from, to);
      } catch (err) {
        relocated.current = null;
        throw err;
      }
    }
  };
  const moveDragged = async ({ folders: paths = [], ids = [] }: Dragged, destination: string) => {
    const files = items.filter((item) => ids.includes(item.id)),
      place = placeIn(info, 'mine', destination);
    const message = [
      moveNotes(info, folders, items, paths, destination),
      files.length ? moveWarning(info, files, items, destination) : '',
    ]
      .filter((text, index, all) => text && all.indexOf(text) === index)
      .join(' ');
    if (message && !(await askConfirm({ message, action: i18n.t('Move'), title: i18n.t('Move anyway?') }))) return;
    try {
      await moveFolders(paths, destination);
      if (files.length) await moveItems(files, place || { folder: destination });
      setSelection(new Set());
      const count = paths.length + files.length;
      report(
        count === 1
          ? i18n.t('Moved {{name}} to {{folder}}', {
              name: paths[0].split('/').pop(),
              folder: folderLabel(destination),
            })
          : i18n.t('{{count}} items moved to {{folder}}', { count, folder: folderLabel(destination) })
      );
    } catch (err) {
      report((err as Error).message, true);
    }
  };
  const removeFolder = async (value: string) => {
    if (isProject(info, 'mine', value)) return setRemoving(value);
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
  const base = folderDialog?.at ?? into; // where a new folder goes
  const audience = into ? sharesOver(info, into) : [];
  // Picked files go in the open folder, or in one of the user's.
  const pickFiles = (path?: string) => {
    pickingFor.current = path;
    filePicker.current?.click();
  };
  const addActions: MenuAction[] = [
    ...(canUpload && !uploading
      ? [
          { label: i18n.t('Upload files'), run: () => pickFiles() },
          ...(picksFolders() ? [{ label: i18n.t('Upload folder'), run: () => folderPicker.current?.click() }] : []),
        ]
      : []),
    ...(canUpload || canFolder
      ? [{ label: i18n.t('New project'), run: () => setFolderDialog({ existing: null, project: true }) }]
      : []),
    ...(canFolder
      ? [{ label: i18n.t('New folder'), run: () => setFolderDialog({ existing: null, project: false }) }]
      : []),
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
          ...(canShare
            ? [
                {
                  label: i18n.t(isProject(info, of, path) ? 'Share project…' : 'Share folder…'),
                  run: () => setSharingFolder(path),
                },
              ]
            : []),
          ...(canFolder
            ? [
                {
                  label: i18n.t(isProject(info, of, path) ? 'Rename project…' : 'Rename folder…'),
                  run: () => setFolderDialog({ existing: path, project: isProject(info, of, path) }),
                },
                {
                  label: i18n.t('Move…'),
                  run: () => setFolderTask({ task: 'move', paths: [path], files: [] }),
                },
                {
                  label: i18n.t(isProject(info, of, path) ? 'Delete project…' : 'Remove folder…'),
                  run: () => void removeFolder(path),
                  danger: true,
                },
              ]
            : []),
        ];
  // Everything that can be done with a place beside the list.
  const placeActions = (of: LibraryScope, path: string): MenuAction[] => [
    { label: i18n.t('Open'), run: () => go(of, path) },
    {
      label: i18n.t('View details'),
      run: () => {
        go(of, path);
        setDetailsOpen(true);
      },
    },
    ...(of === 'mine' && canUpload && !uploading
      ? [{ label: i18n.t('Upload files'), run: () => pickFiles(path) }]
      : []),
    // A project can't be in another one.
    ...(of === 'mine' && (canUpload || canFolder) && projectOf(info, path) === null
      ? [
          {
            label: i18n.t('New project'),
            run: () => setFolderDialog({ existing: null, project: true, at: path }),
          },
        ]
      : []),
    ...(of === 'mine' && canFolder
      ? [
          {
            label: i18n.t('New folder'),
            run: () => setFolderDialog({ existing: null, project: false, at: path }),
          },
        ]
      : []),
    ...ownFolderActions(path, of),
  ];
  const context: FileContext = {
    items,
    printers,
    slicer,
    details: (item) => showDetails({ file: item.id }),
    edit: (item, task) => setEditing({ item, task }),
    versions: (item) => setVersions(item.id),
    link: (item) => setLinking(item.id),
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
  const marking = testChange(picked);
  const bulkActions = (): MenuAction[] => [
    ...(picked.every(movable) && together ? [{ label: i18n.t('Move…'), run: () => startBulk('move') }] : []),
    ...(!pickedFolders.length && picked.every((item) => item.can?.edit)
      ? [{ label: i18n.t('Tag…'), run: () => setBulk('tag') }]
      : []),
    ...(marking.denied || pickedFolders.length
      ? []
      : [
          {
            label: i18n.t(marking.label),
            run: () => void marking.run(report).then((ok) => ok && setSelection(new Set())),
          },
        ]),
    ...(joining || pickedFolders.length ? [] : [{ label: i18n.t('Join versions…'), run: () => startBulk('join') }]),
    ...(canRemove(picked)
      ? [
          {
            label: i18n.t('Delete…'),
            run: () => (pickedFolders.length ? startBulk('remove') : void removeItems(picked, report)),
            danger: true,
          },
        ]
      : []),
    { label: i18n.t('Clear selection'), run: () => setSelection(new Set()) },
  ];
  const openBulkMenu = (at: MenuAt) =>
    setMenu({
      ...at,
      label: i18n.t(pickedFolders.length ? 'Selected items' : 'Selected files'),
      actions: bulkActions(),
    });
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
        dragging={selected ? dragged : undefined}
        showFolder={searching}
        query={query}
        tags={tags}
        toggleTag={toggleTag}
        menu={(at) => {
          if (selected && chosen > 1) return openBulkMenu(at);
          setActive({ file: item.id });
          setMenu(at);
        }}
        {...more}
      />
    );
  };
  const groupRows = (group: (typeof groups)[number]) => (
    <Fragment key={group.item.id}>
      {row(group.item, {
        prints: group.prints,
        expanded: isOpen(group),
        toggle: group.forced ? undefined : () => setExpanded((previous) => toggled(previous, group.item.id)),
      })}
      {isOpen(group) && group.prints.map((item) => row(item, { child: true }))}
    </Fragment>
  );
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
        project={isProject(info, of, path)}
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
    'Print files (.gcode, .gx, .bgcode, sliced .3mf) or models to slice (.stl, .obj, .step, .3mf projects), up to {{size}} MB each.',
    { size: hubSettings().uploadMb }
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
          <NewButton actions={addActions} upload={canUpload ? () => pickFiles() : undefined} disabled={uploading} />
        </div>
        <input
          ref={filePicker}
          type="file"
          hidden
          multiple
          accept={extensions}
          onChange={(event) => {
            const files = [...(event.target.files || [])].map((file) => ({ file, path: '' })),
              { place, parent } = landing(pickingFor.current);
            event.target.value = '';
            if (files.length) add(files, place, parent);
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
            if (files.length) add(files, here);
          }}
        />
        <button
          type="button"
          className="btn lib-places"
          aria-expanded={placesOpen}
          aria-controls="lib-places"
          onClick={() => setPlacesOpen(!placesOpen)}
        >
          <span>{place}</span> <Chevron down />
        </button>
      </header>
      {!!audience.length && (
        <p className="dlg-hint">
          {i18n.t('Everything here is open to: {{names}}.', { names: sharedNames(info, audience) })}
        </p>
      )}
      <EndedShares info={info} report={report} />
      <UploadProgress value={progress} />
      {message && (
        <p className="dlg-hint" role="status">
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
          canShare={canShare}
          actions={placeActions}
          menu={setMenu}
          marked={menu?.place}
          go={go}
          move={relocate}
          create={(project) => setFolderDialog({ existing: null, project })}
        >
          {info.space && <StorageMeter space={info.space} disk={free} />}
        </LibrarySidebar>
        <div className="lib-explorer">
          {chosen ? (
            <BulkBar
              items={picked}
              folders={pickedFolders}
              together={together}
              joining={joining}
              clear={() => setSelection(new Set())}
              open={startBulk}
              report={report}
            />
          ) : (
            <LibraryToolbar
              query={query}
              setQuery={setQuery}
              kind={kind}
              setKind={setKind}
              tagNames={[...tagNames.values()].sort((a, b) => a.localeCompare(b))}
              tags={tags}
              toggleTag={toggleTag}
              clear={() => {
                setKind('all');
                setTags(new Set());
              }}
              count={filtered ? matching.length : undefined}
            >
              <HintButton
                className="icon lib-info"
                hint={i18n.t('Details')}
                aria-label={i18n.t('Details')}
                aria-expanded={detailsOpen}
                aria-controls="lib-details"
                onClick={() => (detailsOpen ? closeDetails() : setDetailsOpen(true))}
              >
                <Icon name="info" />
              </HintButton>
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
              {allGroups.length || sortedFolders.length ? (
                <div className="table-wrap">
                  <table className="table lib-table">
                    <thead>
                      <tr>
                        <th className="lib-check">
                          {!!choices && (
                            <Checkbox
                              aria-label={i18n.t('Select all')}
                              checked={chosen === choices}
                              indeterminate={!!chosen && chosen < choices}
                              onChange={() =>
                                setSelection(
                                  new Set(
                                    chosen === choices
                                      ? []
                                      : [...selectable.map((item) => item.id), ...ownFolders.map(folderKey)]
                                  )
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
                          details = () => showDetails({ folder: path }),
                          mine = ownFolders.includes(path),
                          selected = pickedFolders.includes(path);
                        return (
                          <FolderRow
                            key={path}
                            name={name}
                            project={isProject(info, scope, path)}
                            match={match}
                            drop={own && canUpload ? path : undefined}
                            accepts={own && (canFolder || canUpload) ? path : undefined}
                            selected={selected}
                            select={
                              mine ? () => setSelection((previous) => toggled(previous, folderKey(path))) : undefined
                            }
                            dragging={mine ? (selected && dragged) || { folders: [path] } : undefined}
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
                              if (selected && chosen > 1) return openBulkMenu(at);
                              setActive({ folder: path });
                              setMenu(at);
                            }}
                            move={relocate}
                          />
                        );
                      })}
                      {groups.map(groupRows)}
                      {!!tests.length && (
                        <TestsRow
                          count={tests.reduce((sum, { prints }) => sum + 1 + prints.length, 0)}
                          open={testsOpen}
                          toggle={() => setTestsOpen(!testsOpen)}
                        />
                      )}
                      {testsOpen && tests.map(groupRows)}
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
                          : scope === 'loose'
                            ? i18n.t('Nothing to organize. Files without a project are listed here.')
                            : folder
                              ? i18n.t(
                                  isProject(info, scope, folder) ? 'This project is empty.' : 'This folder is empty.'
                                )
                              : i18n.t('You have no projects yet. Files go in one.')}
                  </p>
                  {scope === 'mine' && !filtered && canUpload && (
                    <p className="dlg-hint lib-empty-hint">
                      {i18n.t('Drag files here or use New.')} {fileTypes}
                    </p>
                  )}
                </div>
              )}
              {!!inFolder.length && !filtered && (
                <p className="storage-line">{i18n.t('{{count}} files', { count: inFolder.length })}</p>
              )}
              {over !== null && (
                <div className="lib-drop" aria-hidden="true">
                  <strong>
                    {over
                      ? i18n.t('Drop to upload to {{folder}}', { folder: over })
                      : i18n.t('Drop to choose a project')}
                  </strong>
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
                  openPlace={(item) => go(scopeOf(item), folderOf(item))}
                  close={closeDetails}
                />
              ) : (
                folderDetails()
              ))}
          </div>
        </div>
      </div>
      {menu && <ContextMenu at={menu} close={() => setMenu(null)} />}
      {bulk === 'join' && (
        <JoinDialog
          items={picked}
          close={() => setBulk(null)}
          done={(text) => {
            report(text);
            setSelection(new Set());
          }}
        />
      )}
      {bulk && bulk !== 'join' && (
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
          sent={(printer, print, content) => {
            if (print) window.PrinterFilesBridge.openPrint(printer.id, find(sending)!.name, { id: sending, content });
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
      {find(linking) && <LinkDialog item={find(linking)!} items={items} info={info} close={() => setLinking('')} />}
      {folderTask?.task === 'move' && (
        <MoveFoldersDialog
          {...folderTask}
          items={items}
          folders={folders}
          info={info}
          move={moveFolders}
          close={() => setFolderTask(null)}
          done={(text) => {
            report(text);
            setSelection(new Set());
          }}
        />
      )}
      {folderTask?.task === 'remove' && (
        <RemoveManyDialog
          {...folderTask}
          items={items}
          folders={folders}
          info={info}
          close={() => setFolderTask(null)}
          done={(text) => {
            report(text);
            setSelection(new Set());
          }}
        />
      )}
      {folders.includes(removing) && (
        <RemoveProjectDialog
          project={removing}
          info={info}
          items={items}
          close={() => setRemoving('')}
          done={(text) => report(text)}
        />
      )}
      {versioning && (
        <NewVersionDialog found={versioning.found} close={() => setVersioning(null)} chosen={versioning.send} />
      )}
      {asking && (
        <ProjectDialog
          title={i18n.t('Choose a project')}
          hint={i18n.t('Files go in a project, which keeps a model, its print files and its tests together.')}
          info={info}
          folders={folders}
          start={asking.start}
          close={() => setAsking(null)}
          chosen={(place) => {
            learn(place);
            const { what } = asking;
            if (typeof what[0] === 'string') return move(what as string[], place);
            void upload(inProjectOf(what as Upload[], place.folder), place);
          }}
        />
      )}
      {folders.includes(sharingFolder) && (
        <FolderShareDialog folder={sharingFolder} info={info} close={() => setSharingFolder('')} />
      )}
      {request && find(request.id) && (
        <LibraryRequestDialog item={find(request.id)!} version={request.version} close={() => setRequest(null)} />
      )}
      {editing?.task === 'rename' && <RenameDialog item={editing.item} close={() => setEditing(null)} />}
      {editing?.task === 'move' && (
        <MoveDialog
          item={editing.item}
          items={items}
          folders={folders}
          info={info}
          close={() => setEditing(null)}
          done={(text) => report(text)}
        />
      )}
      {editing?.task === 'tag' && <TagDialog item={editing.item} items={items} close={() => setEditing(null)} />}
      {folderDialog && (
        <FolderDialog
          renaming={(from, to) => {
            relocated.current = { from, to };
          }}
          {...folderDialog}
          // A project can't be in another one.
          folder={folderDialog.project ? (projectOf(info, base) || `${base}/`).split('/').slice(0, -1).join('/') : base}
          folders={folders}
          items={items}
          info={info}
          close={() => setFolderDialog(null)}
          saved={(value) => {
            if (folderDialog.existing) {
              relocated.current = { from: folderDialog.existing, to: value };
              return follow(folderDialog.existing, value);
            }
            // A new project is opened, for its files.
            if (folderDialog.project) {
              learn({ folder: value });
              return go('mine', value);
            }
            // A new folder shows in the list, picked.
            setFolders((current) => (current.includes(value) ? current : [...current, value]));
            if (scope !== 'mine' || folder !== base) go('mine', base);
            setActive({ folder: value });
          }}
        />
      )}
      {!slicer.available && may('library:slice') && inFolder.some((item) => item.kind === 'model') && (
        <p className="slicer-status off">
          <Hint text={slicer.error || ''}>
            {i18n.t('Slicer offline: models can’t be sliced until its service is running.')}
          </Hint>
        </p>
      )}
    </div>
  );
}
