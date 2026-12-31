// PancakeSlicer as the hub's slicer, against a stand-in with the same HTTP API.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { startHub } = require('./start-hub');
const { SlicerSettings } = require('../lib/slicer-settings');

const MACHINE = 'Anycubic Kobra X 0.4 nozzle';
const TOKEN = 'a-pancake-token';
const PLA = 'Anycubic PLA @Anycubic Kobra X 0.4 nozzle';
const GCODE = `; HEADER_BLOCK_START
; HEADER_BLOCK_END
G1 X1 E1
; filament_colour = #FF0000
; filament_type = PLA
; layer_height = 0.2
; curr_bed_type = Textured PEI Plate
; filament used [g] = 5.00
; total filament used [g] = 5.00
; estimated printing time (normal mode) = 10m 0s
`;

async function fakePancake() {
  const state = {
    specs: [], assets: 0, projects: new Map(), conflictOnce: false, plates: 1,
    library: { revision: 1, schema: 15, printers: [], processes: [], filaments: [], calibrations: [] },
  };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://x');
    const reply = (status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(typeof value === 'string' ? value : JSON.stringify(value));
    };
    const at = url.pathname;
    if (at === '/api/v1/healthz') return reply(200, { status: 'ok', library_schema: 15 });
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return reply(401, { detail: 'Access token required.' });
    if (at === '/compat/orca-slicer-api/profiles/bundled')
      return reply(200, {
        printer: [{ name: MACHINE }],
        process: [{ name: '0.20mm Standard @Anycubic Kobra X', compatible_printers: [MACHINE] }, { name: '0.20mm Other', compatible_printers: ['Other'] }],
        filament: [
          { name: 'Anycubic PETG @Anycubic Kobra X 0.4 nozzle', filament_type: 'PLA', base_id: 'P1', compatible_printers: [MACHINE] },
          { name: PLA, filament_type: 'PLA', base_id: 'P2', compatible_printers: [MACHINE] },
        ],
      });
    if (at === '/api/v1/catalog/printers') return reply(200, { printers: [{ id: 'Anycubic Kobra X', vendor: 'Anycubic', bed: '260 × 260' }] });
    if (at.startsWith('/api/v1/catalog/printers/')) return reply(200, { model: {}, base: {} });
    if (at === '/api/v1/library' && req.method === 'GET') return reply(200, { document: state.library });
    if (at === '/api/v1/library' && req.method === 'PUT') {
      const { document, expectedRevision } = JSON.parse(body);
      if (state.conflictOnce || expectedRevision !== state.library.revision) {
        state.conflictOnce = false;
        state.library.revision++;
        return reply(409, { code: 'revision_conflict', error: 'changed' });
      }
      state.library = { ...document, revision: expectedRevision + 1 };
      return reply(200, { document: state.library });
    }
    if (at === '/api/v1/library/import') {
      const text = body.toString();
      const preset = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
      const type = preset.type;
      if (type === 'machine') return reply(200, { rows: [{ type, kind: 'printer', name: preset.name, record: { id: 'x' } }] });
      const [list, key] = type === 'process' ? [state.library.processes, 'values'] : [state.library.filaments, 'settings'];
      const { type: _, name, inherits, from, ...values } = preset;
      const old = list.find((p) => p.name === name);
      const record = { id: old?.id || `profile:${name}`, name, product: inherits.replace(/ @.*/, ''), revision: 0, [key]: values };
      const row = { type, kind: type, name, basis: record.product };
      if (!old) return reply(200, { rows: [{ ...row, status: 'new', record }] });
      if (JSON.stringify(old[key]) === JSON.stringify(values)) return reply(200, { rows: [{ ...row, status: 'unchanged', record: old }] });
      return reply(200, { rows: [{ ...row, status: 'new', record: { ...record, id: 'copy', name: `${name} (imported)` }, matches: [{ id: old.id, name, record, differ: 1 }] }] });
    }
    if (at === '/api/v1/library/export') {
      const [{ kind, id }] = JSON.parse(body).targets;
      const own = [...state.library.filaments, ...state.library.processes].find((p) => p.id === id);
      return reply(200, { type: kind, from: 'User', name: own.name, inherits: '', ...own.settings, ...own.values });
    }
    if (at === '/api/v1/files') return reply(201, { sha256: require('node:crypto').createHash('sha256').update(body).digest('hex') });
    if (at === '/api/v1/slices' && req.method === 'POST') {
      const spec = JSON.parse(body);
      state.specs.push(spec);
      if (spec.operation !== 'arrange') return reply(202, { id: 'job', state: 'running' });
      return reply(200, {
        id: 'placed', state: 'done',
        record: { plates: state.plates, objects: spec.plate.objects.map((o, index) => ({ index, instances: o.instances.map((_, i) => ({ x: 10 * i, y: index, rot: 0, plate: 1 })) })) },
      });
    }
    if (at === '/api/v1/slices/job/gcode') return reply(200, GCODE);
    if (at.startsWith('/api/v1/slices/')) return req.method === 'DELETE' ? (res.writeHead(204), res.end()) : reply(200, { id: 'job', state: 'done' });
    if (at.startsWith('/api/assets/')) { state.assets++; return reply(200, {}); }
    if (at.startsWith('/api/projects/')) {
      const [, , , id, action] = at.split('/');
      const project = state.projects.get(id);
      if (req.method === 'GET') {
        if (!project || (project.trashed && !url.searchParams.has('archived'))) return reply(project ? 410 : 404, { code: 'missing', error: 'x' });
        return reply(200, { meta: { revision: 1 }, doc: project.record.doc });
      }
      if (!req.headers['x-orca-session']) return reply(400, { error: 'session_required' });
      if (action === 'restore') project.trashed = false;
      else state.projects.set(id, JSON.parse(body));
      return reply(200, {});
    }
    reply(404, { detail: `no ${at}` });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { state, url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

async function setUp() {
  const pancake = await fakePancake();
  const hub = await startHub({ printers: [{ id: 'kx', name: 'Kobra', type: 'mock', slicer: { vendor: 'Anycubic', machine: MACHINE } }] });
  const admin = (p, body, method) => hub.call(p, { cookie: hub.admin, body, method });
  const upload = async (name, content) =>
    (await fetch(`${hub.base}/api/library?name=${name}${await hub.into(hub.admin)}`, { method: 'POST', headers: { Origin: hub.base, Cookie: hub.admin }, body: content })).json();
  return { pancake, hub, admin, upload, stop: async () => { await hub.stop(); pancake.close(); } };
}

test('an admin chooses PancakeSlicer, and the token stays in the hub', async () => {
  const { pancake, hub, admin, stop } = await setUp();
  try {
    const form = { engine: 'pancake', url: pancake.url, publicUrl: 'http://nas.local:6868/' };
    assert.equal((await admin('/api/slicer-settings/test', form)).data.error, 'PancakeSlicer asks for an access token');
    assert.equal((await admin('/api/slicer-settings/test', { ...form, token: 'wrong' })).data.error, 'PancakeSlicer refused the access token');
    assert.equal((await admin('/api/slicer-settings/test', { ...form, token: TOKEN })).status, 200);
    assert.equal((await admin('/api/slicer')).data.engine, 'orca', 'testing changes nothing');
    const saved = await admin('/api/slicer-settings', { ...form, token: TOKEN }, 'PUT');
    assert.equal(saved.status, 200);
    assert.equal(saved.data.status.state, 'connected');
    assert.deepEqual(saved.data.settings, { engine: 'pancake', url: pancake.url, publicUrl: 'http://nas.local:6868', tokenSet: true });
    for (const { data } of [saved, await admin('/api/slicer-settings'), await admin('/api/slicer')]) assert.ok(!JSON.stringify(data).includes(TOKEN));
    const slicer = (await admin('/api/slicer')).data;
    assert.deepEqual([slicer.engine, slicer.available, slicer.printers], ['pancake', true, ['kx']]);
    // A saved token isn't sent to another address.
    const moved = await admin('/api/slicer-settings/test', { ...form, url: 'http://192.0.2.1:6868' });
    assert.match(moved.data.error, /token again/);
    for (const url of ['ftp://x', 'http://user:secret@x', '']) assert.equal((await admin('/api/slicer-settings', { ...form, url, token: TOKEN }, 'PUT')).status, 400);

    const password = 'a-long-password';
    await admin('/api/users', { username: 'ana', password, role: 'operator' });
    const { cookie } = await hub.call('/api/auth/login', { body: { username: 'ana', password } });
    assert.equal((await hub.call('/api/slicer-settings', { cookie })).status, 403);
    assert.equal((await hub.call('/api/slicer-settings/test', { cookie, body: form })).status, 403);
  } finally {
    await stop();
  }
});

test('models are sliced by PancakeSlicer with its presets', async () => {
  const { pancake, admin, upload, stop } = await setUp();
  try {
    await admin('/api/slicer-settings', { engine: 'pancake', url: pancake.url, token: TOKEN }, 'PUT');
    pancake.state.library.filaments.push({ id: 'mine', name: 'My PLA', product: 'Anycubic PLA', settings: { nozzle_temperature: ['213'] } }, { id: 'old', name: 'Gone', archived: {} });
    const { data } = await admin('/api/slicer/profiles?printerId=kx');
    assert.deepEqual(data.processes, ['0.20mm Standard @Anycubic Kobra X']);
    assert.deepEqual(data.filaments, ['My PLA', 'Anycubic PETG @Anycubic Kobra X 0.4 nozzle', PLA]);
    assert.deepEqual(data.imported, ['My PLA']);
    assert.equal(data.defaults.filament, PLA, 'PETG is listed as PLA there');

    const model = await upload('part.stl', 'solid part');
    const other = await upload('clip.stl', 'solid clip');
    const slice = (more) => admin(`/api/library/${model.id}/slice`, { printerId: 'kx', process: data.defaults.process, filament: PLA, ...more });
    const one = await slice({ filament: 'My PLA', orient: true, options: { infill: 40 } });
    assert.equal(one.status, 200, JSON.stringify(one.data));
    assert.equal(one.data.grams, 5);
    const [spec] = pancake.state.specs.splice(0);
    assert.equal(spec.arrange && spec.orient, true);
    assert.deepEqual(spec.settings, { sparse_infill_density: '40%', curr_bed_type: 'Textured PEI Plate' });
    assert.deepEqual([spec.filaments[0].inherits, spec.filaments[0].nozzle_temperature], [PLA, ['213']]);

    assert.equal((await slice({ copies: 2, extras: [{ id: other.id, copies: 1 }] })).status, 200);
    const [placing, plate] = pancake.state.specs.splice(0);
    assert.equal(placing.operation, 'arrange');
    assert.deepEqual(plate.plate.objects.map((o) => o.instances), [[{ x: 0, y: 0, rot: 0 }, { x: 10, y: 0, rot: 0 }], [{ x: 0, y: 1, rot: 0 }]]);

    assert.match((await slice({ copies: 2, orient: true })).data.error, /one object at a time/);
    pancake.state.plates = 2;
    assert.match((await slice({ copies: 3 })).data.error, /don't all fit/);
  } finally {
    await stop();
  }
});

test('a preset PancakeSlicer already has is only replaced when asked', async () => {
  const { pancake, hub, admin, stop } = await setUp();
  const dir = path.join(hub.dir, 'data', 'slicer-profiles', 'Anycubic', 'filament');
  try {
    fs.mkdirSync(dir, { recursive: true });
    const preset = (name, temp) => ({ type: 'filament', name, inherits: PLA, instantiation: 'true', nozzle_temperature: [temp], _imported: { source: 'x' } });
    fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(preset('Hub PLA', '210')));
    fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify(preset('Both', '210')));
    pancake.state.library.filaments.push({ id: 'both', name: 'Both', product: 'Anycubic PLA', settings: { nozzle_temperature: ['230'] } });
    pancake.state.conflictOnce = true; // someone else saves at the same time
    const temps = () => Object.fromEntries(pancake.state.library.filaments.map((f) => [f.name, f.settings.nozzle_temperature[0]]));

    const { data } = await admin('/api/slicer-settings', { engine: 'pancake', url: pancake.url, token: TOKEN }, 'PUT');
    assert.deepEqual([data.presets.imported.map((p) => p.name), data.presets.conflicts], [['Hub PLA'], [{ kind: 'filament', name: 'Both' }]]);
    assert.deepEqual(temps(), { Both: '230', 'Hub PLA': '210' });
    await admin('/api/slicer-settings/presets', { replace: true });
    assert.deepEqual(temps(), { Both: '210', 'Hub PLA': '210' });

    const importFile = async (body, more = '') =>
      (await fetch(`${hub.base}/api/slicer/import?printerId=kx&name=p.json${more}`, { method: 'POST', headers: { Origin: hub.base, Cookie: hub.admin }, body: JSON.stringify(body) })).json();
    assert.equal((await importFile(preset('Both', '199'))).conflicts.length, 1);
    assert.equal((await importFile(preset('Both', '199'), '&replace=1')).imported.length, 1);
    assert.equal(temps().Both, '199');
    assert.match((await importFile({ type: 'machine', name: 'P' })).skipped[0].reason, /Printer presets/);
    const file = (await admin('/api/slicer/preset?printerId=kx&kind=filament&name=Both')).data;
    assert.deepEqual([file.name, file.inherits, file.nozzle_temperature], ['Both', PLA, ['199']]);
    assert.equal((await admin('/api/slicer/imported?printerId=kx', { kind: 'filament', name: 'Both' }, 'DELETE')).status, 400);
  } finally {
    await stop();
  }
});

test('a model opens in the same project until it changes', async () => {
  const { pancake, hub, admin, upload, stop } = await setUp();
  try {
    const model = await upload('part.stl', 'solid part');
    const open = (cookie = hub.admin) => hub.call(`/api/library/${model.id}/open-slicer`, { cookie, method: 'POST', body: {} });
    assert.equal((await open()).status, 400, 'not with OrcaSlicer');
    await admin('/api/slicer-settings', { engine: 'pancake', url: pancake.url, publicUrl: 'https://slicer.example', token: TOKEN }, 'PUT');
    pancake.state.library.printers.push({ id: 'other', nozzles: [{ variant: 'Other' }] }, { id: 'mine', nozzles: [{ variant: MACHINE }], process: 'p', slots: [{ filament: 'f' }] });
    const { data } = await open();
    assert.match(data.url, /^https:\/\/slicer\.example\/p\/hub-[0-9a-f]{32}$/);
    assert.deepEqual(Object.keys(data), ['url'], 'no way to sign in is sent along');
    assert.ok(!JSON.stringify(data).includes(TOKEN), 'the token stays in the hub');
    const [project] = pancake.state.projects.values();
    assert.deepEqual([project.record.doc.objects[0].name, project.record.doc.objects[0].instances[0].x], ['part.stl', 130]);
    const { printer, process: preset, filamentSlots } = project.record.doc;
    assert.deepEqual([printer, preset, filamentSlots], ['mine', 'p', ['f']], 'on the printer it has for this one');
    assert.equal((await open()).data.url, data.url);
    project.trashed = true;
    assert.equal((await open()).data.url, data.url);
    assert.deepEqual([project.trashed, pancake.state.assets], [false, 1]);

    const password = 'a-long-password';
    for (const [username, role] of [['ana', 'operator'], ['vic', 'viewer']]) {
      await admin('/api/users', { username, password, role });
      const { cookie } = await hub.call('/api/auth/login', { body: { username, password } });
      const refused = await open(cookie);
      assert.ok(refused.status >= 400, `${username} can't open someone else's model`);
      assert.ok(!JSON.stringify(refused.data).includes(TOKEN));
    }
  } finally {
    await stop();
  }
});

test('SLICER_URL wins over the settings, and the token file is private', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-slicer-'));
  try {
    const own = new SlicerSettings(dir, { env: { SLICER_DEFAULT_URL: 'http://127.0.0.1:9' } });
    assert.equal(own.current.url, 'http://127.0.0.1:9');
    writeSettings(dir);
    assert.equal(new SlicerSettings(dir, { env: {} }).current.engine, 'pancake');
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'slicer.json')).mode & 0o077, 0);
    const managed = new SlicerSettings(dir, { env: { SLICER_URL: 'http://127.0.0.1:9' } });
    assert.deepEqual([managed.current.engine, managed.current.url], ['orca', 'http://127.0.0.1:9']);
    assert.throws(() => managed.clean({ engine: 'orca' }), { status: 409 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
const writeSettings = (dir) =>
  fs.writeFileSync(path.join(dir, 'slicer.json'), JSON.stringify({ engine: 'pancake', url: 'http://127.0.0.1:9', token: TOKEN }), { mode: 0o644 });
