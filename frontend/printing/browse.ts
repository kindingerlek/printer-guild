import i18n from '../i18n';
import { folderFacts, modified } from '../library/fileFacts';
import { fuzzyMatch } from '../library/fuzzy';
import { isProject } from '../library/folders';
import type { LibraryInfo } from '../library/folders';
import { findItem, folderOf, inScope, within } from '../library/types';
import type { LibraryItem, LibraryScope, LibrarySort } from '../library/types';

export interface PrinterFile {
  // With the folders it's in, as the printer has it.
  name: string;
  size?: number | null;
  modified?: number | null;
}
export type FolderEntry = {
  path: string;
  name: string;
  count: number;
  size: number;
  modified: number | null;
  owner?: string | null;
  project?: boolean;
};
export type FileEntry = {
  // The id of a library file, the path of one on the printer.
  id: string;
  name: string;
  size: number;
  modified: number | null;
  item?: LibraryItem;
  // The folder it's in, for search results.
  place?: string;
  // Why it can't be used on this printer, '' if it can.
  blocked: string;
};
export type Listing = { folders: FolderEntry[]; files: FileEntry[] };

export const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');
export const baseOf = (path: string) => path.split('/').pop()!;
const below = (path: string, folder: string) => !folder || path.startsWith(`${folder}/`);

// The library's own copy of a file on the printer.
export const copyOf = (items: LibraryItem[], printerId: string, path: string) =>
  items.find((item) => item.name === path) ||
  items.find((item) => item.sentAs?.some((copy) => copy.printerId === printerId && copy.file === path)) ||
  items.find((item) => item.previousNames?.includes(path));

// Folders and files each in the order asked for. What has no date goes last, and
// a printer that gives none keeps its own order.
export function sorted<T extends { name: string; size: number; modified: number | null }>(
  list: T[],
  sort: LibrarySort
) {
  const names = (a: T, b: T) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
  const direction = sort.desc ? -1 : 1;
  return [...list].sort((a, b) => {
    if (sort.by === 'name') return names(a, b) * direction;
    if (sort.by === 'size') return (a.size - b.size) * direction || names(a, b);
    if (a.modified === null || b.modified === null) return Number(a.modified === null) - Number(b.modified === null);
    return (a.modified - b.modified) * direction || names(a, b);
  });
}

export const printerFolders = (files: PrinterFile[]) => {
  const all = new Set<string>();
  for (const { name } of files) for (let path = parentOf(name); path; path = parentOf(path)) all.add(path);
  return [...all];
};

export function browsePrinter(
  files: PrinterFile[],
  folder: string,
  query: string,
  items: LibraryItem[],
  printerId: string
): Listing {
  const searching = !!query.trim();
  const shown = (path: string) =>
    below(path, folder) && (searching ? !!fuzzyMatch([baseOf(path)], query) : parentOf(path) === folder);
  return {
    folders: printerFolders(files)
      .filter(shown)
      .map((path) => {
        const inside = files.filter((file) => below(file.name, path)),
          dates = inside.flatMap((file) => file.modified || []);
        return {
          path,
          name: baseOf(path),
          count: inside.length,
          size: inside.reduce((sum, file) => sum + (file.size || 0), 0),
          modified: dates.length ? Math.max(...dates) : null,
        };
      }),
    files: files
      .filter((file) => shown(file.name))
      .map((file) => ({
        id: file.name,
        name: baseOf(file.name),
        size: file.size || 0,
        modified: file.modified || null,
        item: copyOf(items, printerId, file.name),
        place: searching ? parentOf(file.name) : '',
        blocked: '',
      })),
  };
}

// The folders of a part of the library. Those shared by others start with an id.
export const libraryFolders = (scope: LibraryScope, folders: string[], info: LibraryInfo) =>
  scope === 'loose'
    ? []
    : scope === 'mine'
      ? folders.map((path) => ({
          path,
          name: baseOf(path),
          owner: null as string | null,
          project: isProject(info, 'mine', path),
        }))
      : info.shared.flatMap((entry) =>
          ['', ...entry.folders].map((path) => ({
            path: [entry.id, path].filter(Boolean).join('/'),
            name: path ? baseOf(path) : entry.name,
            owner: path ? null : entry.ownerName,
            project: !!entry.projects?.includes(path),
          }))
        );

export function browseLibrary(
  items: LibraryItem[],
  places: ReturnType<typeof libraryFolders>,
  scope: LibraryScope,
  folder: string,
  query: string,
  blocked: (item: LibraryItem) => string
): Listing {
  const searching = !!query.trim(),
    scoped = items.filter((item) => inScope(item, scope));
  const nameOf = (path: string) => places.find((place) => place.path === path)?.name || baseOf(path);
  return {
    folders: places
      .filter(
        ({ path, name }) => below(path, folder) && (searching ? !!fuzzyMatch([name], query) : parentOf(path) === folder)
      )
      .map((place) => ({ ...place, ...folderFacts(scoped.filter((item) => within(item, place.path))) })),
    files: scoped
      .filter((item) =>
        searching ? (!folder || within(item, folder)) && !!findItem(item, query) : folderOf(item) === folder
      )
      .map((item) => ({
        id: item.id,
        name: item.name,
        size: item.size || 0,
        modified: modified(item) || null,
        item,
        place: searching && folderOf(item) ? nameOf(folderOf(item)) : '',
        blocked: blocked(item),
      })),
  };
}

// The way to the open folder, the first being the top.
export const crumbsOf = (folder: string, top: string, nameOf: (path: string) => string = baseOf) => [
  { path: '', name: top },
  ...folder
    .split('/')
    .filter(Boolean)
    .map((_, index, parts) => parts.slice(0, index + 1).join('/'))
    .map((path) => ({ path, name: nameOf(path) })),
];

export const countOf = (count: number) => i18n.t('{{count}} files', { count });
