import { extensions } from './types';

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
