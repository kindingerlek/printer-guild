// Keeps the last big files read, so opening one again skips the download and the
// reading. IndexedDB, as the others need HTTPS, which a hub at home seldom has.
// The hub is still asked each time: it says whether the file is the same one and
// whether the user may still see it.
const NAME = 'gcode-previews';
const MAX_FILES = 4;
const MAX_BYTES = 800e6;
// Raise it when what is kept changes, such as with a new version of the parser.
const VERSION = 2;

type Entry = { url: string; etag: string; bytes: number; usedAt: number };
// In parts, as browsers refuse a single value over about 128 MB.
export type Parts = Record<string, unknown>;

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function open() {
  const request = indexedDB.open(NAME, VERSION);
  request.onupgradeneeded = () => {
    const db = request.result;
    for (const store of Array.from(db.objectStoreNames)) db.deleteObjectStore(store);
    db.createObjectStore('entries', { keyPath: 'url' });
    db.createObjectStore('files'); // by [url, part]
  };
  const db = await done(request);
  db.onversionchange = () => db.close(); // signing out deletes it
  return db;
}

const partsOf = (url: string) => IDBKeyRange.bound([url], [url, []]);

async function use<T>(work: (entries: IDBObjectStore, files: IDBObjectStore) => Promise<T>) {
  let db: IDBDatabase | undefined;
  try {
    db = await open();
    const change = db.transaction(['entries', 'files'], 'readwrite');
    return await work(change.objectStore('entries'), change.objectStore('files'));
  } catch {
    return undefined; // private windows and full disks: go without
  } finally {
    db?.close();
  }
}

export const keptEtag = (url: string) =>
  use(async (entries) => ((await done(entries.get(url))) as Entry | undefined)?.etag);

export const readKept = (url: string) =>
  use(async (entries, files) => {
    const [entry, keys, values] = await Promise.all([
      done(entries.get(url)),
      done(files.getAllKeys(partsOf(url))),
      done(files.getAll(partsOf(url))),
    ]);
    if (!entry || !keys.length) return undefined;
    entries.put({ ...entry, usedAt: Date.now() });
    return Object.fromEntries(keys.map((key, i) => [(key as string[])[1], values[i]])) as Parts;
  });

export const keep = (url: string, etag: string, bytes: number, parts: Parts) =>
  use(async (entries, files) => {
    if (bytes > MAX_BYTES) return;
    const others = ((await done(entries.getAll())) as Entry[])
      .filter((entry) => entry.url !== url)
      .sort((a, b) => b.usedAt - a.usedAt);
    let total = bytes;
    others.forEach((entry, i) => {
      total += entry.bytes;
      if (i < MAX_FILES - 1 && total <= MAX_BYTES) return;
      entries.delete(entry.url);
      files.delete(partsOf(entry.url));
    });
    files.delete(partsOf(url));
    await Promise.all(Object.entries(parts).map(([name, part]) => done(files.put(part, [url, name]))));
    entries.put({ url, etag, bytes, usedAt: Date.now() } satisfies Entry);
  });

// Nothing of a user's files stays in the browser once they sign out.
export const forgetPreviews = () =>
  new Promise<void>((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(NAME);
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
