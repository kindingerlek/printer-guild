// The fullscreen camera's timeline: reading the G-code, drawing the layers and
// keeping the pictures only while a print runs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { MockDriver } = require('../drivers/mock');
const { FILES } = require('../drivers/sample-gcode');
const { LayerPreviews, readPlan, drawFrames, drawAtlas, atlasLayers, makeAtlas, reader } = require('../lib/layer-preview');
const { MoonrakerDriver } = require('../drivers/moonraker');
const { OctoPrintDriver } = require('../drivers/octoprint');
const { Library } = require('../lib/library');
const { Readable } = require('node:stream');
const { startHub } = require('./start-hub');

const temp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'layer-preview-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const until = async (check, what) => {
  for (let i = 0; i < 200; i++) {
    const value = await check();
    if (value) return value;
    await sleep(50);
  }
  throw new Error(`Timed out: ${what}`);
};
// Square loops of 40 mm at 10 mm/s: 4 s a layer as far as the moves go.
function box(layers, { marks = true, extra = () => [], head = [], tail = [] } = {}) {
  const out = ['M83', ...head, ';TYPE:Custom', 'G1 X0 Y0 Z0.2 F600', 'G1 X5 E1'];
  for (let n = 1; n <= layers; n++) {
    if (marks) out.push(';LAYER_CHANGE');
    out.push(...extra(n), `G1 Z${(n * 0.2).toFixed(1)}`, ';TYPE:Outer wall', 'G0 X10 Y10');
    for (const [x, y] of [[20, 10], [20, 20], [10, 20], [10, 10]]) out.push(`G1 X${x} Y${y} E1`);
  }
  return [...out, ...tail];
}
const planOf = (lines) => readPlan(() => lines);

test('reads height, time and grams per layer', () => {
  const { plan } = planOf(box(4, { tail: ['; filament used [g] = 34', '; estimated printing time (normal mode) = 1m 40s'] }));
  assert.equal(plan.layers, 4);
  assert.deepEqual(plan.z, [0.2, 0.4, 0.6, 0.8]);
  assert.equal(plan.time.length, 5);
  assert.equal(plan.time[4], 100, 'spread over the slicer’s estimate');
  assert.ok(plan.time.every((t, i) => !i || t > plan.time[i - 1]));
  assert.deepEqual(plan.used, { 0: [2, 10, 18, 26, 34] });
  assert.equal(plan.roughGrams, false);
});

test('follows the times the slicer wrote', () => {
  // Layer 3 takes far longer than its moves suggest.
  const left = { 1: 10, 2: 9, 3: 8, 4: 2 };
  const m73 = planOf(box(4, { extra: (n) => [`M73 P${n} R${left[n]}`] })).plan;
  assert.deepEqual(m73.time.slice(1, 4), [60, 120, 480]);
  assert.equal(m73.time[4], 600);
  const cura = planOf(box(3, { marks: false, extra: (n) => [...(n > 1 ? [`;TIME_ELAPSED:${(n - 1) * 50}`] : []), `;LAYER:${n - 1}`], head: [';TIME:200'] })).plan;
  assert.deepEqual(cura.time.slice(1), [50, 100, 200]);
  assert.equal(cura.roughGrams, true, 'no weight in the file');
});

test('finds layers without comments, and splits the filament per tool', () => {
  assert.equal(planOf(box(5, { marks: false })).plan.layers, 5);
  const { plan } = planOf(box(2, { extra: (n) => [`T${n - 1}`], tail: ['; filament used [g] = 5, 8'] }));
  assert.deepEqual(plan.used, { 0: [1, 5, 5], 1: [0, 0, 8] });
  assert.equal(planOf(['G28', 'M104 S200']), null);
});

test('draws the part growing, with fewer pictures than layers for tall prints', () => {
  const lines = box(400);
  const sizes = [];
  drawFrames(() => lines, planOf(lines), (n, data) => {
    assert.equal(n, sizes.length);
    assert.equal(data.subarray(1, 4).toString(), 'PNG');
    sizes.push(data.length);
  });
  assert.equal(sizes.length, 300);
});

test('binary G-code can’t be read', (t) => {
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, 'a.gcode'), 'GCDE....');
  assert.equal(reader(path.join(dir, 'a.gcode')), null);
});

const driver = (source = null) => ({
  cfg: { id: 'p' },
  state: { online: true, job: { layer: 0 } },
  gcodeSource: () => source,
});

