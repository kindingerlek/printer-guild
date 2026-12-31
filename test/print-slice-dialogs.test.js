// The printing and slicing dialogs in a browser, with a made-up hub: nothing here reaches a printer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const esbuild = require('esbuild');
const { bundle } = require('./frontend-bundle');
const { chrome, startBrowser } = require('./browser');

const { startBlock, suggestMapping, slotDisagrees } = bundle(`export { startBlock, suggestMapping, slotDisagrees } from './frontend/printing/PrintDialog';`);

const roll = (id, props = {}) => ({ id: `r${id}`, material: 'PLA', color: [255, 0, 0], brand: 'Acme', spoolmanId: id, remainingGrams: 500, ...props });
const slot = (index, props = {}) => ({ index, color: null, type: 'PLA', ready: true, roll: roll(index + 1), ...props });
const color = (index, props = {}) => ({ index, color: [255, 0, 0], material: 'PLA', grams: 10, slot: index, ...props });
const optionList = [{ key: 'leveling', label: 'Bed leveling', default: true }, { key: 'flow', label: 'Flow calibration', default: false }];

test('a print that cannot start says why', () => {
  const block = (options, mapping, rest = {}) => startBlock({ options, mapping, ...rest });
  const one = { colors: [color(0)], slots: [slot(0), slot(1)], options: [] };
  const two = { ...one, colors: [color(0), color(1)] };
  assert.equal(block(one, { 0: '0' }), null);
  assert.equal(block(two, { 0: '0', 1: '1' }), null);
  assert.match(block(one, { 0: '' }), /Pick a slot/);
  assert.match(block({ ...one, slots: [slot(0, { type: 'PETG' })] }, { 0: '0' }), /slot of color 1/);
  assert.match(block({ ...one, colors: [color(0, { grams: 900 })] }, { 0: '0' }), /enough filament/);
  assert.match(block({ ...one, slots: [slot(0), slot(1, { roll: roll(1) })] }, { 0: '0' }), /more than one slot/);
  assert.match(block({ ...one, colors: [] }, {}), /Cannot determine/);
  assert.match(block(one, { 0: '0' }, { unconfirmed: true }), /last start/);
  assert.match(block(null, {}, { failed: true }), /could not be loaded/);
  assert.match(block({ ...one, finished: true }, { 0: '0' }, { bedClear: false }), /bed is clear/);
  assert.equal(block({ ...one, finished: true }, { 0: '0' }, { bedClear: true }), null);
  assert.equal(block(one, { 0: '0' }, { bedClear: false }), null, 'nothing was left on the bed');
});

test('the stylesheet closes everything it opens', () => {
  const css = fs.readFileSync(path.join(__dirname, '../public/styles.css'), 'utf8');
  assert.deepEqual(esbuild.transformSync(css, { loader: 'css', logLevel: 'silent' }).warnings.map((w) => `${w.location.line}: ${w.text}`), []);
});

test('each color starts on a slot that can print it', () => {
  const slots = [slot(0, { type: 'PETG', roll: roll(1, { material: 'PETG' }) }), slot(1, { roll: roll(2, { color: [0, 0, 255] }) }), slot(2)];
  assert.deepEqual(suggestMapping({ colors: [color(0, { slot: 1 })], slots }), { 0: '1' }, 'the printer knows best');
  assert.deepEqual(suggestMapping({ colors: [color(0, { slot: 0 })], slots }), { 0: '2' }, 'or else the closest color of that material');
  assert.deepEqual(suggestMapping({ colors: [color(0, { slot: null, material: 'ABS' })], slots }), { 0: '' });
});

test('what the printer reports wins over the saved roll', () => {
  assert.equal(slotDisagrees(slot(0)), null);
  assert.equal(slotDisagrees(slot(0, { type: 'PETG' })), 'material');
  assert.equal(slotDisagrees(slot(0, { type: '', color: null })), null, 'nothing reported');
  assert.equal(slotDisagrees(slot(0, { color: [0, 0, 255] })), 'color');
  assert.equal(slotDisagrees(slot(0, { type: 'PETG', ready: false })), null);
});

