// File library: print files kept on the hub (data/library/<id>/<name>) so they
// can be sent to any printer later, even after a printer has deleted them.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const zlib = require('node:zlib');
const { makeAtlas, removeAtlas } = require('./layer-preview');
const { Worker } = require('node:worker_threads');
const { inside, parentOf, stem, bestMatches, freeFolder, nameFor } = require('./library-projects');
const { assertAlike, joined, split } = require('./library-join');

const PRINT_EXT = /\.(gcode|gx|bgcode)$/i;
const MODEL_EXT = /\.(stl|obj|step|stp|amf)$/i;
const DAY_MS = 86400 * 1000;
const RETENTION_MS = 30 * DAY_MS; // how long a replaced version keeps its file, unless set otherwise
const SHARE_LEVELS = ['use', 'edit'];
// What belongs to one version of a file rather than to the library entry.
const VERSION_KEYS = [
  'name', 'kind', 'size', 'sha256', 'thumb', 'thumbTried', 'atlas', 'metaChecked',
  'printerModel', 'slicer', 'material', 'grams', 'estimate', 'bedTemp', 'bedType',
  'message', 'versionBy', 'versionAt', 'restoredFrom', 'pinned', 'unpinnedAt', 'origin',
];
// One share list for a user: 'edit', 'use' or null.
const levelIn = (shares, userId) => {
  const levels = [shares?.everyone, Object.hasOwn(shares?.users || {}, userId) ? shares.users[userId] : null];
  return levels.includes('edit') ? 'edit' : levels.includes('use') ? 'use' : null;
};
// Whose folders a file is in: its owner's, or those of the project's owner
// (`hostId`) when a colleague added it there.
const homeOf = (item) => item.hostId || item.ownerId || '';
const failure = (message, status) => Object.assign(new Error(message), { status });
const ATLAS_LOOK = 2; // goes up when atlases are drawn differently, so they're made again
const MAX_DRAWN_BYTES = 150 * 1024 * 1024; // larger G-code isn't drawn: too much to hold in memory
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const isPng = (buf) => buf.subarray(0, 4).equals(PNG_MAGIC);
// A .3mf is a zip, and slicers keep a picture of the plate inside.
const ZIP_PREVIEWS = ['Metadata/plate_1.png', 'Metadata/thumbnail.png', 'Thumbnails/thumbnail.png', 'Metadata/top_1.png'];

// The first of these files found in a zip, unpacked, or null.
function zipEntry(filePath, names) {
  const fd = Buffer.isBuffer(filePath) ? null : fs.openSync(filePath, 'r');
  try {
    const size = fd === null ? filePath.length : fs.fstatSync(fd).size;
    const read = (pos, len) => {
      if (pos < 0 || len < 0 || pos + len > size) throw new Error('Invalid ZIP bounds');
      if (fd === null) return filePath.subarray(pos, pos + len);
      const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, pos); return b;
    };
    const tailLen = Math.min(size, 66 * 1024);
    const tail = read(size - tailLen, tailLen);
    const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (end < 0) return null;
    const dir = read(tail.readUInt32LE(end + 16), tail.readUInt32LE(end + 12));
    const found = new Map();
    for (let p = 0; p + 46 <= dir.length && dir.readUInt32LE(p) === 0x02014b50;) {
      const nameLen = dir.readUInt16LE(p + 28);
      found.set(dir.toString('utf8', p + 46, p + 46 + nameLen), { method: dir.readUInt16LE(p + 10), packed: dir.readUInt32LE(p + 20), offset: dir.readUInt32LE(p + 42) });
      p += 46 + nameLen + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32);
    }
    const entry = names.map((n) => found.get(n)).find(Boolean);
    if (!entry || entry.packed > 16 * 1024 * 1024 || ![0, 8].includes(entry.method)) return null;
    const local = read(entry.offset, 30);
    const data = read(entry.offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28), entry.packed);
    return entry.method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: 16 * 1024 * 1024 }) : data;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function zipPreview(filePath) {
  const png = zipEntry(filePath, ZIP_PREVIEWS);
  return png && isPng(png) ? png : null;
}

// The filaments saved in a slicer project .3mf: [{ index, color, type, preset }].
// Empty for anything else, including a plain mesh .3mf.
function projectFilaments(filePath) {
  try {
    const raw = zipEntry(filePath, ['Metadata/project_settings.config']);
    if (!raw) return [];
    const p = JSON.parse(raw.toString('utf8'));
    return (Array.isArray(p.filament_colour) ? p.filament_colour : []).map((color, index) => ({
      index,
      color,
      type: p.filament_type?.[index] || null,
      preset: p.filament_settings_id?.[index] || null,
    }));
  } catch {
    return [];
  }
}

function drawThumb(file, out) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'thumb-worker.js'), { workerData: { file, out } });
    worker.once('message', resolve);
    worker.once('error', reject);
  });
}

function safeName(name) {
  const base = String(name || '').replace(/^.*[\\/]/, '').replace(/[\x00-\x1f<>:"|?*]/g, '_').trim();
  if (!base || base.startsWith('.')) throw new Error('Invalid file name');
  if (!PRINT_EXT.test(base) && !MODEL_EXT.test(base) && !/\.3mf$/i.test(base)) {
    throw new Error('Supported files: .gcode, .gx, .bgcode, .3mf, .stl, .obj, .step, .stp, .amf');
  }
  return base.slice(0, 200);
}

// A .3mf is either a sliced plate (contains Metadata/plate_N.gcode, which the
// AD5M prints directly) or a model/project that still needs slicing.
function classify(name, filePath) {
  if (PRINT_EXT.test(name)) return 'print';
  if (MODEL_EXT.test(name)) return 'model';
  const fd = fs.openSync(filePath, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, 1024 * 1024);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len); // zip central directory is at the end
    return /Metadata\/plate_\d+\.gcode/.test(buf.toString('latin1')) ? 'print' : 'model';
  } finally {
    fs.closeSync(fd);
  }
}

// "Magnets / Oval" -> "Magnets/Oval". Folders are labels in the index, never
// paths on disk; '' means no folder.
function folderPath(value) {
  const parts = String(value ?? '').split('/').map((p) => p.replace(/[\x00-\x1f\\]/g, '').trim()).filter(Boolean);
  if (parts.some((p) => p === '.' || p === '..')) throw new Error('Invalid folder name');
  if (parts.length > 5) throw new Error('Folders can go 5 levels deep');
  if (parts.some((p) => p.length > 60)) throw new Error('Folder names can be up to 60 characters');
  return parts.join('/');
}

// Trimmed and without repeats; "PLA" and "pla" count as the same tag.
function cleanTags(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(',');
  const seen = new Map();
  for (const t of list) {
    const tag = String(t).replace(/[\x00-\x1f]/g, '').trim().slice(0, 30);
    if (tag && !seen.has(tag.toLowerCase())) seen.set(tag.toLowerCase(), tag);
  }
  if (seen.size > 20) throw new Error('A file can have up to 20 tags');
  return [...seen.values()];
}

// Slicer metadata lives at the start (Anycubic Slicer Next, FlashPrint) or in
// the config block at the end (Orca/Bambu-style), so read both ends.
function readEnds(filePath, bytes = 128 * 1024) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const head = Buffer.alloc(Math.min(bytes, size));
    fs.readSync(fd, head, 0, head.length, 0);
    if (size <= bytes) return head;
    const tail = Buffer.alloc(Math.min(bytes, size - head.length));
    fs.readSync(fd, tail, 0, tail.length, size - tail.length);
    return Buffer.concat([head, Buffer.from('\n'), tail]);
  } finally {
    fs.closeSync(fd);
  }
}

// Reads slicer metadata from G-code comments.
function sniff(head) {
  const text = head.toString('latin1');
  const pick = (re) => (text.match(re) || [])[1]?.trim() || null;
  // Line by line: a file can repeat the start of a match to make one search over
  // the whole text take very long.
  const lines = text.split(/\r\n|\r|\n/);
  const after = (label, end) => {
    for (const line of lines) {
      const at = line.toLowerCase().indexOf(label);
      const value = at < 0 ? null : end(line.slice(at + label.length));
      if (value) return value;
    }
    return null;
  };
  return {
    printerModel: pick(/;\s*printer_model\s*=\s*(.+)/i) || pick(/;\s*machine_type\s*[:=]\s*(.+)/i),
    slicer: after('generated by ', (rest) => rest.trim().split(/\son\s/i, 1)[0].trim()),
    material: pick(/;\s*filament_type\s*=\s*(.+)/i),
    grams: filamentGrams(text),
    estimate: after('estimated printing time', (rest) => rest.slice(rest.search(/[=:]|$/) + 1).trim()),
    bedTemp: Number(pick(/;\s*first_layer_bed_temperature\s*=\s*(\d+)/i) ?? NaN) || null,
    bedType: pick(/;\s*curr_bed_type\s*=\s*(.+)/i),
  };
}