test('makes the pictures when a print starts, notes when layers start, and deletes it all at the end', async (t) => {
  const dir = temp(t);
  const file = path.join(dir, 'a.gcode');
  fs.writeFileSync(file, box(6).join('\n'));
  const previews = new LayerPreviews(dir, { libraryFile: () => ({ file, name: 'a.gcode' }) });
  const p = driver();
  const job = { id: 'job-1', file: 'a.gcode' };
  previews.observe(p, job);
  assert.equal(previews.view('p').status, 'making');
  const ready = await until(() => previews.view('p').status === 'ready' && previews.view('p'), 'pictures');
  assert.deepEqual([ready.frames, ready.done, ready.plan.layers], [6, 6, 6]);
  assert.ok(fs.existsSync(previews.framePath('p', 'job-1', '5')));
  for (const [id, frame] of [['job-1', '6'], ['job-1', '../plan.json'], ['other', '0']]) assert.equal(previews.framePath('p', id, frame), null);
  assert.equal(previews.view('p', 200).plan, null, 'another file with this name');
  assert.ok(previews.view('p', 7).plan, 'printers may count one more');

  for (const layer of [1, 1, 2, 4]) { p.state.job.layer = layer; previews.observe(p, job); }
  assert.deepEqual(previews.view('p').times.map(([layer]) => layer), [1, 2, 4]);

  // A restart of the hub keeps them; the layer it comes back to isn't a start.
  const again = new LayerPreviews(dir, { libraryFile: () => assert.fail('already made') });
  fs.mkdirSync(path.join(dir, 'layer-previews/old'));
  again.tidy(['job-1']);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'layer-previews')), ['job-1']);
  p.state.job.layer = 5;
  again.observe(p, job);
  assert.equal(again.view('p').status, 'ready');
  assert.deepEqual(again.view('p').times.map(([layer]) => layer).sort(), [1, 2, 4]);

  again.observe(p, undefined);
  assert.equal(again.view('p'), null);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'layer-previews')), []);
});

