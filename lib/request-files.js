// The files of print requests, on disk under the SHA-256 of what's in them. The
// same content sent again, in a new version or another request, is kept once.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');

const ENDS = 256 * 1024; // where slicers write what they know about a G-code
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

class RequestFiles {
  constructor(dataDir) {
    this.dir = path.join(dataDir, 'request-files');
    this.sizes = new Map(); // by SHA-256, which never changes size
    this.held = new Map(); // SHA-256 -> how many are being added to a request
  }
  path(hash) { return path.join(this.dir, path.basename(hash)); }
  has(hash) { return fs.existsSync(this.path(hash)); }
  size(hash) {
    if (!this.sizes.has(hash)) this.sizes.set(hash, fs.statSync(this.path(hash)).size);
    return this.sizes.get(hash);
  }
  // Streams a file in, without holding it in memory. It's kept until `release`,
  // which drops it if no request took it. Over `limit`, `tooLarge()` is thrown once
  // the rest was read and discarded, or the answer wouldn't get through.
  async add(stream, limit, tooLarge) {
    const incoming = this.incoming();
    const hash = crypto.createHash('sha256');
    let size = 0;
    try {
      await pipeline(stream, async function* (source) {
        for await (const chunk of source) {
          size += chunk.length;
          if (size > limit) continue;
          hash.update(chunk);
          yield chunk;
        }
      }, fs.createWriteStream(incoming, { flags: 'wx', mode: 0o600, flush: true }));
      if (size > limit) throw tooLarge();
      if (!size) throw new Error('File must not be empty');
      return this.keep(incoming, hash.digest('hex'), size);
    } finally {
      fs.rmSync(incoming, { force: true });
    }
  }
  // The same for bytes already in memory.
  put(data, hash = sha256(data)) {
    const incoming = this.incoming();
    try {
      fs.writeFileSync(incoming, data, { flag: 'wx', mode: 0o600, flush: true });
      return this.keep(incoming, hash, data.length);
    } finally {
      fs.rmSync(incoming, { force: true });
    }
  }
  incoming() {
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    return path.join(this.dir, `incoming-${crypto.randomUUID()}`);
  }
  keep(incoming, hash, size) {
    fs.renameSync(incoming, this.path(hash));
    this.held.set(hash, (this.held.get(hash) || 0) + 1);
    return { sha256: hash, size };
  }
  release(hash, inUse) {
    const left = (this.held.get(hash) || 0) - 1;
    if (left > 0) return this.held.set(hash, left);
    this.held.delete(hash);
    if (!inUse(hash)) fs.rmSync(this.path(hash), { force: true });
  }
  // What a crash in the middle of an upload left behind.
  tidy(inUse) {
    if (!fs.existsSync(this.dir)) return;
    for (const name of fs.readdirSync(this.dir))
      if (name.startsWith('incoming-') || (/^[0-9a-f]{64}$/.test(name) && !this.held.has(name) && !inUse(name)))
        fs.rmSync(path.join(this.dir, name), { force: true });
  }
  read(hash) { return fs.readFileSync(this.path(hash)); }
  head(hash, length) {
    const fd = fs.openSync(this.path(hash), 'r');
    try { return part(fd, 0, Math.min(length, fs.fstatSync(fd).size)); } finally { fs.closeSync(fd); }
  }
  // The start and the end of a file, which may overlap.
  ends(hash) {
    const fd = fs.openSync(this.path(hash), 'r');
    try {
      const { size } = fs.fstatSync(fd), length = Math.min(size, ENDS);
      return Buffer.concat([part(fd, 0, length), Buffer.from('\n'), part(fd, size - length, length)]);
    } finally { fs.closeSync(fd); }
  }
}
function part(fd, position, length) {
  const data = Buffer.alloc(length);
  return data.subarray(0, fs.readSync(fd, data, 0, length, position));
}

// Up to version 30 the files were in the database, twice for a current version.
// They are written out before the columns go, so stopping halfway loses nothing.
function moveOut(db, dataDir) {
  const files = new RequestFiles(dataDir);
  for (const table of ['print_requests', 'request_versions']) {
    const read = db.prepare(`SELECT file_sha256 AS hash, file_data AS data FROM ${table} WHERE rowid = ?`);
    for (const { row } of db.prepare(`SELECT rowid AS row FROM ${table}`).all()) {
      const { hash, data } = read.get(row);
      // One that doesn't match its hash is kept as it was, and still refused when printing.
      if (!files.has(hash) || (sha256(data) === hash && sha256(files.read(hash)) !== hash)) files.put(data, hash);
    }
  }
  db.exec(`
    BEGIN IMMEDIATE;
    ALTER TABLE print_requests DROP COLUMN file_data;
    ALTER TABLE request_versions DROP COLUMN file_data;
    CREATE INDEX IF NOT EXISTS request_versions_file ON request_versions(file_sha256);
    PRAGMA user_version = 31;
    COMMIT;`);
  // Gives the space back to the disk. The hub works without it.
  try { db.exec('VACUUM'); } catch (err) { console.warn(`Could not shrink the database: ${err.message}`); }
}

module.exports = { RequestFiles, moveOut };
