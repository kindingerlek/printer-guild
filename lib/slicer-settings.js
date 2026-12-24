// Which slicer the hub uses and where it runs. SLICER_URL in the environment wins;
// otherwise it's chosen in Settings → Slicer connection and kept in data/slicer.json.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { keepPrivate, writePrivate } = require('./private-file');
const { fail, serviceAddress } = require('./slicer-address');
const { OrcaService, importedPresets } = require('./orca-service');
const { Pancake } = require('./pancake');

const HEALTH_MS = 30000;
const EMPTY = { engine: 'orca', url: '', publicUrl: '', token: '' };

class SlicerSettings {
  // defaultUrl: where OrcaSlicer runs when nobody chose anything.
  constructor(dataDir, { env = process.env, defaultUrl = '', log = console } = {}) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'slicer.json');
    this.managed = env.SLICER_URL || '';
    this.defaultUrl = env.SLICER_DEFAULT_URL || defaultUrl || '';
    this.settings = { ...EMPTY };
    try {
      this.settings = { ...EMPTY, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) };
      keepPrivate(this.file);
    } catch (err) {
      if (err.code !== 'ENOENT') log.warn(`Slicer: can't read ${path.basename(this.file)}: ${err.message}`);
    }
    this.connect();
  }

  service({ engine, url, publicUrl, token }) {
    if (engine === 'pancake') return new Pancake(this.dataDir, { url, publicUrl, token });
    return new OrcaService(this.dataDir, (url || this.defaultUrl).replace(/\/+$/, ''));
  }
  connect() {
    this.current = this.service(this.managed ? { ...EMPTY, url: this.managed } : this.settings);
    this.status = null;
    this.machineList = null;
  }

  async health() {
    const { current } = this;
    if (!current.url) return { available: false };
    if (this.status && Date.now() - this.status.checkedAt < HEALTH_MS) return this.status;
    let status;
    try {
      status = { available: true, ...(await current.health()) };
    } catch (err) {
      status = { available: false, error: err.message };
    }
    status.checkedAt = Date.now();
    if (current === this.current) this.status = status;
    return status;
  }
  async machines() {
    const { current } = this;
    const list = this.machineList || (await current.machines());
    if (current === this.current) this.machineList = list;
    return list;
  }

  // For the browser: never the token.
  async view() {
    const { engine, url, publicUrl, token } = this.managed ? { ...EMPTY, url: this.managed } : this.settings;
    const { available, version = null, error = null } = await this.health();
    return {
      managed: !!this.managed,
      settings: { engine, url, publicUrl, tokenSet: !!token },
      defaultUrl: this.defaultUrl,
      status: { state: !this.current.url ? 'off' : available ? 'connected' : 'error', version, error },
    };
  }

  // Checks form input; what isn't sent stays as it was.
  clean(input) {
    if (this.managed) throw fail('The slicer is set up with SLICER_URL on the hub container', 409);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('Invalid settings');
    const old = this.settings;
    const get = (key) => (input[key] === undefined ? old[key] : input[key]);
    const engine = get('engine');
    if (!['orca', 'pancake'].includes(engine)) throw fail('Choose a slicer');
    const next = { ...EMPTY, engine, url: serviceAddress(get('url'), { required: engine === 'pancake' }) };
    if (engine === 'orca') return next;
    next.publicUrl = serviceAddress(get('publicUrl'));
    next.token = String(input.token ?? '').trim();
    if (next.token.length > 500 || /[^\x21-\x7e]/.test(next.token)) throw fail('Invalid access token');
    if (!next.token && old.token && !input.clearToken) {
      // A saved token only goes to the addresses it was entered for.
      if (next.url !== old.url || next.publicUrl !== old.publicUrl) throw fail('Enter the access token again after changing an address');
      next.token = old.token;
    }
    return next;
  }

  async test(input) {
    const service = this.service(this.clean(input));
    if (!service.url) throw fail('Enter the slicer address');
    await service.health();
    return { ok: true };
  }

  async save(input) {
    const next = this.clean(input);
    writePrivate(this.file, JSON.stringify(next, null, 2));
    this.settings = next;
    this.connect();
    return this.view();
  }

  // Sends the presets imported while the hub used OrcaSlicer to PancakeSlicer.
  // Those it already has with other values are only replaced when asked to.
  async sendPresets({ replace = false } = {}) {
    if (this.current.engine !== 'pancake') throw fail('PancakeSlicer is not the slicer in use');
    const result = { imported: [], skipped: [], conflicts: [] };
    for (const { preset } of importedPresets(this.dataDir)) {
      const one = await this.current.importPreset(JSON.stringify(preset), 'preset.json', { replace });
      for (const key of Object.keys(result)) result[key].push(...one[key]);
    }
    return result;
  }

  // Where a model opens in a new tab. With a token, `signIn` hands it to the
  // person's browser: anyone who may open models could then use PancakeSlicer
  // without the hub. Fine among people who trust each other; reconsider before
  // offering this to others (each person signing in there would be safer).
  async openModel(model) {
    if (this.current.engine !== 'pancake') throw fail('Models can only be opened in PancakeSlicer');
    const { token } = this.current;
    const url = await this.current.openModel(model);
    if (!token) return { url };
    return {
      url,
      signIn: `${url}?token=${encodeURIComponent(token)}`,
      // Changes with the token, so a browser knows when to sign in again.
      session: crypto.createHash('sha256').update(`${this.current.publicUrl}\n${token}`).digest('hex').slice(0, 16),
    };
  }
}

module.exports = { SlicerSettings };