test('fetches the printer’s copy of a file the library doesn’t have', async (t) => {
  const dir = temp(t);
  let asked = 0;
  const server = http.createServer((req, res) => {
    asked++;
    if (asked === 1) { res.writeHead(503); return res.end(); }
    assert.equal(req.headers['x-api-key'], 'k');
    res.end(box(3).join('\n'));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const previews = new LayerPreviews(dir, { libraryFile: () => null, retryMs: 10 });
  const source = { url: `http://127.0.0.1:${server.address().port}/a`, headers: { 'X-Api-Key': 'k' } };
  previews.observe(driver(source), { id: 'j', file: 'a.gcode' });
  await until(() => previews.view('p').status === 'ready', 'download');
  assert.equal(asked, 2, 'tried again');
  assert.equal(fs.existsSync(path.join(dir, 'layer-previews/j/source')), false);

  previews.observe(driver(null), { id: 'k', file: 'b.gcode' });
  await until(() => previews.view('p').status === 'none', 'no file');
});

test('stopping a print while its pictures are being made leaves nothing behind', async (t) => {
  const dir = temp(t);
  const file = path.join(dir, 'a.gcode');
  fs.writeFileSync(file, box(3000).join('\n'));
  const previews = new LayerPreviews(dir, { libraryFile: () => ({ file, name: 'a.gcode' }) });
  previews.observe(driver(), { id: 'j', file: 'a.gcode' });
  await until(() => previews.view('p').done > 2, 'first pictures');
  previews.observe(driver(), undefined);
  await previews.queue;
  assert.deepEqual(fs.readdirSync(path.join(dir, 'layer-previews')), []);
});

test('the atlas has the layer at each percent of the time', async (t) => {
  // Layer 3 of 4 takes 6 of the 10 minutes, so it gets most of the pictures.
  const left = { 1: 10, 2: 9, 3: 8, 4: 2 };
  const lines = box(4, { extra: (n) => [`M73 P${n} R${left[n]}`] });
  const read = planOf(lines), last = atlasLayers(read.plan);
  assert.equal(last.length, 100);
  assert.deepEqual([1, 10, 11, 20, 21, 80, 81, 100].map((percent) => last[percent - 1]), [1, 1, 2, 2, 3, 3, 4, 4]);

  const atlas = drawAtlas(() => lines, read);
  assert.equal(atlas.length, 960 * 720 * 4);
  const cell = (n) => {
    const rows = [], left = (n % 10) * 96, top = Math.floor(n / 10) * 72;
    for (let y = top; y < top + 72; y++) rows.push(atlas.subarray((y * 960 + left) * 4, (y * 960 + left + 96) * 4));
    return Buffer.concat(rows);
  };
  assert.ok(cell(20).equals(cell(79)), 'the same layer');
  assert.ok(!cell(79).equals(cell(80)), 'the next one');
  const covered = (n) => cell(n).filter((v, i) => i % 4 === 3 && v).length;
  assert.ok(covered(0) > 0 && covered(0) < covered(99));

  // Without FFmpeg it's a PNG.
  const dir = temp(t), file = path.join(dir, 'a.gcode'), before = process.env.FFMPEG;
  fs.writeFileSync(file, lines.join('\n'));
  process.env.FFMPEG = path.join(dir, 'missing');
  try {
    assert.equal(await makeAtlas(file, 'a.gcode', dir), true);
  } finally {
    if (before === undefined) delete process.env.FFMPEG;
    else process.env.FFMPEG = before;
  }
  assert.equal(fs.readFileSync(path.join(dir, 'atlas.webp')).toString('latin1', 1, 4), 'PNG');
  fs.writeFileSync(file, 'G28');
  assert.equal(await makeAtlas(file, 'a.gcode', dir), false);
});

test('the pictures are lit softly, without gaps between thick layers', () => {
  // Loops 0.6 mm apart are further from each other than a line is wide.
  const lines = box(20).map((line) => line.replace(/^G1 Z([\d.]+)/, (_, z) => `G1 Z${(z * 3).toFixed(1)}`));
  const read = planOf(lines), atlas = drawAtlas(() => lines, read);
  const top = 9 * 72, left = 9 * 96, colors = new Set();
  let holes = 0;
  for (let x = left; x < left + 96; x++) {
    let inside = false, gap = 0;
    for (let y = top; y < top + 72; y++) {
      const at = (y * 960 + x) * 4;
      if (atlas[at + 3]) { holes += gap; gap = 0; inside = true; colors.add(atlas.readUIntBE(at, 3)); } else if (inside) gap++;
    }
  }
  assert.equal(holes, 0);
  assert.ok(colors.size > 3, 'sides and edges differ');
});

test('the library makes an atlas for the current version, and a print keeps its own copy', async (t) => {
  const dir = temp(t), lib = new Library(dir);
  const { id } = await lib.addFromStream('a.gcode', Readable.from([Buffer.from(box(3).join('\n'))]));
  lib.startPictures(); // also those added before
  await until(() => lib.get(id).atlas, 'first atlas');
  const first = lib.atlasDir(lib.get(id));
  assert.ok(fs.existsSync(path.join(first, 'atlas.webp')));

  const previews = new LayerPreviews(dir, { libraryFile: () => ({ file: lib.filePath(lib.get(id)), name: 'a.gcode', atlas: first }) });
  previews.observe(driver(), { id: 'j', file: 'a.gcode' });
  const { atlas, plan, status, done } = previews.view('p');
  assert.deepEqual([atlas, plan.layers, status, done], [true, 3, 'making', 0], 'there before any picture');
  await previews.queue;

  await lib.addVersion(id, 'a.gcode', Readable.from([Buffer.from(box(5).join('\n'))]), { by: 'a', base: 1 });
  assert.equal(fs.existsSync(path.join(first, 'atlas.webp')), false);
  assert.equal(lib.versions(lib.get(id))[1].atlas, undefined);
  await until(() => lib.get(id).atlas, 'atlas of version 2');
  const second = JSON.parse(fs.readFileSync(path.join(lib.atlasDir(lib.get(id)), 'atlas.json'), 'utf8'));
  assert.equal(second.layers, 5);

  assert.ok(fs.existsSync(previews.atlasPath('p', 'j')));
  assert.equal(previews.atlasPath('p', 'other'), null);
  assert.equal(previews.view('p', 9).atlas, false, 'another file with the same name');
  previews.observe(driver(), undefined);
  assert.equal(previews.atlasPath('p', 'j'), null);
});

test('Klipper and OctoPrint hand out the file being printed', () => {
  const klipper = new MoonrakerDriver({ id: 'k', type: 'moonraker', host: '10.0.0.2', apiKey: 'x' }, {});
  assert.match(klipper.gcodeSource('sub dir/a#1.gcode').url, /\/server\/files\/gcodes\/sub%20dir\/a%231\.gcode$/);
  const octo = new OctoPrintDriver({ id: 'o', type: 'octoprint', host: '10.0.0.3', apiKey: 'x' }, {});
  const source = octo.gcodeSource('a.gcode');
  assert.match(source.url, /\/downloads\/files\/local\/a\.gcode$/);
  assert.equal(source.headers['X-Api-Key'], 'x');
});

test('the simulator prints the part its file is named after, and its layer matches its progress', async () => {
  const sim = new MockDriver({ id: 'sim' }, {});
  const sources = FILES.map((file) => sim.gcodeSource(file).data);
  assert.equal(new Set(sources).size, FILES.length, 'each file is another part');
  for (const [i, file] of FILES.entries()) {
    const { plan } = planOf(sources[i].split('\n'));
    await sim.startPrint(file);
    Object.assign(sim.sim, { status: 'paused', progress: 50 });
    sim.tick();
    const { layer, totalLayers } = sim.state.job, half = plan.time[plan.layers] / 2;
    assert.equal(totalLayers, plan.layers);
    assert.ok(plan.time[layer - 1] <= half && plan.time[layer] >= half, file);
  }
});

test('the bar has pictures while the printer still prepares, and as it heats', async (t) => {
  const hub = await startHub();
  t.after(() => hub.stop());
  const call = (p, body) => hub.call(p, { cookie: hub.admin, body });
  const tail = ['; filament used [g] = 3', '; filament_type = PLA', '; filament_colour = #FF0000'];
  const upload = await fetch(`${hub.base}/api/library?name=box.gcode${await hub.into(hub.admin)}`, { method: 'POST', headers: { Origin: hub.base, Cookie: hub.admin }, body: box(30, { tail }).join('\n') });
  const { id } = await upload.json();
  await until(async () => (await call('/api/library')).data.find((i) => i.id === id)?.atlas, 'atlas');
  await call(`/api/library/${id}/send`, { printerId: 'sim' });
  const roll = await call('/api/spools', { printerId: 'sim', slot: 0, material: 'PLA' });
  const start = await call('/api/printers/sim/print', { file: 'box.gcode', mapping: { 0: 0 }, confirmedRolls: { 0: roll.data.id } });
  assert.equal(start.status, 200, JSON.stringify(start.data));

  const seen = {};
  await until(async () => {
    const { status } = (await call('/api/printers')).data[0], { data } = await call('/api/printers/sim/layers');
    if (data.atlas) seen[status] ??= data;
    return seen.preparing && seen.heating;
  }, 'atlas in both states');
  assert.equal(seen.preparing.plan.layers, 30);
  assert.equal(seen.preparing.job, `${id}-1`);
  assert.notEqual(seen.heating.job, seen.preparing.job);
  const image = await fetch(`${hub.base}/api/printers/sim/layers/atlas?job=${seen.heating.job}`, { headers: { Cookie: hub.admin } });
  assert.equal(image.status, 200);
});

test('the hub serves the layers of a running print and forgets them when it’s cancelled', async (t) => {
  const hub = await startHub({ printers: [{ id: 'sim', name: 'Sim', type: 'mock', startPrinting: true }] });
  t.after(() => hub.stop());
  const cookie = hub.admin;
  const layers = () => hub.call('/api/printers/sim/layers', { cookie });
  const { data } = await until(async () => {
    const res = await layers();
    return res.data.status === 'ready' && res;
  }, 'layers');
  assert.equal(data.plan.layers, 240);
  assert.equal(data.frames, 240);
  assert.equal(data.grams, 20);
  const frame = await fetch(`${hub.base}/api/printers/sim/layers/10?job=${data.job}`, { headers: { Cookie: cookie } });
  assert.equal(frame.headers.get('content-type'), 'image/png');
  assert.equal(data.atlas, true, 'also for a file that isn’t in the library');
  const atlas = await fetch(`${hub.base}/api/printers/sim/layers/atlas?job=${data.job}`, { headers: { Cookie: cookie } });
  assert.match(atlas.headers.get('content-type'), /^image\/(webp|png)$/);
  assert.equal((await fetch(`${hub.base}/api/printers/sim/layers/atlas?job=${data.job}`)).status, 401);
  assert.equal((await hub.call('/api/printers/sim/layers')).status, 401);
  await hub.call('/api/printers/sim/cancel', { cookie, body: {} });
  await until(async () => (await layers()).data.job === null, 'end');
  assert.deepEqual(fs.readdirSync(path.join(hub.dir, 'data', 'layer-previews')), []);
});
