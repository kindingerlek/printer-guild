// PancakeSlicer (https://github.com/zimengxiong/pancakeslicer) as the hub's slicer,
// over its HTTP API. Files travel over the network, so it can run on any machine.
// Its own profile library is the source of presets. Written against 0.6.0.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { fail, unreachable } = require('./slicer-address');
const { newSliceDir } = require('./orca-service');
const { applyOptions, BED_TYPES } = require('../slicer/options');
const { gcodeStats, injectPaintInfo } = require('../slicer/gcode');
const { usedColors, projectFilamentPresets } = require('../slicer/colors');

const SLICE_TIMEOUT_MS = 20 * 60 * 1000;
const CATALOG_MS = 10 * 60 * 1000;
const KINDS = { process: 'processes', filament: 'filaments' };
const baseName = (name) => String(name || '').replace(/ @.*$/, '');
const seg = encodeURIComponent;

class Pancake {
  constructor(dataDir, { url, token = '', publicUrl = '' }) {
    this.dataDir = dataDir;
    this.url = url;
    this.token = token;
    this.publicUrl = publicUrl || url;
    this.engine = 'pancake';
    this.catalog = null;
  }

  async request(pathname, { method = 'GET', headers = {}, body, timeoutMs = 20000, ...rest } = {}) {
    let res;
    try {
      res = await fetch(this.url + pathname, {
        method,
        body,
        ...rest,
        headers: { ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}), ...headers },
        // The token must not follow a redirect somewhere else.
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw fail(unreachable(err));
    }
    if (res.ok) return res;
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) throw fail(this.token ? 'PancakeSlicer refused the access token' : 'PancakeSlicer asks for an access token');
    if (res.status === 403) throw fail(`PancakeSlicer didn't allow this. Use a token with the admin scope, and add the address to its allowed hosts`);
    throw Object.assign(fail(String(data.detail || data.error || `PancakeSlicer error ${res.status}`)), { code: data.code, upstream: res.status });
  }
  async json(pathname, options) {
    return (await this.request(pathname, options)).json();
  }
  send(method, pathname, body, options = {}) {
    return this.json(pathname, {
      ...options,
      method,
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...options.headers },
    });
  }

  async health() {
    const h = await this.json('/api/v1/healthz', { timeoutMs: 3000 }).catch((err) => {
      throw err.upstream ? fail('No PancakeSlicer answers at this address') : err;
    });
    if (!h.library_schema) throw fail('No PancakeSlicer answers at this address');
    if (h.status !== 'ok') throw fail(h.reason || 'PancakeSlicer is not ready');
    // Only this needs the token.
    await this.request('/api/v1/library', { timeoutMs: 5000 });
    return { version: null, step: true };
  }

  // Every stock preset with the printers it fits. It's ~2 MB, so keep it a while.
  async stock() {
    if (this.catalog && Date.now() - this.catalog.at < CATALOG_MS) return this.catalog;
    const [bundled, printers] = await Promise.all([
      this.json('/compat/orca-slicer-api/profiles/bundled'),
      this.json('/api/v1/catalog/printers'),
    ]);
    this.catalog = { at: Date.now(), ...bundled, models: printers.printers };
    return this.catalog;
  }

  async machines() {
    const { printer, models } = await this.stock();
    const byLength = [...models].sort((a, b) => b.id.length - a.id.length);
    const vendors = new Map();
    for (const { name } of printer) {
      const model = byLength.find((m) => name === m.id || name.startsWith(`${m.id} `));
      if (!model) continue;
      if (!vendors.has(model.vendor)) vendors.set(model.vendor, []);
      vendors.get(model.vendor).push(name);
    }
    return [...vendors]
      .map(([vendor, machines]) => ({ vendor, machines: machines.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) }))
      .sort((a, b) => a.vendor.localeCompare(b.vendor));
  }

  async fitting(kind, machine) {
    const stock = await this.stock();
    if (!stock.printer.some((p) => p.name === machine)) throw fail(`PancakeSlicer has no profile for ${machine}`);
    const listed = stock[kind].filter((p) => p.compatible_printers?.includes(machine));
    // Printers without filaments of their own use the shared ones, which fit any.
    return listed.length || kind !== 'filament' ? listed : stock[kind].filter((p) => !p.compatible_printers?.length);
  }

  async library() {
    const { document } = await this.json('/api/v1/library');
    const own = (kind) => (document[KINDS[kind]] || []).filter((p) => !p.archived);
    return { document, process: own('process'), filament: own('filament') };
  }

  async defaultBedType(machine) {
    const { models } = await this.stock();
    const model = models.filter((m) => machine === m.id || machine.startsWith(`${m.id} `)).sort((a, b) => b.id.length - a.id.length)[0];
    const entry = model && (await this.json(`/api/v1/catalog/printers/${seg(model.id)}`));
    const named = entry?.model?.default_bed_type || entry?.base?.default_bed_type;
    return BED_TYPES.some((b) => b.value === named) ? named : 'Textured PEI Plate';
  }

  // What the Slice dialog offers: the person's own presets first, then stock ones.
  async profiles({ machine }) {
    const [library, processes, filaments, bedType] = await Promise.all([
      this.library(),
      this.fitting('process', machine),
      this.fitting('filament', machine),
      this.defaultBedType(machine),
    ]);
    const names = (kind, stock) => {
      const own = [...new Set(library[kind].map((p) => p.name))];
      return { own, all: [...own, ...stock.map((p) => p.name).filter((n) => !own.includes(n))] };
    };
    const process = names('process', processes);
    const filament = names('filament', filaments);
    // By name: it lists "Anycubic PETG" as PLA.
    const stockPla = filaments.map((p) => p.name).filter((n) => /\bPLA\b/.test(n));
    return {
      machine,
      processes: process.all,
      filaments: filament.all,
      imported: [...process.own, ...filament.own],
      bedTypes: BED_TYPES,
      defaults: {
        bedType,
        process: processes.find((p) => /^0\.20mm Standard/.test(p.name))?.name || process.all[0] || null,
        filament:
          stockPla.find((n) => /^Generic PLA\b/.test(n)) ||
          stockPla.find((n) => !/silk|matte|glow|high speed|hs|\+|cf|galaxy|metal|sparkle|luminous|color change/i.test(n)) ||
          stockPla[0] || filament.all[0] || null,
      },
    };
  }

  async filamentIds({ machine }) {
    return (await this.fitting('filament', machine)).filter((p) => p.base_id).map((p) => ({ name: p.name, filamentId: p.base_id }));
  }

  // ---- Presets ---------------------------------------------------------------

  async presets() {
    const library = await this.library();
    return Object.keys(KINDS).flatMap((kind) =>
      library[kind].map((p) => ({ kind, name: p.name, inherits: p.product || null, at: Date.parse(p.edited) || undefined }))
    );
  }

  async record(kind, name) {
    return (await this.library())[kind]?.find((p) => p.name === name) || null;
  }

  // A preset of the library with the values it prints with on this printer, in
  // the JSON both slicers import.
  async exportPreset({ machine }, { kind, name }) {
    const record = await this.record(kind, name);
    if (!record) throw fail('Unknown preset', 404);
    const preset = await this.send('POST', '/api/v1/library/export', { kind: 'preset', targets: [{ kind, id: record.id }], printer: machine });
    const [parent] = (await this.fitting(kind, machine)).filter((p) => baseName(p.name) === record.product);
    return { ...preset, ...(record.product ? { inherits: parent?.name || record.product } : {}) };
  }

  async importFile(_profile, file, name, options) {
    return this.importPreset(await fs.promises.readFile(file), name, options);
  }

  // Adds a file's print and filament presets to the library. One it already has
  // with other values stays as it is and is returned as a conflict, unless `replace`.
  async importPreset(data, name, { replace = false } = {}) {
    for (let attempt = 0; ; attempt++) {
      const form = new FormData();
      form.append('file', new Blob([data]), name);
      const { rows = [] } = await this.json('/api/v1/library/import', { method: 'POST', body: form, timeoutMs: 60000 });
      const { document } = await this.library();
      const result = { imported: [], skipped: [], conflicts: [] };
      for (const row of rows) {
        const kind = row.type || row.kind;
        const label = row.matches?.[0]?.name || row.name || '(unnamed)';
        const skip = (reason) => result.skipped.push({ name: label, reason });
        if (!KINDS[kind]) { skip("Printer presets aren't imported, only print and filament settings"); continue; }
        if (!row.record) { skip(row.note || 'Not a slicer preset'); continue; }
        const match = row.matches?.[0];
        if (row.status === 'unchanged' || (match && !match.differ)) { skip('Already in PancakeSlicer'); continue; }
        if (match && !replace) { result.conflicts.push({ kind, name: label }); continue; }
        const record = match ? match.record : row.record;
        const list = (document[KINDS[kind]] ||= []);
        const at = list.findIndex((p) => p.id === record.id);
        if (at >= 0) list[at] = record;
        else list.push(record);
        result.imported.push({ kind, name: record.name, base: row.basis || record.product || '', changes: Object.keys(record.settings || record.values || {}).length });
      }
      if (!result.imported.length) return result;
      try {
        await this.send('PUT', '/api/v1/library', { operationId: crypto.randomUUID(), expectedRevision: document.revision, document });
        return result;
      } catch (err) {
        // Someone saved a preset in between: start again from what is there now.
        if (err.code !== 'revision_conflict' || attempt >= 2) throw err;
      }
    }
  }

  async removePreset() {
    throw fail('Remove this preset in PancakeSlicer');
  }

  // ---- Slicing ---------------------------------------------------------------

  async upload(file) {
    const { size } = await fs.promises.stat(file);
    return this.json('/api/v1/files', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(size) },
      body: Readable.toWeb(fs.createReadStream(file)),
      duplex: 'half',
      timeoutMs: 10 * 60 * 1000,
    });
  }

  // Runs one job to the end and returns it.
  async run(spec) {
    const deadline = Date.now() + SLICE_TIMEOUT_MS;
    const wait = { headers: { Prefer: 'wait=30' }, timeoutMs: 60000 };
    let job = await this.send('POST', '/api/v1/slices?full=1', spec, wait);
    while (!['done', 'failed', 'canceled', 'cancelled'].includes(job.state)) {
      if (Date.now() > deadline) {
        this.request(`/api/v1/slices/${seg(job.id)}/cancel`, { method: 'POST' }).catch(() => {});
        throw fail('Slicing took too long and was stopped');
      }
      const asked = Date.now();
      job = await this.json(`/api/v1/slices/${seg(job.id)}?full=1`, wait);
      if (Date.now() - asked < 500) await new Promise((r) => setTimeout(r, 1000));
    }
    if (job.state !== 'done') {
      const { detail, error, message } = job;
      throw fail(`Slicing failed: ${[detail, error?.detail || error, message].find((v) => typeof v === 'string' && v) || job.state}`);
    }
    return job;
  }
  forget(job) {
    this.request(`/api/v1/slices/${seg(job.id)}`, { method: 'DELETE' }).catch(() => {});
  }

  // How a preset picked by name is sent: stock ones by what they build on, own
  // ones with their values.
  async preset(kind, name, profile) {
    if (await this.record(kind, name)) return this.exportPreset(profile, { kind, name });
    if (!(await this.fitting(kind, profile.machine)).some((p) => p.name === name)) throw fail(`PancakeSlicer has no preset named ${name}`);
    return { type: kind, name, inherits: name };
  }

  async slice({ inputs, vendor, machine, process, filament, orient, bedType, options = {}, projectFilaments = [], paintInfo }) {
    const profile = { vendor, machine };
    const total = inputs.reduce((sum, item) => sum + item.copies, 0);
    const is3mf = (item) => /\.3mf$/i.test(item.input);
    if (options.vase && total > 1) throw fail('Vase mode prints one model at a time. Set copies to 1.');
    if (total > 1 && inputs.some(is3mf))
      throw fail("PancakeSlicer can't add copies or other models to a 3MF project here. Set copies to 1, or open it in PancakeSlicer.");
    if (total > 1 && orient)
      throw fail('PancakeSlicer can only orient one object at a time here. Turn off automatic orientation, or open the model in PancakeSlicer.');
    const [processPreset, filamentPreset] = await Promise.all([this.preset('process', process, profile), this.preset('filament', filament, profile)]);
    // A project keeps its own colors, each with this printer's preset for its material.
    const filaments = projectFilaments.length
      ? await Promise.all(
          projectFilamentPresets(projectFilaments, (await this.fitting('filament', machine)).map((p) => p.name), filament).map(async (p) => ({
            ...(p.preset === filament ? filamentPreset : await this.preset('filament', p.preset, profile)),
            ...(p.color ? { filament_colour: [p.color] } : {}),
          }))
        )
      : [filamentPreset];
    const settings = { ...applyOptions({}, options) };
    settings.curr_bed_type = BED_TYPES.some((b) => b.value === bedType) ? bedType : await this.defaultBedType(machine);

    const files = [];
    for (const [i, item] of inputs.entries())
      files.push({ name: `${i}${path.extname(item.input).toLowerCase()}`, sha256: (await this.upload(item.input)).sha256 });
    const spec = { files, printer: machine, process: processPreset, filaments, settings };
    if (total === 1) Object.assign(spec, is3mf(inputs[0]) ? {} : { arrange: true, orient: !!orient });
    else spec.plate = await this.arrange(spec, inputs);

    const started = Date.now();
    const job = await this.run(spec);
    const { id, dir } = newSliceDir(this.dataDir);
    try {
      const output = path.join(dir, 'plate.gcode');
      const gcode = await this.request(`/api/v1/slices/${seg(job.id)}/gcode`, { timeoutMs: 10 * 60 * 1000 });
      await pipeline(Readable.fromWeb(gcode.body), fs.createWriteStream(output));
      const stats = gcodeStats(output);
      if (paintInfo) injectPaintInfo(output, stats);
      return { id, output, seconds: Math.round((Date.now() - started) / 1000), copies: total, models: inputs.length, stats: { ...stats, colors: usedColors(stats) } };
    } catch (err) {
      await this.cleanup(id);
      throw err;
    } finally {
      this.forget(job);
    }
  }

  // Places several objects on one plate, which it doesn't do while slicing.
  async arrange(spec, inputs) {
    const objects = inputs.map((item, i) => ({ file: spec.files[i].name, name: String(i), instances: Array.from({ length: item.copies }, () => ({ x: 0, y: 0 })) }));
    const job = await this.run({ ...spec, plate: { objects }, operation: 'arrange' });
    this.forget(job);
    if (!job.record?.objects) throw fail("PancakeSlicer didn't say where to place the models");
    if (job.record.plates > 1) throw fail("These models don't all fit on one plate. Remove some copies or models.");
    return {
      objects: objects.map((object, i) => ({
        ...object,
        instances: job.record.objects.find((o) => o.index === i).instances.map(({ x, y, rot }) => ({ x, y, rot })),
      })),
    };
  }

  async cleanup(id) {
    if (/^[0-9a-f-]{36}$/.test(id || '')) await fs.promises.rm(path.join(this.dataDir, 'slices', id), { recursive: true, force: true });
  }

  // ---- Opening a model in the browser ------------------------------------------

  // Opens the person's project for this version of the model, making it the first
  // time. The document is PancakeSlicer's own format, which an update may change.
  async openModel({ file, name, machine, key }) {
    const id = `hub-${crypto.createHash('sha256').update(key).digest('hex').slice(0, 32)}`;
    const at = `/api/projects/${id}`;
    // The old name on purpose: Pancake keeps what the hub sent under it.
    const session = { headers: { 'X-Orca-Session': 'printer-hub' } };
    let revision = 0;
    let missing = false;
    try {
      await this.json(at);
    } catch (err) {
      if (err.upstream !== 404 && err.upstream !== 410) throw err;
      missing = true;
      // In its trash: bring it back with what the person did there.
      const trashed = await this.json(`${at}?archived=1`).catch(() => null);
      if (trashed?.meta) {
        revision = trashed.meta.revision || 0;
        await this.send('POST', `${at}/restore`, { operationId: crypto.randomUUID(), expectedRevision: revision }, session);
        missing = false;
      }
    }
    if (missing) {
      const asset = `sha256-${await sha256(file)}`;
      const { size } = await fs.promises.stat(file);
      await this.json(`/api/assets/${asset}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(size) },
        body: Readable.toWeb(fs.createReadStream(file)),
        duplex: 'half',
        timeoutMs: 10 * 60 * 1000,
      });
      const [x, y] = await this.bedCenter(machine);
      // The printer it has for this one, if any; otherwise the person picks one there.
      const { document } = await this.library();
      const printer = document.printers?.find((p) => !p.archived && p.nozzles?.[0]?.variant === machine);
      const doc = {
        objects: [{ id: 1, name, rotX: 0, rotY: 0, scale: [1, 1, 1], extruder: 1, settings: {}, instances: [{ id: 2, x, y, rotZ: 0 }], source: asset }],
        projectPlates: [], plateIndex: 1, project: null, projectName: name.replace(/\.[^.]+$/, ''), files: { [asset]: name },
        ...(printer ? { printer: printer.id, ...(printer.process ? { process: printer.process } : {}), filamentSlots: (printer.slots || []).map((slot) => slot.filament) } : {}),
      };
      const record = { meta: { name: doc.projectName, objects: 1, savedAt: Date.now() }, doc };
      await this.send('PUT', at, { operationId: crypto.randomUUID(), expectedRevision: revision, record }, session);
    }
    return `${this.publicUrl}/p/${id}`;
  }

  async bedCenter(machine) {
    const { models } = await this.stock();
    const bed = models.filter((m) => machine?.startsWith(m.id)).sort((a, b) => b.id.length - a.id.length)[0]?.bed;
    const size = String(bed || '').match(/[\d.]+/g)?.map(Number) || [];
    return [(size[0] || 220) / 2, (size[1] || 220) / 2];
  }
}

async function sha256(file) {
  const hash = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex');
}

module.exports = { Pancake };
