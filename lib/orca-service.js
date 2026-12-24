// The hub's own slicer container: OrcaSlicer's command line behind HTTP (slicer/).
// It reads and writes files on the data volume, so it must share the hub's disk.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { fail, unreachable } = require('./slicer-address');

class OrcaService {
  constructor(dataDir, url) {
    this.dataDir = dataDir;
    this.url = url;
    this.engine = 'orca';
  }

  async call(pathname, body, timeoutMs = 10000) {
    if (!this.url) throw fail('No slicer service configured');
    let res;
    try {
      res = await fetch(this.url + pathname, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw fail(unreachable(err));
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw fail(data.error || `Slicer error ${res.status}`);
    return data;
  }

  async health() {
    const h = await this.call('/health', null, 3000);
    if (h.ok !== true || !('version' in h)) throw fail('No OrcaSlicer service answers at this address');
    return { version: h.version, step: !!h.step };
  }
  machines() { return this.call('/machines', null, 20000); }
  profiles({ vendor, machine }) { return this.call(`/profiles?${query(vendor, machine)}`); }
  filamentIds({ vendor, machine }) { return this.call(`/profiles/filament-ids?${query(vendor, machine)}`, null, 20000); }
  presets({ vendor, machine }) { return this.call(`/profiles/imported?${query(vendor, machine)}`); }
  importFile({ vendor, machine }, file, name) { return this.call('/profiles/import', { input: file, name, vendor, machine }, 60000); }
  removePreset({ vendor }, { kind, name }) { return this.call('/profiles/remove', { vendor, kind, name }); }
  slice(request) { return this.call('/slice', request, 25 * 60 * 1000); }
  cleanup(id) { return this.call('/cleanup', { id }); }

  // An imported preset as a file OrcaSlicer and PancakeSlicer can import.
  async exportPreset({ vendor }, { kind, name }) {
    const found = importedPresets(this.dataDir).find((p) => p.vendor === vendor && p.kind === kind && p.preset.name === name);
    if (!found) throw fail('Unknown preset', 404);
    return found.preset;
  }
}

const query = (vendor, machine) => `vendor=${encodeURIComponent(vendor)}&machine=${encodeURIComponent(machine)}`;

// Presets imported while the hub sliced with OrcaSlicer (slicer/imports.js keeps
// them on the data volume), in the form slicers export their own.
function importedPresets(dataDir) {
  const root = path.join(dataDir, 'slicer-profiles');
  const list = (dir) => {
    try { return fs.readdirSync(dir); } catch { return []; }
  };
  const out = [];
  for (const vendor of list(root))
    for (const kind of ['process', 'filament'])
      for (const file of list(path.join(root, vendor, kind))) {
        if (!file.endsWith('.json')) continue;
        try {
          const json = JSON.parse(fs.readFileSync(path.join(root, vendor, kind, file), 'utf8'));
          if (!json.name) continue;
          const preset = Object.fromEntries(Object.entries(json).filter(([key]) => !key.startsWith('_') && key !== 'instantiation'));
          out.push({ vendor, kind, preset: { ...preset, from: 'User' } });
        } catch { /* skip unreadable */ }
      }
  return out;
}

const newSliceDir = (dataDir) => {
  const id = crypto.randomUUID();
  const dir = path.join(dataDir, 'slices', id);
  fs.mkdirSync(dir, { recursive: true });
  return { id, dir };
};

module.exports = { OrcaService, importedPresets, newSliceDir };
