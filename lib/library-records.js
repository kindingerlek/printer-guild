// What the library's own files don't tell: when each folder was made, and what
// people did with files and folders. Versions, slices and prints have records of
// their own, so they aren't repeated here.
const migration = `
  BEGIN IMMEDIATE;
  CREATE TABLE library_folders(
    owner TEXT NOT NULL, path TEXT NOT NULL,
    created_at INTEGER, -- NULL: made before this was recorded
    PRIMARY KEY(owner, path)
  );
  CREATE TABLE library_events(
    seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT, action TEXT NOT NULL,
    owner TEXT NOT NULL, item TEXT, name TEXT,
    folder TEXT NOT NULL, from_folder TEXT, detail TEXT NOT NULL DEFAULT '{}'
  );
  CREATE INDEX library_events_item ON library_events(item, seq);
  CREATE INDEX library_events_owner ON library_events(owner, seq);
  PRAGMA user_version = 28;
  COMMIT;`;

const inside = (path, folder) => !folder || path === folder || path.startsWith(`${folder}/`);
const COLUMNS = 'seq, at, actor, action, owner, item, name, folder, from_folder AS fromFolder, detail';
const read = (row) => ({ ...row, detail: JSON.parse(row.detail) });

class LibraryRecords {
  constructor(db, library) {
    Object.assign(this, { db, library });
  }

  #atomic(work) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      work();
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // Follows the library from here on. Folders there already have no known date.
  // Keeping records must never stop the library itself.
  start() {
    const safely = (work) => (...args) => {
      try {
        work(...args);
      } catch (err) {
        console.error('Could not record a library change:', err.message);
      }
    };
    safely(() => this.sync(null))();
    this.library.on('folders-moved', safely((moves) => this.#moved(moves)));
    this.library.on('taken-over', safely((taken) => {
      for (const { item, from } of taken) this.file('taken-over', item, null, { detail: { from } });
    }));
    this.library.on('change', safely(() => this.sync(Date.now())));
  }

  // Adds folders that are new, however they were made, and drops those gone.
  sync(createdAt) {
    const { items, emptyFolders, folderShares } = this.library;
    const known = new Map();
    for (const { owner, path } of this.db.prepare('SELECT owner, path FROM library_folders').all())
      known.set(owner, (known.get(owner) || new Set()).add(path));
    const owners = new Set([
      ...items.map((i) => i.hostId || i.ownerId || ''), ...Object.keys(this.library.projects), ...Object.keys(emptyFolders), ...Object.keys(folderShares), ...known.keys(),
    ]);
    const added = [], gone = [];
    for (const owner of owners) {
      const now = new Set(this.library.folders(owner)), before = known.get(owner) || new Set();
      for (const path of now) if (!before.has(path)) added.push([owner, path]);
      for (const path of before) if (!now.has(path)) gone.push([owner, path]);
    }
    if (!added.length && !gone.length) return;
    this.#atomic(() => {
      const add = this.db.prepare('INSERT INTO library_folders VALUES (?,?,?)');
      const drop = this.db.prepare('DELETE FROM library_folders WHERE owner=? AND path=?');
      for (const [owner, path] of added) add.run(owner, path, createdAt);
      for (const [owner, path] of gone) drop.run(owner, path);
    });
  }

  // A renamed, moved or handed-on folder keeps its date and history. Joining one
  // that exists already, that one's date counts. `to` is '' when it was removed.
  #moved(moves) {
    this.#atomic(() => {
      const date = this.db.prepare('SELECT created_at AS at FROM library_folders WHERE owner=? AND path=?');
      const drop = this.db.prepare('DELETE FROM library_folders WHERE owner=? AND path=?');
      const add = this.db.prepare('INSERT OR IGNORE INTO library_folders VALUES (?,?,?)');
      // Read before anything is written, as one folder's new path can be another's old one.
      const found = moves.map((move) => ({ ...move, row: date.get(move.owner, move.from) }));
      for (const { owner, from } of found) drop.run(owner, from);
      for (const { toOwner, to, row } of found) if (row && to) add.run(toOwner, to, row.at);
      const paths = new Map(moves.map((move) => [`${move.owner}\n${move.from}`, move]));
      const update = this.db.prepare('UPDATE library_events SET owner=?, folder=?, from_folder=? WHERE seq=?');
      for (const owner of new Set(moves.map((move) => move.owner)))
        for (const row of this.db.prepare('SELECT seq, folder, from_folder AS fromFolder FROM library_events WHERE owner=?').all(owner)) {
          const folder = paths.get(`${owner}\n${row.folder}`), source = paths.get(`${owner}\n${row.fromFolder}`);
          if (folder || source)
            update.run((folder || source).toOwner, folder ? folder.to : row.folder, source ? source.to : row.fromFolder, row.seq);
        }
    });
  }

  record(action, { actor, owner, item = null, name = null, folder = '', fromFolder = null, detail = {} }) {
    try {
      this.db.prepare(`INSERT INTO library_events(at, actor, action, owner, item, name, folder, from_folder, detail)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(Date.now(), actor ?? null, action, owner || '', item, name, folder || '', fromFolder, JSON.stringify(detail));
    } catch (err) {
      console.error('Could not record library activity:', err.message);
    }
  }

  // The same, for a file as it is now.
  file(action, item, actor, more = {}) {
    this.record(action, { actor, owner: item.hostId || item.ownerId, item: item.id, name: item.name, folder: item.folder, ...more });
  }

  // Files that became one: so does their history.
  follow(moves) {
    const update = this.db.prepare('UPDATE library_events SET item=? WHERE item=?');
    for (const [id, toId] of new Map(moves.map((move) => [move.id, move.toId]))) update.run(toId, id);
  }

  ofFile(id, limit = 200) {
    return this.db.prepare(`SELECT ${COLUMNS} FROM library_events WHERE item=? ORDER BY seq DESC LIMIT ?`).all(id, limit).map(read);
  }

  // What happened in a folder and those inside it.
  ofFolder(owner, folder, limit = 200) {
    const found = [];
    for (const row of this.db.prepare(`SELECT ${COLUMNS} FROM library_events WHERE owner=? ORDER BY seq DESC`).iterate(owner)) {
      if (inside(row.folder, folder) || (row.fromFolder !== null && inside(row.fromFolder, folder))) found.push(read(row));
      if (found.length >= limit) break;
    }
    return found;
  }

  // Folders whose date is known, this one and those inside it.
  created(owner, folder) {
    return this.db.prepare('SELECT path, created_at AS at FROM library_folders WHERE owner=? AND created_at IS NOT NULL').all(owner)
      .filter(({ path }) => inside(path, folder));
  }

  // For a deleted account whose library went with it.
  forget(owner) {
    this.db.prepare('DELETE FROM library_events WHERE owner=?').run(owner);
    this.db.prepare('DELETE FROM library_folders WHERE owner=?').run(owner);
  }
}

module.exports = { LibraryRecords, migration };