const page = `
  import { useEffect } from 'react';
  import { createRoot } from 'react-dom/client';
  import { ConfirmDialogHost } from './frontend/components/ConfirmDialog';
  import { PrintDialogHost } from './frontend/printing/PrintDialog';
  import { SliceDialogHost } from './frontend/dialogs/SliceDialog';
  import { PreviewDialogHost } from './frontend/dialogs/PreviewDialog';
  import i18n from './frontend/i18n';
  i18n.changeLanguage(new URLSearchParams(location.search).get('lang') || 'en');
  window.HubChrome = { snapshot: () => ({ user: { id: 'u', username: 'ana', role: 'admin', permissions: { claims: { 'spools:manage': 'all', 'print:start': 'all', 'print:direct': 'all' }, printers: 'all' } } }) };
  const printer = (id, status = 'idle') => ({ id, name: id, online: true, status, capabilities: { files: true } });
  window.PrinterDashboard = { list: () => [printer('sim'), printer('second', 'printing')] };
  window.LibraryBridge = { snapshot: () => ({ library: [{ id: 'c', name: 'clip.stl', kind: 'model' }, { id: 'h', name: 'hook.stl', kind: 'model' }], slicer: { printers: ['sim', 'second'] } }) };
  window.opened = []; window.PrinterFilesBridge = { openPrint: (...to) => opened.push(to) };
  window.sent = []; window.broken = []; addEventListener('error', (e) => broken.push(e.message));
  window.afterSave = null; window.failSpoolman = false; window.printOptions = null; window.lastStart = null; window.failSlice = '';
  const profiles = {
    sim: { processes: Array.from({ length: 9 }, (_, i) => '0.' + (i + 1) + 'mm @sim'), filaments: ['PLA @sim', 'PETG @sim'], imported: ['0.9mm @sim'], defaults: { process: '0.2mm @sim', filament: 'PLA @sim', bedType: 'cool' }, bedTypes: [{ label: 'Cool', value: 'cool' }, { label: 'Hot', value: 'hot' }] },
    second: { processes: ['Fine @second', 'Fast @second'], filaments: ['ABS @second'], defaults: { process: 'Fast @second', filament: 'ABS @second' } },
  };
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  window.fetch = async (url, { method = 'GET', body } = {}) => {
    if (method !== 'GET') sent.push([method, url, body && JSON.parse(body)]);
    if (url.endsWith('/dispatch')) { const now = lastStart; if (method === 'POST') lastStart = null; return json(method === 'POST' ? {} : now); }
    if (url.endsWith('/assignments') && afterSave) printOptions = afterSave;
    if (url.includes('/print-options')) return json(printOptions);
    if (url.startsWith('/api/slicer/profiles')) return json(profiles[new URL(url, location).searchParams.get('printerId')]);
    if (url.endsWith('/project')) return json([{ index: 0, color: '#f00', type: 'PLA', preset: 'Acme PLA' }, { index: 1, color: '#00f', type: 'PLA' }]);
    if (url.endsWith('/send')) return json({ ok: true, content: 'c1' });
    if (url.endsWith('/slice')) return failSlice ? json({ error: failSlice }, 500) : json({ id: 'out', name: 'test.gcode', kind: 'print', addedAt: 0, grams: 12, copies: 1, bedTemp: 40 });
    if (url === '/api/spoolman') return failSpoolman ? json({ error: 'x' }, 500) : json({ configured: true, spools: [{ id: 9, remaining_weight: 700, filament: { name: 'Blue', material: 'PLA', color_hex: '0000ff' } }] });
    return json({});
  };
  const open = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));
  window.openPrint = (options, extra = {}) => { printOptions = options; open('hub:open-print', { printerId: 'sim', printerName: 'Simulator', file: 'star.gcode', libraryItem: null, ...extra }); };
  window.openSlice = (name = 'test.stl', preferredPrinter) => open('hub:slice', { model: { id: 'm', name, kind: 'model', addedAt: 0 }, preferredPrinter });
  window.openPreview = () => open('hub:preview', { id: 'p', name: 'photo', imageUrl: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"/>' });
  // Last, so the dialogs are already listening: render() returns before they are.
  const Started = () => { useEffect(() => { window.started = true; }, []); return null; };
  createRoot(document.getElementById('root')).render(<><PrintDialogHost /><SliceDialogHost /><PreviewDialogHost /><ConfirmDialogHost /><Started /></>);
`;

