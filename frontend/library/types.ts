import { formatNumber } from '../number';
import { fuzzyMatch } from './fuzzy';
import type { UploadProgressState } from '../components/UploadProgress';
import type { Grants, LibraryInfo } from './folders';
export const extensions = '.gcode,.gx,.3mf,.bgcode,.stl,.obj,.step,.stp,.amf';
export type ShareLevel = 'use' | 'edit';
export interface LibraryVersion {
  version: number;
  current: boolean;
  name: string;
  size: number;
  sha256: string;
  thumb: boolean;
  message: string;
  byId?: string;
  by: string | null;
  at: number;
  restoredFrom: number | null;
  pinned: boolean;
  expiresAt: number | null;
  removedAt: number | null;
  // What it was called as a file, before it was joined with others.
  originalName?: string | null;
  prints: { id: string; name: string; ownerName: string | null; removedAt: number | null }[];
}
export interface LibraryItem {
  id: string;
  name: string;
  url?: string;
  imageUrl?: string;
  fallbackImageUrl?: string;
  kind?: string;
  folder?: string;
  tags?: string[];
  size?: number;
  sha256?: string;
  thumb?: boolean;
  modelId?: string;
  // How a print file sliced elsewhere got its model: by name, or chosen.
  linked?: 'auto' | 'manual';
  // Marked as a test, and whether it counts as one: also through its model.
  test?: boolean;
  isTest?: boolean;
  // Only sent to a printer: a copy the library doesn't list.
  hidden?: boolean;
  addedAt: number;
  ownerId?: string;
  ownerName?: string | null;
  version?: number;
  versionAt?: number;
  modelVersion?: number;
  expiresAt?: number | null;
  // How the signed-in user got to see it; 'all' is through their permissions.
  access?: 'owner' | 'edit' | 'use' | 'all';
  can?: {
    edit: boolean;
    remove?: boolean;
    move?: boolean;
    link?: boolean;
    share: boolean;
    versions: boolean;
    addVersion: boolean;
  };
  // Who gets to it through the folders it's in, for those who may share it.
  viaFolder?: Grants;
  // Where it is in a folder someone else shared: `path` is below that folder.
  sharedFolder?: { id: string; name: string; path: string };
  printerModel?: string;
  slicedFor?: string;
  sentTo?: string[];
  // Copies in a folder on a printer, `file` being the path there.
  sentAs?: { printerId: string; file: string }[];
  previousNames?: string[];
  copies?: number;
  // The models of a print file sliced from several, this one's own first.
  // Without a modelId, the signed-in user can't open that model.
  plate?: { modelId?: string; modelVersion?: number; name: string; copies: number }[];
  material?: string;
  grams?: number;
  estimate?: string;
  bedTemp?: number;
  bedType?: string;
  slicer?: string;
  sliceSettings?: { process?: string; options?: Record<string, unknown> };
  colors?: { index: number; material?: string; grams?: number; color: string }[];
  fits?: Record<string, { ok: boolean; unknown?: boolean; reason?: string }>;
}
export interface Printer {
  id: string;
  name: string;
  online: boolean;
  status: string;
  model?: string;
  type?: string;
  capabilities?: { files?: boolean; folders?: boolean };
}
export interface Slicer {
  available: boolean;
  engine?: 'orca' | 'pancake';
  printers: string[];
  version?: string;
  error?: string;
}
declare global {
  interface Window {
    LibraryBridge: {
      snapshot: () => {
        library: LibraryItem[];
        copies?: LibraryItem[];
        folders: string[];
        info?: LibraryInfo;
        slicer: Slicer;
      };
      upload: (url: string, file: File, onProgress: (value: UploadProgressState) => void) => Promise<LibraryItem>;
      slice: (item: LibraryItem, printerId?: string) => void;
      preview: (item: LibraryItem) => void;
      supportsPreview: (name: string) => boolean;
      refreshPreviews: () => void;
    };
  }
}
// Where a file is: in the user's own projects, in none yet, in others' or unshared.
export type LibraryScope = 'mine' | 'loose' | 'shared' | 'others';
// Whether the hub sliced it, rather than someone linking it to its model.
export const isSlice = (item: LibraryItem) => !!item.modelId && !item.linked;
export const scopeOf = (item: LibraryItem): LibraryScope =>
  item.folder
    ? 'mine'
    : item.sharedFolder || ['use', 'edit'].includes(item.access || '')
      ? 'shared'
      : item.access === 'all'
        ? 'others'
        : 'loose';
