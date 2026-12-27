// Lets desktop and web slicers use the hub as if it were a Klipper printer: they
// read which filament is in each slot and send G-code, which stays in the library.
// Nothing here starts, stops or moves a printer.
//
// Written from Moonraker's and OctoPrint's published HTTP APIs. A slicer drops any
// path from the address it's given, so the key says which printer it's for, and
// whose permissions apply.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { readUploadForm } = require('./upload-form');
const { writePrivate, keepPrivate } = require('./private-file');

const hash = (key) => crypto.createHash('sha256').update(key).digest('hex');
const fail = (status, message) => Object.assign(new Error(message), { status });

// ---- Filament --------------------------------------------------------------------

// Presets are remembered per filament, not per slot, so a roll keeps its preset
// when it moves and another roll never inherits it.
const filamentKey = ({ brand, material }) =>
  [brand, material].map((s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase()).join('|');

// Slicers know plain material names: "PLA High Speed" and "PLA+" are both PLA.
function baseMaterial(value) {
  const text = String(value || '').trim().toUpperCase();
  if (!text) return '';
  const [first] = text.split(/[\s_/(]+/);
  const base = first.replace(/\++$/, '');
  const fibre = /-(CF|GF)\d*$/.test(base) ? null : /(?:^|[\s-])(CF|GF)\d*(?:$|[\s-])/.exec(text.slice(first.length));
  return fibre ? `${base}-${fibre[1]}` : base;
}

const hexColor = (rgb) =>
  Array.isArray(rgb) && rgb.length >= 3
    ? `#${rgb.slice(0, 3).map((n) => Math.max(0, Math.min(255, Math.round(Number(n) || 0))).toString(16).padStart(2, '0')).join('').toUpperCase()}`
    : '';

// What is in each slot: the roll assigned in the hub, else what the printer says.
// A printer without a multi-color unit has one slot, known only from its roll.
function slotsOf(state, rolls) {
  const own = rolls.filter((roll) => roll.printerId === state.id);
  const reported = state.slots?.length ? state.slots : own.filter((roll) => roll.slot === 0).map(() => ({ index: 0, ready: true }));
  return reported.map((slot) => {
    const roll = own.find((entry) => entry.slot === slot.index) || null;
    return {
      index: slot.index,
      ready: slot.ready !== false,
      material: roll?.material || slot.type || null,
      brand: roll?.brand || null,
      color: hexColor(roll?.color || slot.color) || null,
      nozzleTemp: roll?.extruderTemp ?? null,
      bedTemp: roll?.bedTemp ?? null,
    };
  });
}

// Moonraker's "lane_data": the shared place where filament changers list their lanes.
function laneData(slots, presetFor) {
  const lanes = {};
  for (const slot of slots) {
    const loaded = slot.ready && !!slot.material;
    const preset = loaded ? presetFor(slot) : null;
    lanes[`lane${slot.index + 1}`] = {
      lane: String(slot.index),
      material: loaded ? baseMaterial(slot.material) : '',
      color: loaded ? slot.color || '' : '',
      nozzle_temp: loaded ? slot.nozzleTemp : null,
      bed_temp: loaded ? slot.bedTemp : null,
      ...(loaded
        ? { name: preset?.name || [slot.brand, slot.material].filter(Boolean).join(' '), vendor_name: slot.brand || '' }
        : {}),
      ...(preset ? { filament_id: preset.filamentId } : {}),
    };
  }
  return lanes;
}

// ---- Printer status, in Klipper's terms ---------------------------------------------

const PRINT_STATES = {
  preparing: 'printing', heating: 'printing', printing: 'printing', cancelling: 'printing',
  pausing: 'paused', paused: 'paused', completed: 'complete', error: 'error',
};

function statusObjects(state) {
  const { job } = state;
  const progress = Math.max(0, Math.min(1, (job?.progress || 0) / 100));
  const heater = (t) => ({ temperature: t?.cur ?? 0, target: t?.target ?? 0 });
  return {
    print_stats: {
      state: (state.online && PRINT_STATES[state.status]) || 'standby',
      filename: job?.file || '',
      print_duration: job?.elapsed || 0,
      total_duration: job?.elapsed || 0,
      message: '',
      info: { total_layer: job?.totalLayers || null, current_layer: job?.layer || null },
    },
    virtual_sdcard: { progress, is_active: state.online && state.status === 'printing' },
    display_status: { progress, message: null },
    extruder: heater(state.temps?.nozzle),
    heater_bed: heater(state.temps?.bed),
    fan: { speed: (state.fans?.part || 0) / 100 },
  };
}

// ---- Keys and presets -----------------------------------------------------------------

class SlicerBridge {
  // access(userId, printerId): { user, state, rolls, mayUpload }, or null when that
  // person or printer is gone or out of reach. save(user, name, stream): stores a file.
  constructor(dataDir, { access, save, version = '' }) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'slicer-bridge.json');
    this.access = access;
    this.save = save;
    this.version = version;
    keepPrivate(this.file, `${this.file}.tmp`);
    const saved = fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, 'utf8')) : {};
    this.keys = saved.keys || [];
    this.presets = saved.presets || {};
  }

  store() {
    writePrivate(this.file, JSON.stringify({ keys: this.keys, presets: this.presets }, null, 2));
  }

  // One key per person and printer: a new one replaces the last. Only its hash is kept.
  issueKey(userId, printerId) {
    const key = `hub_${crypto.randomBytes(24).toString('base64url')}`;
    this.keys = this.keys.filter((k) => k.userId !== userId || k.printerId !== printerId);
    this.keys.push({ hash: hash(key), userId, printerId, createdAt: Date.now() });
    this.store();
    return key;
  }

  revokeKey(userId, printerId) {
    this.forget((k) => k.userId === userId && k.printerId === printerId);
  }

  forgetUser(userId) {
    this.forget((k) => k.userId === userId);
  }

  forgetPrinter(printerId) {
    this.forget((k) => k.printerId === printerId);
  }

  forget(match) {
    const left = this.keys.filter((k) => !match(k));
    if (left.length === this.keys.length) return;
    this.keys = left;
    this.store();
  }

  keyOf(userId, printerId) {
    const key = this.keys.find((k) => k.userId === userId && k.printerId === printerId);
    return key ? { createdAt: key.createdAt } : null;
  }

  presetFor(slot) {
    const key = filamentKey(slot);
    return Object.hasOwn(this.presets, key) ? this.presets[key] : null;
  }

  // Which slicer preset a filament uses; without an ID it goes back to the material.
  setPreset({ brand, material, name, filamentId }) {
    if (!String(material || '').trim() || String(material).length > 100 || String(brand || '').length > 100)
      throw fail(400, 'Unknown filament');
    const key = filamentKey({ brand, material });
    const id = String(filamentId || '').trim();
    if (!id) delete this.presets[key];
    else {
      if (!/^[\w.-]{1,64}$/.test(id)) throw fail(400, 'That isn’t a valid filament ID');
      this.presets[key] = { filamentId: id, name: String(name || '').trim().slice(0, 200) || null };
    }
    this.store();
  }

  // For the settings page.
  describe(state, rolls, userId) {
    return {
      id: state.id,
      name: state.name,
      key: this.keyOf(userId, state.id),
      slots: slotsOf(state, rolls).map((slot) => ({ ...slot, preset: this.presetFor(slot) })),
    };
  }

  // ---- What slicers call -------------------------------------------------------------

  handles(pathname) {
    return /^\/(server|printer|machine|access)\//.test(pathname) || pathname === '/api/version' || pathname === '/api/files/local';
  }

  async handle(req, res, url) {
    const reply = (status, body, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body));
    };
    try {
      const [status, body] = await this.answer(req, url);
      reply(status, body);
    } catch (err) {
      const status = err.status || 400;
      // A file refused halfway is still arriving; don't wait for the rest.
      reply(status, { error: { code: status, message: err.message } }, req.complete ? {} : { Connection: 'close' });
      if (!req.complete) req.resume();
    }
  }

  async answer(req, url) {
    const given = req.headers['x-api-key'];
    const key = typeof given === 'string' && given ? this.keys.find((k) => k.hash === hash(given.trim())) : null;
    const who = key && this.access(key.userId, key.printerId);
    if (!who) throw fail(401, 'This key isn’t valid. Create one in Printer Guild under Settings → Slicer connection.');
    const { state } = who;
    const route = url.pathname.replace(/\/+$/, '');
    const klippy = state.online ? 'ready' : 'disconnected';

    if (req.method === 'POST') {
      if (route === '/server/files/upload' || route === '/api/files/local') return this.upload(req, who, route, key);
      throw fail(403, 'Start and control prints in Printer Guild. Slicers can only send files to its library.');
    }
    if (!['GET', 'HEAD'].includes(req.method)) throw fail(405, 'Not supported');
    const ok = (result) => [200, { result }];
    switch (route) {
      case '/api/version':
        return [200, { api: '0.1', server: '1.5.0', text: `OctoPrint (Printer Guild ${this.version})` }];
      case '/server/info':
        return ok({
          klippy_connected: !!state.online, klippy_state: klippy, components: ['database', 'file_manager'], failed_components: [],
          registered_directories: ['gcodes'], warnings: [], websocket_count: 0, moonraker_version: `printer-guild-${this.version}`,
          api_version: [1, 5, 0], api_version_string: '1.5.0', hostname: state.name,
        });
      case '/printer/info':
        return ok({ state: state.online ? 'ready' : 'error', state_message: '', hostname: state.name, software_version: `printer-guild-${this.version}` });
      case '/printer/objects/list':
        return ok({ objects: Object.keys(statusObjects(state)) });
      case '/printer/objects/query': {
        const all = statusObjects(state);
        const status = {};
        for (const [name, wanted] of url.searchParams) {
          if (!Object.hasOwn(all, name)) continue;
          const keys = wanted ? wanted.split(',') : Object.keys(all[name]);
          status[name] = Object.fromEntries(keys.filter((k) => Object.hasOwn(all[name], k)).map((k) => [k, all[name][k]]));
        }
        return ok({ eventtime: process.uptime(), status });
      }
      case '/server/database/item': {
        if (url.searchParams.get('namespace') !== 'lane_data') throw fail(404, 'Namespace not found');
        const lanes = laneData(slotsOf(state, who.rolls), (slot) => this.presetFor(slot));
        const lane = url.searchParams.get('key');
        if (lane && !Object.hasOwn(lanes, lane)) throw fail(404, 'Key not found');
        return ok({ namespace: 'lane_data', key: lane || null, value: lane ? lanes[lane] : lanes });
      }
      case '/server/files/roots':
        return ok([{ name: 'gcodes', path: '/gcodes', permissions: 'rw' }]);
      case '/server/files/directory': {
        const disk = await fs.promises.statfs(this.dataDir);
        const total = disk.blocks * disk.bsize;
        const free = disk.bavail * disk.bsize;
        return ok({ dirs: [], files: [], disk_usage: { total, used: total - free, free }, root_info: { name: 'gcodes', permissions: 'rw' } });
      }
      case '/server/files/list':
        return ok([]);
      case '/server/webcams/list':
        return ok({ webcams: [] });
      default:
        throw fail(404, 'Not found');
    }
  }

  // The file goes to the library of the key's owner. A request to print it as well
  // isn't followed: the answer says nothing was started.
  async upload(req, { user, mayUpload }, route, key) {
    if (!mayUpload) throw fail(403, 'You can’t upload files to the library');
    const { file } = await readUploadForm(req, (name, stream) => {
      stream.stillAllowed = () => {
        if (!this.keys.includes(key) || !this.access(key.userId, key.printerId)?.mayUpload) throw fail(401, 'This key isn’t valid any more');
      };
      return this.save(user, name, stream);
    });
    if (route === '/api/files/local') {
      const entry = { name: file.name, path: file.name, origin: 'local' };
      return [201, { files: { local: entry }, done: true, effectivePrint: false, effectiveSelect: false }];
    }
    return [201, { item: { path: file.name, root: 'gcodes', size: file.size }, print_started: false, print_queued: false, action: 'create_file' }];
  }
}

module.exports = { SlicerBridge, slotsOf, laneData, baseMaterial, statusObjects };
