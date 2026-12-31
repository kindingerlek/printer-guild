import { api } from '../api';
import { placeQuery } from './ProjectChoice';
import { earlierVersion } from './similar';
import { extensions } from './types';
import type { LibraryInfo, Place } from './folders';
import type { LibraryItem } from './types';

// A file to upload and the folder it was in, '' for a file on its own.
export type Upload = { file: File; path: string };
// Not every phone can pick a folder.
export const picksFolders = () =>
  typeof HTMLInputElement !== 'undefined' && 'webkitdirectory' in HTMLInputElement.prototype;
export const folderDepth = 5;

export const accepted = (name: string) => extensions.split(',').some((ending) => name.toLowerCase().endsWith(ending));

// Where a file goes: folders deeper than the library allows end up in the last one.
export const uploadFolder = (into: string, path: string) =>
  [...into.split('/'), ...path.split('/')]
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, folderDepth)
    .join('/');

// From a folder chosen with the file picker.
export const pickedFiles = (files: File[]): Upload[] =>
  files.map((file) => ({ file, path: file.webkitRelativePath.split('/').slice(0, -1).join('/') }));

async function walk(entry: FileSystemEntry, path: string, found: Upload[]) {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    found.push({ file, path });
  } else if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader(),
      inside = [path, entry.name].filter(Boolean).join('/');
    // It hands over a part at a time, and an empty one at the end.
    for (;;) {
      const part = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (!part.length) break;
      for (const child of part) await walk(child, inside, found);
    }
  }
}
// Reads the drop at once, as the browser empties it when the event is over.
export function droppedFiles(data: DataTransfer): Promise<Upload[]> {
  const entries = [...data.items].map((item) => (item.kind === 'file' ? item.webkitGetAsEntry?.() : null)),
    files = [...data.files];
  return (async () => {
    if (!entries.some((entry) => entry?.isDirectory)) return files.map((file) => ({ file, path: '' }));
    const found: Upload[] = [];
    for (const entry of entries) if (entry) await walk(entry, '', found);
    return found;
  })();
}

// The files that look like new versions of one of the user's in the same project.
export function newVersions(list: Upload[], items: LibraryItem[], info: LibraryInfo, place: Place) {
  const found = new Map<Upload, LibraryItem>();
  for (const entry of list) {
    const item = accepted(entry.file.name) && earlierVersion(items, info, entry.file.name, place);
    // With the same name and size it's most likely the same file, which the hub knows.
    if (item && !(item.name === entry.file.name && item.size === entry.file.size)) found.set(entry, item);
  }
  return found;
}
// Where a file is sent: to a place, or to a file as its next version, whichever that is by now.
export async function uploadUrl({ file }: Upload, place: Place, onto?: LibraryItem) {
  if (!onto) return `/api/library?name=${encodeURIComponent(file.name)}${placeQuery(place)}`;
  const url = `/api/library/${encodeURIComponent(onto.id)}/versions`,
    current = (await api<{ version: number; current: boolean }[]>(url)).find((entry) => entry.current);
  return `${url}?${new URLSearchParams({ name: file.name, base: String(current?.version ?? onto.version) })}`;
}

// A project's name from its first file's, or from the folder it came in.
export const projectNameFor = (name: string, path = '') =>
  (path.split('/')[0] || name.replace(/(\.gcode)?\.[^.]+$/i, '')).slice(0, 60).trim();
// Files for a project, without the outer folder if that is what it's named after.
export const inProjectOf = (list: Upload[], folder: string): Upload[] => {
  const top = `${folder.split('/').pop()}/`;
  return list.map(({ file, path }) => ({ file, path: `${path}/`.startsWith(top) ? path.slice(top.length) : path }));
};