// Prefer the total reported by the slicer, otherwise sum its per-filament weights.
function filamentGrams(text) {
  const total = text.match(/;\s*total filament used \[g\]\s*=\s*([\d.]+)/i);
  if (total) return Number(total[1]);
  const perFilament = text.match(/;\s*filament used \[g\]\s*=\s*([^\r\n]+)/i);
  if (!perFilament) return null;
  const weights = perFilament[1].split(/[,;]/).map((value) => Number(value.trim()));
  return weights.length && weights.every((weight) => Number.isFinite(weight) && weight >= 0)
    ? weights.reduce((sum, weight) => sum + weight, 0) : null;
}

function embeddedThumbnail(head) {
  let best = null;
  let open = null;
  // One pass over the lines, however many blocks start and never end.
  for (const line of head.toString('latin1').split('\n')) {
    const begin = /^; thumbnail begin (\d{1,6})x(\d{1,6}) \d+\r?$/.exec(line);
    if (begin) open = { area: Number(begin[1]) * Number(begin[2]), rows: [] };
    else if (open && line.startsWith('; thumbnail end')) {
      if (!best || open.area > best.area) best = open;
      open = null;
    } else open?.rows.push(line);
  }
  if (!best) return null;
  const png = Buffer.from(best.rows.map((row) => row.replace(/^;\s?/, '').trim()).join(''), 'base64');
  return png.subarray(1, 4).toString() === 'PNG' ? png : null;
}

// Saves the largest PNG preview embedded in a G-code file ("; thumbnail begin
// WxH LEN" blocks, written by Orca, PrusaSlicer, Cura plugins and the hub's
// slicer) as thumb.png next to it. Returns true if there was one.
function extractThumb(filePath) {
  const fd = fs.openSync(filePath, 'r');
  let head;
  try {
    head = Buffer.alloc(Math.min(2 * 1024 * 1024, fs.fstatSync(fd).size));
    fs.readSync(fd, head, 0, head.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  const png = embeddedThumbnail(head);
  if (!png) return false;
  fs.writeFileSync(path.join(path.dirname(filePath), 'thumb.png'), png);
  return true;
}

function writeJson(file, value) {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 1));
  fs.renameSync(`${file}.tmp`, file);
}

class Library extends EventEmitter {
  constructor(dataDir) {
    super();
    // Replaced by the server. 0 days keeps replaced versions for good.
    this.keepDays = () => RETENTION_MS / DAY_MS;
    this.maxMb = () => 512;
    this.dir = path.join(dataDir, 'library');
    this.indexFile = path.join(this.dir, 'index.json');
    this.foldersFile = path.join(this.dir, 'folders.json');
    fs.mkdirSync(this.dir, { recursive: true });
    this.items = fs.existsSync(this.indexFile) ? JSON.parse(fs.readFileSync(this.indexFile, 'utf8')) : [];
    // Folders made by hand, per owner. Older versions kept one shared list.
    const saved = fs.existsSync(this.foldersFile) ? JSON.parse(fs.readFileSync(this.foldersFile, 'utf8')) : {};
    this.emptyFolders = Array.isArray(saved) ? { '': saved } : saved;
    // Shared folders per owner: [{ id, folder, everyone?, users }]. Access to the
    // files inside is worked out from here, never copied to them.
    this.sharesFile = path.join(this.dir, 'folder-shares.json');
    this.folderShares = fs.existsSync(this.sharesFile) ? JSON.parse(fs.readFileSync(this.sharesFile, 'utf8')) : {};
    // Which folders are projects, per owner. Without the file, the library is
    // from before there were any: see toProjects.
    this.projectsFile = path.join(this.dir, 'projects.json');
    this.endedFile = path.join(this.dir, 'ended-shares.json');
    this.hasProjects = fs.existsSync(this.projectsFile) || (!this.items.length && !fs.existsSync(this.foldersFile));
    this.projects = fs.existsSync(this.projectsFile) ? JSON.parse(fs.readFileSync(this.projectsFile, 'utf8')) : {};
    // Files that were shared on their own until that ended, for their owners to see.
    this.endedShares = fs.existsSync(this.endedFile) ? JSON.parse(fs.readFileSync(this.endedFile, 'utf8')) : {};
    // Set by the server: a user's limit in bytes, or null for none.
    this.quota = () => null;
    this.holds = new Set(); // space set aside for files still coming in
    // Entries from older versions: no kind, or metadata read from the head only.
    let changed = false;
    for (const i of this.items) {
      if (!i.kind) { i.kind = 'print'; changed = true; }
      if (!i.version) { i.version = 1; changed = true; }
      if (i.modelId && !i.linked && !i.modelVersion) { i.modelVersion = 1; changed = true; }
      // thumb === undefined: added before previews were extracted.
      if (i.fileRemovedAt) continue;
      if (i.kind === 'print' && i.thumb === undefined && !/\.3mf$/i.test(i.name)) {
        try { i.thumb = extractThumb(this.filePath(i)); } catch { i.thumb = false; }
        changed = true;
      }
      // metaChecked = 2: target printer and bed temperature read from both file ends.
      if (i.kind === 'print' && i.metaChecked !== 2 && !/\.3mf$/i.test(i.name)) {
        try {
          const meta = sniff(readEnds(this.filePath(i)));
          for (const [k, v] of Object.entries(meta)) if (v != null && i[k] == null) i[k] = v;
        } catch { /* file gone */ }
        i.metaChecked = 2;
        changed = true;
      }
    }
    if (changed) this.save();
  }

