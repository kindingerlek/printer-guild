// The buyer lives in a Spoolman custom field, as "Alice (<Hub user ID>)".
const BUYER_FIELD = 'printer_hub_buyer'; // old name on purpose: existing spools have it
// Where a spool was bought: a link to the listing or the address of a shop.
const PURCHASE_FIELD = 'printer_guild_purchase';
const FIELD_NAMES = { [BUYER_FIELD]: 'Buyer', [PURCHASE_FIELD]: 'Where it was bought' };

function parseBuyers(value) {
  let text;
  try { text = JSON.parse(value); } catch { return []; }
  if (typeof text !== 'string' || !text.trim()) return [];
  const buyers = text.split(/(?<=\)), /).map((entry) => /^(.+) \(([^()]+)\)$/.exec(entry.trim()));
  // A name typed in Spoolman has no Hub account, but is still worth showing.
  if (buyers.includes(null)) return [{ id: '', username: text.trim() }];
  return buyers.map(([, username, id]) => ({ id, username }));
}

function parseText(value) {
  try { const text = JSON.parse(value); return typeof text === 'string' ? text : ''; } catch { return ''; }
}
function readPurchase(value) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.trim().length > 1000) throw new Error('Invalid spool details');
  return value.trim();
}

function describePurchase(spool) {
  return { ...spool, buyers: parseBuyers(spool.extra?.[BUYER_FIELD]), purchase: parseText(spool.extra?.[PURCHASE_FIELD]), comment: spool.comment || '' };
}

// The hub's names for a filament's print temperatures, in whole °C, with their limits.
const TEMPERATURES = {
  extruder_temp: { field: 'settings_extruder_temp', min: 1, max: 500 },
  bed_temp: { field: 'settings_bed_temp', min: 0, max: 200 },
};
const validTemperature = (key, value) =>
  Number.isInteger(value) && value >= TEMPERATURES[key].min && value <= TEMPERATURES[key].max;