const skip = process.env.CI || chrome ? false : 'Chrome not found';
test('printing and slicing dialogs in a browser', { skip, timeout: 90000 }, async (t) => {
  const script = esbuild.buildSync({
    stdin: { contents: page, resolveDir: path.join(__dirname, '..'), loader: 'tsx' },
    bundle: true, format: 'iife', jsx: 'automatic', write: false, define: { 'process.env.NODE_ENV': '"production"', 'import.meta.url': '"http://localhost/"' }, logLevel: 'error',
  }).outputFiles[0].text;
  const files = {
    '/': ['text/html', '<!doctype html><html data-theme="graphite"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/styles.css"><div id="root"></div><script src="/page.js"></script>'],
    '/page.js': ['text/javascript', script],
    '/styles.css': ['text/css', fs.readFileSync(path.join(__dirname, '../public/styles.css'))],
  };
  const server = http.createServer((req, res) => {
    const [type, body] = files[req.url.split('?')[0]] || ['text/plain', ''];
    res.writeHead(200, { 'Content-Type': type }).end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await startBrowser();
  t.after(async () => {
    await browser.stop();
    server.close();
  });
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => browser.send(method, params, sessionId);
  const run = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    assert.equal(exceptionDetails, undefined, `${expression}: ${exceptionDetails?.exception?.description}`);
    return result.value;
  };
  const settle = () => run('new Promise((r) => setTimeout(r, 200))');
  const press = async (element) => {
    const [x, y] = await run(`(() => { const e = ${element}; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await settle();
  };
  const escape = async () => {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await settle();
  };
  const button = (text) => `[...document.querySelectorAll('dialog[open] button')].findLast((b) => b.textContent.trim() === ${JSON.stringify(text)} && b.getClientRects().length)`;
  const select = (label) => `[...document.querySelectorAll('dialog[open] [data-select]')].find((b) => b.getAttribute('aria-label') === ${JSON.stringify(label)})`;
  const check = (label) => `[...document.querySelectorAll('dialog[open] .hub-check')].find((b) => b.textContent.includes(${JSON.stringify(label)}))`;
  const pick = async (label, text) => {
    await press(select(label));
    await press(`[...document.querySelectorAll(':popover-open [role=option]')].find((o) => o.textContent.includes(${JSON.stringify(text)}))`);
  };
  const titles = () => run(`[...document.querySelectorAll('dialog[open] h3')].map((h) => h.textContent)`);
  const reason = () => run(`document.querySelector('dialog[open] .dlg-reason')?.textContent ?? null`);
  const disabled = (text) => run(`${button(text)}.disabled`);
  const native = () => run(`document.querySelectorAll('dialog select, dialog [title]').length`);
  const open = async (call, { width = 1280, height = 800, query = '', before = '' } = {}) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
    await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/${query}` });
    for (let i = 0; i < 150 && !(await run('!!window.started')); i++) await new Promise((r) => setTimeout(r, 100));
    await run(`localStorage.clear(); ${before}; ${call}; 0`);
    for (let i = 0; i < 100 && !(await run(`!!document.querySelector('dialog[open]')`)); i++) await new Promise((r) => setTimeout(r, 50));
    await settle();
  };
  const shot = async (name) => {
    if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, name), Buffer.from((await send('Page.captureScreenshot', {})).data, 'base64'));
  };
  const footerVisible = () => run(`(() => { const f = document.querySelector('dialog[open] .dlg-actions').getBoundingClientRect(); return f.top >= 0 && f.bottom <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth; })()`);
  const print = (options, extra) => `openPrint(${JSON.stringify(options)}, ${JSON.stringify(extra || {})})`;
  const single = { colors: [color(0)], slots: [slot(0), slot(1, { roll: roll(2, { color: [0, 0, 255] }) })], options: optionList };
  const double = { ...single, colors: [color(0), color(1)] };

  const step = () => run(`document.querySelector('dialog[open] [aria-current=step]').textContent`);
  const visible = () => run(`document.querySelector('dialog[open] .wizard-stage:not([hidden])').innerText`);
  const alert = () => run(`document.querySelector('dialog[open] .err')?.textContent ?? null`);
  const next = () => press(button('Next'));

  await t.test('a print goes through its three steps and sends what was chosen', async () => {
    await open(print({ ...double, print: { estimate: '1h 5m 0s', grams: 20, thumb: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>' } }));
    assert.equal(await native(), 0);
    assert.equal(await step(), '1. Loaded filament');
    assert.match(await visible(), /This print needs:/);
    await shot('print-1.png');
    await next();
    assert.equal(await step(), '2. Colors');
    await pick('Slot for color 1', 'Slot 2');
    await pick('Slot for color 2', 'Slot 1');
    await shot('print-2.png');
    await next();
    assert.equal(await step(), '3. Review');
    const text = await visible();
    for (const shown of [/star\.gcode/, /1h 5m/, /20 g/, /Slot 2/, /490 g left/, /bed is clear/]) assert.match(text, shown);
    assert.equal(await run(`document.querySelectorAll('.print-review img').length`), 1);
    await press(check('Flow calibration'));
    await shot('print-3.png');
    assert.deepEqual(await run('sent'), []);
    await press(button('Start print'));
    assert.deepEqual(await run('sent'), [['POST', '/api/printers/sim/print', {
      file: 'star.gcode', confirmedShortages: [], confirmedRolls: { 0: 'r2', 1: 'r1' }, mapping: { 0: 1, 1: 0 }, leveling: true, flow: true,
    }]]);
    assert.deepEqual([await titles(), await run('location.hash')], [[], '#control/sim']);
  });

  await t.test('neither a double click nor Enter on an option starts a print', async () => {
    await open(print(single));
    await next();
    const [x, y] = await run(`(() => { const r = ${button('Next')}.getBoundingClientRect(); return [r.right - 20, r.y + r.height / 2]; })()`);
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
    await settle();
    assert.equal(await step(), '3. Review');
    await run(`document.querySelector('.wizard-stage:not([hidden]) input[type=checkbox]').focus()`);
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
    await settle();
    assert.deepEqual(await run('sent'), []);
    assert.deepEqual(await titles(), ['Print on Simulator']);
  });

  await t.test('after a finished print, the bed has to be said to be clear', async () => {
    await open(print({ ...single, finished: true }));
    await next();
    await next();
    await shot('print-finished.png');
    await press(button('Start print'));
    assert.match(await alert(), /bed is clear/);
    assert.deepEqual(await run('sent'), []);
    await press(check('the bed is clear'));
    assert.equal(await alert(), null);
    await press(button('Start print'));
    assert.equal((await run('sent')).at(-1)[2].bedClear, true);
  });

  await t.test('an approved request sends its own version and shortages', async () => {
    const options = { ...double, colors: [color(0, { grams: 600 }), color(1)] };
    await open(print(options, { queued: { id: 'q', version: 3, title: 'Vase' } }));
    await next();
    assert.match(await visible(), /needs 600 g/);
    await next();
    assert.match(await visible(), /Vase[^]*needs 600 g/);
    await press(button('Start print'));
    assert.deepEqual(await run('sent'), [
      ['POST', '/api/printers/sim/request-file', { id: 'q', version: 3 }],
      ['POST', '/api/printers/sim/print', {
        request: { id: 'q', version: 3 }, confirmedShortages: [{ slot: 0, rollId: 'r1', requiredGrams: 600, remainingGrams: 500 }],
        confirmedRolls: { 0: 'r1', 1: 'r2' }, mapping: { 0: 0, 1: 1 }, leveling: true, flow: false,
      }],
    ]);
  });

  await t.test('only what the person changed is asked about', async () => {
    await open(print(single));
    await escape();
    assert.deepEqual(await titles(), []);
    await open(print(single));
    await next();
    await pick('Slot for color 1', 'Slot 2');
    assert.match(await visible(), /color looks different/);
    await escape();
    assert.deepEqual(await titles(), ['Print on Simulator', 'Discard changes?']);
    await press(button('Keep editing'));
    await pick('Slot for color 1', 'Slot 1');
    await escape();
    assert.deepEqual(await titles(), []);
  });

  await t.test('rolls picked in the first step are saved on leaving it, and the colors follow', async () => {
    const blue = roll(9, { id: 'new', color: [0, 0, 255] });
    await open(print(single), { before: `afterSave = ${JSON.stringify({ ...single, slots: [slot(0, { roll: blue }), single.slots[1]] })}` });
    await pick('Roll for slot 1', 'Blue');
    assert.match(await visible(), /#9 · PLA/);
    await escape();
    assert.equal((await titles()).at(-1), 'Discard changes?');
    await press(button('Keep editing'));
    assert.deepEqual(await run('sent'), []);
    await next();
    assert.deepEqual(await run('sent'), [['POST', '/api/spools/assignments', { printerId: 'sim', assignments: [{ slot: 0, expectedRollId: 'r1', spoolmanId: 9 }] }]]);
    assert.equal(await step(), '2. Colors');
    await next();
    await press(button('Start print'));
    assert.deepEqual((await run('sent')).at(-1)[2].confirmedRolls, { 0: 'new' });
  });

  await t.test('one roll can’t be in two slots', async () => {
    await open(print(single));
    await pick('Roll for slot 1', 'Blue');
    await pick('Roll for slot 2', 'Blue');
    await next();
    assert.equal(await step(), '1. Loaded filament');
    assert.match(await alert(), /more than one slot/);
    assert.deepEqual(await run('sent'), []);
  });

  await t.test('the printer’s report comes before the saved roll, and the saved ones stand in for it', async () => {
    const swapped = { ...single, slots: [slot(0, { type: 'PETG', color: [0, 255, 0] }), slot(1, { ready: false, roll: null })] };
    await open(print(swapped));
    assert.match(await visible(), /reports PETG here, but the saved roll was PLA/);
    assert.equal(await run(`!!${select('Roll for slot 2')}`), false, 'an empty slot has nothing to choose');
    await shot('print-swapped.png');
    await next();
    await next();
    assert.equal(await step(), '2. Colors');
    assert.match(await alert(), /slot of color 1/);
    await open(print({ ...single, reported: false }), { before: 'failSpoolman = true' });
    assert.match(await visible(), /didn’t say what is loaded/);
    assert.match(await visible(), /Spoolman is unavailable/);
  });

  await t.test('the dialog follows the printer by itself and keeps what was chosen', async () => {
    const wait = () => run('new Promise((r) => setTimeout(r, 5400))');
    const change = (slots) => run(`printOptions = ${JSON.stringify({ ...single, slots })}; 0`);
    await open(print(single));
    assert.equal(await run(`!!${button('Refresh')}`), false);
    await pick('Roll for slot 1', 'Blue');
    await change([single.slots[0], slot(1, { type: 'PETG', color: [0, 255, 0] })]);
    await wait();
    assert.match(await visible(), /reports PETG here/);
    assert.match(await visible(), /#9 · PLA/, 'the roll picked is still there');
    assert.equal(await alert(), null, 'the first step just shows it');
    await run('printOptions = null; 0'); // no useful answer
    await open(print(single));
    await next();
    await pick('Slot for color 1', 'Slot 2');
    await next();
    await change([slot(0, { color: [250, 0, 0] }), single.slots[1]]);
    await wait();
    assert.equal(await alert(), null, 'a slot this print doesn’t use');
    await change([single.slots[0], slot(1, { ready: false })]);
    await wait();
    assert.match(await alert(), /loaded in the printer changed/);
    assert.match(await visible(), /Slot 2/, 'the choice isn’t changed behind their back');
    await press(button('Start print'));
    assert.equal(await step(), '2. Colors');
    assert.deepEqual(await run('sent'), []);
  });

  await t.test('an unconfirmed start blocks the next one until someone answers', async () => {
    await open(print(single), { before: `lastStart = { id: 's', fileName: 'old.gcode', by: 'bia', at: Date.now() }` });
    await next();
    await next();
    await press(button('Start print'));
    assert.match(await alert(), /last start/);
    await shot('unconfirmed.png');
    await press(button('No, it didn’t start'));
    assert.deepEqual(await run('sent'), [['POST', '/api/printers/sim/dispatch', { id: 's', started: false }]]);
    await press(button('Start print'));
    assert.equal((await run('sent')).at(-1)[1], '/api/printers/sim/print');
  });

  const defaults = {
    infillPattern: '', topLayers: '', bottomLayers: '', seam: '', ironing: '', fuzzySkin: '', supportAngle: '', brimWidth: '', skirtLoops: '', vase: false,
  };
  await t.test('slicing sends the same request, and the choices are remembered', async () => {
    await open('openSlice()');
    assert.equal(await native(), 0);
    await shot('slice.png');
    await press(select('Quality'));
    assert.equal(await run(`document.querySelector(':popover-open .picker-group').textContent`), 'Imported');
    assert.equal(await run(`!!document.querySelector(':popover-open input[type=search]')`), true);
    await escape();
    await pick('Quality', '0.4mm');
    await pick('Build plate', 'Hot');
    await pick('Supports', 'Tree');
    await pick('Add another model to the plate', 'clip.stl');
    await press(check('Brim'));
    await press(button('Strength'));
    await pick('Infill pattern', 'Gyroid');
    await press(button('Support'));
    await pick('Supports start from', 'Build plate only');
    await press(button('Slice'));
    assert.deepEqual(await run('sent'), [['POST', '/api/library/m/slice', {
      printerId: 'sim', process: '0.4mm @sim', filament: 'PLA @sim', bedType: 'hot', copies: 1, extras: [{ id: 'c', copies: 1 }], orient: false,
      options: { infill: 15, supports: 'tree', brim: true, walls: 2, ...defaults, infillPattern: 'gyroid', supportBuildPlateOnly: true },
    }]]);
    assert.deepEqual(await run('JSON.parse(localStorage.lastSlice)'), {
      printerId: 'sim', copies: 1, infill: 15, supports: 'tree', brim: true, walls: 2, orient: false, more: { infillPattern: 'gyroid', supportWhere: 'plate' },
      byPrinter: { sim: { process: '0.4mm @sim', filament: 'PLA @sim', bedType: 'hot' } },
    });
    await shot('sliced.png');
    await press(button('Send & print…'));
    assert.deepEqual([(await run('sent')).at(-1), await run('opened')], [['POST', '/api/library/out/send', { printerId: 'sim' }], [['sim', 'test.gcode', { id: 'out', content: 'c1' }]]]);
    await run('openSlice()'); // opened again, with what was remembered
    await settle();
    assert.equal(await run(`${select('Quality')}.textContent`), '0.4mm');
    await escape();
    assert.deepEqual(await titles(), []);
  });

  await t.test('another printer brings its own profiles, and it asks before discarding', async () => {
    await open('openSlice()');
    await pick('Printer', 'second');
    assert.deepEqual(await run(`['Quality', 'Filament'].map((name) => [...document.querySelectorAll('[data-select]')].find((b) => b.getAttribute('aria-label') === name).textContent)`), ['Fast', 'ABS']);
    await escape();
    assert.equal((await titles()).at(-1), 'Discard changes?');
    await press(button('Keep editing'));
    await press(button('Slice'));
    assert.deepEqual(await run('sent[0][2]'), {
      printerId: 'second', process: 'Fast @second', filament: 'ABS @second', copies: 1, orient: false, options: { infill: 15, supports: 'off', brim: false, walls: 2, ...defaults },
    });
    assert.equal(await disabled('Send & print…'), true); // it's printing
    assert.match(await reason(), /can’t take a print now/);
  });

  await t.test('a project fills itself in without counting as a change', async () => {
    await open(`openSlice('two.3mf')`, { before: `localStorage.lastSlice = JSON.stringify({ copies: 4 })` });
    assert.match(await run(`document.querySelector('.sd-project').textContent`), /Colors from this project/);
    await escape();
    assert.deepEqual(await titles(), []);
    await open('openSlice()', { before: `failSlice = 'The slicer broke'` });
    await press(button('Slice'));
    assert.match(await run(`document.querySelector('.print-note[data-tone=danger]').textContent`), /The slicer broke/);
    await pick('Add another model to the plate', 'clip.stl');
    await run(`(() => { const i = document.querySelector('.sd-plate-row input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '64'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await settle();
    assert.equal(await disabled('Slice'), true);
    assert.match(await reason(), /At most 64/);
  });

  await t.test('on a phone the main button stays in view', async () => {
    const phone = { width: 390, height: 700, query: '?lang=pt-BR' };
    await open(print(double), phone);
    assert.equal(await footerVisible(), true);
    await shot('phone-print.png');
    await press(button('Próxima'));
    await shot('phone-print-2.png');
    await press(button('Próxima'));
    assert.equal(await footerVisible(), true);
    await shot('phone-print-3.png');
    await open('openSlice()', phone);
    assert.equal(await footerVisible(), true);
    await shot('phone-slice.png');
  });

  await t.test('the preview has the standard header and never asks', async () => {
    await open('openPreview()');
    assert.deepEqual(await titles(), ['photo']);
    assert.equal(await native(), 0);
    await shot('preview.png');
    await press(`document.querySelector('[data-modal-close]')`);
    assert.deepEqual([await titles(), await run('broken')], [[], []]);
  });
});