  // `moved`, for others to follow before they're told of the change.
  save(moved) {
    this.#settle();
    this.#relink();
    const tmp = this.indexFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.items, null, 1));
    fs.renameSync(tmp, this.indexFile);
    if (moved) this.emit('versions-moved', moved);
    this.emit('change', this.list());
  }

  list() {
    return [...this.items].sort((a, b) => (b.versionAt || b.addedAt) - (a.versionAt || a.addedAt));
  }

  get(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item) throw new Error('Unknown library file');
    return item;
  }

  // Each version has a place of its own, so a new one never moves or replaces
  // an old file: the first in <id>/, later ones in <id>/v<n>/.
  versionDir(id, version = 1) {
    return version > 1 ? path.join(this.dir, id, `v${version}`) : path.join(this.dir, id);
  }

  filePath(item) {
    return path.join(this.versionDir(item.id, item.version), item.name);
  }

  // Gives a picture to files that came without one, one at a time in the
  // background. Each file is only tried once. Models other than .3mf can't be
  // drawn here: the browser sends those (see setThumb).
  async fillThumbs() {
    if (this.filling) return;
    this.filling = true;
    try {
      for (;;) {
        const item = this.items.find((i) => !i.thumb && !i.thumbTried && !i.fileRemovedAt && (i.kind === 'print' || /\.3mf$/i.test(i.name)));
        if (!item) return;
        const file = this.filePath(item);
        const version = item.version;
        const out = path.join(this.versionDir(item.id, version), 'thumb.png');
        let made = false;
        try {
          if (/\.3mf$/i.test(item.name)) {
            const png = zipPreview(file);
            if (png) { fs.writeFileSync(out, png); made = true; }
          } else if (item.size <= MAX_DRAWN_BYTES) {
            made = await drawThumb(file, out);
          }
        } catch (err) {
          console.warn(`No preview for ${item.name}: ${err.message}`);
        }
        if (!this.items.includes(item) || item.version !== version) continue; // deleted or replaced meanwhile
        item.thumbTried = true;
        if (made) item.thumb = true;
        this.save();
      }
    } finally {
      this.filling = false;
    }
  }

  // The same for the camera's timeline: an atlas of each print file as it grows
  // (lib/layer-preview.js). `atlas` is false for files that can't be drawn,
  // else the look it was drawn with.
  async fillAtlases() {
    if (this.fillingAtlases) return;
    this.fillingAtlases = true;
    try {
      for (;;) {
        const item = this.items.find((i) => i.kind === 'print' && i.atlas !== false && i.atlas !== ATLAS_LOOK && !i.fileRemovedAt);
        if (!item) return;
        const { version } = item, dir = this.versionDir(item.id, version);
        let made = false;
        try {
          made = await makeAtlas(this.filePath(item), item.name, dir);
        } catch (err) {
          console.warn(`No timeline pictures for ${item.name}: ${err.message}`);
        }
        if (!this.items.includes(item) || item.version !== version || item.fileRemovedAt) {
          removeAtlas(dir);
          continue;
        }
        item.atlas = made && ATLAS_LOOK;
        this.save();
      }
    } finally {
      this.fillingAtlases = false;
    }
  }

  // The folder with a file's atlas, or null.
  atlasDir(item) {
    return item?.atlas ? this.versionDir(item.id, item.version) : null;
  }

  async fillPictures() {
    await this.fillThumbs();
    await this.fillAtlases();
  }

  // Starts filling in pictures now and whenever a file is added.
  startPictures() {
    this.autoPictures = true;
    this.fillPictures();
  }

  // A picture of a model, drawn in a browser with the 3D preview.
  setThumb(id, png) {
    const item = this.get(id);
    if (!isPng(png)) throw new Error('A preview must be a PNG');
    fs.writeFileSync(path.join(this.versionDir(item.id, item.version), 'thumb.png'), png);
    item.thumb = true;
    this.save();
  }

  // The file's preview image, or null.
  thumbPath(item) {
    return item?.thumb ? path.join(this.versionDir(item.id, item.version), 'thumb.png') : null;
  }

  read(id) {
    const item = this.get(id);
    if (item.fileRemovedAt) throw failure('This file was removed', 410);
    return fs.readFileSync(this.filePath(item));
  }

  // A renamed file also answers to its old names: running prints and copies on
  // printers still use them.
  // With `printerId`, a file whose copy that printer has comes first.
  findByName(name, printerId = null) {
    // Two people can have files with the same name: the last one sent is the one
    // a printer has.
    const has = (i) => !!printerId && !!this.sentHash(i, printerId, name);
    const all = this.list().sort((a, b) => has(b) - has(a) || (b.lastSentAt || 0) - (a.lastSentAt || 0) || !!a.fileRemovedAt - !!b.fileRemovedAt);
    return all.find((i) => i.name === name) || all.find((i) => i.sentAs?.some((s) => s.file === name))
      || all.find((i) => i.previousNames?.includes(name)) || null;
  }

  // Every folder of one owner, with its parents: made by hand and in use.
  folders(owner = '') {
    const all = new Set();
    const used = this.items.filter((i) => homeOf(i) === owner && !i.fileRemovedAt).map((i) => i.folder);
    // A shared folder stays listed when it's empty, so its sharing is never out of sight.
    const shared = (this.folderShares[owner] || []).map((s) => s.folder);
    for (const f of [...(this.emptyFolders[owner] || []), ...(this.projects[owner] || []), ...shared, ...used]) {
      const parts = (f || '').split('/').filter(Boolean);
      parts.forEach((_, n) => all.add(parts.slice(0, n + 1).join('/')));
    }
    return [...all].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));
  }

  #saveShares() {
    for (const [owner, list] of Object.entries(this.folderShares)) if (!list.length) delete this.folderShares[owner];
    const tmp = this.sharesFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.folderShares, null, 1));
    fs.renameSync(tmp, this.sharesFile);
  }

  saveFolders() {
    // Only folders with no files need remembering; the rest come from the index.
    const tmp = this.foldersFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.emptyFolders, null, 1));
    fs.renameSync(tmp, this.foldersFile);
    this.#saveProjects();
    this.save();
  }

  // A folder stays until someone removes it, also when the last thing in it goes.
  #keep(folder, owner) {
    if (folder && !this.folders(owner).includes(folder)) (this.emptyFolders[owner] ||= []).push(folder);
  }

  addFolder(value, owner = '', { project = false } = {}) {
    const folder = folderPath(value);
    if (!folder) throw new Error('Folder name is required');
    if (project && this.projectAt(owner, parentOf(folder))) throw new Error('A project can’t go inside another project');
    if (this.folders(owner).includes(folder)) {
      const is = !!this.projects[owner]?.includes(folder);
      if (is !== project) throw failure(is ? 'There’s already a project with this name here' : 'There’s already a folder with this name here', 409);
      return folder;
    }
    ((project ? this.projects : this.emptyFolders)[owner] ||= []).push(folder);
    this.saveFolders();
    return folder;
  }

  #saveProjects() {
    if (!this.hasProjects) return; // until toProjects
    for (const [owner, list] of Object.entries(this.projects)) if (!list.length) delete this.projects[owner];
    writeJson(this.projectsFile, this.projects);
  }

  // The project a folder is or is in, or null.
  projectAt(owner, folder) {
    return (folder && this.projects[owner || '']?.find((project) => inside(folder, project))) || null;
  }

  // Files only go in projects.
  checkPlace(owner, folder) {
    if (!this.projectAt(owner, folder)) throw new Error('Files go in a project. Choose or create one.');
  }

  // Where a file sent without saying goes: the owner's project whose model, or
  // else whose own name, its name starts with. '' when none or several do.
  placeByName(owner, fileName) {
    const own = this.projects[owner] || [];
    const models = this.items.filter((i) => i.kind === 'model' && !i.fileRemovedAt && homeOf(i) === owner && this.projectAt(owner, i.folder));
    const found = bestMatches(fileName, models, (i) => stem(i.name));
    if (found.length) {
      const projects = new Set(found.map((i) => this.projectAt(owner, i.folder)));
      return projects.size > 1 ? '' : found.length === 1 ? found[0].folder : [...projects][0];
    }
    const named = bestMatches(fileName, own, (project) => project.split('/').pop());
    return named.length === 1 ? named[0] : '';
  }

  // Ties print files sent from elsewhere to the model in the same project whose
  // name they start with. `linked` is 'auto', or 'manual' for what someone chose;
  // `unlinked` keeps one apart. What the hub sliced itself isn't touched.
  #relink() {
    const placeOf = (i) => {
      const project = this.projectAt(homeOf(i), i.folder);
      return project && `${homeOf(i)}\n${project}`;
    };
    const models = new Map();
    for (const i of this.items) {
      const place = i.kind === 'model' && !i.fileRemovedAt && placeOf(i);
      if (place) models.set(place, [...(models.get(place) || []), i]);
    }
    for (const i of this.items) {
      if (i.kind !== 'print' || i.hidden || i.fileRemovedAt || (i.modelId && !i.linked)) continue;
      const near = models.get(placeOf(i)) || [];
      if (i.linked === 'manual' && near.some((model) => model.id === i.modelId)) continue;
      const found = i.unlinked ? [] : bestMatches(i.name, near, (model) => stem(model.name));
      if (found.length === 1) Object.assign(i, { modelId: found[0].id, linked: 'auto' });
      else if (i.linked) { delete i.modelId; delete i.linked; }
    }
  }

  // Links a print file to a model of its project, or to none (null).
  #link(item, modelId) {
    if (item.kind !== 'print' || (item.modelId && !item.linked)) throw new Error('Only print files sliced elsewhere can be linked to a model');
    if (!modelId) {
      delete item.modelId;
      delete item.linked;
      item.unlinked = true;
      return;
    }
    const model = this.items.find((i) => i.id === modelId && i.kind === 'model' && !i.fileRemovedAt);
    const project = this.projectAt(homeOf(item), item.folder);
    if (!model || !project || homeOf(model) !== homeOf(item) || this.projectAt(homeOf(model), model.folder) !== project)
      throw new Error('Choose a model of the same project');
    Object.assign(item, { modelId, linked: 'manual' });
    delete item.unlinked;
  }

  // A test itself, or a print file of a model that is one.
  isTest(item) {
    return !!item?.test || (!!item?.modelId && !!this.items.find((i) => i.id === item.modelId)?.test);
  }

  // Someone who can't open a project any more leaves the files they added there
  // to its owner, also past the owner's limit.
  #settle() {
    const taken = [];
    for (const i of this.items) {
      if (!i.hostId || this.folderAccess(i.hostId, i.folder, i.ownerId)) continue;
      taken.push({ item: i, from: i.ownerId });
      i.ownerId = i.hostId;
      delete i.hostId;
    }
    if (taken.length) this.emit('taken-over', taken);
  }

  // Deletes a project. Its owner's files move to another place (`to`) or are
  // deleted; those of colleagues always go back to them.
  removeProject(value, owner, { to, deleteFiles = false } = {}) {
    const project = folderPath(value);
    if (!this.projects[owner]?.includes(project)) throw new Error('Unknown project');
    const target = to == null ? null : folderPath(to);
    const files = this.items.filter((i) => homeOf(i) === owner && inside(i.folder, project));
    const own = files.filter((i) => i.ownerId === owner);
    if (target !== null) {
      this.checkPlace(owner, target);
      if (inside(target, project)) throw new Error('Choose another project');
    } else if (own.some((i) => !i.fileRemovedAt) && !deleteFiles) throw failure('Choose what happens to the files of this project', 409);
    const moved = (folder) => (target === null ? '' : [target, folder.slice(project.length + 1)].filter(Boolean).join('/').split('/').slice(0, 5).join('/'));
    const folders = this.folders(owner).filter((f) => inside(f, project));
    for (const i of files.filter((entry) => entry.ownerId !== owner)) { delete i.hostId; delete i.folder; }
    if (target !== null) for (const i of own) i.folder = moved(i.folder);
    else {
      for (const i of own) fs.rmSync(path.join(this.dir, i.id), { recursive: true, force: true });
      this.items = this.items.filter((i) => !own.includes(i));
    }
    const outside = (f) => !inside(f, project);
    this.projects[owner] = this.projects[owner].filter(outside);
    this.emptyFolders[owner] = (this.emptyFolders[owner] || []).filter(outside);
    if (this.folderShares[owner]) this.folderShares[owner] = this.folderShares[owner].filter((s) => outside(s.folder));
    this.#keep(parentOf(project), owner);
    this.emit('folders-moved', folders.map((from) => ({ owner, from, toOwner: owner, to: moved(from) })));
    this.#saveShares();
    this.saveFolders();
    return { own, returned: files.filter((i) => !own.includes(i)) };
  }

  // Once, for a library from before projects. In each branch the topmost folder
  // with files right in it becomes one. Models in no folder get one each, with
  // their print files. Sharing of single files ends, and is listed for owners.
  toProjects() {
    if (this.hasProjects) return false;
    for (const file of [this.indexFile, this.foldersFile, this.sharesFile])
      if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.before-projects`);
    for (const i of this.items) {
      if (!i.shares) continue;
      if (!i.fileRemovedAt) (this.endedShares[i.ownerId || ''] ||= []).push({ id: i.id, name: i.name, ...i.shares });
      delete i.shares;
    }
    writeJson(this.endedFile, this.endedShares);
    for (const owner of new Set(this.items.map(homeOf))) {
      const files = this.items.filter((i) => homeOf(i) === owner);
      const projects = (this.projects[owner] = []);
      for (const folder of [...new Set(files.map((i) => i.folder).filter(Boolean))].sort((a, b) => a.split('/').length - b.split('/').length))
        if (!this.projectAt(owner, folder)) projects.push(folder);
      const loose = files.filter((i) => !i.folder), models = loose.filter((i) => i.kind === 'model');
      const prints = loose.filter((i) => i.kind !== 'model').map((print) => {
        const named = print.modelId ? [] : bestMatches(print.name, models, (model) => stem(model.name));
        return { print, model: print.modelId || (named.length === 1 ? named[0].id : null) };
      });
      for (const model of models) {
        const folder = freeFolder(nameFor(model.name), this.folders(owner));
        projects.push(folder);
        model.folder = folder;
        for (const entry of prints) if (entry.model === model.id) entry.print.folder = folder;
      }
    }
    this.hasProjects = true;
    this.saveFolders();
    return true;
  }

  // The owner has seen the list of files that are no longer shared.
  forgetEnded(owner) {
    delete this.endedShares[owner];
    writeJson(this.endedFile, this.endedShares);
    this.emit('change', this.list());
  }

  // Applies a change to a folder path to every file and folder inside it too.
  // A folder takes its sharing along, unless it joins one that already exists:
  // then that one's sharing counts, so its files don't open to other people.
  #movePaths(from, to, owner) {
    const moved = (f) => (f === from ? to : f?.startsWith(`${from}/`) ? (to ? `${to}/` : '') + f.slice(from.length + 1) : f);
    const all = this.folders(owner);
    const others = all.filter((f) => !inside(f, from));
    if (this.folderShares[owner]) {
      this.folderShares[owner] = this.folderShares[owner].flatMap((share) => {
        if (!inside(share.folder, from)) return [share];
        const folder = moved(share.folder);
        return folder && !others.includes(folder) ? [{ ...share, folder }] : [];
      });
      this.#saveShares();
    }
    for (const i of this.items) {
      if (!i.folder || homeOf(i) !== owner) continue;
      i.folder = moved(i.folder) || undefined;
    }
    this.emptyFolders[owner] = [...new Set((this.emptyFolders[owner] || []).map(moved).filter(Boolean))];
    if (this.projects[owner]) this.projects[owner] = [...new Set(this.projects[owner].map(moved).filter(Boolean))];
    this.#keep(parentOf(from), owner);
    this.emit('folders-moved', all.filter((f) => inside(f, from)).map((f) => ({ owner, from: f, toOwner: owner, to: moved(f) })));
    this.saveFolders();
  }

  // Also moves a folder: "Magnets/Oval" to "Oval".
  renameFolder(fromValue, toValue, owner = '') {
    const from = folderPath(fromValue);
    const to = folderPath(toValue);
    if (!from || !this.folders(owner).includes(from)) throw new Error('Unknown folder');
    if (!to) throw new Error('Folder name is required');
    if (to.startsWith(`${from}/`)) throw new Error("A folder can't go inside itself");
    if (to.split('/').length + Math.max(...this.folders(owner).filter((f) => f === from || f.startsWith(`${from}/`)).map((f) => f.split('/').length - from.split('/').length)) > 5) {
      throw new Error('Folders can go 5 levels deep');
    }
    if (to !== from) {
      this.#checkMove(from, to, owner);
      this.#movePaths(from, to, owner);
    }
    return to;
  }

  // Projects don't go inside one another, files stay in one, and what joins a
  // folder has to be of the same sort.
  #checkMove(from, to, owner) {
    const projects = this.projects[owner] || [], at = this.projectAt(owner, from);
    const into = projects.find((p) => !inside(p, from) && inside(parentOf(to), p));
    if (at && at !== from && !into) throw new Error('A folder of a project has to stay in a project');
    if (into && projects.some((p) => inside(p, from))) throw new Error('A project can’t go inside another project');
    const moved = (f) => to + f.slice(from.length);
    this.#checkJoin(owner, from, moved);
  }

  #checkJoin(owner, from, moved, removing = false) {
    const projects = this.projects[owner] || [];
    const others = this.folders(owner).filter((f) => !inside(f, from));
    for (const f of this.folders(owner).filter((entry) => inside(entry, from))) {
      const to = moved(f);
      if (!to || !others.includes(to) || (removing && f === from)) continue;
      if (projects.includes(f) !== projects.includes(to)) throw failure('A folder and a project can’t become one. Rename one of them first.', 409);
    }
    const next = [...new Set(projects.map((p) => (inside(p, from) ? moved(p) : p)))];
    if (next.some((a) => next.some((b) => a !== b && inside(a, b)))) throw new Error('A project can’t go inside another project');
  }

  // Removes the folder but not what's in it: that moves up a level.
  removeFolder(value, owner = '') {
    const folder = folderPath(value);
    if (!folder || !this.folders(owner).includes(folder)) throw new Error('Unknown folder');
    if (this.projects[owner]?.includes(folder)) throw new Error('Choose what happens to the files of this project');
    const parent = parentOf(folder);
    this.#checkJoin(owner, folder, (f) => [parent, f.slice(folder.length + 1)].filter(Boolean).join('/'), true);
    this.#movePaths(folder, parent, owner);
  }

  // Edits from the Library page: any of name, tags, `test`, the model it's linked
  // to (`model`, null for none), and `folder`, which is in the folders of `home`:
  // the owner's own, or a colleague's. '' takes a file out of its project.
  update(id, { name, folder, tags, test, model, home }) {
    const item = this.get(id);
    // Check everything first, so a refused edit changes nothing.
    const f = folder != null ? folderPath(folder) : null;
    const to = home || homeOf(item);
    if (f) this.checkPlace(to, f);
    const t = tags != null ? cleanTags(tags) : null;
    if (name != null) this.#rename(item, name);
    if (f != null) {
      const owner = homeOf(item), from = item.folder || '';
      const stays = !!f && to === owner && this.projectAt(to, f) === this.projectAt(owner, from);
      // What was sliced from a model and kept beside it moves along.
      const beside = item.kind === 'model'
        ? this.items.filter((i) => i.modelId === item.id && homeOf(i) === owner && (i.folder || '') === from && (stays || i.ownerId === item.ownerId))
        : [];
      for (const i of [item, ...beside]) {
        if (f) i.folder = f; else delete i.folder;
        if (f && to !== i.ownerId) i.hostId = to; else delete i.hostId;
      }
      const before = JSON.stringify(this.emptyFolders);
      this.#keep(from, owner);
      if (JSON.stringify(this.emptyFolders) !== before) this.saveFolders();
    }
    if (t) { if (t.length) item.tags = t; else delete item.tags; }
    if (test != null) { if (test === true) item.test = true; else delete item.test; }
    if (model !== undefined) this.#link(item, model);
    this.save();
    return item;
  }

  // The extension stays, as it decides how the file is handled. Printers keep
  // any copy under its old name, so the next send uploads the new one.
  #rename(item, value) {
    const ext = path.extname(item.name);
    const typed = String(value).replace(/^.*[\\/]/, '').trim();
    const stem = typed.toLowerCase().endsWith(ext.toLowerCase()) ? typed.slice(0, -ext.length) : typed;
    const fileName = safeName(stem.slice(0, 200 - ext.length) + ext);
    if (fileName === item.name) return;
    this.#assertFree(fileName, item, [item]);
    const old = item.name;
    fs.renameSync(this.filePath(item), path.join(this.versionDir(item.id, item.version), fileName));
    item.name = fileName;
    item.previousNames = [...new Set([...(item.previousNames || []), old])].filter((n) => n !== fileName).slice(-10);
    item.sentTo = [];
    delete item.lastSentAt;
  }

  // The project a file is in, and whose. Those without one are together too.
  #placeOf(item) {
    return `${homeOf(item)}\n${this.projectAt(homeOf(item), item.folder) || ''}`;
  }
  #nameTaken(fileName, item, except) {
    const place = this.#placeOf(item);
    return this.items.some((i) => !except.includes(i) && !i.hidden && !i.fileRemovedAt && this.#placeOf(i) === place && i.name.toLowerCase() === fileName.toLowerCase());
  }
  #assertFree(fileName, item, except) {
    if (this.#nameTaken(fileName, item, except))
      throw new Error(item.folder ? `This project already has a file named ${fileName}` : `The library already has a file named ${fileName}`);
  }

  // "part.gcode" if it's free, otherwise "part_v2.gcode" and so on. Old names of
  // renamed files stay reserved: printers may still have those copies.
  freeName(fileName) {
    const taken = new Set(this.items.flatMap((i) => [i.name, ...(i.previousNames || [])]).map((n) => n.toLowerCase()));
    if (!taken.has(fileName.toLowerCase())) return fileName;
    const ext = path.extname(fileName);
    for (let n = 2; ; n += 1) {
      const tail = `_v${n}${ext}`;
      const next = fileName.slice(0, Math.min(fileName.length - ext.length, 200 - tail.length)) + tail;
      if (!taken.has(next.toLowerCase())) return next;
    }
  }

  // ---- Space per user -------------------------------------------------------------

  // Bytes of every file a user owns: current and older versions, and sliced
  // G-code. Preview pictures and hidden copies don't count.
  usage(owner) {
    let bytes = 0;
    for (const item of this.items) {
      if (item.ownerId !== owner || item.hidden) continue;
      if (!item.fileRemovedAt) bytes += item.size || 0;
    }
    return bytes + this.olderUsage(owner);
  }

  // The part of it that older versions take.
  olderUsage(owner) {
    let bytes = 0;
    for (const item of this.items) {
      if (item.ownerId !== owner) continue;
      for (const old of item.versions || []) if (!old.removedAt) bytes += old.size || 0;
    }
    return bytes;
  }

  // Throws if `bytes` more don't fit, next to what is coming in at the moment.
  // `alsoUsed(owner)`, set by the hub, is what counts besides the library.
  assertRoom(owner, bytes, message = 'This file doesn’t fit in the space left in your library. Delete files you no longer need or ask for more space.') {
    const quota = this.quota(owner);
    if (quota == null) return;
    let held = 0;
    for (const hold of this.holds) if (hold.owner === owner) held += hold.bytes;
    const used = this.usage(owner) + (this.alsoUsed?.(owner) || 0) + held + bytes;
    if (used > quota) throw failure(message, 413);
    this.#makeRoom(owner, quota - used);
  }

  // Hidden copies only take what is free: the oldest go first.
  #makeRoom(owner, free) {
    const copies = this.items.filter((i) => i.hidden && i.ownerId === owner).sort((a, b) => b.hiddenAt - a.hiddenAt);
    let total = 0;
    const gone = copies.filter((i) => (total += i.size) > free);
    if (gone.length) this.#drop(gone);
  }

  #drop(gone) {
    for (const item of gone) fs.rmSync(path.join(this.dir, item.id), { recursive: true, force: true });
    this.items = this.items.filter((i) => !gone.includes(i));
    this.save();
  }

  // A hidden copy its owner still needs joins the library, in no project.
  reveal(id) {
    const item = this.get(id);
    if (!item.hidden) return item;
    delete item.hidden; // counts from here on
    try {
      this.assertRoom(item.ownerId, 0);
    } catch (err) {
      item.hidden = true;
      throw err;
    }
    delete item.hiddenAt;
    this.save();
    return item;
  }

  // Streams a file in with its space set aside from the start, so uploads at the
  // same time can't pass the limit together. `commit` then stores it, in one step
  // with the final check, as the limit or owner may have changed meanwhile.
  // `repeat`: may be a file that's already here, which takes no new space.
  async #receiveWithin({ owner, stream, dir, fileName, expected, repeat = false, message }, commit) {
    const size = Math.min(Number(expected ?? stream.headers?.['content-length']) || 0, this.maxMb() * 1024 * 1024);
    const hold = { owner, bytes: 0 };
    const grow = (total) => {
      if (repeat || total <= hold.bytes) return;
      this.assertRoom(owner, total - hold.bytes, message);
      hold.bytes = total;
    };
    try {
      grow(size);
    } catch (err) {
      // Read to the end and thrown away, or the answer wouldn't get through.
      stream.on('error', () => {});
      stream.resume();
      throw err;
    }
    this.holds.add(hold);
    try {
      const file = await this.#receive(stream, dir, fileName, grow);
      this.holds.delete(hold);
      return commit(file);
    } finally {
      this.holds.delete(hold);
    }
  }

  // Streams an upload into `dir` as `fileName`; leaves nothing behind if it fails.
  // `grow` is told the size so far and may refuse it.
  async #receive(stream, dir, fileName, grow) {
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, fileName);
    const hash = crypto.createHash('sha256');
    const maxBytes = this.maxMb() * 1024 * 1024;
    let size = 0;
    let out;
    try {
      await new Promise((resolve, reject) => {
        out = fs.createWriteStream(dest);
        stream.on('data', (chunk) => {
          size += chunk.length;
          if (size > maxBytes) { stream.destroy(); out.destroy(); reject(new Error('This file is larger than the hub accepts')); return; }
          try { grow(size); } catch (err) { stream.unpipe(out); stream.removeAllListeners('data'); stream.resume(); reject(err); return; }
          hash.update(chunk);
        });
        stream.on('error', reject);
        out.on('error', reject);
        out.on('finish', resolve);
        stream.pipe(out);
      });
      if (!size) throw new Error('File is empty');
      stream.stillAllowed?.(); // whoever sends it may have lost access meanwhile
    } catch (err) {
      // An upload that broke off leaves the file open otherwise. Wait for it to close:
      // a file still being opened can reappear while its folder is being removed.
      if (out && !out.closed) await new Promise((resolve) => { out.once('close', resolve); out.destroy(); });
      fs.rmSync(dir, { recursive: true, force: true });
      throw err;
    }
    return { dest, size, sha256: hash.digest('hex') };
  }

  // Re-adding identical content returns the existing entry instead of storing a
  // duplicate. With newVersion, different content under a name in use gets its
  // own name (see freeName). `reuse` says which entries may be returned.
  // `expected` is the size, when the stream isn't a request that tells it.
  async addFromStream(name, stream, extra = {}, { newVersion = false, reuse = () => true, expected } = {}) {
    const fileName = safeName(name);
    const id = crypto.randomUUID();
    const dir = path.join(this.dir, id);
    const unversioned = (n) => n.replace(/_v\d+(\.[^.]+)$/, '$1');
    const like = (i) => !i.fileRemovedAt && (!i.hidden || extra.hidden) && reuse(i) && (i.name === fileName || (newVersion && unversioned(i.name) === fileName));
    const bytes = Number(expected ?? stream.headers?.['content-length']) || 0;
    const repeat = !!bytes && this.items.some((i) => i.size === bytes && like(i));
    return this.#receiveWithin({ owner: extra.ownerId, stream, dir, fileName, expected, repeat }, (file) => {
      const dupe = this.items.find((i) => i.sha256 === file.sha256 && like(i));
      try {
        if (!dupe) this.assertRoom(extra.ownerId, file.size);
      } catch (err) {
        fs.rmSync(dir, { recursive: true, force: true });
        throw err;
      }
      if (!dupe) return this.#store(id, fileName, file, extra, newVersion);
      fs.rmSync(dir, { recursive: true, force: true });
      if (dupe.hidden) dupe.hiddenAt = Date.now();
      return dupe;
    });
  }

  #store(id, fileName, { dest, size, sha256 }, extra, newVersion) {
    const dir = path.dirname(dest);
    const finalName = newVersion ? this.freeName(fileName) : fileName;
    if (finalName !== fileName) {
      const renamed = path.join(dir, finalName);
      fs.renameSync(dest, renamed);
      dest = renamed;
    }
    const kind = classify(finalName, dest);
    const item = {
      id, name: finalName, kind, size, sha256, version: 1, addedAt: Date.now(), sentTo: [],
      ...this.#details(finalName, kind, dest),
      ...extra,
      ...(extra.hidden ? { hiddenAt: Date.now() } : {}),
    };
    // The project may have gone, or closed to them, while the file came in.
    if (item.folder && (!this.projectAt(homeOf(item), item.folder) || (item.hostId && this.folderAccess(item.hostId, item.folder, item.ownerId) !== 'edit'))) {
      delete item.folder;
      delete item.hostId;
    }
    this.items.push(item);
    this.save();
    if (this.autoPictures) this.fillPictures();
    return item;
  }

  #details(name, kind, file) {
    return kind === 'print' && !/\.3mf$/i.test(name) ? { ...sniff(readEnds(file)), thumb: extractThumb(file) } : {};
  }

  // ---- Versions ---------------------------------------------------------------

  // Every version, newest first. The current one is the entry itself.
  versions(item) {
    const current = Object.fromEntries(VERSION_KEYS.filter((k) => item[k] !== undefined).map((k) => [k, item[k]]));
    return [
      { ...current, version: item.version, versionAt: item.versionAt || item.addedAt, versionBy: item.versionBy || item.ownerId, current: true },
      ...[...(item.versions || [])].reverse(),
    ];
  }

  // An entry as it was at one version, for reading its file or picture.
  at(item, version) {
    if (version === item.version) return item;
    const old = item.versions?.find((v) => v.version === version);
    if (!old) throw failure('Unknown version', 404);
    return { id: item.id, ...old };
  }

  // Adds content as the next version; the one it replaces goes to the history.
  // `base` is the version the person was looking at, so two people can't
  // replace each other's work without noticing.
  async addVersion(id, name, stream, { by, message = '', base, restoredFrom, expected } = {}) {
    const fileName = safeName(name);
    const note = String(message ?? '').trim();
    if (note.length > 1000) throw new Error('A version message can have up to 1000 characters');
    const check = () => {
      const item = this.get(id);
      if (item.modelId && !item.linked) throw new Error('Slice the model again instead of replacing its print file');
      if (base !== item.version) throw failure('This file has a newer version. Refresh and try again.', 409);
      return item;
    };
    // It counts for the file's owner, whoever adds it.
    const { ownerId: owner } = check();
    const noRoom = (item) => (item.ownerId === by ? undefined : 'This file doesn’t fit in the space left in its owner’s library');
    const temp = path.join(this.dir, id, `incoming-${crypto.randomUUID()}`);
    const coming = { owner, stream, dir: temp, fileName, expected, message: noRoom(this.get(id)) };
    const store = ({ dest, size, sha256 }) => {
      const item = check(); // it may have changed during the upload
      if (sha256 === item.sha256) throw new Error('This is the same file as the current version');
      this.assertRoom(item.ownerId, size, noRoom(item));
      const kind = classify(fileName, dest);
      if (kind !== item.kind) {
        throw new Error(item.kind === 'model' ? 'A new version of a model must also be a model' : 'A new version of a print file must also be a print file');
      }
      const details = this.#details(fileName, kind, dest);
      // Files joined under a name chosen for them keep it.
      const ext = path.extname(fileName);
      const named = [item, ...(item.versions || [])].some((v) => v.origin) && ext.toLowerCase() === path.extname(item.name).toLowerCase();
      const ownName = named ? item.name : fileName;
      if (ownName !== fileName) fs.renameSync(dest, path.join(temp, ownName));
      const version = item.version + 1;
      const dir = this.versionDir(id, version);
      fs.rmSync(dir, { recursive: true, force: true }); // left by an interrupted attempt
      fs.renameSync(temp, dir);
      const now = Date.now();
      const { current, atlas, ...replaced } = this.versions(item)[0];
      removeAtlas(this.versionDir(id, item.version)); // only the current version has one
      item.versions = [...(item.versions || []), { ...replaced, supersededAt: now }];
      const oldName = item.name;
      for (const key of VERSION_KEYS) delete item[key];
      Object.assign(item, {
        name: ownName, kind, size, sha256, version, versionAt: now, versionBy: by, sentTo: [], ...details,
        ...(note ? { message: note } : {}), ...(restoredFrom ? { restoredFrom } : {}),
        ...(ownName !== fileName ? { origin: { name: fileName } } : {}),
      });
      delete item.lastSentAt;
      if (named && ownName !== fileName) item.previousNames = [...new Set([...(item.previousNames || []), fileName])];
      else if (kind === 'print' && oldName !== ownName) {
        item.previousNames = [...new Set([...(item.previousNames || []), oldName])].filter((n) => n !== ownName).slice(-10);
      }
      this.save();
      if (this.autoPictures) this.fillPictures();
      return item;
    };
    try {
      return await this.#receiveWithin(coming, store);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }

  // Brings old content back as a new version. The history isn't rewritten.
  restore(id, version, { by, base }) {
    const old = this.at(this.get(id), version);
    if (old.removedAt) throw failure('This file was removed', 410);
    if (!fs.existsSync(this.filePath(old))) throw failure(`${old.name} is missing from the library's storage`, 404);
    return this.addVersion(id, old.name, fs.createReadStream(this.filePath(old)), { by, base, restoredFrom: version, expected: old.size });
  }

  // Several files become versions of one, named `name`. `order` lists every
  // version of each as { id, version }, the last being the current one.
  join(order, name) {
    if (!Array.isArray(order) || order.some((entry) => typeof entry?.id !== 'string' || !Number.isInteger(entry.version))) throw new Error('Choose the files to join');
    const files = [...new Set(order.map(({ id }) => id))].map((id) => this.get(id));
    assertAlike(files, (i) => this.#placeOf(i));
    const { item, moves } = joined(this, order, (ext) => {
      const typed = String(name ?? '').replace(/^.*[\\/]/, '').trim();
      const own = typed.toLowerCase().endsWith(ext.toLowerCase()) ? typed.slice(0, -ext.length) : typed;
      if (!own) throw new Error('Give the file a name');
      const fileName = safeName(own.slice(0, 200 - ext.length) + ext);
      this.#assertFree(fileName, files[0], files);
      return fileName;
    });
    this.items = [...this.items.filter((i) => !files.includes(i)), item];
    this.#follow(moves);
    this.save(moves);
    for (const file of files) fs.rmSync(path.join(this.dir, file.id), { recursive: true, force: true });
    if (this.autoPictures) this.fillPictures();
    return item;
  }

  // One version becomes a file of its own again, beside the others.
  split(id, version) {
    const item = this.get(id);
    const { file, rest, entry, moves } = split(this, item, version, (name, left) => {
      const ext = path.extname(name), own = name.slice(0, name.length - ext.length);
      const taken = (n) => n.toLowerCase() === left.name.toLowerCase() || this.#nameTaken(n, item, [item]);
      let free = name;
      for (let n = 2; taken(free); n += 1) free = `${own.slice(0, 190 - ext.length)} (${n})${ext}`;
      return free;
    }, VERSION_KEYS);
    const old = { name: entry.name, dir: this.versionDir(id, version), before: entry.current && item.versions[item.versions.length - 1] };
    for (const key of Object.keys(item)) delete item[key];
    Object.assign(item, rest);
    this.items.push(file);
    this.#follow(moves);
    this.save(moves);
    // The first version's folder also has those of the others.
    if (version > 1) fs.rmSync(old.dir, { recursive: true, force: true });
    else {
      for (const left of [old.name, 'thumb.png']) fs.rmSync(path.join(old.dir, left), { force: true });
      removeAtlas(old.dir);
    }
    if (old.before && old.before.name !== item.name) fs.rmSync(path.join(this.versionDir(id, item.version), old.before.name), { force: true });
    if (this.autoPictures) this.fillPictures();
    return file;
  }

  // What was sliced from a version, or linked to its file, goes along.
  #follow(moves) {
    const to = new Map(moves.map((move) => [`${move.id}:${move.version}`, move]));
    const files = new Map(moves.filter((move) => !this.items.some((i) => i.id === move.id)).map((move) => [move.id, move.toId]));
    for (const i of this.items) {
      const move = to.get(`${i.modelId}:${i.modelVersion}`);
      if (move && !i.linked) Object.assign(i, { modelId: move.toId, modelVersion: move.toVersion });
      else if (i.linked && files.has(i.modelId)) Object.assign(i, { modelId: files.get(i.modelId), linked: 'manual' });
      for (const part of i.plate || []) {
        const moved = to.get(`${part.modelId}:${part.modelVersion}`);
        if (moved) Object.assign(part, { modelId: moved.toId, modelVersion: moved.toVersion });
      }
    }
  }

  // Where versions that were files went, for what may have missed it.
  movedVersions() {
    return this.items.flatMap((item) => [item, ...(item.versions || [])].filter((v) => v.origin?.from)
      .map((v) => ({ ...v.origin.from, toId: item.id, toVersion: v.version })));
  }

  // A pinned version keeps its file. Unpinning starts its time again, so it
  // never disappears right away.
  pin(id, version, pinned) {
    const item = this.get(id);
    const entry = version === item.version ? item : item.versions?.find((v) => v.version === version);
    if (!entry) throw failure('Unknown version', 404);
    if (entry.removedAt) throw failure('This file was removed', 410);
    if (pinned) { entry.pinned = true; delete entry.unpinnedAt; }
    else if (entry.pinned) { delete entry.pinned; entry.unpinnedAt = Date.now(); }
    this.save();
    return item;
  }

  // When a replaced version's file is due to go, or null if it stays.
  expiresAt(entry) {
    const days = this.keepDays();
    if (!days || !entry?.supersededAt || entry.pinned || entry.removedAt) return null;
    return Math.max(entry.supersededAt, entry.unpinnedAt || 0) + days * DAY_MS;
  }

  // The same for a print file: it goes with the model version it was sliced from.
  printExpiresAt(item) {
    const model = item.modelId && this.items.find((i) => i.id === item.modelId);
    return model ? this.expiresAt(model.versions?.find((v) => v.version === item.modelVersion)) : null;
  }

  // Deletes the files of versions replaced more than `keepDays` ago, and of what
  // was sliced from them. Who, when, message and hash stay in the history.
  // `inUse(id, version)` protects what an open request still points to. Hidden
  // copies go after 30 days, unless `printing` has them.
  purge(inUse = () => false, now = Date.now(), printing = () => false) {
    let removed = 0;
    const old = this.items.filter((i) => i.hidden && i.hiddenAt + RETENTION_MS <= now && !inUse(i.id, i.version) && !printing(i.id));
    if (old.length) this.#drop(old);
    removed += old.length;
    for (const item of this.items) {
      for (const entry of item.versions || []) {
        const due = this.expiresAt(entry);
        if (due !== null && due <= now && !inUse(item.id, entry.version)) {
          fs.rmSync(this.filePath({ id: item.id, ...entry }), { force: true });
          entry.removedAt = now;
          removed += 1;
        }
        if (!entry.removedAt) continue;
        for (const print of this.items) {
          if (print.modelId !== item.id || print.modelVersion !== entry.version || print.fileRemovedAt || inUse(print.id, print.version)) continue;
          fs.rmSync(this.filePath(print), { force: true });
          removeAtlas(this.versionDir(print.id, print.version));
          delete print.atlas;
          print.fileRemovedAt = now;
          removed += 1;
        }
      }
    }
    if (removed) this.save();
    return removed;
  }

  // ---- Owners and sharing --------------------------------------------------------

  // Checked sharing as it's stored, or null when nobody is left in it.
  #shareList({ everyone = null, users = {} }, ownerId, exists) {
    const valid = (level) => SHARE_LEVELS.includes(level);
    if (everyone !== null && !valid(everyone)) throw new Error('Invalid sharing');
    if (!users || typeof users !== 'object' || Array.isArray(users)) throw new Error('Invalid sharing');
    const list = Object.entries(users).filter(([user]) => user !== ownerId);
    if (list.some(([user, level]) => !valid(level) || !exists(user))) throw new Error('Invalid sharing');
    return everyone || list.length ? { ...(everyone ? { everyone } : {}), users: Object.fromEntries(list) } : null;
  }

  // Only folders, projects and the folders in them are shared, with everything in
  // them now and later. 'use' opens the current versions; 'edit' also adds files
  // and versions and sees them all.
  setFolderShares(owner, value, shares, exists = () => true) {
    const folder = folderPath(value);
    if (!folder || !this.folders(owner).includes(folder)) throw new Error('Unknown folder');
    const list = this.#shareList(shares, owner, exists);
    const all = this.folderShares[owner] || [];
    const old = all.find((s) => s.folder === folder);
    this.folderShares[owner] = all.filter((s) => s !== old);
    const id = old?.id || crypto.randomUUID();
    if (list) this.folderShares[owner].push({ id, folder, ...list });
    // Without its sharing an empty folder would be gone from the list.
    else if (!this.folders(owner).includes(folder)) (this.emptyFolders[owner] ||= []).push(folder);
    this.#saveShares();
    this.saveFolders();
    return { id, folder };
  }

  // Whether someone still gets into a folder by the id of its sharing, which
  // stays the same when the folder is renamed or moved.
  opensShare(id, userId) {
    return Object.entries(this.folderShares).some(([owner, list]) => {
      const share = list.find((s) => s.id === id);
      return !!share && !!this.folderAccess(owner, share.folder, userId);
    });
  }

  // The shares that cover a folder, its own and those above it, outermost first.
  sharesOver(owner, folder) {
    if (!folder) return [];
    return (this.folderShares[owner || ''] || [])
      .filter((s) => inside(folder, s.folder))
      .sort((a, b) => a.folder.length - b.folder.length);
  }

  folderAccess(owner, folder, userId) {
    if (owner === userId) return 'owner';
    const levels = this.sharesOver(owner, folder).map((s) => levelIn(s, userId));
    return levels.includes('edit') ? 'edit' : levels.includes('use') ? 'use' : null;
  }

  // 'owner', 'edit', 'use' or null. A project's owner works on what others added.
  access(item, userId) {
    if (item.ownerId === userId) return 'owner';
    if (item.hostId === userId) return 'edit';
    return item.folder ? this.folderAccess(homeOf(item), item.folder, userId) : null;
  }

  // Who gets to a file through its folders, or null.
  folderGrants(item) {
    const over = this.sharesOver(homeOf(item), item.folder);
    if (!over.length) return null;
    const users = {};
    for (const share of over) for (const [id, level] of Object.entries(share.users)) if (users[id] !== 'edit') users[id] = level;
    const everyone = over.some((s) => s.everyone === 'edit') ? 'edit' : over.some((s) => s.everyone) ? 'use' : null;
    return { ...(everyone ? { everyone } : {}), users };
  }

  // Where a file sits for someone its folder is shared with: only the part from
  // the shared folder down. What it's inside of isn't theirs to know.
  sharedPlace(item, userId) {
    if (homeOf(item) === userId) return null;
    const root = this.sharesOver(homeOf(item), item.folder).find((s) => levelIn(s, userId));
    return root ? { id: root.id, name: root.folder.split('/').pop(), path: item.folder.slice(root.folder.length + 1) } : null;
  }

  // The folders others share with someone, with the subfolders in each.
  sharedFolders(userId) {
    const found = [];
    for (const [owner, list] of Object.entries(this.folderShares)) {
      if (owner === userId) continue;
      const roots = list.filter((s) => this.sharesOver(owner, s.folder).find((o) => levelIn(o, userId)) === s);
      const all = roots.length ? this.folders(owner) : [];
      for (const { id, folder } of roots) {
        const folders = all.filter((f) => f.startsWith(`${folder}/`)).map((f) => f.slice(folder.length + 1));
        const projects = (this.projects[owner] || []).filter((p) => inside(p, folder)).map((p) => p.slice(folder.length + 1));
        // `inProject`: the shared folder is one, or is in one.
        found.push({
          id, name: folder.split('/').pop(), ownerId: owner, folders, projects,
          inProject: !!this.projectAt(owner, folder), access: this.folderAccess(owner, folder, userId),
        });
      }
    }
    return found.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  }

  // A shared folder by the id of its sharing: { owner, folder }, or null.
  shareById(id) {
    for (const [owner, list] of Object.entries(this.folderShares)) {
      const share = list.find((s) => s.id === id);
      if (share) return { owner, folder: share.folder };
    }
    return null;
  }

  // Files from before owners existed go to `ownerId`, still open to everyone.
  // Files whose owner is gone go there too, but stay private.
  adopt(ownerId, known) {
    const gone = (id) => id && !known(id);
    const owners = [...this.items.map((i) => i.ownerId), ...Object.keys(this.emptyFolders), ...Object.keys(this.folderShares), ...Object.keys(this.projects), ...this.items.map((i) => i.hostId)];
    let changed = false;
    for (const id of new Set(owners.filter(gone))) {
      this.#handOver(id, ownerId);
      changed = true;
    }
    for (const item of this.items) {
      if (item.ownerId) continue;
      // Ends, and is listed as such, when the library gets its projects.
      if (!this.hasProjects) item.shares ||= { everyone: 'use', users: {} };
      item.ownerId = ownerId;
      changed = true;
    }
    if (this.emptyFolders['']) {
      this.emptyFolders[ownerId] = [...new Set([...(this.emptyFolders[ownerId] || []), ...this.emptyFolders['']])];
      delete this.emptyFolders[''];
      changed = true;
    }
    if (this.projects['']) {
      this.projects[ownerId] = [...new Set([...(this.projects[ownerId] || []), ...this.projects['']])];
      delete this.projects[''];
      changed = true;
    }
    if (!changed) return;
    this.#saveShares();
    this.saveFolders();
  }

  // Gives one person's files and folders to another. When both have a folder of
  // the same name and there is sharing or a project in either, the new one gets
  // another name: mixing them would open files to people they were never shared with.
  // What they added to others' projects stays there, now of its owner.
  #handOver(from, to) {
    const top = (folder) => folder.split('/')[0];
    for (const i of this.items) if (i.hostId && i.ownerId === from) { i.ownerId = i.hostId; delete i.hostId; }
    const theirs = new Set(this.folders(to).map(top));
    const shared = new Set([
      ...[...(this.folderShares[from] || []), ...(this.folderShares[to] || [])].map((s) => top(s.folder)),
      ...[...(this.projects[from] || []), ...(this.projects[to] || [])].map(top),
    ]);
    const mine = new Set([
      ...this.items.filter((i) => homeOf(i) === from && i.folder).map((i) => i.folder),
      ...(this.projects[from] || []), ...(this.emptyFolders[from] || []), ...(this.folderShares[from] || []).map((s) => s.folder),
    ].map(top));
    const names = new Map();
    for (const name of mine) {
      if (!theirs.has(name) || !shared.has(name)) continue;
      let free;
      for (let n = 2; !free || theirs.has(free) || mine.has(free); n += 1) free = `${name.slice(0, 60 - ` (${n})`.length)} (${n})`;
      theirs.add(free);
      names.set(name, free);
    }
    const moved = (folder) => (names.has(top(folder)) ? names.get(top(folder)) + folder.slice(top(folder).length) : folder);
    // '' stands for the files in no folder.
    this.emit('folders-moved', ['', ...this.folders(from)].map((f) => ({ owner: from, from: f, toOwner: to, to: f && moved(f) })));
    for (const item of this.items) {
      if (homeOf(item) !== from) continue;
      if (item.ownerId === from) item.ownerId = to;
      else if (item.ownerId === to) delete item.hostId;
      else item.hostId = to;
      if (item.folder) item.folder = moved(item.folder);
    }
    if (this.projects[from]) this.projects[to] = [...(this.projects[to] || []), ...this.projects[from].map(moved)];
    delete this.projects[from];
    if (this.endedShares[from]) this.forgetEnded(from);
    this.emptyFolders[to] = [...new Set([...(this.emptyFolders[to] || []), ...(this.emptyFolders[from] || []).map(moved)])];
    delete this.emptyFolders[from];
    const shares = (this.folderShares[from] || []).map((s) => ({ ...s, folder: moved(s.folder) }));
    if (shares.length) this.folderShares[to] = [...(this.folderShares[to] || []), ...shares];
    delete this.folderShares[from];
  }

  owned(userId) { return this.items.filter((i) => i.ownerId === userId && !i.fileRemovedAt && !i.hidden); }

  // For a deleted account: hands its library to someone else, or deletes it.
  leave(userId, heir = null) {
    if (heir) {
      this.#handOver(userId, heir);
    } else {
      for (const i of this.items) {
        // What each added to the other's projects goes to who stays.
        if (i.hostId && i.ownerId === userId) { i.ownerId = i.hostId; delete i.hostId; }
        else if (i.hostId === userId) { delete i.hostId; delete i.folder; }
      }
      for (const item of this.items) if (item.ownerId === userId) fs.rmSync(path.join(this.dir, item.id), { recursive: true, force: true });
      this.items = this.items.filter((i) => i.ownerId !== userId);
      delete this.emptyFolders[userId];
      delete this.folderShares[userId];
      delete this.projects[userId];
    }
    for (const [owner, list] of Object.entries(this.folderShares)) {
      for (const share of list) {
        delete share.users[userId];
        delete share.users[owner];
      }
      const left = list.filter((s) => s.everyone || Object.keys(s.users).length);
      // The folder itself stays, also when it's empty.
      for (const share of list) if (!left.includes(share)) (this.emptyFolders[owner] ||= []).push(share.folder);
      this.folderShares[owner] = left;
    }
    this.#saveShares();
    this.saveFolders();
  }

  // A file from outside the library took this name on a printer.
  overwritten(name, printerId, sha256) {
    const gone = this.items.filter((i) => i.name === name && i.sha256 !== sha256 && i.sentTo?.includes(printerId));
    for (const item of gone) item.sentTo = item.sentTo.filter((p) => p !== printerId);
    if (gone.length) this.save();
  }

  markSent(id, printerId) {
    const item = this.get(id);
    // The printer's copy of another file with this name was just replaced.
    for (const other of this.items) {
      if (other !== item && other.name === item.name && other.sentTo?.includes(printerId)) other.sentTo = other.sentTo.filter((p) => p !== printerId);
    }
    item.sentTo = [...new Set([...(item.sentTo || []), printerId])];
    item.lastSentAt = Date.now();
    this.save();
  }

  // Sent to a folder on the printer: `file` is its path there. `sentTo` is only
  // for the copies the hub finds by the file's own name.
  markSentAs(id, printerId, file) {
    const item = this.get(id);
    const same = (s) => s.printerId === printerId && s.file === file;
    for (const other of this.items) {
      if (other !== item && other.sentAs?.some(same)) other.sentAs = other.sentAs.filter((s) => !same(s));
    }
    item.sentAs = [...(item.sentAs || []).filter((s) => !same(s)), { printerId, file, sha256: item.sha256 }].slice(-50);
    this.save();
  }

  // The content of a printer's copy, if it came from this item.
  sentHash(item, printerId, file) {
    if (item?.sentTo?.includes(printerId) && item.name === file) return item.sha256;
    return item?.sentAs?.find((s) => s.printerId === printerId && s.file === file)?.sha256 || null;
  }

  remove(id) {
    const item = this.get(id);
    fs.rmSync(path.join(this.dir, item.id), { recursive: true, force: true });
    // What only its history still showed goes with it.
    const gone = this.items.filter((i) => i.modelId === id && i.fileRemovedAt);
    for (const print of gone) fs.rmSync(path.join(this.dir, print.id), { recursive: true, force: true });
    this.items = this.items.filter((i) => i.id !== id && !gone.includes(i));
    // Its folder stays until someone removes it.
    this.#keep(item.folder, homeOf(item));
    this.saveFolders();
  }
}

module.exports = { Library, homeOf, RETENTION_MS, safeName, sniff, embeddedThumbnail, zipPreview, classify, folderPath, cleanTags, projectFilaments };
