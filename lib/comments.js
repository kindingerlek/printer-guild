// Comments on library files, filaments and spools, and the photos sent with them or with
// a request's versions and decisions. Who may see or write what is decided in
// server.js; this keeps the records and their limits.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { fileType } = require('./maintenance');

const migration = `
  BEGIN IMMEDIATE;
  CREATE TABLE comments(
    id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('file','filament')), target TEXT NOT NULL,
    author TEXT NOT NULL, body TEXT NOT NULL, everyone INTEGER NOT NULL, -- 0: the author and the file's owner
    created_at INTEGER NOT NULL, edited_at INTEGER
  );
  CREATE INDEX comments_target ON comments(kind, target, created_at);
  -- parent is a comment, or "request:version" for a version or its decision. A
  -- photo without one was sent but not used yet.
  CREATE TABLE photos(
    id TEXT PRIMARY KEY, parent_kind TEXT CHECK(parent_kind IN ('comment','version','decision')), parent TEXT,
    position INTEGER NOT NULL DEFAULT 0, type TEXT NOT NULL, size INTEGER NOT NULL,
    created_by TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE INDEX photos_parent ON photos(parent_kind, parent);
  -- Files whose owner lets everyone with access comment.
  CREATE TABLE comments_open(file TEXT PRIMARY KEY);
  -- Where the comments of a request are, when its file didn't come from the library.
  CREATE TABLE request_files(request_id TEXT PRIMARY KEY, file TEXT NOT NULL);
  PRAGMA user_version = 29;
  COMMIT;`;

// Comments on spools too. SQLite can't change a CHECK, so the table is made again.
const spoolMigration = `
  BEGIN IMMEDIATE;
  CREATE TABLE comments_new(
    id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('file','filament','spool')), target TEXT NOT NULL,
    author TEXT NOT NULL, body TEXT NOT NULL, everyone INTEGER NOT NULL,
    created_at INTEGER NOT NULL, edited_at INTEGER
  );
  INSERT INTO comments_new SELECT id, kind, target, author, body, everyone, created_at, edited_at FROM comments;
  DROP TABLE comments;
  ALTER TABLE comments_new RENAME TO comments;
  CREATE INDEX comments_target ON comments(kind, target, created_at);
  PRAGMA user_version = 30;
  COMMIT;`;

const EDIT_MS = 2 * 3600 * 1000;
const MAX_TEXT = 2000;
const MAX_PHOTOS = 10;
const MAX_UNUSED = 40; // per person
const UNUSED_MS = 24 * 3600 * 1000;
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const read = (row) => (row ? { ...row, everyone: !!row.everyone } : null);
const COLUMNS = 'id, kind, target, author, body AS text, everyone, created_at AS createdAt, edited_at AS editedAt';

class Comments {
  constructor(db, dataDir) {
    this.db = db;
    this.dir = path.join(dataDir, 'photos');
  }
  // Files are only removed once the records are: one left over does no harm.
  #step(work) {
    const gone = [];
    this.db.exec('BEGIN IMMEDIATE');
    let result;
    try {
      result = work(gone);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    for (const id of gone) fs.rmSync(path.join(this.dir, id), { force: true });
    return result;
  }

  // ---- Photos -----------------------------------------------------------------