// Consumption is deliberately not sent until a
// confirmed, durable per-job reconciliation is available.
class Spoolman {
  constructor(url, fetchImpl = fetch) {
    this.url = url ? new URL(url) : null;
    if (this.url && (!['http:', 'https:'].includes(this.url.protocol) || this.url.username || this.url.password || this.url.search || this.url.hash)) throw new Error('Invalid Spoolman URL');
    this.fetch = fetchImpl;
  }
  async request(path, body, method = 'POST') {
    if (!this.url) throw new Error('Spoolman is not configured');
    const base = this.url.toString().replace(/\/$/, '');
    const response = await this.fetch(`${base}/api/v1${path}`, {
      signal: AbortSignal.timeout(5000), redirect: 'error',
      ...(body ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw Object.assign(new Error(`Spoolman returned HTTP ${response.status}`), { status: response.status });
    return response.json();
  }
  async get(path) { return this.request(path); }
  async listResource(resource, filter = '') {
    const all = [];
    for (let offset = 0; ; offset += 100) {
      const page = await this.get(`/${resource}?limit=100&offset=${offset}${filter}`);
      if (!Array.isArray(page)) throw new Error('Invalid Spoolman response');
      all.push(...page);
      if (page.length < 100) return all;
      if (offset >= 9900) throw new Error('Too many Spoolman spools');
    }
  }
  async list() { return this.listResource('spool'); }
  // The rolls of a filament, also those no longer in stock.
  async spoolsOf(filament) { return this.listResource('spool', `&filament.id=${filament}&allow_archived=true`); }
  async filaments() { return this.listResource('filament'); }
  async currency() {
    const setting = await this.get('/setting/currency');
    try { const value = JSON.parse(setting.value); return typeof value === 'string' ? value : null; } catch { return null; }
  }
  async searchCatalog(query, offset = 0) {
    return this.get(`/external/filament/search?${new URLSearchParams({ query, limit: '30', offset: String(offset) })}`);
  }
  // The ID of a manufacturer, registering it if Spoolman doesn't have it yet.
  async vendorNamed(name, details = {}) {
    const vendors = await this.listResource('vendor');
    const vendor = vendors.find((v) => v.name === name) || vendors.find((v) => v.name?.toLowerCase() === name.toLowerCase()) ||
      await this.request('/vendor', { name, ...details });
    if (!Number.isSafeInteger(vendor?.id) || vendor.id <= 0) throw new Error('Invalid Spoolman response');
    return vendor.id;
  }
  async importFilament(id) {
    if (typeof id !== 'string' || !id || id.length > 256) throw new Error('Invalid catalog filament');
    const existing = (await this.filaments()).find((f) => f.external_id === id);
    if (existing) return existing;
    const catalog = await this.get('/external/filament');
    const item = catalog.find((f) => f.id === id);
    if (!item) throw new Error('Catalog filament not found');
    const vendorId = await this.vendorNamed(item.manufacturer, { external_id: item.manufacturer });
    const body = { name: item.name, vendor_id: vendorId, material: item.material, density: item.density,
      diameter: item.diameter, weight: item.weight, spool_weight: item.spool_weight, color_hex: item.color_hex,
      settings_extruder_temp: item.extruder_temp, settings_bed_temp: item.bed_temp, external_id: item.id };
    if (item.color_hexes?.length) { body.multi_color_hexes = item.color_hexes.join(','); body.multi_color_direction = item.multi_color_direction; }
    return this.request('/filament', body);
  }
  async createCustomFilament(input) {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const material = typeof input.material === 'string' ? input.material.trim() : '';
    const manufacturer = input.manufacturer == null ? '' : typeof input.manufacturer === 'string' ? input.manufacturer.trim() : null;
    const density = Number(input.density), diameter = Number(input.diameter), weight = Number(input.weight);
    const color = typeof input.color === 'string' ? input.color.replace(/^#/, '') : '';
    if (manufacturer === null || manufacturer.length > 64 || !name || name.length > 64 || !material || material.length > 64 || !Number.isFinite(density) || density <= 0 || density > 100 || !Number.isFinite(diameter) || diameter <= 0 || diameter > 10 || !Number.isFinite(weight) || weight <= 0 || weight > 100000 || !/^[0-9a-f]{6}$/i.test(color)) throw new Error('Invalid custom filament');
    const body = { name, material, density, diameter, weight, color_hex: color };
    for (const key of Object.keys(TEMPERATURES)) {
      if (input[key] == null || input[key] === '') continue;
      const value = Number(input[key]);
      if (!validTemperature(key, value)) throw new Error('Invalid custom filament');
      body[TEMPERATURES[key].field] = value;
    }
    if (manufacturer) body.vendor_id = await this.vendorNamed(manufacturer);
    const result = await this.request('/filament', body);
    if (!Number.isSafeInteger(result?.id) || result.id <= 0) throw new Error('Invalid Spoolman response');
    return result;
  }
  spoolBody(input) {
    const id = Number(input.filamentId);
    const initial = Number(input.initialWeight);
    const remaining = Number(input.remainingWeight);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Select a filament');
    if (input.initialWeight == null || input.initialWeight === '' || !Number.isFinite(initial) || initial <= 0 || initial > 100000) throw new Error('Invalid initial weight');
    if (input.remainingWeight == null || input.remainingWeight === '' || !Number.isFinite(remaining) || remaining < 0 || remaining > initial) throw new Error('Invalid remaining weight');
    const body = { filament_id: id, initial_weight: initial, remaining_weight: remaining };
    if (input.price != null && input.price !== '') {
      const price = Number(input.price);
      if (!Number.isFinite(price) || price < 0 || price > 100000000) throw new Error('Invalid price');
      body.price = price;
    }
    if (input.location != null && input.location !== '') {
      if (typeof input.location !== 'string' || input.location.length > 64) throw new Error('Invalid location');
      body.location = input.location.trim();
    }
    for (const [key, target, max] of [['lotNumber', 'lot_nr', 64], ['comment', 'comment', 1024]]) {
      if (input[key] != null && input[key] !== '') {
        if (typeof input[key] !== 'string' || input[key].length > max) throw new Error('Invalid spool details');
        body[target] = input[key].trim();
      }
    }
    if (input.spoolWeight != null && input.spoolWeight !== '') {
      const weight = Number(input.spoolWeight);
      if (!Number.isFinite(weight) || weight < 0 || weight > 100000) throw new Error('Invalid spool details');
      body.spool_weight = weight;
    }
    for (const [key, target] of [['firstUsed', 'first_used'], ['lastUsed', 'last_used']]) {
      if (input[key]) {
        if (typeof input[key] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input[key]) || !Number.isFinite(Date.parse(input[key]))) throw new Error('Invalid spool details');
        body[target] = new Date(input[key] + 'T12:00:00Z').toISOString();
      }
    }
    return body;
  }
  async updateFilament(id, input) {
    const keys = Object.keys(input || {});
    if (!Number.isSafeInteger(id) || id <= 0 || keys.length !== 1) throw new Error('Invalid filament details');
    const key = keys[0], value = input[key];
    if (key === 'color') return this.updateFilamentColor(id, value);
    if (key === 'diameter' || key === 'density') return this.updateFilamentMeasurement(id, input);
    if (Object.hasOwn(TEMPERATURES, key)) {
      if (value !== null && !validTemperature(key, value)) throw new Error('Invalid filament details');
      return this.patchFilament(id, { [TEMPERATURES[key].field]: value });
    }
    if (key === 'manufacturer') {
      const name = typeof value === 'string' ? value.trim() : value;
      if (name !== null && (typeof name !== 'string' || !name || name.length > 64)) throw new Error('Invalid filament details');
      return this.patchFilament(id, { vendor_id: name && await this.vendorNamed(name) });
    }
    if (key === 'vendor_id') {
      if (value !== null && (!Number.isSafeInteger(value) || value <= 0)) throw new Error('Invalid filament details');
    } else if (!['name', 'material', 'article_number'].includes(key) ||
               (value !== null && (typeof value !== 'string' || value.length > 64))) {
      throw new Error('Invalid filament details');
    }
    return this.patchFilament(id, { [key]: value });
  }
  async updateFilamentColor(id, color) {
    if (!Number.isSafeInteger(id) || id <= 0 || typeof color !== 'string' || !/^#[a-f0-9]{6}$/i.test(color))
      throw new Error('Invalid filament color');
    return this.patchFilament(id, { color_hex: color.slice(1) });
  }
  async updateFilamentMeasurement(id, input) {
    const [key] = Object.keys(input);
    const value = input[key];
    if (!Number.isSafeInteger(id) || id <= 0 || Object.keys(input).length !== 1 ||
        !['diameter', 'density'].includes(key) || !Number.isFinite(value) ||
        value < 0.001 || value > (key === 'diameter' ? 10 : 100))
      throw new Error('Invalid filament measurement');
    return this.patchFilament(id, { [key]: value });
  }
  async patchFilament(id, body) {
    const updated = await this.request('/filament/' + id, body, 'PATCH');
    if (updated?.id !== id) throw new Error('Invalid Spoolman response');
    return updated;
  }
  // Spoolman rejects values for fields that have not been defined.
  async spoolExtra(values) {
    const fields = await this.get('/field/spool');
    if (!Array.isArray(fields)) throw new Error('Invalid Spoolman response');
    let order = fields.length;
    for (const key of Object.keys(values))
      if (!fields.some((field) => field.key === key))
        await this.request('/field/spool/' + key, { name: FIELD_NAMES[key], field_type: 'text', order: order++ });
    return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, JSON.stringify(value)]));
  }
  buyerValue(buyers) {
    return { [BUYER_FIELD]: buyers.map(({ id, username }) => `${username} (${id})`).join(', ') };
  }
  async updateSpoolBuyers(id, buyers) {
    const patch = { extra: await this.spoolExtra(this.buyerValue(buyers)) };
    const updated = await this.request('/spool/' + id, patch, 'PATCH');
    if (updated?.id !== id) throw new Error('Invalid Spoolman response');
    return updated;
  }
  async updateSpool(id, input) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid spool details');
    const body = this.spoolBody(input);
    const previous = this.spoolBody(input.original || {});
    const patch = {};
    for (const key of new Set([...Object.keys(previous), ...Object.keys(body)])) {
      if (body[key] !== previous[key]) patch[key] = body[key] ?? null;
    }
    const purchase = readPurchase(input.purchase);
    if (input.purchase !== undefined && purchase !== readPurchase(input.original?.purchase))
      patch.extra = await this.spoolExtra({ [PURCHASE_FIELD]: purchase });
    if (!Object.keys(patch).length) return this.spool(id);
    const updated = await this.request('/spool/' + id, patch, 'PATCH');
    if (updated?.id !== id) throw new Error('Invalid Spoolman response');
    return updated;
  }
  async updateSpoolPrice(id, price) {
    const updated = await this.request('/spool/' + id, { price }, 'PATCH');
    if (updated?.id !== id) throw new Error('Invalid Spoolman response');
    return updated;
  }
  async createSpool(input, buyers = []) {
    const body = this.spoolBody(input);
    const purchase = readPurchase(input.purchase);
    const extra = { ...(buyers.length ? this.buyerValue(buyers) : {}), ...(purchase ? { [PURCHASE_FIELD]: purchase } : {}) };
    if (Object.keys(extra).length) body.extra = await this.spoolExtra(extra);
    const created = await this.request('/spool', body);
    if (!Number.isSafeInteger(created?.id) || created.id <= 0) throw new Error('Invalid Spoolman response');
    return created;
  }
  async useWeight(id, grams) {
    if (!this.url) throw new Error('Spoolman is not configured');
    if (!Number.isSafeInteger(id) || id <= 0 || !Number.isFinite(grams) || grams <= 0) throw new Error('Invalid spool or weight');
    const response = await this.fetch(`${this.url.toString().replace(/\/$/, '')}/api/v1/spool/${id}/use`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ use_weight: grams }),
      signal: AbortSignal.timeout(5000), redirect: 'error',
    });
    if (!response.ok) throw new Error(`Spoolman returned HTTP ${response.status}`);
    const result = await response.json();
    if (result?.id !== id) throw new Error('Invalid Spoolman response');
    return result;
  }
  async spool(id) {
    if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0) throw new Error('Invalid Spoolman spool ID');
    return this.get(`/spool/${Number(id)}`);
  }
}
module.exports = { Spoolman, describePurchase };