export const inScope = (item: LibraryItem, scope: LibraryScope) => scopeOf(item) === scope;
export const ofKind = (item: LibraryItem, kind: LibraryKind) =>
  kind === 'all' || (kind === 'test' ? !!item.isTest : (item.kind === 'model') === (kind === 'model'));
// Tests apart from the rest. The test prints of a model that isn't one go on their own.
export function splitTests(groups: LibraryGroup[]) {
  const alone = groups.flatMap(({ item, prints }) =>
    item.isTest
      ? []
      : prints.filter((print) => print.isTest).map((print) => ({ item: print, prints: [], forced: false }))
  );
  return {
    tests: [...groups.filter(({ item }) => item.isTest), ...alone] as LibraryGroup[],
    rest: groups
      .filter(({ item }) => !item.isTest)
      .map((group) => ({ ...group, prints: group.prints.filter((print) => !print.isTest) })),
  };
}
export const thumbUrl = (item: Pick<LibraryItem, 'id' | 'version'>) =>
  `/api/library/${encodeURIComponent(item.id)}/thumb?v=${item.version || 1}`;
// Folders shared by others go by the id of the shared folder instead of a name.
export const folderOf = (item: LibraryItem) =>
  item.folder || (item.sharedFolder ? [item.sharedFolder.id, item.sharedFolder.path].filter(Boolean).join('/') : '');
export const folderName = (item: LibraryItem) =>
  item.folder || (item.sharedFolder ? [item.sharedFolder.name, item.sharedFolder.path].filter(Boolean).join('/') : '');
export const within = (item: LibraryItem, folder: string) =>
  folderOf(item) === folder || folderOf(item).startsWith(`${folder}/`);
export const bytes = (value = 0) =>
  value >= 1073741824
    ? `${formatNumber(value / 1073741824, 1)} GB`
    : value >= 1048576
      ? `${formatNumber(value / 1048576, value < 10485760 ? 1 : 0)} MB`
      : `${Math.max(1, Math.round(value / 1024))} KB`;
export function sliceSummary(item: LibraryItem) {
  const settings = item.sliceSettings;
  if (!settings) return '';
  const options = settings.options || {};
  const names: Record<string, string> = {
    adaptivecubic: 'Adaptive cubic',
    topmost: 'Topmost surface',
    top: 'All top surfaces',
    solid: 'All solid layers',
  };
  const label = (value: unknown) =>
    names[String(value)] || String(value).replace(/^./, (letter) => letter.toUpperCase());
  return [
    settings.process?.replace(/ @.*$/, ''),
    options.vase ? 'vase mode' : `${options.infill ?? '?'}% infill`,
    options.infillPattern && label(options.infillPattern),
    !options.vase && options.walls && `${options.walls} walls`,
    options.topLayers !== '' && options.topLayers != null && `${options.topLayers} top layers`,
    options.bottomLayers !== '' && options.bottomLayers != null && `${options.bottomLayers} bottom layers`,
    options.supports && options.supports !== 'off' && !options.vase && `${options.supports} supports`,
    options.brim && 'brim',
    options.seam && `${label(options.seam)} seam`,
    options.ironing && options.ironing !== 'no ironing' && `ironing: ${label(options.ironing)}`,
    options.fuzzySkin && options.fuzzySkin !== 'none' && 'fuzzy skin',
  ]
    .filter(Boolean)
    .join(', ');
}
// How a file matches a search, or null.
export const findItem = (item: LibraryItem, query: string) =>
  fuzzyMatch([item.name, item.printerModel, folderName(item), item.ownerName, ...(item.tags || [])], query);
export function selectItems(items: LibraryItem[], folder: string, tags: Set<string>, query: string) {
  const q = query.trim();
  return items.filter(
    (item) =>
      (!folder || within(item, folder)) &&
      [...tags].every((tag) => (item.tags || []).some((value) => value.toLowerCase() === tag)) &&
      (!q || !!findItem(item, q))
  );
}