  photo(id) {
    const row = this.db.prepare('SELECT id, parent_kind AS parentKind, parent, type, size, created_by AS createdBy FROM photos WHERE id = ?').get(id);
    return row ? { ...row, path: path.join(this.dir, row.id) } : null;
  }
  photosOf(kind, parent) {
    return this.db.prepare('SELECT id FROM photos WHERE parent_kind = ? AND parent = ? ORDER BY position, id').all(kind, parent).map((row) => row.id);
  }
  addPhoto(data, actor, now = Date.now()) {
    const type = fileType(data);
    if (!PHOTO_TYPES.includes(type)) throw fail('Send a PNG, JPEG or WebP photo');
    this.dropUnused(now);
    const { n } = this.db.prepare('SELECT COUNT(*) n FROM photos WHERE parent IS NULL AND created_by = ?').get(actor);
    if (n >= MAX_UNUSED) throw fail('Too many photos were sent without being used. Try again tomorrow.', 429);
    const id = crypto.randomUUID(), file = path.join(this.dir, id);
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(file, data, { mode: 0o600 });
    try {
      this.db.prepare('INSERT INTO photos (id, type, size, created_by, created_at) VALUES (?, ?, ?, ?, ?)').run(id, type, data.length, actor, now);
    } catch (err) {
      fs.rmSync(file, { force: true });
      throw err;
    }
    return { id };
  }
  // Only one that isn't part of anything yet.
  discardPhoto(id, actor) {
    this.#step((gone) => {
      const { changes } = this.db.prepare('DELETE FROM photos WHERE id = ? AND parent IS NULL AND created_by = ?').run(id, actor);
      if (!changes) throw fail('Not found', 404);
      gone.push(id);
    });
  }
  dropUnused(now = Date.now()) {
    this.#step((gone) => {
      for (const { id } of this.db.prepare('DELETE FROM photos WHERE parent IS NULL AND created_at < ? RETURNING id').all(now - UNUSED_MS)) gone.push(id);
    });
  }
  // Checks a list sent by a browser. `kept` are photos the parent already has.
  checkPhotos(ids, actor, kept = []) {
    if (ids === undefined) return [];
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string') || new Set(ids).size !== ids.length) throw fail('Invalid photos');
    if (ids.length > MAX_PHOTOS) throw fail('You can add up to 10 photos');
    for (const id of ids) {
      if (kept.includes(id)) continue;
      const photo = this.photo(id);
      if (!photo || photo.parent || photo.createdBy !== actor) throw fail('A photo is no longer available. Add it again.', 409);
    }
    return ids;
  }
  // Inside the caller's transaction, so a decision and its photos are saved together.
  attach(ids, kind, parent, actor) {
    this.checkPhotos(ids, actor).forEach((id, position) =>
      this.db.prepare('UPDATE photos SET parent_kind = ?, parent = ?, position = ? WHERE id = ?').run(kind, parent, position, id));
  }

  // ---- Comments ------------------------------------------------------------------

  get(id) {
    return read(this.db.prepare(`SELECT ${COLUMNS} FROM comments WHERE id = ?`).get(id));
  }
  list(kind, target) {
    return this.db.prepare(`SELECT ${COLUMNS} FROM comments WHERE kind = ? AND target = ? ORDER BY created_at DESC, id`).all(kind, target)
      .map((row) => ({ ...read(row), photos: this.photosOf('comment', row.id) }));
  }
  #text(value, photos) {
    if (value !== undefined && typeof value !== 'string') throw fail('Invalid comment');
    const text = (value || '').trim();
    if (text.length > MAX_TEXT) throw fail('A comment can have up to 2000 characters');
    if (!text && !photos.length) throw fail('Write a comment or add a photo');
    return text;
  }
  // Before anything else is done for a new comment.
  check({ text, photos, everyone = false }, actor) {
    if (typeof everyone !== 'boolean') throw fail('Invalid comment');
    this.#text(text, this.checkPhotos(photos, actor));
  }
  add(kind, target, { text, photos, everyone = false }, actor, now = Date.now()) {
    if (typeof everyone !== 'boolean') throw fail('Invalid comment');
    return this.#step(() => {
      const ids = this.checkPhotos(photos, actor), body = this.#text(text, ids), id = crypto.randomUUID();
      this.db.prepare('INSERT INTO comments (id, kind, target, author, body, everyone, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, kind, target, actor, body, kind !== 'file' || everyone ? 1 : 0, now);
      this.attach(ids, 'comment', id, actor);
      return this.get(id);
    });
  }
  mayEdit(comment, actor, now = Date.now()) {
    return comment.author === actor && now - comment.createdAt < EDIT_MS;
  }
  // `photos` is the whole list to keep; those left out are deleted.
  edit(id, { text, photos, everyone }, actor, now = Date.now()) {
    return this.#step((gone) => {
      const comment = this.get(id);
      if (!comment || comment.author !== actor) throw fail('Not found', 404);
      if (!this.mayEdit(comment, actor, now)) throw fail('Comments can be changed for 2 hours after they are written', 403);
      if (everyone !== undefined && typeof everyone !== 'boolean') throw fail('Invalid comment');
      const had = this.photosOf('comment', id);
      const ids = photos === undefined ? had : this.checkPhotos(photos, actor, had);
      const body = this.#text(text === undefined ? comment.text : text, ids);
      this.db.prepare('UPDATE comments SET body = ?, everyone = ?, edited_at = ? WHERE id = ?')
        .run(body, comment.kind !== 'file' || (everyone ?? comment.everyone) ? 1 : 0, now, id);
      ids.forEach((photo, position) =>
        this.db.prepare("UPDATE photos SET parent_kind = 'comment', parent = ?, position = ? WHERE id = ?").run(id, position, photo));
      for (const photo of had) if (!ids.includes(photo)) this.#dropPhoto(photo, gone);
      return this.get(id);
    });
  }
  #dropPhoto(id, gone) {
    this.db.prepare('DELETE FROM photos WHERE id = ?').run(id);
    gone.push(id);
  }
  #drop(id, gone) {
    for (const photo of this.photosOf('comment', id)) this.#dropPhoto(photo, gone);
    this.db.prepare('DELETE FROM comments WHERE id = ?').run(id);
  }
  remove(id, actor, { any = false } = {}, now = Date.now()) {
    this.#step((gone) => {
      const comment = this.get(id);
      if (!comment || (!any && comment.author !== actor)) throw fail('Not found', 404);
      if (!any && !this.mayEdit(comment, actor, now)) throw fail('Comments can be changed for 2 hours after they are written', 403);
      this.#drop(id, gone);
    });
  }

  // ---- Files ------------------------------------------------------------------------

  isOpen(file) {
    return !!this.db.prepare('SELECT 1 FROM comments_open WHERE file = ?').get(file);
  }
  setOpen(file, open) {
    if (typeof open !== 'boolean') throw fail('Invalid setting');
    this.db.prepare(open ? 'INSERT OR IGNORE INTO comments_open VALUES (?)' : 'DELETE FROM comments_open WHERE file = ?').run(file);
  }
  requestFile(request) {
    return this.db.prepare('SELECT file FROM request_files WHERE request_id = ?').get(request)?.file ?? null;
  }
  setRequestFile(request, file) {
    this.db.prepare('INSERT OR REPLACE INTO request_files VALUES (?, ?)').run(request, file);
  }
  // Files that became one: their comments are together from then on. Everyone can
  // comment only if they could on the last, whose setting stays.
  follow(moves) {
    const files = new Map(moves.map(({ id, toId }) => [id, toId]));
    this.#step(() => {
      for (const [id, toId] of files) {
        this.db.prepare("UPDATE comments SET target = ? WHERE kind = 'file' AND target = ?").run(toId, id);
        this.db.prepare('UPDATE request_files SET file = ? WHERE file = ?').run(toId, id);
        const open = this.db.prepare('DELETE FROM comments_open WHERE file = ?').run(id).changes;
        if (open && id === moves[moves.length - 1].id) this.db.prepare('INSERT OR IGNORE INTO comments_open VALUES (?)').run(toId);
      }
    });
  }
  // Forgets files that left the library.
  keepFiles(exists) {
    const left = this.db.prepare(`SELECT target AS id FROM comments WHERE kind = 'file'
      UNION SELECT file FROM comments_open UNION SELECT file FROM request_files`).all().filter(({ id }) => !exists(id));
    if (!left.length) return;
    this.#step((gone) => {
      for (const { id } of left) {
        for (const comment of this.list('file', id)) this.#drop(comment.id, gone);
        this.db.prepare('DELETE FROM comments_open WHERE file = ?').run(id);
        this.db.prepare('DELETE FROM request_files WHERE file = ?').run(id);
      }
    });
  }
  photoCount() {
    return this.db.prepare('SELECT COUNT(*) n FROM photos').get().n;
  }
}

module.exports = { Comments, migration, spoolMigration };