export type LibraryKind = 'all' | 'model' | 'print' | 'test';
// A model with the print files sliced from it, or a print file on its own.
// `forced`: listed only because of the print files that match, so they show.
export type LibraryGroup = { item: LibraryItem; prints: LibraryItem[]; forced: boolean };
const isModel = (item: LibraryItem) => item.kind === 'model';
export function groupItems(
  items: LibraryItem[],
  folder: string,
  tags: Set<string>,
  query: string,
  kind: LibraryKind,
  // Only what is right in the folder, not in those inside it.
  direct = false
): LibraryGroup[] {
  if (kind === 'test')
    return groupItems(
      items.filter((item) => item.isTest),
      folder,
      tags,
      query,
      'all',
      direct
    );
  const inFolder = direct
      ? items.filter((item) => folderOf(item) === folder)
      : selectItems(items, folder, new Set(), ''),
    matched = new Set(selectItems(items, folder, tags, query)),
    models = new Set(inFolder.filter(isModel).map((item) => item.id)),
    sliced = new Map<string, LibraryItem[]>();
  for (const item of items) if (item.modelId) sliced.set(item.modelId, [...(sliced.get(item.modelId) || []), item]);
  const groups: LibraryGroup[] = [];
  for (const item of inFolder) {
    if (isModel(item)) {
      if (kind === 'print') continue;
      const prints = sliced.get(item.id) || [];
      if (matched.has(item)) groups.push({ item, prints, forced: false });
      else if (kind === 'all') {
        const hits = selectItems(prints, '', tags, query);
        if (hits.length) groups.push({ item, prints: hits, forced: true });
      }
    } else if (matched.has(item) && kind !== 'model' && (kind === 'print' || !models.has(item.modelId || '')))
      groups.push({ item, prints: [], forced: false });
  }
  return groups;
}

export const sortKeys = ['date', 'name', 'printer', 'size'] as const;
// Files with every word as typed go before those that only come close.
export const exactFirst = (groups: LibraryGroup[], query: string) => {
  if (!query.trim()) return groups;
  const close = ({ item, prints, forced }: LibraryGroup) =>
    !(forced ? prints : [item]).some((entry) => findItem(entry, query)?.exact);
  return [...groups].sort((a, b) => Number(close(a)) - Number(close(b)));
};

export type LibrarySort = { by: (typeof sortKeys)[number]; desc: boolean };
// Words start at A, the rest with the latest or largest.
export const sortedBy = (by: LibrarySort['by']): LibrarySort => ({ by, desc: by !== 'name' && by !== 'printer' });
export function sortGroups(
  groups: LibraryGroup[],
  sort: LibrarySort,
  // The printer a row names, '' for none.
  printerOf: (group: LibraryGroup) => string = () => ''
): LibraryGroup[] {
  const value = ({ item, prints }: LibraryGroup) => {
    if (sort.by === 'size') return item.size || 0;
    return Math.max(...[item, ...prints].map((entry) => entry.versionAt || entry.addedAt));
  };
  const direction = sort.desc ? -1 : 1;
  const compare = (a: LibraryGroup, b: LibraryGroup) => {
    if (sort.by === 'printer') {
      const x = printerOf(a),
        y = printerOf(b);
      // What has no printer goes last either way.
      if (!x !== !y) return x ? -1 : 1;
      const order = x.localeCompare(y, undefined, { sensitivity: 'base', numeric: true });
      if (order) return order * direction;
    } else if (sort.by !== 'name') {
      const order = value(a) - value(b);
      if (order) return order * direction;
    }
    const names = a.item.name.localeCompare(b.item.name, undefined, { sensitivity: 'base', numeric: true });
    return sort.by === 'name' ? names * direction : names;
  };
  const single = (item: LibraryItem) => ({ item, prints: [], forced: false });
  return groups
    .map((group) => ({
      ...group,
      prints: group.prints
        .map(single)
        .sort(compare)
        .map((entry) => entry.item),
    }))
    .sort(compare);
}
