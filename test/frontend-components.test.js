const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const esbuild = require('esbuild');

const entry = path.join(__dirname, '..', 'frontend', 'test-entry.tsx');
const output = esbuild.buildSync({
  entryPoints: [entry],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['react', 'react-dom', 'react-dom/server'],
  write: false,
});
const componentModule = new Module(path.join(__dirname, 'frontend-components.cjs'), module);
componentModule.filename = path.join(__dirname, 'frontend-components.cjs');
componentModule.paths = module.paths;
componentModule._compile(output.outputFiles[0].text, componentModule.filename);
const {
  renderRequest,
  renderActivity,
  renderExpenseDialog,
  renderAtoms,
  renderTimelapses,
  renderTimelapse,
  renderPrinter,
  renderSlot,
  renderPrinterFiles,
} = componentModule.exports;

// Components ask the signed-in user what they may do.
const signedIn = (role, render) => {
  const before = global.window;
  global.window = { ...before, HubChrome: { snapshot: () => ({ user: { id: 'u', username: 'u', role } }) } };
  try {
    return render();
  } finally {
    if (before) global.window = before;
    else delete global.window;
  }
};

test('request cards show available G-code estimates', () => {
  const item = {
    id: 'request',
    ownerId: 'owner',
    title: 'Part',
    notes: '',
    status: 'pending',
    fileName: 'part.gcode',
    version: 1,
    createdAt: 0,
    estimate: '2h 5m',
    material: 'PLA',
    grams: 15.7,
  };
  const html = renderRequest(item, { id: 'owner', role: 'member', username: 'owner' });
  assert.match(html, /2h 5m/);
  assert.match(html, /PLA/);
  assert.match(html, /15.7 g/);
});

test('request components expose actions according to role and ownership', () => {
  const item = {
    id: 'request',
    ownerId: 'owner',
    title: '<unsafe>',
    notes: 'A short description',
    status: 'pending',
    fileName: 'part.stl',
    version: 1,
    createdAt: 0,
    decisionReason: null,
  };
  const owner = renderRequest(item, { id: 'owner', role: 'member', username: 'owner' });
  assert.match(owner, /Cancel request/);
  assert.match(owner, /Submit new version/);
  assert.match(owner, /class="request-replace-actions"[\s\S]*Cancel request[\s\S]*Submit new version/);
  assert.doesNotMatch(owner, /aria-label="Approve request"/);
  assert.match(owner, /&lt;unsafe&gt;/);
  const operator = renderRequest({ ...item, ownerName: 'Ana Lima' }, { id: 'operator', role: 'operator', username: 'operator' });
  assert.match(operator, /aria-label="Approve request"/);
  assert.match(operator, /aria-label="Reject request"/);
  assert.match(operator, /aria-expanded="false" aria-controls="request-details-request"/);
  assert.match(operator, /id="request-details-request" hidden=""/);
  assert.match(operator, /aria-label="Open 3D preview of part\.stl"/);
  assert.ok(operator.indexOf('A short description') < operator.indexOf('id="request-details-request" hidden'));
  assert.match(operator, /class="request-model-name">part\.stl/);
  // The first line, as in the print queue but for the status: title, who asked, then the actions.
  assert.match(operator, /card-head.*hub-badge.*In review.*request-title.*by .*Ana Lima.*Approve request.*Reject request.*card-body/s);
  assert.doesNotMatch(operator, /request-expand-icon/);
  assert.doesNotMatch(operator, /Request details/);
  assert.doesNotMatch(operator, /Cancel request/);
});

test('statement rows expand to read-only payment and purchase details', () => {
  const { renderEntryDetails } = componentModule.exports;
  const payment = {
    id: 'pay1',
    username: 'Ana',
    kind: 'payment',
    cents: -100,
    description: 'Paid',
    createdAt: 1,
    detail: { type: 'payment', actor: 'Admin', recipient: 'Bob', number: 2, due: '2026-12-01', label: 'Printer X' },
  };
  const purchase = {
    id: 'transfer:1',
    kind: 'transfer',
    description: 'Printer X',
    createdAt: 1,
    cents: 100,
    detail: {
      type: 'transfer',
      movement: {
        kind: 'printer',
        quantity: 10000,
        label: 'Printer X',
        mode: 'pending',
        buyerName: 'Ana',
        sellerName: 'Bob',
        created: 1,
        snapshot: [],
        installments: [{ number: 1, due: '2026-12-01', cents: 100 }],
      },
    },
  };
  for (const row of [payment, purchase]) {
    assert.match(renderActivity([row], 0, false), /aria-expanded="false"/);
    const panel = renderEntryDetails(row);
    for (const text of ['Ana', 'Bob', 'Printer X', '2026-12-01']) assert.ok(panel.includes(text));
    assert.doesNotMatch(panel, /<button/);
  }
  const transferPanel = renderEntryDetails(purchase);
  assert.match(transferPanel, /<table class="table asset-installments"/);
  assert.match(transferPanel, />Due</);
  assert.match(transferPanel, />Pending</);
});

test('the request list counts each status and shows ten per page', () => {
  const user = { id: 'u', username: 'u', role: 'admin' };
  const request = (n, extra) => ({ id: `r${n}`, ownerId: 'o', ownerName: 'Ana', title: `Part ${n}`, notes: '', status: 'pending',
    fileName: 'a.stl', version: 1, createdAt: 0, decisionReason: null, queued: false, ...extra });
  const items = Array.from({ length: 12 }, (_, n) => request(n, n < 9 ? {} : { status: 'approved', queued: n < 11, printOutcome: n === 11 ? 'completed' : null }));
  const html = componentModule.exports.renderRequestList(items, user);
  assert.equal(html.match(/class="card request-card"|request-card"/g).length, 10);
  const count = (name, number) => `>${name}</span></span><span class="select-trailing">${number}<`;
  const listed = html.slice(html.indexOf('role="listbox"'), html.indexOf('id="request-list"'));
  assert.match(listed, new RegExp([['All requests', 12], ['In review', 9], ['In the queue', 2], ['Printed', 1]]
    .map(([name, number]) => count(name, number)).join('.*')));
  assert.doesNotMatch(listed, /Rejected/);
  assert.doesNotMatch(html, /12 results/); // the filter already says it
  assert.doesNotMatch(html, /filter-toggle|filter-chip/); // the one select is always in sight
  assert.match(html, /aria-label="Request pages"/);
  assert.doesNotMatch(componentModule.exports.renderRequestList(items.slice(0, 10), user), /aria-label="Request pages"/);
  assert.match(componentModule.exports.renderRequestList([], user), /No requests yet/);
});

test('statement components render escaped entries and pagination controls', () => {
  const html = renderActivity(
    [{ id: 'entry-1', kind: 'payment', description: '<unsafe>', cents: -100, createdAt: 0 }],
    0,
    false
  );
  assert.match(html, /&lt;unsafe&gt;/);
  assert.doesNotMatch(html, /entry-1/); // IDs are only in the details
  assert.match(html, /Payment/);
  assert.match(html, /Page 1/);
  assert.match(html, /disabled/);
  const header = html.match(/<thead[^>]*>[\s\S]*?<\/thead>/)[0];
  assert.match(header, /<th[^>]*>Date<\/th><th[^>]*>Source<\/th><th[^>]*>Description<\/th><th[^>]*>Amount<\/th>/);
  assert.match(html, /<colgroup><col style="width:190px"\/><col style="width:140px"\/>/);
  assert.match(html, /<tr class="finance-entry-row"/);
  const ascending = renderActivity(
    [{ id: 'entry-1', kind: 'payment', description: 'Paid', cents: -100, createdAt: 0 }],
    0,
    false,
    { by: 'createdAt', desc: false }
  );
  const descending = renderActivity(
    [{ id: 'entry-1', kind: 'payment', description: 'Paid', cents: -100, createdAt: 0 }],
    0,
    false,
    { by: 'createdAt', desc: true }
  );
  assert.match(ascending, /<th aria-sort="ascending"><button[^>]*>Date<span aria-hidden="true">↓</);
  assert.match(descending, /<th aria-sort="descending"><button[^>]*>Date<span aria-hidden="true">↑</);
  const expense = renderActivity(
    [{ id: 'expense:test', kind: 'expense', description: 'Repair', createdAt: 0, cents: 200, detail: {} }],
    0,
    false
  );
  assert.match(expense, /aria-expanded="false"/);
  assert.match(expense, /Repair/);
  assert.match(expense, /class="finance-debit">-.*2\.00/);
  assert.match(html, /class="finance-credit">\+.*1\.00/);
  const reversed = (cents) =>
    renderActivity([{ id: 'r', kind: 'reversal', description: 'Refund', createdAt: 0, cents }], 0, false);
  assert.match(reversed(-100), /class="finance-credit">\+.*1\.00/);
  assert.match(reversed(100), /class="finance-debit">-.*1\.00/);
  assert.doesNotMatch(reversed(0), /finance-credit|finance-debit|-R\$/);
  assert.match(renderActivity([], 10, true), /Page 2/);
});

test('finance rows reserve two text lines before expanding', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'styles.css'), 'utf8');
  assert.match(css, /\.finance-table tbody \.finance-entry-row \{ min-height: calc\(2\.9em \+ 2 \* var\(--row-pad\)\); \}/);
  assert.match(css, /\.finance-table tbody \.finance-entry-row \{ height: calc\(2\.9em \+ 2 \* var\(--row-pad\)\); \}/);
});

test('expense form renders its member table and payer selector', () => {
  const html = renderExpenseDialog([{ id: 'member-1', username: 'alice', role: 'member' }]);
  assert.match(html, /Shared expense/);
  assert.match(html, /Member name/);
  assert.match(html, /Computed value/);
  assert.match(html, /Weight for alice/);
  assert.match(html, /name="paidBy"/);
});

test('atomic components compose semantic elements and preserve attributes', () => {
  const html = renderAtoms();
  assert.match(html, /<section aria-label="Example" class="panel sample">/);
  assert.match(html, /<h3>Title<\/h3>/);
  assert.match(html, /<article class="item">/);
  assert.match(html, /type="button" class="btn primary small"/);
});

test('timelapses are not said to be missing before the list arrives', () => {
  const html = renderTimelapses();
  assert.match(html, /<h2[^>]*>Timelapses/);
  assert.match(html, /Loading…/);
  assert.doesNotMatch(html, /No timelapses yet/);
});

test('a timelapse says how its print ended only when it matters', () => {
  const card = (change) => renderTimelapse({ id: 'a b', file: 'vase.gcode', status: 'ready', printerName: 'Ada', startedAt: 1, seconds: 8.8, size: 2048, ...change });
  const done = card({ outcome: 'completed' });
  assert.match(done, /aria-label="Play vase\.gcode"/);
  assert.match(done, /href="\/api\/timelapses\/a%20b\/video\?download"/);
  assert.match(done, /Ada · 9 s · 2 KB/);
  assert.doesNotMatch(done, /hub-badge|title=/);
  assert.match(card({ outcome: 'stopped' }), /data-tone="neutral">Print: Stopped/);
  assert.match(card({ outcome: 'failed' }), /data-tone="danger">Print: Failed/);
  const recording = card({ status: 'recording', frames: 1, outcome: null });
  assert.match(recording, /data-tone="info">Recording/);
  assert.match(recording, /1 frame</);
  assert.doesNotMatch(recording, /Play vase|download/);
});

test('printer card renders simulated job status and actions', () => {
  global.window = { PrinterDashboard: { recording: () => false } };
  try {
    const html = renderPrinter({ id: 'op', role: 'operator', username: 'op' });
    assert.match(html, /Simulated printer/);
    assert.match(html, /part.gcode/);
    assert.match(html, /35%/);
    assert.match(html, />Pause</);
    assert.match(html, />Cancel</);
  } finally {
    delete global.window;
  }
});

test('power, light and controls keep their order in every state, and the light needs a printer that is on', () => {
  global.window = { PrinterDashboard: { recording: () => false } };
  try {
    const admin = { id: 'a', role: 'admin', username: 'a' };
    const render = (state, on = true) =>
      renderPrinter(admin, {
        light: true, capabilities: { pause: true, resume: true, cancel: true, files: true, light: true },
        power: { on, active: false, scheduled: false, error: null }, ...state,
      });
    const order = (html) => html.match(/device-btn act-\w+/g).map((c) => c.split('act-')[1]);
    const light = (html) => /<button[^>]*act-light[^>]*>/.exec(html)[0];
    for (const status of ['idle', 'preparing', 'heating', 'printing', 'paused', 'completed', 'error']) {
      const html = render({ status });
      assert.deepEqual(order(html), ['power', 'light', 'controls'], status);
      assert.ok(html.indexOf('device-actions') < html.indexOf('class="actions"'), status);
      assert.match(light(html), /aria-checked="true"/);
      assert.doesNotMatch(light(html), /disabled/);
    }
    for (const html of [render({ status: 'offline', online: false }), render({ status: 'offline', online: false, light: null }, false), render({ status: 'idle' }, false)]) {
      assert.deepEqual(order(html), ['power', 'light', 'controls']);
      assert.match(light(html), /aria-checked="false"/);
      assert.match(light(html), /disabled=""/);
    }
    assert.doesNotMatch(render({ capabilities: {} }), /act-light/);
  } finally {
    delete global.window;
  }
});

test('print options explain each slot problem independently', () => {
  const empty = componentModule.exports.renderSlotProblem('PLA', false, 'PLA');
  assert.match(empty, /printer reports that this slot is empty/);
  assert.doesNotMatch(empty, /registered roll material is missing|registered roll is/);
  const missing = componentModule.exports.renderSlotProblem(null, true, 'PLA');
  assert.match(missing, /No roll is registered/);
  const unknown = componentModule.exports.renderSlotProblem('', true, 'PLA');
  assert.match(unknown, /material is missing or not recognized/);
  const mismatch = componentModule.exports.renderSlotProblem('PETG', true, 'PLA');
  assert.match(mismatch, /registered roll is PETG, but the file requires PLA/);
  const deviceMismatch = componentModule.exports.renderSlotProblem('PLA', true, 'PETG');
  assert.match(deviceMismatch, /printer reports PETG in this slot/);
  assert.doesNotMatch(deviceMismatch, /registered roll material is missing/);
});

test('the file browser opens in the library, with uploads and sending', () => {
  const html = signedIn('admin', renderPrinterFiles);
  assert.match(html, /Browse files.*Simulator/);
  assert.match(html, /On the printer/);
  assert.match(html, /aria-pressed="true"[^>]*><span class="fx-label"><svg[^>]*><path[^>]*><\/path><\/svg>In the library/);
  assert.match(html, /Upload files/);
  assert.match(html, /Only send/);
  assert.match(html, /Send and print/);
  // Without the permission to print files that aren't requests.
  const sends = signedIn('operator', renderPrinterFiles);
  assert.match(sends, /Only send/);
  assert.doesNotMatch(sends, /Send and print|Print…/);
});

test('the printer card offers to print only to those who may without a request', () => {
  global.window = { PrinterDashboard: { recording: () => false } };
  try {
    const card = (role) =>
      renderPrinter({ id: 'x', role, username: 'x' }, { status: 'idle', job: null, capabilities: { files: true } });
    assert.match(card('admin'), />Start print…</);
    assert.match(card('operator'), />Browse files</);
    assert.doesNotMatch(card('operator'), /Start print…/);
  } finally {
    delete global.window;
  }
});

test('job log filters and totals preserve completed and failed job accounting', () => {
  const { filterJobs, summarizeJobs } = componentModule.exports;
  const base = {
    printerId: 'sim',
    printerName: 'Simulator',
    file: 'part.gcode',
    item: 'Part',
    startedAt: Date.now(),
    quantity: 2,
    printSeconds: 3600,
    grams: 20,
  };
  const jobs = [
    { ...base, id: '1', outcome: 'completed' },
    { ...base, id: '2', item: 'part', outcome: 'failed', quantity: 3 },
    { ...base, id: '3', outcome: 'printing', quantity: 5 },
    { ...base, id: '4', printerId: 'other', item: 'Other', file: 'other.gcode', outcome: 'completed' },
  ];
  const tests = [{ ...jobs[0], id: 'a', test: true }, { ...jobs[0], id: 'b' }];
  assert.deepEqual(['', 'only', 'none'].map((which) => filterJobs(tests, 'all', '', '', which).map((job) => job.id).join('')), ['ab', 'a', 'b']);
  const list = filterJobs(jobs, 'all', 'sim', 'PART');
  assert.equal(list.length, 3);
  const totals = summarizeJobs(list);
  assert.equal(totals.items, 2);
  assert.equal(totals.plates, 1);
  assert.equal(totals.seconds, 7200);
  assert.equal(totals.rate, '50%');
  assert.equal(totals.rows.length, 1);
  assert.equal(totals.rows[0].failed, 1);
  assert.equal(totals.rows[0].grams, 40);
});

test('past print dialog offers the original fields and simulated printer', () => {
  const html = componentModule.exports.renderPastPrintDialog();
  assert.match(html, /Add past prints/);
  assert.match(html, /Items per plate/);
  assert.match(html, /Hours per plate/);
  assert.match(html, /Simulator/);
});

test('library filters nested folders, tags and search without mixing unfiled items', () => {
  const { selectItems, sliceSummary } = componentModule.exports;
  const files = [
    { id: 'a', name: 'bracket.stl', folder: 'Parts/Brackets', tags: ['PLA', 'Gift'] },
    { id: 'b', name: 'case.stl', folder: 'Parts', tags: ['PETG'] },
    { id: 'c', name: 'bracket.gcode', tags: ['PLA'] },
  ];
  assert.deepEqual(
    selectItems(files, 'Parts', new Set(['pla']), 'bracket').map((item) => item.id),
    ['a']
  );
  assert.match(
    sliceSummary({ sliceSettings: { process: 'Fine @ Printer', options: { infill: 15, brim: true } } }),
    /Fine, 15% infill, brim/
  );
});

test('renaming, moving and tagging a file each have a dialog with only their own fields', () => {
  const { rename, move, tag, folder } = componentModule.exports.renderLibraryDialogs();
  assert.match(rename, /Rename file/);
  assert.match(rename, /name="name"[^>]*value="model"/);
  assert.match(rename, /\.stl/);
  assert.doesNotMatch(rename, /name="tags"|type="search"/);
  assert.match(move, /Move file/);
  assert.match(move, /type="search"/);
  assert.doesNotMatch(move, /name="tags"|name="name"/);
  assert.match(tag, /Tag file/);
  assert.match(tag, /name="tags"[^>]*value="PLA"/);
  assert.doesNotMatch(tag, /type="search"|name="name"/);
  assert.match(folder, /Inside Parts/);
});

test('library does not enable sending a file to an incompatible simulated printer', () => {
  assert.doesNotMatch(
    signedIn('viewer', () => componentModule.exports.renderLibraryRow()),
    />Print…<|Delete/
  );
  const html = signedIn('admin', () => componentModule.exports.renderLibraryRow());
  assert.match(html, /aria-disabled="true"[^>]*>Print/);
  const sends = signedIn('operator', () => componentModule.exports.renderLibraryRow());
  assert.match(sends, /aria-disabled="true"[^>]*>Send to printer…/);
  assert.doesNotMatch(sends, />Print…</);
  const send = {
    item: { id: 'one', name: 'part.gcode', addedAt: 0, fits: { sim: { ok: false, reason: 'no' } } },
    printers: [{ id: 'sim', name: 'Simulator', online: true, status: 'idle', capabilities: { files: true } }],
  };
  const dialog = signedIn('admin', () => componentModule.exports.renderSend(send));
  assert.doesNotMatch(signedIn('operator', () => componentModule.exports.renderSend(send)), />Print…</);
  assert.match(dialog, /type="radio"[^>]*disabled=""/);
  assert.match(dialog, /sliced for another printer/);
  assert.match(dialog, /disabled=""[^>]*>Only send/);
  assert.match(dialog, /disabled=""[^>]*>Print/);
});

test('printer control locks movement during simulated printing and for read-only users', () => {
  const printing = componentModule.exports.renderControlPanels('printing', false);
  assert.match(printing, /Movement is locked while a print is running/);
  assert.match(printing, /aria-label="Y plus" aria-disabled="true"/);
  assert.match(printing, /disabled="" aria-label="Z up"/);
  assert.match(printing, /Nozzle target/);
  assert.match(printing, /max="280"/);
  const viewer = componentModule.exports.renderControlPanels('idle', true);
  assert.match(viewer, /aria-label="Y plus" aria-disabled="true"/);
  assert.doesNotMatch(viewer, /New roll/);
  const operator = componentModule.exports.renderControlPanels('idle', false);
  assert.match(operator, /aria-label="Y plus" aria-disabled="false"/);
  assert.match(operator, /New roll/);
});

test('the version opens its release, except in a development build', () => {
  const { renderStatusLine, renderHeader } = componentModule.exports;
  assert.match(
    renderStatusLine({ hub: { version: '1.2.0' } }),
    /href="https:\/\/github\.com\/kindingerlek\/printer-guild\/releases\/tag\/v1\.2\.0"[^>]*target="_blank"/
  );
  assert.doesNotMatch(renderStatusLine({ hub: { development: { branch: 'dev', worktree: '/x' } } }), /releases\/tag/);
  assert.doesNotMatch(renderHeader('admin', 'printers'), /v1\.0/);
});

test('control page tabs name their section and keep one tab in the focus order', () => {
  const html = componentModule.exports.renderControlTabs('filament');
  assert.match(html, /role="tablist" aria-label="Printer controls"/);
  assert.match(html, /id="ctl-tab-filament"[^>]*aria-selected="true" aria-controls="ctl-section-filament" tabindex="0"/i);
  assert.match(html, /id="ctl-tab-move"[^>]*aria-selected="false" aria-controls="ctl-section-move" tabindex="-1"/i);
});

test('printer settings form preserves stored secret without exposing it', () => {
  const html = componentModule.exports.renderPrinterSettingsDialog();
  assert.match(html, /Edit Simulator/);
  assert.match(html, /Saved — leave empty to keep it/);
  assert.match(html, /type="password"/);
  assert.match(html, /Test connection/);
});

test('roll dialog waits for Spoolman before offering a roll choice', () => {
  const html = componentModule.exports.renderRollDialog();
  assert.match(html, /Loaded into Simulator/);
  assert.match(html, /Checking Spoolman/);
  assert.doesNotMatch(html, /name="capacity"/);
});

test('Home Assistant settings hide the password and lock when set by the container', () => {
  const settings = { enabled: true, url: 'mqtt://broker:1883', username: 'hub', passwordSet: true, prefix: 'homeassistant', base: 'printer-hub', hubUrl: '', controls: false };
  const render = (managed, status) => signedIn('admin', () => componentModule.exports.renderHomeAssistant({ managed, settings, status }));
  const open = render(false, { state: 'error', error: 'The broker did not answer' });
  assert.match(open, /Not connected/);
  assert.match(open, /The broker did not answer/);
  assert.match(open, /placeholder="Saved. Leave blank to keep it"/);
  assert.match(open, /Test connection/);
  const locked = render(true, { state: 'connected', error: null });
  assert.match(locked, /HA_MQTT_URL/);
  assert.doesNotMatch(locked, /type="submit"/);
});

test('Home Assistant and shared plate messages from the server are translated', () => {
  const pt = require('../locales/pt-BR.json'),
    en = require('../locales/en.json');
  const source = fs.readFileSync(path.join(__dirname, '../lib/homeassistant-settings.js'), 'utf8');
  const messages = [...source.matchAll(/(?:fail\(|return )(?:'([^']+ [^']+)'|"([^"]+ [^"]+)")/g)].map((m) => m[1] || m[2]);
  assert.ok(messages.length >= 14, String(messages.length));
  for (const text of messages) assert.ok(pt[text] && en[text], text);
});

test('slicing dialog offers the other models of the library for the same plate', () => {
  const library = [
    { id: 'm', name: 'test.stl', kind: 'model' },
    { id: 'c', name: 'clip.stl', kind: 'model', access: 'use', ownerName: 'ana' },
    { id: 'g', name: 'clip.gcode', kind: 'print' },
  ];
  global.window = {
    PrinterDashboard: { list: () => [{ id: 'sim', name: 'Simulator', online: true, status: 'idle' }] },
    LibraryBridge: { snapshot: () => ({ library, slicer: { printers: ['sim'] } }) },
  };
  global.localStorage = { getItem: () => null };
  try {
    const html = componentModule.exports.renderSliceDialog();
    assert.match(html, /Also on this plate/);
    assert.match(html, /role="option"[^>]*><span class="select-text"><span>clip.stl<\/span><small>ana<\/small>/);
    assert.doesNotMatch(html, /clip.gcode/);
  } finally {
    delete global.window;
    delete global.localStorage;
  }
});

test('slicing dialog presents basic and advanced settings for simulated printer', () => {
  global.window = {
    PrinterDashboard: {
      list: () => [{ id: 'sim', name: 'Simulator', online: true, status: 'idle', capabilities: { files: true } }],
    },
    LibraryBridge: { snapshot: () => ({ slicer: { printers: ['sim'] } }) },
  };
  global.localStorage = { getItem: () => null };
  try {
    const html = componentModule.exports.renderSliceDialog();
    assert.match(html, /Slice test.stl/);
    assert.match(html, /Simulator/);
    assert.match(html, /Infill pattern/);
    assert.match(html, /Vase mode/);
  } finally {
    delete global.window;
    delete global.localStorage;
  }
});

test('React header reflects role and selected section', () => {
  const admin = componentModule.exports.renderHeader('admin', 'settings');
  assert.match(admin, /class="menu-trigger" href="#settings" aria-current="true"/);
  assert.doesNotMatch(admin, /class="(conn|summary)/); // in the status bar
  assert.match(admin, /alex/);
  const member = componentModule.exports.renderHeader('member', 'printers');
  assert.doesNotMatch(member, /href="#settings"/);
  assert.match(member, /class="menu-trigger" href="#printers" aria-current="true"/);
});

test('upload progress is rendered from React state', () => {
  const html = componentModule.exports.renderUploadProgress();
  assert.match(html, /width:42%/);
  assert.match(html, /Uploading model\.stl… 42%/);
});

test('camera crop frame respects letterboxing and invalid media sizes', () => {
  const { frameBounds } = componentModule.exports;
  assert.deepEqual(frameBounds(1920, 1080, 400, 400), { x: 0, y: 87.5, w: 400, h: 225 });
  assert.equal(frameBounds(0, 1080, 400, 400), null);
});

test('React application owns navigation and renders the active view', () => {
  global.window = {
    HubChrome: {
      snapshot: () => ({ user: { id: 'a', username: 'alex', role: 'admin' }, hub: null, slicer: null, live: false }),
    },
    PrinterDashboard: { list: () => [], recording: () => false },
    ControlBridge: { spools: () => [] },
    LibraryBridge: { snapshot: () => ({ library: [], folders: [], slicer: { available: false, printers: [] } }) },
  };
  global.location = { hash: '#jobs' };
  global.localStorage = { getItem: () => null };
  global.document = { body: { dataset: { role: 'admin' } } };
  try {
    const html = componentModule.exports.renderApp();
    assert.match(html, /class="menu-trigger" href="#printers"><svg.*?<\/svg>Production/);
    assert.match(html, /class="menu-trigger" href="#library"><svg.*?<\/svg>Library/);
    assert.match(html, /data-menu-trigger="management" aria-expanded="false" aria-current="true"/);
    assert.match(html, /data-view="jobs"><div id="fork-jobs"/);
    assert.match(html, /data-view="library" hidden=""/);
    assert.match(html, /Add past prints/);
    global.location.hash = '#spools';
    const spools = componentModule.exports.renderApp();
    assert.match(spools, /data-menu-trigger="management" aria-expanded="false" aria-current="true"/);
    assert.match(spools, /data-view="spools"><header/);
    assert.match(spools, /Register spool/);
    assert.match(spools, /data-view="statement" hidden=""/);
    global.location.hash = '#settings/users';
    const users = componentModule.exports.renderApp();
    assert.match(users, /<section class="view page narrow" data-view="settings"><header class="page-header">.*?<h2[^>]*>Settings<.*aria-current="page">Users</);
    assert.match(users, /href="#settings" aria-current="true"/);
    global.location.hash = '#statement/assets';
    const assets = componentModule.exports.renderApp();
    assert.match(assets, /<section class="view page" data-view="statement"><div id="fork-statement">/);
    assert.match(assets, /href="#statement\/assets" aria-current="page"/);
    global.location.hash = '#spools';
    global.window.HubChrome.snapshot = () => ({ user: { id: 'b', username: 'bee', role: 'member' }, live: false });
    const member = componentModule.exports.renderApp();
    assert.match(member, /data-view="spools"><header/);
    assert.doesNotMatch(member, /Register spool/);
    global.location.hash = '#statement';
    const statement = componentModule.exports.renderApp();
    assert.match(statement, /My statement/);
    assert.doesNotMatch(statement, /spools-heading|Register spool/);
  } finally {
    delete global.window;
    delete global.location;
    delete global.localStorage;
    delete global.document;
  }
});

test('modal backdrop detection distinguishes outside clicks from clicks inside and on the edge', () => {
  const { isOutsideDialog } = componentModule.exports;
  const rect = { left: 20, right: 220, top: 30, bottom: 180 };
  assert.equal(isOutsideDialog(rect, 19, 100), true);
  assert.equal(isOutsideDialog(rect, 100, 181), true);
  assert.equal(isOutsideDialog(rect, 100, 100), false);
  assert.equal(isOutsideDialog(rect, 20, 30), false);
});

test('queue drop preserves source order until drop and renumbers a reordered copy', () => {
  const { moveQueueItem, dropIndex } = componentModule.exports;
  const items = [
    { id: 'a', position: 1 },
    { id: 'b', position: 2 },
    { id: 'c', position: 3 },
  ];
  const moved = moveQueueItem(items, 'a', 2);
  assert.deepEqual(
    moved.map(({ id, position }) => [id, position]),
    [
      ['b', 1],
      ['c', 2],
      ['a', 3],
    ]
  );
  assert.deepEqual(
    items.map(({ id }) => id),
    ['a', 'b', 'c']
  );
  assert.equal(moveQueueItem(items, 'missing', 1), items);
  assert.equal(moveQueueItem(items, 'b', 1), items);
  assert.equal(dropIndex([100, 200], 80), 0);
  assert.equal(dropIndex([100, 200], 150), 1);
  assert.equal(dropIndex([100, 200], 250), 2);
});

test('queue exposes accessible handles only when reordering is allowed and marks a pending item', () => {
  const items = [
    { id: 'a', title: 'First', position: 1, ownerId: 'ana', ownerName: 'Ana Lima' },
    { id: 'b', title: 'Second', position: 2 },
  ];
  const operator = componentModule.exports.renderQueue(items, true, 'b');
  assert.match(operator, /aria-label="Reorder First, position 1 of 2"/);
  assert.match(operator, /class="avatar".*AL<.*Ana Lima/);
  assert.match(operator, /is-pending/);
  assert.match(operator, /Saving…/);
  assert.match(operator, /keyboard, press Space/);
  assert.match(operator, /disabled=""[^>]*aria-label="Move First up"/);
  assert.match(operator, /disabled=""[^>]*aria-label="Move Second down"/);
  assert.doesNotMatch(operator, /disabled=""[^>]*aria-label="Move First down"/);
  const member = componentModule.exports.renderQueue([{ position: 1, mine: false }], false);
  assert.match(member, /Another member’s request/);
  assert.doesNotMatch(member, /queue-handle|queue-move|class="avatar"|Ana Lima/);
});

test('queue rows say what a print takes, and offer removal only to those allowed', () => {
  const { renderQueue, renderWithdraw } = componentModule.exports;
  const row = renderQueue(
    [{ position: 1, mine: false, ownerName: 'Ana Lima', estimate: '1h', material: 'PLA', grams: 12.345, filament: 'Acme PLA' }],
    false
  );
  assert.doesNotMatch(row, /hub-badge/); // everything here is in the queue
  assert.match(row, /Another member’s request.*by .*Ana Lima.*1h.*PLA · Acme PLA.*12\.35 g/);
  const item = { id: 'a', title: 'First', position: 1, ownerId: 'ana', version: 1 };
  const user = (id, role) => ({ id, username: id, role });
  assert.match(renderWithdraw(item, user('ana', 'member')), /aria-label="More actions for First"/);
  assert.match(renderWithdraw(item, user('ana', 'member')), /class="danger"[^>]*>Remove from queue</);
  assert.match(renderWithdraw(item, user('root', 'admin')), /Remove from queue/);
  assert.doesNotMatch(renderWithdraw(item, user('op', 'operator')), /<button/);
  assert.doesNotMatch(renderWithdraw({ position: 1, mine: false }, user('ana', 'member')), /<button/);
  // The request's page is under ⋯ for whoever may see the request.
  assert.match(renderWithdraw({ ...item, request: { id: 'a' } }, user('op', 'operator')), /href="#request\/a"/);
});

test('a reason typed on a request is still there when its card comes back', () => {
  const { requestDrafts, renderRequest } = componentModule.exports;
  const item = { id: 'draft', ownerId: 'owner', title: 'Part', notes: '', status: 'pending', fileName: 'a.stl', version: 1, createdAt: 0 };
  const operator = { id: 'op', role: 'operator', username: 'op' };
  assert.doesNotMatch(renderRequest(item, operator), /<textarea/);
  requestDrafts.set('op:draft', { reason: 'Walls too thin', message: '' });
  try {
    const html = renderRequest(item, operator);
    assert.match(html, /<textarea[^>]*>Walls too thin<\/textarea>/);
    assert.doesNotMatch(html, /id="request-details-draft" hidden/);
    assert.doesNotMatch(renderRequest(item, { ...operator, id: 'other' }), /Walls too thin/);
  } finally {
    requestDrafts.clear();
  }
});

test('local request previews support model files and release the temporary source URL', async () => {
  const { supportsFilePreview, createFilePreview } = componentModule.exports;
  assert.equal(supportsFilePreview({ name: 'part.STL', size: 1024 }), true);
  assert.equal(supportsFilePreview({ name: 'part.3mf', size: 1024 }), true);
  assert.equal(supportsFilePreview({ name: 'part.gcode', size: 1024 }), false);
  assert.equal(supportsFilePreview({ name: 'part.stl', size: 21 * 1024 * 1024 }), true);
  const originalCreate = URL.createObjectURL,
    originalRevoke = URL.revokeObjectURL;
  const released = [],
    image = new Blob(['image']);
  URL.createObjectURL = () => 'blob:local-model';
  URL.revokeObjectURL = (url) => released.push(url);
  global.window = {
    Preview: {
      thumbnail: async (item) => {
        assert.equal(item.url, 'blob:local-model');
        assert.equal(item.name, 'part.stl');
        return image;
      },
    },
  };
  try {
    assert.equal(await createFilePreview({ name: 'part.stl', size: 1024 }), image);
    global.window.Preview.thumbnail = async () => {
      throw new Error('Cannot render');
    };
    await assert.rejects(createFilePreview({ name: 'part.stl', size: 1024 }), /Cannot render/);
    assert.deepEqual(released, ['blob:local-model', 'blob:local-model']);
  } finally {
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    delete global.window;
  }
});

test('new request dialog contains the request fields, file selection and actions', () => {
  const html = componentModule.exports.renderNewRequestDialog();
  assert.match(html, /aria-labelledby="new-request-title"/);
  assert.match(html, /New request/);
  assert.match(html, /Title/);
  assert.match(html, /Notes/);
  assert.match(html, /Drop a file or click to choose/);
  assert.match(html, /Submit for review/);
  assert.match(html, />Cancel</);
});

test('Portuguese translations cover navigation, printer controls and request dialogs', async () => {
  const { testI18n, renderHeader, renderNewRequestDialog } = componentModule.exports;
  await testI18n.changeLanguage('pt-BR');
  global.window = { PrinterDashboard: { recording: () => false } };
  try {
    assert.match(renderHeader('admin', 'printers'), /Produção/);
    assert.match(renderHeader('admin', 'printers'), /Gestão/);
    assert.match(renderHeader('admin', 'printers'), /Configurações/);
    const printer = renderPrinter({ id: 'op', role: 'operator', username: 'op' });
    assert.match(printer, /Imprimindo/);
    assert.match(printer, />Pausar</);
    assert.match(printer, />Cancelar</);
    const dialog = renderNewRequestDialog();
    assert.match(dialog, /Nova solicitação/);
    assert.match(dialog, /Escolha um arquivo/);
    assert.match(dialog, /Enviar para revisão/);
    assert.equal(testI18n.t('{{count}} printers', { count: 1 }), '1 impressora');
    assert.equal(testI18n.t('{{count}} printers', { count: 2 }), '2 impressoras');
    assert.equal(testI18n.t('Reason:'), 'Motivo:');
  } finally {
    delete global.window;
    await testI18n.changeLanguage('en');
  }
});

test('shortage preview combines colors on the same roll and respects remaining balance', () => {
  const options = {
    colors: [
      { index: 0, grams: 6.5 },
      { index: 1, grams: 4 },
    ],
    slots: [{ index: 1, roll: { id: 'roll', remainingGrams: 10 } }],
  };
  assert.deepEqual(componentModule.exports.shortageDetails(options, { 0: '1', 1: '1' }), [
    { slot: 1, rollId: 'roll', requiredGrams: 10.5, remainingGrams: 10 },
  ]);
});

test('statement shares settings navigation and uses a labelled spool dialog', () => {
  const { settings, statement, spool } = signedIn('admin', () =>
    componentModule.exports.renderStatementControls([{ id: 'a', username: 'Ana' }])
  );
  for (const markup of [settings, statement]) assert.match(markup, /<nav class="seg settings-tabs"/);
  assert.match(settings, /href="#settings\/printers" aria-current="page"/);
  assert.match(settings, /href="#settings\/users"/);
  assert.match(statement, /href="#statement\/detail" aria-current="page"/);
  assert.match(statement, /href="#statement\/assets"/);
  assert.equal((statement.match(/aria-current="page"/g) || []).length, 1);
  assert.doesNotMatch(statement, /aria-pressed/);
  assert.doesNotMatch(statement, /name="grams"/);
  assert.match(spool, /<dialog[^>]*class="modal[^"]*modal-medium[^"]*spool-dialog"/);
  assert.match(spool, /<h3 id="[^"]+">Register spool/);
  assert.match(spool, /name="filamentId"/);
  assert.match(spool, /New filament/);
  assert.match(spool, /aria-current="step"/);
  assert.doesNotMatch(spool, /name="spool"|Spoolman spool ID/);
  assert.match(spool, /type="submit"/);
});

test('statement sections are addressable by hash routes', () => {
  global.location = { hash: '#statement/assets' };
  try {
    const { statement } = componentModule.exports.renderStatementControls([]);
    assert.match(statement, /href="#statement\/assets" aria-current="page"/);
    assert.doesNotMatch(statement, /Global settlement/);
  } finally {
    delete global.location;
  }
});

test('printer ownership table shows editable weights, calculated shares and unassigned members', () => {
  const people = ['admin', 'operator', 'member', 'viewer'].map((username) => ({ id: username, username }));
  const render = (weights) => componentModule.exports.renderOwnershipTable(people, weights);
  const equal = render(['1', '1', '1', '1']);
  assert.match(equal, /<table[^>]*aria-label="Set ownership"/);
  assert.equal((equal.match(/scope="row"/g) || []).length, 4);
  assert.equal((equal.match(/>25%<\/td>/g) || []).length, 4);
  for (const { id } of people) {
    assert.ok(equal.includes('name="weight-' + id + '"'));
    assert.ok(equal.includes('aria-label="Weight for ' + id + '"'));
  }
  assert.ok(equal.indexOf('>Share<') < equal.indexOf('>Weight<'));
  assert.equal((equal.match(/readOnly=""/gi) || []).length, 4);
  assert.doesNotMatch(equal, /Save ownership/);
  const unequal = render(['7', '3']);
  assert.match(unequal, />70%<\/td>/);
  assert.match(unequal, />30%<\/td>/);
  assert.equal((unequal.match(/>—<\/td>/g) || []).length, 2);
});

test('shared expense values are entered in currency units with exact cents', () => {
  const { parseAmount } = componentModule.exports;
  for (const [value, cents] of [
    ['24', 2400],
    ['0,01', 1],
    ['1.250,99', 125099],
    ['R$ 1.250,00', 125000],
    ['12.34', 1234],
    ['-10', 0],
    ['1,234', 0],
    ['bad', 0],
  ])
    assert.equal(parseAmount(value), cents);
});

test('spool details show filament data, distinguish empty stock and omit missing fields', () => {
  const { renderSpoolDetails, renderSpoolStock } = componentModule.exports;
  const spool = { id: 42, may: { edit: true, visibility: true, price: true }, filament: { id: 7, name: 'Ocean', material: 'PLA', diameter: 1.75, weight: 750 } };
  const empty = renderSpoolDetails({ ...spool, remaining_weight: 0 });
  assert.match(empty, /<section id="spool-details"/);
  assert.doesNotMatch(empty, /<dialog/);
  assert.doesNotMatch(empty, /Ocean|Diameter|Density|Manufacturer|type="color"/);
  assert.doesNotMatch(empty, /<progress/); // the stock is on the line with the spool's name
  assert.match(renderSpoolStock({ ...spool, remaining_weight: 0 }), /<progress[^>]+value="0" max="750".*0 \/ 750 g/);
  assert.match(empty, /Edit · Location/);
  assert.equal((empty.match(/<form hidden="" noValidate="" class="filament-editor"/g) || []).length, 10);
  assert.match(empty, /<button[^>]+data-select=""[^>]+aria-label="Location"[^>]+disabled/);
  assert.match(empty, /filament-costs-heading.*Add contributions/);
  assert.match(empty, /No contributions or spending yet/);
  assert.doesNotMatch(empty, /undefined/);
  assert.doesNotMatch(renderSpoolStock(spool), /<progress/);
});

test('spool details come in parts, with the general information first', () => {
  const html = componentModule.exports.renderSpoolDetails({ id: 42, filament: { id: 7, name: 'Ocean' } });
  assert.match(html, /aria-pressed="true">General information<.*aria-pressed="false">Consumption and shares<.*aria-pressed="false">Comments</);
  const [, general, usage, comments] = html.split(/<div(?: hidden="")?>(?=<div class="purchase-summary|<div class="spool-reserves|<section class="comments-section)/);
  assert.match(general, /Amount paid.*Remaining weight.*Where it was bought/);
  assert.match(usage, /Filament reserves.*Contributions and spending by partner/);
  assert.match(comments, /aria-label="Comments"/);
  assert.equal((html.match(/<div hidden="">/g) || []).length, 2);
});

test('spool details separate contributions from material and shared costs for this spool only', () => {
  const html = componentModule.exports.renderSpoolDetails(
    { id: 2, filament: { id: 7, name: 'Ocean' } },
    {
      reserves: [{ spool: 2, owner: 'a', ownerName: 'Alice', paid: 5000, initial: 500000, remaining: 475000 }],
      totals: [{ spool: 2, consumer: 'a', consumerName: 'Alice', mg: 25000, cents: 125 }],
      expenses: [
        { spool: 2, member: 'a', memberName: 'Alice', cents: 250 },
        { spool: 2, member: 'b', memberName: 'Bob', cents: 200 },
        { spool: 3, member: 'c', memberName: 'Carol', cents: 999 },
      ],
    }
  );
  assert.match(html, /Alice.*50\.00.*1\.25.*2\.50.*3\.75.*Bob.*2\.00/);
  assert.doesNotMatch(html, /Carol|53\.75/);
  assert.match(html, /Add contributions/);
});

test('filament color is a picker and the title omits hexadecimal codes', () => {
  const html = componentModule.exports.renderFilamentDetails({
    id: 7, name: 'Ocean', color_hex: '1155aa', diameter: 1.75, density: 1.24,
    vendor: { id: 1, name: 'Example', empty_spool_weight: 150 }, article_number: 'PL-7',
  });
  assert.match(html, /Edit · Diameter \(mm\)/);
  assert.match(html, /Edit · Density \(g\/cm³\)/);
  assert.match(html, /Manufacturer.*Example.*PL-7.*150 g/);
  assert.doesNotMatch(html, /Remaining weight|Total spent/);
  assert.match(html, /type="color"[^>]+value="#1155aa"/);
  assert.equal(html.match(/1155aa/g).length, 1);
  assert.match(html, />Ocean<\/button>/);
});

test('inventory groups physical spools by filament id and sums only active balances', async () => {
  const { testI18n, renderInventory } = componentModule.exports;
  await testI18n.changeLanguage('pt-BR');
  try {
    const filament = { id: 2, name: 'PLA Azul', material: 'PLA' };
    const html = renderInventory([
      { id: 2, filament, remaining_weight: 610 },
      { id: 3, filament: { ...filament, id: 3 }, remaining_weight: 100 },
      { id: 8, filament, remaining_weight: 1000 },
      { id: 9, filament, remaining_weight: 800, archived: true },
    ]);
    assert.equal((html.match(/class="inventory-group"/g) || []).length, 2);
    assert.match(html, /2 bobinas · 1\.610 g disponíveis.*#2.*#8/);
    assert.match(html, /1 bobina · 100 g disponíveis/);
    assert.equal((html.match(/class="spool-thread"/g) || []).length, 2);
    assert.equal((html.match(/aria-expanded="false"/g) || []).length, 2);
    assert.doesNotMatch(html, /#9/);
  } finally {
    await testI18n.changeLanguage('en');
  }
});

test('additional spool contributions are entered inline without repeating the purchase wizard', () => {
  const html = componentModule.exports.renderInlineContributions(
    { id: 2, filament: { id: 7, name: 'Ocean' } },
    [{ id: 'a', username: 'Alice' }]
  );
  assert.match(html, /inline-contributions/);
  assert.match(html, /name="paid-a"/);
  assert.match(html, /Preview allocation/);
  assert.doesNotMatch(html, /<dialog|wizard-steps|name="remainingWeight"/);
});

test('purchase summary keeps recorded buyers, purchase price and contributions distinct', () => {
  const { renderSpoolDetails } = componentModule.exports;
  const spool = { id: 8, filament: { id: 2 }, price: 45, buyers: [{ id: 'a', username: 'Alice' }, { id: 'b', username: 'Bruno' }] };
  const report = { reserves: [{ spool: 8, owner: 'c', ownerName: 'Carol', paid: 1500, initial: 9000, remaining: 9000 }], totals: [] };
  const summary = renderSpoolDetails(spool, report).split('spool-reserves')[0];
  assert.match(summary, /Who bought it.*class="person-label".*Alice.*class="person-label".*Bruno.*Amount paid.*45\.00.*Total contributions.*15\.00/);
  assert.doesNotMatch(summary, /Carol/);
  assert.match(renderSpoolDetails({ ...spool, price: undefined, buyers: [] }, report), /Not recorded/);
});

test('people are found by any part of the name, ignoring case and accents', () => {
  const { findPeople } = componentModule.exports;
  const people = ['admin', 'João Souza', 'ana.souza'].map((username, i) => ({ id: String(i), username }));
  const names = (query) => findPeople(people, query).map((p) => p.username);
  assert.deepEqual(names('  '), ['admin', 'João Souza', 'ana.souza']);
  assert.deepEqual(names('SOUZA joao'), ['João Souza']);
  assert.deepEqual(names('zé'), []);
});

test('the app can be installed: the hub serves its manifest and every icon', () => {
  const root = require('node:path').join(__dirname, '..');
  const read = (file) => require('node:fs').readFileSync(`${root}/${file}`);
  const served = read('server.js').toString();
  const { icons } = JSON.parse(read('public/manifest.webmanifest'));
  const pages = [read('public/index.html').toString(), read('public/login.html').toString()];
  for (const page of pages) assert.match(page, /rel="manifest" href="\/manifest\.webmanifest"/);
  for (const [src, size] of [...icons.map((i) => [i.src, parseInt(i.sizes)]), ['/icons/apple-touch-icon.png', 180], ['/icons/badge-96.png', 96]]) {
    assert.ok(served.includes(`'${src}': ['public${src}', 'image/png']`), src);
    const png = read(`public${src}`);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [size, size], src);
  }
});

test('push notifications show the hub icon', async () => {
  const code = require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/sw.js'), 'utf8');
  const handlers = {};
  const shown = [];
  const self = {
    addEventListener: (type, handler) => { handlers[type] = handler; },
    registration: { showNotification: async (title, options) => { shown.push({ title, ...options }); } },
  };
  require('node:vm').runInNewContext(code, { self });
  await new Promise((resolve) => handlers.push({ data: { json: () => ({ id: 7, title: 'Done', body: 'Boat' }) }, waitUntil: (work) => resolve(work) }));
  assert.equal(shown[0].title, 'Done');
  assert.equal(shown[0].body, 'Boat');
  assert.equal(shown[0].tag, 'hub-7');
  assert.equal(shown[0].icon, '/icons/icon-192.png');
  assert.equal(shown[0].badge, '/icons/badge-96.png');
});

test('navigation follows custom permissions rather than the role', () => {
  const { renderHeader } = componentModule.exports;
  const none = renderHeader('admin', 'account', { claims: {}, printers: 'all' });
  assert.doesNotMatch(none, /data-menu-trigger|#settings/);
  const storage = renderHeader('member', 'storage', { claims: { 'storage:view': 'all' }, printers: 'all' });
  assert.match(storage, /href="#storage" aria-current="true"/);
  assert.doesNotMatch(storage, /data-menu-trigger/);
});

test('printer card shows only the actions a user was given', () => {
  global.window = { PrinterDashboard: { recording: () => false } };
  try {
    const user = {
      id: 'a',
      username: 'a',
      role: 'member',
      permissions: { claims: { 'printers:view': 'all' }, printers: 'all' },
    };
    assert.doesNotMatch(renderPrinter(user), />Pause<|>Cancel</);
    user.permissions.claims['print:cancel'] = 'all';
    assert.match(renderPrinter(user), />Cancel</);
    assert.doesNotMatch(renderPrinter(user), />Pause</);
  } finally {
    delete global.window;
  }
});

test('permission editor groups every claim and reports changes in words', () => {
  const { renderPermissionGroups, describeChange } = componentModule.exports;
  const { CLAIMS, GROUPS } = require('../lib/permissions');
  const html = renderPermissionGroups({ 'requests:view': 'own', 'print:submit': 'all' });
  assert.equal((html.match(/<details/g) || []).length, GROUPS.length);
  assert.doesNotMatch(html, /<details[^>]* open/);
  // One for each claim, and one for each group.
  assert.equal((html.match(/type="checkbox"/g) || []).length, CLAIMS.length + GROUPS.length);
  assert.equal((html.match(/checked=""/g) || []).length, 2);
  assert.doesNotMatch(html, /<select/);
  assert.match(html, /aria-label="Reach of View requests".*?>Own only<.*?value="own"/);
  assert.doesNotMatch(html, /data-changed|changed</);
  const marked = renderPermissionGroups(
    { 'requests:view': 'all', 'queue:view': 'own' },
    { 'requests:view': 'own', 'print:submit': 'all' }
  );
  assert.equal((marked.match(/data-changed/g) || []).length, 3);
  // Added: in bold, and in words only for screen readers.
  assert.equal((marked.match(/<strong>/g) || []).length, 1);
  assert.match(marked, /<strong>View the queue<\/strong><span class="visually-hidden">Added</);
  for (const word of ['Removed', 'Reach changed']) assert.equal(marked.split(`>${word}<`).length, 2, word);
  const counts = [...marked.matchAll(/>(\d+) changed</g)].map((m) => Number(m[1]));
  assert.equal(counts.reduce((sum, n) => sum + n, 0), 3);
  const lines = describeChange(
    {
      before: { role: 'member', claims: { 'requests:view': 'own' }, printers: 'all' },
      after: { role: 'member', claims: { 'requests:view': 'all', 'queue:view': 'own' }, printers: ['x'] },
    },
    [{ id: 'x', name: 'Printer X' }]
  );
  assert.deepEqual(lines, ['+ View requests (All)', '+ View the queue (Own only)', 'Printers: Printer X']);
});

test('built-in categories and closed prints are saved in English and shown in each language', () => {
  const { BUILT_IN_CATEGORIES, categoryName, expenseText, testI18n } = componentModule.exports;
  const en = require('../locales/en.json'), pt = require('../locales/pt-BR.json');
  const { migration } = require('../lib/shared-expenses');
  const saved = [...migration.matchAll(/^ \('\w+','([^']+)','\[\]',NULL\)/gm)].map((m) => m[1]);
  assert.equal(saved.length, 10);
  assert.deepEqual(saved, BUILT_IN_CATEGORIES);
  for (const name of saved) assert.ok(en[name] === name && pt[name], name);
  const closed = { category: null, label: null, description: 'Print: box.gcode', printed: 'box.gcode' };
  assert.equal(expenseText(closed), 'Print: box.gcode');
  const before = testI18n.language;
  testI18n.changeLanguage('pt-BR');
  try {
    assert.equal(categoryName('Tools'), 'Ferramentas');
    assert.equal(categoryName('Delete'), 'Delete'); // someone's own category
    assert.equal(expenseText(closed), 'Impressão: box.gcode');
    assert.equal(expenseText({ category: 'Electricity', label: 'Kobra X', description: 'Print: typed by hand' }), 'Energia elétrica · Kobra X · Print: typed by hand');
  } finally {
    testI18n.changeLanguage(before);
  }
});

test('every permission text is translated', () => {
  const { GROUPS } = require('../lib/permissions');
  const pt = require('../locales/pt-BR.json');
  for (const group of GROUPS)
    for (const { label, description } of [group, ...group.claims])
      for (const text of [label, description]) if (text) assert.ok(pt[text], text);
});

test('user editor offers only the sections the signed-in user may change', () => {
  const { userSections, renderUserNav } = componentModule.exports;
  const as = (claims) => ({ id: 'me', username: 'me', role: 'member', permissions: { claims, printers: 'all' } });
  const admin = { id: 'a', username: 'a', role: 'admin' },
    plain = { id: 'b', username: 'b', role: 'member', permissions: { claims: {}, printers: [] } };
  assert.deepEqual(userSections(admin, plain), ['general', 'permissions', 'security', 'history']);
  assert.deepEqual(userSections(as({ 'users:manage': 'all' }), plain), ['general', 'security']);
  assert.deepEqual(userSections(as({ 'users:manage': 'all' }), admin), []);
  assert.deepEqual(userSections(as({ 'permissions:manage': 'all' }), admin), ['permissions', 'history']);
  const nav = renderUserNav({
    user: plain,
    allowed: ['general', 'security'],
    current: 'security',
    unsaved: { general: true },
  });
  assert.match(nav, /href="#settings\/users\/b\/security" aria-current="page"/);
  assert.equal((nav.match(/aria-label="Unsaved changes"/g) || []).length, 1);
  assert.doesNotMatch(nav, /Permissions/);
});

test('signed-in devices start with the last one used', () => {
  const session = (id, userAgent, lastSeen) => ({ id, userAgent, lastSeen, createdAt: 0, ip: '', current: id === 'a' });
  const html = componentModule.exports.renderSessions([
    session('a', 'curl/8', 1000),
    session('b', 'Mozilla/5.0 (X11; Linux) Firefox/1', 2000),
  ]);
  assert.ok(html.indexOf('Firefox on Linux') < html.indexOf('curl'));
  assert.match(html, /aria-sort="descending"><button[^>]*>Last active<span aria-hidden="true">↑/);
  assert.equal((html.match(/>Sign out</g) || []).length, 1); // not on this device
  assert.doesNotMatch(html, / title=/);
});

test('library row offers only what the user may do with that file', () => {
  const { renderLibraryRow, inScope } = componentModule.exports;
  const row = (more) => signedIn('operator', () => renderLibraryRow({ version: 3, ...more }));
  const all = { edit: true, remove: true, move: true, link: true, share: true, versions: true, addVersion: true },
    none = { edit: false, remove: false, move: false, link: false, share: false, versions: false, addVersion: false };
  const mine = row({ access: 'owner', can: all, ownerName: 'me', folder: 'A', viaFolder: { users: { a: 'use' } } });
  assert.doesNotMatch(mine, />Share…</, 'only projects and folders are shared');
  for (const label of ['Versions…', 'Link to a model…', 'Mark as test', 'Rename…', 'Move…', 'Tag…', 'Delete…', 'Download'])
    assert.ok(mine.includes(`>${label}<`), label);
  assert.match(mine, /aria-label="Shared"/);
  assert.match(mine, /<button[^>]*aria-label="Version 3"[^>]*>v3</);
  assert.doesNotMatch(mine, /From me/);
  const theirs = row({ access: 'use', can: none, ownerName: 'ana' });
  assert.match(theirs, /From ana/);
  assert.match(theirs, /<span class="lib-mark">v3</);
  assert.match(theirs, /Request print…/);
  assert.doesNotMatch(theirs, /Versions…|Rename|Delete…|Link to|Mark as test/);
  // What a colleague added to the user's project can be organized or taken out, not deleted.
  const added = row({ access: 'edit', can: { ...all, remove: false }, ownerName: 'ana', folder: 'A' });
  assert.match(added, />Take out of the project…</);
  assert.match(added, /draggable="true"/);
  assert.doesNotMatch(added, /Delete…/);
  // A file is a test on its own, or through its model, where it's changed.
  assert.match(row({ access: 'owner', can: all, test: true, isTest: true }), />Test<[\s\S]*>Not a test</);
  const through = row({ access: 'owner', can: all, isTest: true });
  assert.match(through, />Test</);
  assert.doesNotMatch(through, /Not a test|Mark as test/);
  // A print file linked to its model has versions of its own, one sliced here doesn't.
  assert.match(row({ access: 'owner', can: all, modelId: 'm', linked: 'auto' }), /Versions…/);
  assert.doesNotMatch(row({ access: 'owner', can: all, modelId: 'm' }), /Versions…/);
  assert.deepEqual(
    ['owner', 'edit', 'use', 'all'].map((access) =>
      ['mine', 'loose', 'shared', 'others'].find((scope) => inScope({ access }, scope))
    ),
    ['loose', 'shared', 'shared', 'others']
  );
});

test('library shows print files under their model, sorted and filtered', () => {
  const { groupItems, sortGroups } = componentModule.exports;
  const files = [
    { id: 'm', name: 'box.stl', kind: 'model', folder: 'A', addedAt: 1, size: 5 },
    { id: 'p', name: 'box_plate.gcode', kind: 'print', modelId: 'm', folder: 'B', tags: ['PETG'], addedAt: 9, estimate: '1h 5m' },
    { id: 'q', name: 'box_two.gcode', kind: 'print', modelId: 'm', folder: 'A', addedAt: 2, estimate: '2h' },
    { id: 'l', name: 'loose.gcode', kind: 'print', modelId: 'gone', addedAt: 5, size: 9 },
  ];
  const list = (...args) =>
    groupItems(files, ...args).map(({ item, prints, forced }) => [item.id, prints.map((p) => p.id).join(''), forced]);
  const none = new Set();
  assert.deepEqual(list('', none, '', 'all'), [['m', 'pq', false], ['l', '', false]]);
  // Browsing a folder that holds only the print file still finds it.
  assert.deepEqual(list('B', none, '', 'all'), [['p', '', false]]);
  // Without a search only what is right in the folder is listed.
  assert.deepEqual(list('', none, '', 'all', true), [['l', '', false]]);
  assert.deepEqual(list('A', none, '', 'all', true), [['m', 'pq', false]]);
  // A match among the print files brings their model, with only what matches.
  assert.deepEqual(list('', new Set(['petg']), '', 'all'), [['m', 'p', true]]);
  assert.deepEqual(list('', none, '', 'model'), [['m', 'pq', false]]);
  assert.deepEqual(list('', none, '', 'print').map(([id]) => id), ['p', 'q', 'l']);
  const order = (by, desc) => sortGroups(groupItems(files, '', none, '', 'all'), { by, desc });
  assert.deepEqual(order('date', true)[0].prints.map((p) => p.id), ['p', 'q']);
  assert.equal(order('date', true)[0].item.id, 'm');
  assert.equal(order('size', true)[0].item.id, 'l');
  assert.equal(order('name', true)[0].item.id, 'l');
  // So does no printer, also among the print files of a model.
  const printerOf = ({ item }) => ({ m: 'Kobra', q: 'Kobra' })[item.id] || '';
  for (const desc of [true, false]) {
    const sorted = sortGroups(groupItems(files, '', none, '', 'all'), { by: 'printer', desc }, printerOf);
    assert.deepEqual([sorted.map(({ item }) => item.id), sorted[0].prints.map((p) => p.id)], [['m', 'l'], ['q', 'p']]);
  }
});

test('library sidebar marks one place and counts every kind of file', () => {
  const html = componentModule.exports.renderSidebar({
    items: [
      { id: 'm', name: 'a.stl', kind: 'model', folder: 'A/B', addedAt: 1 },
      { id: 'p', name: 'a.gcode', kind: 'print', addedAt: 1 },
      { id: 's', name: 's.gcode', kind: 'print', access: 'use', addedAt: 1 },
    ],
    folders: ['A', 'A/B'],
    scope: 'mine',
    folder: 'A/B',
    canFolder: true,
  });
  assert.equal((html.match(/aria-current="true"/g) || []).length, 1);
  assert.match(html, /My files<\/span><span class="count">1</);
  assert.match(html, /To organize<\/span><span class="count">1</);
  assert.match(html, /Shared with me<\/span><span class="count">1</);
  assert.match(html, /aria-label="Actions for folder A\/B"/);
  assert.match(html, /aria-label="Subfolders of A"/);
});

test('files go in the open project, and tests show on their own', () => {
  const { placeIn, isProject, groupItems, inProjectOf, splitTests } = componentModule.exports;
  const root = { ownerName: 'Ana', ownerId: 'a', name: 'Team' };
  const info = {
    projects: ['Work/Box'],
    shared: [
      { ...root, id: 's', folders: ['Lid', 'Lid/Old', 'Notes'], projects: ['Lid'], access: 'edit' },
      { ...root, id: 'p', folders: ['Sub'], projects: [], inProject: true, access: 'edit' },
      { ...root, id: 'u', folders: [], projects: [''], access: 'use' },
    ],
  };
  const at = (scope, folder) => placeIn(info, scope, folder);
  assert.deepEqual([at('mine', ''), at('mine', 'Work'), at('mine', 'Work/Boxes'), at('loose', '')], [null, null, null, null]);
  assert.deepEqual([at('mine', 'Work/Box'), at('mine', 'Work/Box/Old')], [{ folder: 'Work/Box' }, { folder: 'Work/Box/Old' }]);
  assert.deepEqual(
    ['s', 's/Notes', 's/Lid/Old', 'p/Sub', 'u'].map((folder) => at('shared', folder)),
    [null, null, { share: 's', folder: 'Lid/Old' }, { share: 'p', folder: 'Sub' }, null]
  );
  assert.deepEqual([isProject(info, 'mine', 'Work'), isProject(info, 'shared', 's/Lid'), isProject(info, 'shared', 'u')], [false, true, true]);
  const files = [
    { id: 'm', name: 'a.stl', kind: 'model', addedAt: 1 },
    { id: 't', name: 'a_t.gcode', kind: 'print', modelId: 'm', test: true, isTest: true, addedAt: 1 },
    { id: 'n', name: 'b.gcode', kind: 'print', addedAt: 1 },
  ];
  assert.deepEqual(groupItems(files, '', new Set(), '', 'test').flatMap(({ item, prints }) => [item.id, ...prints.map((p) => p.id)]), ['t']);
  const { tests, rest } = splitTests(groupItems(files, '', new Set(), '', 'all'));
  const ids = (groups) => groups.map(({ item, prints }) => [item.id, ...prints.map((p) => p.id)].join());
  assert.deepEqual([ids(tests), ids(rest).sort()], [['t'], ['m', 'n']], 'also the test print of a model that isn’t one');
  assert.deepEqual(inProjectOf([{ path: 'Box/In' }, { path: 'Box' }, { path: 'Boxes' }], 'Work/Box').map(({ path }) => path), ['In', '', 'Boxes']);
});

test('the project explorer lists what leads to a project, and searches them all', () => {
  const { projectPlaces, visiblePlaces } = componentModule.exports;
  const info = {
    projects: ['Batente', 'Utilidades/Coletor'],
    shared: [
      { id: 's', name: 'Team', ownerName: 'Ana', ownerId: 'a', folders: ['Lid', 'Notes'], projects: ['Lid'], access: 'edit' },
      { id: 'u', name: 'Only use', ownerName: 'Ana', ownerId: 'a', folders: [], projects: [''], access: 'use' },
    ],
  };
  const folders = ['Utilidades/Coletor/Peças', 'Utilidades', 'Vazia', 'Utilidades/Coletor', 'Batente'];
  const places = projectPlaces(info, folders, { none: true });
  assert.deepEqual(places.map(({ id, pick }) => (pick ? id : `(${id})`)),
    ['', 'Batente', '(Utilidades)', 'Utilidades/Coletor', 'Utilidades/Coletor/Peças', '(//shared)', '(share:s)', 'share:s/Lid']);
  const shown = (open, query = '') => visiblePlaces(places, new Set(open), query).map(({ place, depth }) => `${depth}${place.id}`);
  assert.deepEqual(shown([]), ['0', '0Batente', '0Utilidades', '0//shared']);
  assert.deepEqual(shown(['Utilidades', '//shared', 'share:s']), ['0', '0Batente', '0Utilidades', '1Utilidades/Coletor', '0//shared', '1share:s', '2share:s/Lid']);
  assert.deepEqual(shown([], 'pecas'), ['0Utilidades/Coletor/Peças'], 'also in closed folders, without accents');
  assert.deepEqual(shown([], 'utilidades'), ['0Utilidades/Coletor', '0Utilidades/Coletor/Peças'], 'by the folder it is in');
  assert.deepEqual(projectPlaces(info, folders, { only: 'Utilidades/Coletor' }).map(({ id, parent }) => [id, parent]),
    [['Utilidades/Coletor', null], ['Utilidades/Coletor/Peças', 'Utilidades/Coletor']]);
});

test('several files are marked as tests, or not when all are', () => {
  const { testChange } = componentModule.exports;
  const file = (id, more = {}) => ({ id, can: { edit: true }, ...more });
  const own = file('own', { test: true, isTest: true }), byModel = file('child', { isTest: true });
  const of = (...items) => { const { label, targets, denied } = testChange(items); return [label, targets.map((i) => i.id), !!denied]; };
  assert.deepEqual(of(file('a'), file('b'), own), ['Mark as test', ['a', 'b'], false]);
  assert.deepEqual(of(own, byModel), ['Not a test', ['own'], false]);
  assert.deepEqual(of(byModel), ['Not a test', [], true], 'it follows its model');
  assert.deepEqual(of(file('a'), { ...file('b'), can: {} })[2], true, 'not allowed for all');
});

test('folders and projects picked together go only where all of them can', () => {
  const { destinationOf, moveNotes, removalOf, topmost } = componentModule.exports;
  const info = { mine: [], names: {}, shared: [], projects: ['Hook', 'Home/Lamp'] };
  const file = { id: 'f', name: 'f.stl', folder: 'Hook', access: 'owner' };
  assert.equal(destinationOf(info, ['Hook', 'Home'], []), 'folder');
  assert.equal(destinationOf(info, ['Hook/Parts'], [file]), 'project');
  assert.equal(destinationOf(info, ['Hook'], [file]), null);
  assert.equal(destinationOf(info, ['Hook', 'Home/Lamp/Parts'], []), null);
  assert.deepEqual(topmost(['Home', 'Home/Lamp', 'Homes']), ['Home', 'Homes']);
  const folders = ['Hook', 'Home', 'Home/Lamp', 'Old', 'Old/Hook', 'A', 'A/X', 'B', 'B/X'];
  assert.match(moveNotes(info, folders, [], ['Hook'], 'Old'), /Old already has a folder named Hook/);
  assert.match(moveNotes(info, folders, [], ['A/X', 'B/X'], 'Old'), /Those named X become one/);
  assert.equal(moveNotes(info, folders, [], ['Hook'], ''), '', 'it is there already');
  const removal = removalOf(info, ['A', 'A/X', 'Hook', 'Hook/Parts'], [file], [file, { ...file, id: 'g', access: 'edit' }]);
  assert.deepEqual(removal, { projects: ['Hook'], plain: ['A/X', 'A'], files: [], own: 1, returned: 1, others: ['Home/Lamp'] });
});

test('a file to upload is told apart from what its slicer adds to the name', () => {
  const { plainName, earlierVersion, commonName, joinProblem } = componentModule.exports;
  for (const [a, b] of [
    ['0_teste_encaixe_imprimir_primeiro_plate(01)_PETG_0.2_48m37s.gcode', '0_teste_encaixe_imprimir_primeiro_plate(01)_PLA_0.2_43m14s (1).gcode'],
    ['Hook_0.2mm_PLA.gcode', 'hook (2).gcode'], ['hook_v2.stl', 'Hook.stl'], ['box_plate_1_14h38m.gcode', 'box.gcode'],
  ]) assert.equal(plainName(a), plainName(b), `${a} / ${b}`);
  for (const [a, b] of [
    ['0_teste_encaixe_opcional_A_plate(01)_PETG_0.2_52m56s.gcode', '0_teste_encaixe_imprimir_primeiro_plate(01)_PETG_0.2_48m37s.gcode'],
    ['hook_2.stl', 'hook_3.stl'], ['hook 40.stl', 'hook 50.stl'], ['PLA.gcode', 'PETG.gcode'],
  ]) assert.notEqual(plainName(a), plainName(b), `${a} / ${b}`);
  const info = { mine: [], names: {}, shared: [], projects: ['Fit', 'Other'] };
  const file = (id, name, more = {}) => ({ id, name, kind: 'print', folder: 'Fit', addedAt: 1, ownerId: 'me', access: 'owner', can: { addVersion: true, remove: true }, ...more });
  const find = (list, name, folder = 'Fit') => earlierVersion(list, info, name, { folder })?.id;
  const hook = file('a', 'hook_PLA.gcode');
  assert.equal(find([hook], 'hook_PETG.gcode'), 'a');
  assert.equal(find([hook], 'hook.stl'), undefined, 'a model isn’t a version of a print file');
  assert.equal(find([hook], 'hook.gcode', 'Other'), undefined);
  assert.equal(find([{ ...hook, access: 'edit' }], 'hook.gcode'), undefined, 'of someone else');
  assert.equal(find([file('b', 'Fit test.gcode', { previousNames: ['hook_PLA.gcode'] })], 'hook.gcode'), 'b', 'by a name it had');
  assert.equal(commonName(['0_teste_encaixe_opcional_A_plate(01).gcode', '0_teste_encaixe_imprimir.gcode']), '0_teste_encaixe');
  assert.equal(commonName(['a.gcode', 'fit.gcode']), 'fit');
  assert.equal(joinProblem([hook, file('b', 'b.gcode')], info), '');
  assert.match(joinProblem([hook], info), /at least two/);
  assert.match(joinProblem([hook, file('b', 'b.gcode', { folder: 'Other' })], info), /same project/);
  assert.match(joinProblem([hook, file('b', 'b.gcode', { modelId: 'm' })], info), /hub sliced/);
});

test('bulk tagging adds and removes without repeating tags', () => {
  const { changeTags } = componentModule.exports;
  assert.deepEqual(changeTags(['PLA', 'Gift'], ['pla', 'New'], new Set(['gift'])), ['PLA', 'New']);
});

test('version history shows what is kept, pinned and removed', () => {
  const { renderVersion } = componentModule.exports;
  const item = {
    id: 'm',
    name: 'm.stl',
    addedAt: 0,
    can: { edit: true, share: true, versions: true, addVersion: true },
  };
  const base = {
    version: 1,
    current: false,
    name: 'm.stl',
    size: 10,
    sha256: 'abc',
    thumb: false,
    message: 'Thicker walls',
    by: 'ana',
    at: 1,
    restoredFrom: null,
    pinned: false,
    expiresAt: Date.UTC(2030, 0, 15),
    removedAt: null,
    prints: [],
  };
  const kept = renderVersion({ item, version: base });
  assert.match(kept, /Thicker walls/);
  assert.match(kept, /File kept until Jan 1\d, 2030/);
  assert.match(kept, />Restore</);
  assert.match(kept, />Pin</);
  assert.doesNotMatch(renderVersion({ item, version: { ...base, current: true } }), />Restore</);
  const gone = renderVersion({
    item,
    version: {
      ...base,
      expiresAt: null,
      removedAt: 5,
      prints: [{ id: 'p', name: 'p.gcode', ownerName: 'ana', removedAt: 5 }],
    },
  });
  assert.match(gone, /Thicker walls/);
  assert.match(gone, /p\.gcode · File removed on/);
  assert.doesNotMatch(gone, /download|Restore|>Pin</);
});

test('share dialog lists everyone and each person with their level', () => {
  const html = componentModule.exports.renderShare({
    people: [
      { id: 'a', username: 'ana', library: true },
      { id: 'b', username: 'bia', library: false },
    ],
    everyone: '',
    users: { a: 'edit' },
  });
  assert.doesNotMatch(html, /<select| title=/);
  assert.equal((html.match(/data-select/g) || []).length, 3);
  assert.match(html, /aria-label="Access of ana[^>]*>(?:(?!Access of).)*?Collaborate/s);
  assert.equal((html.match(/Has no library access yet/g) || []).length, 1);
});

test('maintenance rules are written, read back and described', () => {
  const { buildRule, readRule, describeSchedule } = componentModule.exports;
  const { preview } = require('../lib/recurrence');
  assert.equal(buildRule('MONTHLY', 3, 'completion', '2027-01-31'), 'FREQ=MONTHLY;INTERVAL=3');
  const end = buildRule('MONTHLY', 1, 'fixed', '2027-01-30');
  assert.deepEqual(preview(end, 'fixed', '2027-01-30', 3), ['2027-01-30', '2027-02-28', '2027-03-30']);
  assert.deepEqual(readRule(end), { frequency: 'MONTHLY', interval: 1 });
  const leap = buildRule('YEARLY', 1, 'fixed', '2028-02-29');
  assert.deepEqual(preview(leap, 'fixed', '2028-02-29', 2), ['2028-02-29', '2029-02-28']);
  assert.deepEqual(readRule(leap), { frequency: 'YEARLY', interval: 1 });
  assert.equal(readRule('FREQ=WEEKLY;BYDAY=MO').frequency, 'custom');
  assert.equal(describeSchedule({ rrule: 'FREQ=MONTHLY;INTERVAL=3', hoursEvery: 200 }), 'Every 3 months or every 200 h of printing');
  assert.equal(describeSchedule({ rrule: null, hoursEvery: null }), 'Once');
});

test('maintenance sorts by date and hours, with no value last', () => {
  const { sortPlans, sortRecords } = componentModule.exports;
  const plan = (id, daysLeft, hoursLeft = null, title = id) => ({ id, daysLeft, hoursLeft, title, printerName: 'K', status: 'upcoming', rrule: null, hoursEvery: null });
  const plans = [plan('hours-far', null, 50), plan('late', -2), plan('hours-near', null, 5), plan('soon', 3), plan('b', 9, null, 'B'), plan('a', 9, null, 'A')];
  const ids = (sort) => sortPlans(plans, sort).map((p) => p.id);
  assert.deepEqual(ids({ by: 'due', desc: false }), ['late', 'soon', 'a', 'b', 'hours-near', 'hours-far']);
  assert.deepEqual(ids({ by: 'due', desc: true }), ['a', 'b', 'soon', 'late', 'hours-far', 'hours-near']);
  assert.deepEqual(ids({ by: 'title', desc: false }).slice(0, 2), ['a', 'b']);
  const record = (id, doneOn, totalCents) => ({ id, doneOn, totalCents, title: id, printerName: 'K', actor: 'x', status: 'done' });
  const records = [record('new', '2026-12-02', 0), record('twin', '2026-12-02', 900), record('old', '2026-01-05', 100)];
  const order = (sort) => sortRecords(records, sort).map((r) => r.id);
  assert.deepEqual(order({ by: 'date', desc: true }), ['new', 'twin', 'old']);
  assert.deepEqual(order({ by: 'date', desc: false }), ['old', 'new', 'twin']);
  assert.deepEqual(order({ by: 'cost', desc: true }), ['twin', 'old', 'new']);
});

test('maintenance table and notifications show their state', async () => {
  const { renderPlanTable, renderNotice, renderHeader, testI18n } = componentModule.exports;
  const plan = { id: 'p', title: 'Belts', printerName: 'Kobra', rrule: 'FREQ=MONTHLY', hoursEvery: null, dueDate: '2026-12-01', dueHours: null, daysLeft: -20, hoursLeft: null, missed: 2, status: 'overdue' };
  const table = renderPlanTable([plan]);
  for (const text of [/Belts/, /20 days late/, /2 cycles missed/, /Every month/, /data-tone="danger">Late</]) assert.match(table, text);
  assert.match(table, /aria-expanded="false"/);
  assert.doesNotMatch(table, /type="checkbox"|action-set/); // only for those who manage it
  for (const label of ['Maintenance', 'Printer', 'Due', 'Schedule', 'Status']) assert.match(table, new RegExp(`class="sort-by">${label}<`));
  assert.match(table, /aria-sort="ascending"><button type="button" class="sort-by">Due</);
  const { renderPlanActions } = componentModule.exports;
  const managed = renderPlanActions([plan]);
  assert.match(managed, />Mark done today<\/button>/);
  for (const label of ['Skip', 'Edit']) assert.match(managed, new RegExp(`aria-label="${label}"`));
  assert.match(managed, /aria-label="More actions for Belts"/);
  assert.match(managed, /class="danger">End plan<\/button><\/div>/); // last in the menu
  assert.match(renderPlanActions([plan], { p: 'checked' }), /aria-disabled="true"[^>]*>Mark done today</);
  assert.doesNotMatch(renderPlanActions([{ ...plan, status: 'ended' }]), /action-set|<svg/);
  assert.doesNotMatch(table, /finance-detail/);
  assert.match(renderPlanTable([plan, { ...plan, id: 'q' }], 'p', 'Plan details'), /aria-expanded="true".*?<\/tr><tr role="row"><td class="finance-detail" role="cell" colSpan="5">Plan details<\/td><\/tr><tr id="maintenance-q"/);
  const notice = { id: 1, type: 'maintenance.due', params: { title: 'Belts', printer: 'Kobra', dueDate: '2026-12-01' }, link: '#maintenance/plan/p', at: 0, read: true, pending: true, resolved: false, archived: false, snoozedUntil: null };
  const html = renderNotice(notice, '2026-12-21');
  for (const text of [/Overdue since/, />Action needed</, /aria-label="Snooze"/, /aria-label="Archive"/, /popover="auto".*>Mute ones like this</]) assert.match(html, text);
  assert.doesNotMatch(html, /Not seen|>Seen</);
  assert.match(renderNotice({ ...notice, read: false }, '2026-12-21'), /class="notice unread".*visually-hidden">Not seen</);
  assert.doesNotMatch(html, /Mark as/);
  assert.match(renderNotice({ ...notice, pending: false, resolved: true }, '2026-12-21'), />Resolved</);
  // The date goes where the words put it, as a date element of its own.
  assert.match(renderNotice({ ...notice, snoozedUntil: Date.now() + 3 * 864e5 }, '2026-12-21'), /Comes back <time [^>]*>in 3 days<\/time>/);
  assert.match(renderHeader('member', 'maintenance'), /Management/);
  await testI18n.changeLanguage('pt-BR');
  try {
    assert.match(renderPlanTable([plan]), /20 dias de atraso.*2 ciclos perdidos/);
    assert.match(renderNotice(notice, '2026-12-21'), /Ação pendente.*Silenciar iguais a esta/);
  } finally { await testI18n.changeLanguage('en'); }
});

test('the first visit asks about push and says what to do next', () => {
  const { renderPushDialog } = componentModule.exports;
  const html = renderPushDialog(false);
  for (const text of [/After you choose Yes/, />Configure</, />No</, />Yes</]) assert.match(html, text);
  assert.match(renderPushDialog(true), /Now answer the browser.*Choose “Allow”.*disabled=""[^>]*>Yes</);
});

test('the event settings list what the account can get, by subject', () => {
  const { NOTIFICATION_GROUPS, defaultsFor } = require('../lib/notification-catalog');
  const pref = (type, own = {}) => ({ type, ...defaultsFor('operator', type), standard: defaultsFor('operator', type), ...own });
  const html = componentModule.exports.renderEvents([pref('print.paused'), pref('print.started'), pref('storage.low')]);
  for (const text of [/scope="rowgroup"><button.*?<span>Prints</, /Print paused/, /Account and system/]) assert.match(html, text);
  assert.doesNotMatch(html, /Your requests|Print resumed/); // nothing of theirs there
  const box = (label) => new RegExp(`<input[^>]*aria-label="${label}"[^>]*>`).exec(html)[0];
  assert.match(box('Print paused · Push'), /checked=""/);
  assert.doesNotMatch(box('Print started · Push'), /checked|disabled/);
  assert.match(box('Little disk space left · Push'), /disabled=""/); // no bell, no push
  // Closed to begin with, with an example in the words of a real one.
  assert.equal((html.match(/aria-expanded="false"/g) || []).length, 2);
  assert.equal((html.match(/<tr hidden=""/g) || []).length, 3);
  assert.match(html, /1 of 1 on|2 of 2 on/);
  assert.match(html, /<strong>Print paused<\/strong><span>Phone stand · Kobra X</);
  const every = NOTIFICATION_GROUPS.flatMap((group) => group.types.map(({ type }) => pref(type)));
  assert.doesNotMatch(componentModule.exports.renderEvents(every), /undefined|NaN|Invalid Date|<span><\/span>/);
});

test('a name suggests a free username', () => {
  const { suggestUsername } = componentModule.exports;
  assert.equal(suggestUsername('Élio Maria Souza'), 'elio.souza');
  assert.equal(suggestUsername('Ana'), 'ana');
  assert.equal(suggestUsername('Carla Dias Mendes', ['carla.mendes']), 'carla.dmendes');
  assert.equal(suggestUsername('Ana Lima', ['ana.lima']), 'ana.lima-00');
  assert.equal(suggestUsername(' 123 '), '');
});

test('a new user sees the color their username gives', () => {
  const { renderColorPreview, userColor } = componentModule.exports;
  const color = userColor('ana.souza');
  assert.match(renderColorPreview(' Ana.Souza '), new RegExp(`background:${color}.*>AS<`));
  assert.doesNotMatch(renderColorPreview('ana.souza'), />[^<]*#/);
  assert.doesNotMatch(renderColorPreview(' '), /background/);
});

test('reminders light up the printer owners, or the chosen people', () => {
  const { initials, renderRecipients, textOn, userColor } = componentModule.exports;
  assert.match(userColor('ana.souza'), /^#[0-9a-f]{6}$/);
  assert.equal(userColor('Ana.Souza'), userColor('ana.souza'));
  assert.notEqual(userColor('ana.souza'), userColor('bruno.lima'));
  assert.deepEqual(['#ffffff', '#ffff00', '#000000', '#0000ff'].map(textOn), ['black', 'black', 'white', 'white']);
  assert.deepEqual(['Ana Lima', 'bruno', 'ana.maria-souza', 'élio', ''].map(initials), ['AL', 'BR', 'AS', 'ÉL', '']);
  const owners = renderRecipients(['0'], null);
  assert.match(owners, /checked=""\/><span><span class="avatar" aria-hidden="true"[^>]*>AL<.*bruno/);
  assert.equal(owners.match(/checked=""/g).length, 1);
  assert.match(renderRecipients([], null), /no owners set/);
  const chosen = renderRecipients(['0'], ['1']);
  assert.equal(chosen.match(/type="checkbox"/g).length, 2);
  assert.equal(chosen.match(/checked=""/g).length, 1);
});

test('power buttons follow permissions and never offer to end a print without one', () => {
  const { renderPower, renderPowerOff, renderHomeActions } = componentModule.exports;
  const user = (...claims) => ({
    id: 'a', username: 'a', role: 'member',
    permissions: { claims: Object.fromEntries(['printers:view', ...claims].map((c) => [c, 'all'])), printers: 'all' },
  });
  const printer = (state = {}, power = {}) => ({
    id: 'sim', name: 'Sim', online: true, automations: [{ id: 'x', name: 'Exhaust fan' }],
    ...state, power: { on: true, active: false, scheduled: false, error: null, ...power },
  });
  assert.doesNotMatch(renderPower(printer(), user()), /<button/);
  const off = user('printers:power-off');
  assert.match(renderPower(printer(), off), /act-power" role="switch" aria-checked="true"/);
  assert.doesNotMatch(renderPower(printer(), off), /Exhaust fan|disabled/);
  assert.match(renderPower(printer(), user('printers:power-on')), /disabled/);
  assert.match(renderPower(printer(), user('printers:automations')), /Exhaust fan/);
  assert.doesNotMatch(renderPower(printer({}, { on: false }), user('printers:power-on')), /disabled/);
  assert.match(renderPower(printer({}, { on: false }), off), /disabled=""/);
  assert.match(renderPower(printer({}, { active: true, scheduled: true }), off), /after the print.*Keep on/);

  const printing = printer({}, { active: true });
  assert.doesNotMatch(renderPowerOff(printing, off), /Turn off now/);
  assert.match(renderPowerOff(printing, off), /Turn off after the print/);
  assert.match(renderPowerOff(printing, user('printers:power-off', 'printers:power-off-active')), /Turn off now and lose the print/);
  assert.match(renderPowerOff(printer({ temps: { nozzle: { cur: 180 } } }), off), /once it cools/);
  assert.doesNotMatch(renderPowerOff(printer(), off), /once it cools|after the print/);

  const form = renderHomeActions({ power: { sim: { via: 'webhook', target: '', saved: 'http://ha:8123/api/webhook/f48s...' } }, automations: [] }, [{ id: 'sim', name: 'Sim' }]);
  assert.match(form, /placeholder="http:\/\/ha:8123\/api\/webhook\/f48s\.\.\."/);
});

test('Home Assistant button messages from the server are translated', () => {
  const pt = require('../locales/pt-BR.json');
  const source = fs.readFileSync(path.join(__dirname, '../lib/home-actions.js'), 'utf8');
  const messages = [...source.matchAll(/(?:fail\(|unschedule\(id, |[?:] )'([A-Z][^']+ [^']+)'/g)].map((m) => m[1]);
  assert.ok(messages.length >= 14, String(messages.length));
  for (const text of messages) assert.ok(pt[text], text);
});

test('the camera timeline places layers by time, with real times for printed ones', () => {
  const { timeline, frameOf } = componentModule.exports;
  const now = Date.UTC(2026, 11, 22, 12);
  // The last layer takes half the print.
  const plan = { layers: 3, time: [0, 100, 200, 400], z: [0.2, 0.4, 0.6], used: { 0: [0, 10, 20, 30] }, roughGrams: false };
  const info = { job: 'j', status: 'ready', plan, frames: 3, done: 3, times: [[2, now - 60000]], startedAt: now - 200000 };
  const line = timeline(info, { progress: 40, layer: 2, totalLayers: 3, remaining: 480 }, now);
  assert.equal(line.position, 0.4);
  assert.equal(line.grams, 16);
  assert.deepEqual([line.at(0.1).layer, line.at(0.45).layer, line.at(0.9).layer], [1, 2, 3]);
  const past = line.at(0.3);
  assert.deepEqual([past.printed, past.recorded, past.at], [true, true, now - 60000]);
  const next = line.at(0.75);
  assert.deepEqual([next.printed, next.recorded, next.layer, next.grams], [false, false, 3, 30]);
  // 0.1 of the 0.6 that's left, at the printer's own pace.
  assert.equal(Math.round((next.at - now) / 1000), 80);
  assert.deepEqual([frameOf(1, 1342, 300), frameOf(1342, 1342, 300), frameOf(2, 3, 3)], [0, 299, 1]);
});

test('without the G-code the camera timeline goes by what the printer reports', () => {
  const { timeline } = componentModule.exports;
  const now = Date.now();
  const line = timeline({ job: 'j', status: 'none', grams: 40, startedAt: now - 1000000 }, { progress: 50, layer: 50, totalLayers: 100, remaining: 1000 }, now);
  const at = line.at(0.75);
  assert.deepEqual([at.layer, at.grams, at.roughGrams], [75, 30, true]);
  assert.equal(Math.round((at.at - now) / 1000), 480);
  const bare = timeline(null, { progress: 0 }, now);
  assert.deepEqual([bare.current, bare.at(0.5).layer, bare.at(0.5).at], [null, null, null]);
});

test('the camera overlay shows the layer, the machine and whether the roll is enough', async () => {
  const { renderCameraOverlay, testI18n } = componentModule.exports;
  await testI18n.changeLanguage('pt-BR');
  try {
    const now = Date.now();
    const plan = { layers: 2, time: [0, 100, 200], z: [0.2, 0.28], used: { 0: [0, 10, 20] }, roughGrams: false };
    const info = { job: 'j', status: 'ready', plan, frames: 2, done: 2, times: [[1, now - 7200000]], filament: [{ slot: 1, grams: 20 }] };
    const printer = {
      id: 'p', status: 'printing', online: true, temps: { nozzle: { cur: 219.6, target: 220 } }, fans: { part: 80, aux: null },
      slots: [{ index: 1, color: [1, 2, 3], type: 'PLA', ready: true }],
      job: { progress: 50, layer: 1, totalLayers: 2, elapsed: 100, remaining: 100, filamentTelemetry: { slot: 1 } },
    };
    const roll = (remainingGrams, spoolmanId) => [{ printerId: 'p', slot: 1, material: 'PETG', remainingGrams, spoolmanId }];
    const { card, panel } = renderCameraOverlay(printer, info, 0.2, now, roll(12));
    assert.match(card, /Camada 1 de 2/);
    assert.match(card, /layers\/0\?job=j/);
    assert.match(card, /Impressa às/);
    assert.match(card, /há 2h 0m/);
    assert.match(card, /10 \/ 20 g/);
    assert.match(panel, /0,2 \/ 0,28 mm/);
    assert.match(panel, /220°<small> \/ 220°/);
    assert.match(panel, /Suficiente para terminar/);
    // Spoolman still counts what this print has used: 12 g is only 2 g more.
    assert.match(renderCameraOverlay(printer, info, 0.2, now, roll(12, 7)).panel, /Insuficiente para terminar/);
    // Until a picture is there, the atlas's for that percent: 20% is the last of the second row.
    const early = renderCameraOverlay(printer, { ...info, status: 'making', atlas: true, done: 0 }, 0.2, now).card;
    assert.match(early, /layers\/atlas\?job=j/);
    assert.match(early, /background-position:100% 11\.1/);
    assert.doesNotMatch(early, /<img|Gerando/);
    const none = renderCameraOverlay(printer, { job: 'j', status: 'none' }, 0.9, now);
    assert.doesNotMatch(none.card, /<img|cam-layer-picture/);
    assert.match(none.card, /Horário estimado/);
  } finally {
    await testI18n.changeLanguage('en');
  }
});

test('the camera overlay has layouts for phones, with what matters most first', () => {
  const { layoutFor, renderCameraOverlay } = componentModule.exports;
  assert.deepEqual(
    [[390, 844], [844, 390], [820, 1180], [1440, 810], [600, 500]].map(([w, h]) => layoutFor(w, h)),
    ['tall', 'short', 'wide', 'wide', 'short']
  );
  const now = Date.now();
  const plan = { layers: 2, time: [0, 100, 200], z: [0.2, 0.4], used: { 0: [0, 10, 20] }, roughGrams: false };
  const info = { job: 'j', status: 'ready', plan, frames: 2, done: 2, times: [], filament: [{ slot: 0, grams: 20 }] };
  const printer = { id: 'p', status: 'printing', online: true, job: { progress: 50, layer: 1, totalLayers: 2, remaining: 600 } };
  const roll = [{ printerId: 'p', slot: 0, material: 'PLA', remainingGrams: 100 }];
  const panel = (layout) => renderCameraOverlay(printer, info, 0.2, now, roll, layout).panel;
  assert.match(panel('wide'), /cam-layer-picture/);
  const short = panel('short');
  assert.doesNotMatch(short, /cam-layer-picture/);
  assert.ok(short.indexOf('Enough to finish') < short.indexOf('Height'));
  assert.doesNotMatch(panel('tall'), /cam-layer-picture|<header>/);
});

test('segmented control marks the selected option and places the highlight on it', () => {
  const { renderSegmented } = componentModule.exports;
  const html = renderSegmented('c');
  assert.match(html, /role="group" aria-label="View" style="--segments:3;--at:2"/);
  assert.match(html, /segmented-thumb/);
  assert.match(html, /aria-pressed="false">A<.*aria-pressed="false">B<.*aria-pressed="true">C</);
  assert.doesNotMatch(renderSegmented('x'), /segmented-thumb/);
});

test('cancel is offered on any print or only on the person’s own', () => {
  const { mayStop } = componentModule.exports;
  const user = (scope) => ({ id: 'a', role: 'member', permissions: { claims: scope ? { 'print:cancel': scope } : {}, printers: 'all' } });
  assert.deepEqual(['all', 'own', null].map((scope) => mayStop(user(scope), {})), [true, false, false]);
  assert.deepEqual(['all', 'own', null].map((scope) => mayStop(user(scope), { ownJob: 'j' })), [true, true, false]);
});

test('the request timeline says who decided on each version and why, latest first', () => {
  const html = componentModule.exports.renderTimeline([
    { kind: 'submitted', at: 1, version: 1, actor: 'ana', actorId: 'a', file: 'part.gcode', note: 'Thanks' },
    { kind: 'rejected', at: 2, version: 1, actor: 'bia', actorId: 'b', note: 'Too thin', photos: ['p1'] },
    { kind: 'revised', at: 3, version: 2, actor: 'ana', actorId: 'a', file: 'part2.gcode', note: 'Thicker' },
    { kind: 'approved', at: 4, version: 2, actor: 'caio', actorId: 'c', note: '' },
    { kind: 'moved', at: 5, version: 2, actor: 'op', from: 3, to: 1, note: 'Urgent' },
    { kind: 'dispatch-sending', at: 6, version: 2, actor: 'op' },
    { kind: 'print-completed', at: 7, version: 2, actor: null },
  ]);
  const order = ['Approved by caio', 'No reason given', 'Position 3 to 1', 'Rejected by bia', 'Too thin', '/api/photos/p1'];
  assert.deepEqual(order.map((text) => html.indexOf(text)), order.map((text) => html.indexOf(text)).sort((a, b) => a - b));
  assert.ok(order.every((text) => html.includes(text)), html);
  assert.match(html, /<summary>Queue and printing · Print completed/);
  assert.equal((html.match(/<details/g) || []).length, 1);
  const waiting = componentModule.exports.renderTimeline([
    { kind: 'submitted', at: 1, version: 1, actor: 'ana' }, { kind: 'revised', at: 2, version: 2, actor: 'ana' },
  ]);
  assert.ok(waiting.indexOf('Waiting for review') < waiting.indexOf('Replaced before a decision'));
});

test('a comment says who wrote it, who sees it and what the reader may do', () => {
  const { renderComments, linkOf } = componentModule.exports;
  const comment = { id: 'c', text: 'Nice', photos: ['p'], author: 'ana', authorId: 'a', everyone: false, createdAt: 1, editedAt: 2, editable: false, removable: true };
  const html = renderComments({ comments: [comment], may: { comment: true, photos: true } });
  assert.match(html, /ana.*edited.*Only the author and the file’s owner.*Delete.*Nice/s);
  assert.doesNotMatch(html, />Edit</);
  assert.doesNotMatch(renderComments({ comments: [{ ...comment, removable: false }], may: {} }), />Delete</);
  assert.equal(linkOf('www.shop.example/a').href, 'https://www.shop.example/a');
  for (const text of ['Main St, 10', 'javascript:alert(1)', 'https://', '', undefined]) assert.equal(linkOf(text), null);
});

test('texts about comments and photos are translated', () => {
  const pt = require('../locales/pt-BR.json'), en = require('../locales/en.json');
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const texts = [
    ...read('lib/comments.js').matchAll(/fail\('([^']+ [^']+)'/g),
    ...['components/Comments', 'components/Photos', 'spools/FilamentPrints', 'requests/RequestTimeline']
      .flatMap((file) => [...read(`frontend/${file}.tsx`).matchAll(/i18n\.t\(\s*'([^']+)'/g)]),
  ].map((m) => m[1]);
  assert.ok(texts.length > 40, String(texts.length));
  for (const text of texts) assert.ok(pt[text] && en[text], text);
});

test('closing a print asks for a decision only when it can be closed', () => {
  const { renderClosing, renderFinalCosts } = componentModule.exports;
  const roll = { roll: 'spool:1', material: 'PLA', spoolmanId: 1, grams: 10, shared: true, stock: 'missing' };
  const data = { closed: null, blocks: ['missing'], revision: 1, consumerName: 'ana', rolls: [roll], otherCents: 90, people: [{ id: 'b', username: 'bia' }] };
  const blocked = renderClosing(data);
  assert.match(blocked, /Not taken from stock/);
  assert.doesNotMatch(blocked, /<form/);
  const ready = renderClosing({ ...data, blocks: [] });
  assert.match(ready, /value="0\.90"/);
  assert.match(ready, /Energy and other material, in R\$/);
  assert.match(ready, /name="creditor"/);
  assert.doesNotMatch(ready, /name="reason"/);
  assert.match(renderClosing({ ...data, blocks: [], decide: true }), /name="reason"/);
  assert.match(renderFinalCosts([{ version: 1, outcome: 'completed', state: 'pending' }]), /Awaiting closing/);
});

test('messages about closing and stopping prints are translated', () => {
  const pt = require('../locales/pt-BR.json'), en = require('../locales/en.json');
  const source = fs.readFileSync(path.join(__dirname, '../lib/closings.js'), 'utf8');
  const messages = [...source.matchAll(/fail\('([^']+ [^']+)'/g)].map((m) => m[1]);
  assert.ok(messages.length >= 8, String(messages.length));
  for (const text of [...messages, 'You can only stop your own prints', 'Another print is running now. Check it and try again.'])
    assert.ok(pt[text] && en[text], text);
});

test('the spools page opens the tab in the address, among those the person may see', () => {
  const before = { window: global.window, location: global.location };
  const render = (hash, role) => {
    global.location = { hash };
    return signedIn(role, () => componentModule.exports.renderSpoolsPage());
  };
  try {
    const first = render('#spools', 'admin');
    assert.match(first, /href="#spools\/filaments" aria-current="page"/);
    for (const tab of ['filaments', 'usage', 'expenses']) {
      const html = render('#spools/' + tab, 'admin');
      assert.match(html, new RegExp(`href="#spools/${tab}" aria-current="page"`));
      assert.equal(html.match(/aria-current/g).length, 1);
    }
    const viewer = render('#spools/reserves', 'viewer');
    assert.match(viewer, /href="#spools\/filaments" aria-current="page"/);
    assert.doesNotMatch(viewer, /#spools\/reserves|Register spool/);
  } finally {
    global.window = before.window;
    global.location = before.location;
    if (before.window === undefined) delete global.window;
    if (before.location === undefined) delete global.location;
  }
});

test('spool reserves split each owner into balance, own use and what others printed', () => {
  const { reserveShares, renderSpoolDetails } = componentModule.exports;
  const owner = (id, name, remaining, spool = 5) => ({ spool, owner: id, ownerName: name, paid: 100, initial: 500000, remaining });
  const use = (consumer, name, from, mg, spool = 5) => ({ spool, owner: from, consumer, consumerName: name, mg });
  const report = {
    reserves: [owner('a', 'Alice', 10000), owner('b', 'Bruno', 400000), owner('d', 'Dora', 0), owner('z', 'Zoe', 9000, 6)],
    totals: [],
    usage: [
      use('b', 'Bruno', 'b', 60000),
      use('c', 'Caio', 'b', 30000), // has no reserve of their own
      use('c', 'Caio', 'b', 5000),
      use('a', 'Alice', 'b', 5000),
      use('b', 'Bruno', 'b', 7000, 6),
    ],
  };
  const shares = reserveShares(5, report);
  assert.deepEqual(shares.map((s) => [s.owner, s.remaining, s.own, s.taken, s.total]), [
    ['b', 400000, 60000, 40000, 500000],
    ['a', 10000, 0, 0, 10000],
    ['d', 0, 0, 0, 0],
  ]);
  assert.deepEqual(Array.from(shares[0].others.values()), [{ name: 'Caio', mg: 35000 }, { name: 'Alice', mg: 5000 }]);
  const html = renderSpoolDetails({ id: 5, filament: { id: 1 } }, report);
  assert.match(html, /Filament reserves · 410 g/);
  // Each color has its own amount, and is a button of its own.
  const label = (text) => new RegExp(`<button[^>]*chart-${text[0]}[^>]*flex-grow:${text[1]}[^>]*aria-label="${text[2]}"[^>]*><strong>${text[3]}</strong>`);
  assert.match(html, label(['left', 400000, 'Bruno, Available balance, 400 g', '400 g']));
  assert.match(html, label(['own', 60000, 'Bruno, From own share, 60 g', '60 g']));
  assert.match(html, label(['others', 40000, 'Bruno, Used by others, 40 g', '40 g']));
  assert.match(html, label(['left', 10000, 'Alice, Available balance, 10 g', '10 g']));
  assert.equal(html.match(/class="chart-section/g).length, 4, 'nothing for a section without filament');
  assert.match(html, /No balance: Dora/);
  assert.doesNotMatch(html, /Zoe|NaN/);
});

test('the use of someone who went past their share counts what came from the others', () => {
  const { usedBy } = componentModule.exports;
  const use = (consumer, owner, mg, job = 'j1', spool = 5) => ({ spool, consumer, owner, mg, job });
  const usage = [use('a', 'a', 250000), use('a', 'b', 150000), use('a', 'c', 300000), use('b', 'a', 9000, 'j2'), use('a', 'a', 7000, 'j3', 6)];
  const { prints, total } = usedBy('a', 5, usage);
  assert.equal(total, 700000);
  assert.deepEqual(prints.map((p) => [p.job, p.mg]), [['j1', 700000]]);
});

test('a spool that is free to use shows what each person used, then what is left', () => {
  const { renderSpoolDetails } = componentModule.exports;
  const used = (consumer, consumerName, mg, job, spool = 5) => ({ spool, consumer, consumerName, mg, job });
  const spool = { id: 5, free: true, remaining_weight: 450, filament: { id: 1 } };
  const consumed = [used('b', 'Bruno', 50000, 'j1'), used('a', 'Alice', 300000, 'j2'), used('a', 'Alice', 200000, 'j3'), used('z', 'Zoe', 9000, 'j4', 6)];
  const names = (html) => [...html.matchAll(/class="chart-section[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);
  const html = renderSpoolDetails(spool, { reserves: [], totals: [], consumed });
  assert.deepEqual(names(html), ['Alice, 500 g', 'Bruno, 50 g', 'Free, 450 g']);
  assert.doesNotMatch(html, /No reserves on this spool|Zoe/);
  const own = [used('a', 'Alice', 500000, 'j2'), { spool: 5, mg: 50000, others: true }, used(null, undefined, 1000, 'j5')];
  assert.deepEqual(names(renderSpoolDetails(spool, { reserves: [], totals: [], consumed: own })), ['Alice, 500 g', 'Other people, 50 g', 'Not identified, 1 g', 'Free, 450 g']);
  assert.deepEqual(names(renderSpoolDetails({ ...spool, free: false }, { reserves: [], totals: [], consumed })), []);
});

test('usage awaiting assignment names the filament and the print instead of their ids', () => {
  const { renderPendingUsage, search } = componentModule.exports;
  const usage = {
    job: 'f09181ed-f3db', spool: 4, grams: 62.4, matches: ['r'],
    print: {
      item: 'Spiral vase', file: 'vase.gcode', printer: 'Kobra X', startedAt: 1797768000302, endedAt: 1797780907649,
      seconds: 12848, outcome: 'completed', library: { id: 'lib', version: 2 }, request: null,
    },
  };
  const props = {
    spool: { id: 4, filament: { id: 1, name: 'Ocean', material: 'PLA' } },
    requests: ['r', 'other'].map((id) => ({ id, title: 'Asked ' + id, version: 1, ownerName: 'Bia', fileName: 'vase.stl', created: 1 })),
    users: [{ id: 'a', username: 'alice' }],
  };
  const open = renderPendingUsage({ usage, ...props });
  assert.match(open, /src="\/api\/library\/lib\/versions\/2\/thumb"/);
  assert.match(open, /62\.4 g.*PLA · Ocean.*Spool #4.*Spiral vase.*Kobra X · <time dateTime="2026-12-\d+T.*3h 34m.*Who was it for\?/);
  assert.match(open, /Search partners or requests.*disabled=""[^>]*>Confirm usage/);
  assert.doesNotMatch(open, /f09181ed|Completed/);
  const known = renderPendingUsage({ usage: { ...usage, consumer: 'c', consumerName: 'Carla' }, ...props });
  assert.match(known, /62\.4 g.*Spool #4.*Spiral vase.*Carla/);
  assert.doesNotMatch(known, /Search partners|disabled=""/);
  const gone = renderPendingUsage({ usage: { ...usage, print: null }, ...props, spool: undefined });
  assert.match(gone, /Spool #4.*Print removed from the log/);
  const failed = renderPendingUsage({ usage: { ...usage, print: { ...usage.print, outcome: 'failed' } }, ...props });
  assert.match(failed, /Spiral vase.*Failed/);
  const loose = renderPendingUsage({ usage: { ...usage, matches: [] }, ...props });
  assert.match(loose, /Search partners"/);
  assert.deepEqual(search(['Vaso Espiral bia', 'Suporte bia'], 'BIA espirál', (t) => t), ['Vaso Espiral bia']);
});

test('charges name and link the spool and the print, and can be filtered and sorted', () => {
  const { describeCharges, everyCharge, findCharges, renderSpoolUsage } = componentModule.exports;
  const now = new Date(2026, 11, 22, 12).getTime(), day = 86400000;
  const row = (job, spool, consumer, owner, mg, cents, age, print) => ({
    job, spool, consumer, consumerName: consumer, owner, ownerName: owner, mg, cents, created: now - age * day, print,
  });
  const usage = [
    { ...row('job-1', 4, 'ana', 'admin', 52400, 497, 1, { title: 'Star', file: 'star.gcode', printer: 'Kobra X', own: false, listed: true }), request: 'req-1', version: 2 },
    row('job-2', 3, 'ana', 'ana', 36750, 404, 10, { own: false, listed: false }),
    row('job-3', 10, 'carla', 'admin', 4000, 1200, 40),
  ];
  const rolls = [{ id: 4, filament: { id: 1, name: 'Océano', material: 'PLA' } }, { id: 3, archived: true, filament: { id: 2, name: 'Red', material: 'PETG' } }];
  const rows = describeCharges(usage, rolls);
  const jobs = (view) => findCharges(rows, { ...everyCharge, ...view }, now).map((r) => r.job);
  assert.deepEqual(jobs({}), ['job-1', 'job-2', 'job-3']);
  assert.deepEqual(jobs({ sort: 'cost' }), ['job-3', 'job-1', 'job-2']);
  assert.deepEqual(jobs({ sort: 'charge', desc: false }), ['job-2', 'job-1', 'job-3']); // own filament costs nothing
  assert.deepEqual(jobs({ query: 'oceano star' }), ['job-1']);
  assert.deepEqual(jobs({ consumer: 'ana', owner: 'admin' }), ['job-1']);
  assert.deepEqual(jobs({ spool: '3' }), ['job-2']);
  assert.deepEqual(jobs({ period: '30' }), ['job-1', 'job-2']);
  const html = signedIn('admin', () => renderSpoolUsage({ usage, rolls, listed: (id) => id === 4 }));
  assert.match(html, /href="#spools\/filaments\/4">PLA · Océano<.*Spool #4.*href="#jobs\/print\/job-1">Star<.*Kobra X.*href="#request\/req-1">Request v2</);
  assert.match(html, /PETG · Red.*Print removed from the log/);
  assert.match(html, /Someone else’s print/);
  assert.doesNotMatch(html, /filaments\/3|print\/job-[23]|>job-/);
  assert.match(html, /aria-sort="descending"/);
  assert.doesNotMatch(html, /<select/);
  assert.match(html, />Consumer<span aria-hidden="true">↓<\/span><\/button><button[^>]*aria-pressed="false"[^>]*>Reserve owner</);
  assert.match(html, />Material cost<span aria-hidden="true">↑<\/span><\/button><button[^>]*>Original charge</);
  assert.doesNotMatch(html, / title=/);
  assert.match(html, /role="combobox"[^>]*aria-label="Consumer"[^>]*>.*?All consumers.*role="option" aria-selected="true".*?All consumers/);
  assert.match(html, /<tfoot.*93\.15 g/);
});

test('spools are searched, filtered and kept together by filament', () => {
  const { everySpool, findSpools } = componentModule.exports;
  const spool = (id, filament, name, material, remaining_weight, location) => ({
    id, filament: { id: filament, name, material }, remaining_weight, location, archived: false,
  });
  const list = [
    spool(1, 7, 'Red', 'PLA', 100, 'Shelf'), spool(2, 5, 'Black', 'PETG', 700, 'Dry box'), spool(3, 7, 'Red', 'PLA', 900, 'Dry box'),
  ];
  const ids = (view, order = 'name') => findSpools(list, { ...everySpool, ...view }, order).map((s) => s.id);
  assert.deepEqual(ids({}), [2, 1, 3]);
  assert.deepEqual(ids({}, 'name-desc'), [1, 3, 2]);
  assert.deepEqual(ids({}, 'left'), [2, 1, 3]); // 700 g before the 1,000 g of both red ones
  assert.deepEqual(ids({}, 'left-desc'), [1, 3, 2]);
  assert.deepEqual(ids({ location: 'Dry box' }), [2, 3]);
  assert.deepEqual(ids({ material: 'PLA', query: '#3' }), [3]);
  assert.deepEqual(ids({ query: 'shelf red' }), [1]);
});

test('typing in a list goes to the next option that starts with it', () => {
  const { typeAhead } = componentModule.exports;
  const options = ['Todos', 'Ágata', 'admin', 'ana.souza'].map((text) => ({ id: text, text }));
  assert.equal(typeAhead(options, 'a', 1), 1);
  assert.equal(typeAhead(options, 'a', 4), 1); // around the end
  assert.equal(typeAhead(options, 'AN', 1), 3);
  assert.equal(typeAhead(options, 'z', 0), -1);
  assert.equal(typeAhead([{ ...options[1], disabled: true }, options[2]], 'a', 0), 1);
});

test('arrows in a list pass over what cannot be chosen, and groups keep their positions', () => {
  const { sections, step } = componentModule.exports;
  const options = ['a', 'b', 'c', 'd'].map((id) => ({ id, text: id, disabled: id === 'a' || id === 'c', group: id < 'c' ? 'x' : 'y' }));
  assert.equal(step(options, -1, 'ArrowDown'), 1);
  assert.equal(step(options, 1, 'ArrowDown'), 3);
  assert.equal(step(options, 3, 'ArrowDown'), 3);
  assert.equal(step(options, 1, 'ArrowUp'), 1);
  assert.equal(step(options, 3, 'Home'), 1);
  assert.equal(step(options, 1, 'End'), 3);
  assert.equal(step([], -1, 'ArrowDown'), -1);
  assert.deepEqual(sections(options).map((s) => [s.group, s.start, s.options.length]), [['x', 0, 2], ['y', 2, 2]]);
});

// The input that holds the value of a Select for its form.
const carrierOf = (html) => {
  const [tag] = html.match(/<input[^>]*class="select-value"[^>]*>/);
  const attr = (name) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1];
  return { tag, attr };
};

test('a select gives its form a named value and shows the same option', async () => {
  const { renderSelect, testI18n } = componentModule.exports;
  await testI18n.changeLanguage('en');
  const options = ['a', 'b'].map((id) => ({ id, text: 'Option ' + id, detail: 'More ' + id }));
  const chosen = renderSelect({ label: 'Kind', name: 'kind', options, defaultValue: 'b' });
  assert.equal(carrierOf(chosen).attr('name'), 'kind');
  assert.equal(carrierOf(chosen).attr('value'), 'b');
  assert.match(chosen, /<button[^>]*role="combobox"[^>]*>.*?Option b.*?<\/button>/);
  assert.match(chosen, /role="option" aria-selected="true"[^>]*>.*?Option b.*More b/);
  // What isn't in the list is neither shown nor sent.
  const unknown = renderSelect({ label: 'Kind', name: 'kind', options, value: 'gone', placeholder: 'Pick one' });
  assert.equal(carrierOf(unknown).attr('value'), '');
  assert.match(unknown, /select-placeholder">Pick one/);
  const off = renderSelect({ label: 'Kind', name: 'kind', options, value: 'a', disabled: true });
  assert.match(off, /<button[^>]*disabled=""/);
  assert.match(carrierOf(off).tag, /disabled=""/);
  assert.doesNotMatch(chosen + unknown + off, /<select|title=/);
});

test('a select has a search field from 8 options, outside the form', () => {
  const { renderSelect } = componentModule.exports;
  const options = Array.from({ length: 8 }, (_, n) => ({ id: String(n), text: 'Option ' + n }));
  const search = /<input[^>]*form=""[^>]*type="search"/;
  assert.match(renderSelect({ label: 'Kind', options }), search);
  assert.doesNotMatch(renderSelect({ label: 'Kind', options: options.slice(1) }), search);
  assert.doesNotMatch(renderSelect({ label: 'Kind', options, searchable: false }), search);
  assert.match(renderSelect({ label: 'Kind', options: options.slice(6), searchable: true }), search);
});

test('an empty required select in a Field is reported and focused', async () => {
  const { renderSelectField, checkFields, testI18n } = componentModule.exports;
  await testI18n.changeLanguage('en');
  const options = [{ id: 'a', text: 'Ana' }];
  const html = renderSelectField({ name: 'owner', required: true, options }, 'Choose one');
  const [button] = html.match(/<button[^>]*role="combobox"[^>]*>/);
  const id = button.match(/ id="([^"]+)"/)[1];
  assert.ok(html.includes(`<label for="${id}">Paid to</label>`));
  assert.ok(button.includes(`aria-describedby="${id}-error"`));
  assert.match(button, /aria-invalid="true"/);
  // No tab stop and nothing to announce, but still an input the browser validates.
  const { tag, attr } = carrierOf(html);
  assert.match(tag, /aria-hidden="true"/);
  assert.equal(attr('tabindex'), '-1');
  assert.doesNotMatch(tag, /type="hidden"|disabled|readonly/i);
  // Stands in for the browser's own validation of that input.
  const formOf = (markup) => {
    const input = carrierOf(markup);
    const valueMissing = input.tag.includes('required=""') && !input.attr('value');
    const control = { willValidate: true, validity: { valid: !valueMissing, valueMissing }, focus: () => focused++ };
    return { elements: { namedItem: (name) => (name === input.attr('name') ? control : null) } };
  };
  let focused = 0;
  assert.deepEqual(checkFields(formOf(html), ['owner']), { owner: 'Fill in this field' });
  assert.equal(focused, 1);
  const filled = renderSelectField({ name: 'owner', required: true, options, defaultValue: 'a' });
  assert.deepEqual(checkFields(formOf(filled), ['owner']), {});
});

test('a select of people takes a list or option elements', () => {
  const { renderPersonSelects } = componentModule.exports;
  const people = [{ id: 'a', username: 'ana' }, { id: 'b', username: 'bia' }];
  const first = renderPersonSelects(people);
  assert.equal(carrierOf(first.people).attr('value'), ''); // nobody is chosen for the person
  assert.equal(carrierOf(first.options).attr('value'), 'a'); // as in a native select
  assert.equal(carrierOf(first.placeholder).attr('value'), '');
  assert.match(first.placeholder, /select-placeholder">Someone/);
  assert.equal((first.placeholder.match(/role="option"/g) || []).length, 2);
  const chosen = renderPersonSelects(people, 'b');
  for (const html of [chosen.people, chosen.options]) {
    assert.equal(carrierOf(html).attr('value'), 'b');
    assert.match(html, /<button[^>]*>.*?class="avatar".*?bia.*?<\/button>/);
    assert.doesNotMatch(html, /<select|<option/);
  }
});

test('consumption adds up by person or spool, apart from what was not charged', () => {
  const { describeCharges, groupCharges, renderSpoolUsage, sortConsumption } = componentModule.exports;
  const row = (job, spool, consumer, owner, mg, cents, more) => ({
    job, spool, consumer, consumerName: consumer, owner, ownerName: owner, mg, cents, created: 1, partner: true, print: { title: job, own: consumer === 'ana', listed: true }, ...more,
  });
  const free = { free: true, partner: false };
  const usage = [
    row('one', 3, 'ana', 'admin', 30000, 300), row('one', 3, 'ana', 'ana', 10000, 100), row('two', 4, 'ana', 'admin', 5000, 0, { free: true }),
    row('three', 3, 'diego', 'admin', 20000, 0, free), row('three', 3, 'diego', 'ana', 20000, 0, free),
  ];
  const brief = (by) => groupCharges(describeCharges(usage, []), by).map((g) => [g.key, g.prints, g.mg, g.own, g.cents, g.charge, g.free, g.allFree]);
  assert.deepEqual(brief('consumer'), [['ana', 2, 45000, 10000, 400, 300, 1, false], ['diego', 1, 40000, 0, 0, 0, 1, true]]);
  assert.deepEqual(brief('spool'), [['3', 2, 80000, 10000, 400, 300, 1, false], ['4', 1, 5000, 0, 0, 0, 1, true]]);
  const ordered = (by, desc) =>
    sortConsumption(groupCharges(describeCharges(usage, []), 'consumer'), 'consumer', { by, desc }).map((g) => g.key);
  assert.deepEqual(ordered('name', true), ['diego', 'ana']);
  assert.deepEqual(ordered('cost', false), ['diego', 'ana']);
  const all = signedIn('admin', () => renderSpoolUsage({ usage, rolls: [], listed: () => true }));
  const summary = all.slice(all.indexOf('summary-table'), all.indexOf('charges-table'));
  assert.match(summary, /aria-expanded="false" aria-label="Spools used by ana\. 10 g came from people’s own filament and 35 g from filament other people paid for\.".*1 not charged.*#statement\/general\/ana">View statement<.*diego.*No charge.*Total.*>3<.*85 g/);
  assert.doesNotMatch(summary, /general\/diego/); // not a partner, so there's no statement
  const own = signedIn('member', () => renderSpoolUsage({ usage, rolls: [], listed: () => true }));
  const mine = own.slice(own.indexOf('summary-table'), own.indexOf('charges-table'));
  assert.match(mine, /ana.*#statement\/detail/);
  assert.doesNotMatch(mine, /diego/); // only part of what others used is known
});


test('filament panel formats floating-point spool weights', () => {
  const { renderFilamentWeight } = componentModule.exports;
  assert.match(renderFilamentWeight(216.10000000000002, 22), /216\.1 g left/);
  assert.match(renderFilamentWeight(216.10000000000002, null), /216\.1 g/);
  assert.match(renderFilamentWeight(null, null), /— g/);
});


test('spool selection and adjustment format fractional weights', () => {
  const { renderSpoolWeightOptions, renderRollAdjustment } = componentModule.exports;
  assert.match(renderSpoolWeightOptions(), /216\.1 g/);
  assert.match(renderRollAdjustment(), /estimated 216\.1 g left of 1,000 g/);
});

test('the details of a file hold what its row leaves out', () => {
  const { renderFileDetails, renderLibraryRow } = componentModule.exports;
  const can = { edit: true, share: true, versions: true, addVersion: true };
  const file = { id: 'p', name: 'part.gcode', kind: 'print', folder: 'Work/Sub', addedAt: 1, size: 2048, material: 'PETG', estimate: '1h 5m', bedTemp: 40, can };
  const html = signedIn('operator', () => renderFileDetails(file));
  for (const text of ['Work/Sub', 'PETG', '1h 5m', '2 KB', 'Activity', 'Print file']) assert.ok(html.includes(text), text);
  assert.match(html, /re-slice/);
  const row = signedIn('operator', () => renderLibraryRow(file));
  assert.doesNotMatch(row, /PETG|1h 5m/);
  assert.match(row, /re-slice/, 'what to check before printing stays in the row');
  assert.match(row, /lib-start/);
  // Its history is for those who work on it.
  const theirs = signedIn('operator', () => renderFileDetails({ ...file, access: 'use', can: { edit: false, share: false, versions: false, addVersion: false } }));
  assert.doesNotMatch(theirs, /Activity/);
});

test('the New button uploads, and only makes folders for those who can only do that', () => {
  const { renderNewButton } = componentModule.exports;
  const both = renderNewButton(true, ['Upload files', 'Upload folder', 'New folder']);
  assert.match(both, /<\/span> New<\/button>/);
  assert.match(both, /More ways to add[\s\S]*New folder/);
  assert.match(renderNewButton(false, ['New folder']), /^<button[^>]*>New folder<\/button>$/);
  assert.equal(renderNewButton(false, []), '');
});

test('uploaded folders keep their structure, as deep as the library goes', () => {
  const { uploadFolder, accepted } = componentModule.exports;
  assert.equal(uploadFolder('', ''), '');
  assert.equal(uploadFolder('Work', 'Parts/Small'), 'Work/Parts/Small');
  assert.equal(uploadFolder('a/b', 'c/d/e/f'), 'a/b/c/d/e');
  assert.ok(accepted('Box.STL') && accepted('a.gcode.3mf'));
  assert.ok(!accepted('.DS_Store') && !accepted('notes.txt'));
});

test('every kind of library activity has words in both languages', () => {
  const { activityText, renderLibraryActivity, testI18n } = componentModule.exports;
  const actions = ['added', 'sliced', 'sliced-to', 'version', 'restored', 'printed', 'sent', 'renamed', 'moved', 'tagged', 'shared', 'deleted',
    'folder-created', 'folder-renamed', 'folder-shared', 'folder-removed', 'taken-over'];
  const event = { at: 1, by: 'ana', name: 'a.stl', folder: 'Work', from: 'x', to: 'y', version: 2, printer: 'Sim', tags: ['PLA'] };
  const before = testI18n.language;
  const words = {};
  try {
    for (const language of ['en', 'pt-BR']) {
      testI18n.changeLanguage(language);
      words[language] = actions.map((action) => activityText({ ...event, action }));
    }
  } finally {
    testI18n.changeLanguage(before);
  }
  actions.forEach((action, i) => {
    assert.notEqual(words.en[i], action);
    assert.notEqual(words.en[i], words['pt-BR'][i]);
    assert.doesNotMatch(words.en[i], /\{\{/);
  });
  assert.match(renderLibraryActivity([{ ...event, action: 'moved', from: '', to: 'Work' }]), /Moved a\.stl from To organize to Work[\s\S]*ana/);
});

test('library search forgives typos, accents and abbreviations, and marks what it found', () => {
  const { fuzzyMatch, renderLibraryRow, exactFirst, groupItems } = componentModule.exports;
  // The marked parts, or null when nothing is found.
  const found = (text, query) => {
    const match = fuzzyMatch([text], query);
    return match && match.ranges(text).map(([from, to]) => text.slice(from, to));
  };
  assert.deepEqual(found('Wall_Bracket.stl', 'BRACK'), ['Brack']);
  assert.deepEqual(found('Peça São João.stl', 'peca joao'), ['Peça', 'João']);
  assert.deepEqual(found('Pec\u0327a.stl', 'peca'), ['Pec\u0327a']);
  assert.deepEqual(found('wall_bracket.stl', 'braket'), ['bracket']);
  assert.deepEqual(found('wall_bracket.stl', 'barcket'), ['bracket']);
  assert.deepEqual(found('rootPart.stl', 'patr'), ['Part']);
  assert.deepEqual(found('wall_bracket.stl', 'brkt').join(''), 'brkt');
  assert.deepEqual(found('wall_bracket.stl', 'stl wall'), ['wall', 'stl']);
  for (const [text, query] of [['wall_bracket.stl', 'wall vase'], ['cart.stl', 'part'], ['plan 2023.stl', '2024'], ['box.stl', 'bax'], ['a.stl', ' ']])
    assert.equal(found(text, query), null, query);
  // Each word may be in another text; one found as typed isn't guessed at elsewhere.
  const both = fuzzyMatch(['petl.stl', 'PETG'], 'petg');
  assert.ok(both.exact);
  assert.deepEqual(both.ranges('petl.stl'), []);

  const files = ['braket.stl', 'bracket.stl', 'vase.stl'].map((name, i) => ({ id: name, name, kind: 'model', addedAt: i }));
  const list = (query) => exactFirst(groupItems(files, '', new Set(), query, 'all'), query).map(({ item }) => item.name);
  assert.deepEqual(list('bracket'), ['bracket.stl', 'braket.stl']);
  assert.deepEqual(list('braket'), ['braket.stl', 'bracket.stl']);
  const html = signedIn('operator', () => renderLibraryRow({ name: 'wall_<b>.gcode', tags: ['PETG'] }, { query: 'wall petg' }));
  assert.match(html, /<mark class="lib-found">wall<\/mark>/);
  assert.match(html, /<mark class="lib-found">PETG<\/mark>/);
  assert.doesNotMatch(html, /<b>/);
  assert.doesNotMatch(signedIn('operator', () => renderLibraryRow({})), /<mark/);
});

test('a dragged folder goes anywhere but inside itself or where it already is', () => {
  const { canMoveTo, activityText } = componentModule.exports;
  const to = (folder) => canMoveTo({ folders: ['Work/Parts'] }, folder);
  assert.deepEqual(['', 'Other', 'Work/Parts 2', 'Work/Other'].map(to), [true, true, true, true]);
  assert.deepEqual(['Work', 'Work/Parts', 'Work/Parts/Small'].map(to), [false, false, false]);
  assert.equal(canMoveTo({ folders: ['Work'] }, ''), false);
  assert.equal(canMoveTo({ ids: ['a'] }, 'Work'), true);
  assert.match(activityText({ action: 'folder-renamed', from: 'A', to: 'B/A' }), /^Moved the folder/);
  assert.match(activityText({ action: 'folder-renamed', from: 'A', to: 'B' }), /^Renamed the folder/);
});

test('an icon tells models from print files, in the list and the details', () => {
  const { renderLibraryRow, renderFileDetails } = componentModule.exports;
  for (const [kind, label, other] of [['model', 'Model', 'Print file'], ['print', 'Print file', 'Model']]) {
    const row = signedIn('operator', () => renderLibraryRow({ kind }));
    assert.match(row, new RegExp(`role="img" aria-label="${label}"[\\s\\S]*class="lib-name"`));
    assert.ok(!row.includes(`aria-label="${other}"`));
    assert.ok(signedIn('operator', () => renderFileDetails({ id: 'a', name: 'a', addedAt: 1, kind })).includes(`aria-label="${label}"`));
  }
});

test('a message in the status bar goes in the middle and moves nothing', () => {
  const { renderStatusLine } = componentModule.exports;
  const props = {
    slicer: { available: true, version: '2.3' },
    status: { queue: { count: 3, next: null }, reviews: 2, overdue: ['Kobra: Belts'] },
    printers: [{ id: 'a', name: 'Kobra', status: 'printing', online: true, job: { progress: 42 } }],
  };
  const plain = renderStatusLine(props);
  assert.match(plain, /status-left.*Connected.*v1\.0\.0.*status-right.*overdue.*Kobra 42%.*in the queue.*to review.*Slicer/);
  const html = renderStatusLine({ ...props, notice: { id: 1, message: 'Too far', bad: true } });
  assert.match(html, /class="status-line has-notice"/);
  assert.match(html, /status-notice bad"[^>]*><span role="alert">Too far</);
  assert.match(html, /v1\.0\.0.*status-notice.*status-right/);
  const items = (page) => page.replace(/ has-notice/, '').replace(/<span[^>]*status-notice.*?<\/span><\/span>/, '').replace(/ (id|aria-describedby)="[^"]*"/g, '');
  assert.equal(items(html), items(plain));
});

test('errors and alerts are kept, the newest first and repeats as one', () => {
  const { logged, currentAlerts, renderStatusLine } = componentModule.exports;
  let log = logged([], 'error', 'A', 1);
  log = logged(logged(log, 'error', 'A', 2), 'alert', 'A', 3);
  assert.deepEqual(log.map(({ kind, at, count }) => [kind, at, count]), [['alert', 3, 1], ['error', 2, 2]]);
  for (let i = 0; i < 80; i++) log = logged(log, 'error', `E${i}`, i);
  assert.equal(log.length, 50);
  assert.equal(new Set(log.map(({ id }) => id)).size, 50);
  const printers = [{ id: 'a', name: 'Kobra', status: 'error', online: true, error: 'Jam' }, { id: 'b', name: 'Voron', status: 'idle', online: true }];
  assert.deepEqual(currentAlerts(printers, {}, false), { 'printer:a': 'Kobra: Jam' });
  assert.deepEqual(Object.keys(currentAlerts([], { diskFree: 1, spoolmanOffline: true, overdue: ['Kobra: Belts'] }, true)), ['disk', 'spoolman', 'slicer', 'overdue:Kobra: Belts']);
  assert.match(renderStatusLine({ log: [] }), /aria-label="Errors and alerts"/);
  assert.match(renderStatusLine({ log: log.slice(0, 2) }), /aria-label="Errors and alerts: 2"/);
  assert.match(renderStatusLine({ log, notice: { id: 1, message: 'Too far', bad: true } }), /status-notice-open/);
  assert.doesNotMatch(renderStatusLine({ log, notice: { id: 1, message: 'Moved', bad: false } }), /status-notice-open/);
});

test('the status bar shows the checkout, running prints and the slicer', () => {
  const { renderStatusLine } = componentModule.exports;
  const plain = renderStatusLine({});
  assert.match(plain, /status-live all">Connected</);
  assert.match(plain, /status-version"[^>]*>.*?v1\.0\.0</);
  const reach = (...online) =>
    /status-live (\w+)">([^<]*)<strong>([^<]*)/
      .exec(renderStatusLine({ printers: online.map((on, i) => ({ id: `${i}`, name: 'P', status: 'idle', online: on })) }))
      .slice(1);
  assert.deepEqual(reach(true, true), ['all', 'Connected', '2/2']);
  assert.deepEqual(reach(true, false, false), ['some', 'Connected', '1/3']);
  assert.deepEqual(reach(false, false), ['none', 'Disconnected', '0/2']);
  const html = renderStatusLine({
    hub: { development: { branch: 'feature/x', worktree: '/home/a/hub-x' } },
    printers: [
      { id: 'a b', name: 'Kobra', status: 'printing', online: true, job: { file: 'part.gcode', progress: 42.9, remaining: 4200 } },
      { id: 'c', name: 'Idle one', status: 'idle', online: true },
      { id: 'd', name: 'Jammed', status: 'error', online: true },
    ],
  });
  assert.match(html, /feature\/x · hub-x</);
  assert.match(html, /href="#control\/a%20b">.*?Kobra 42% · 1h 10m left/);
  assert.match(html, /href="#control\/d" class="warn">.*?Jammed: Error/);
  assert.doesNotMatch(html, /Idle one/);
  const slicer = { available: false };
  assert.match(renderStatusLine({ slicer }), /Slicer: not reachable</);
  assert.match(renderStatusLine({ slicer, view: 'library' }), /class="warn"[^>]*>Slicer offline/);
  const quiet = renderStatusLine({ status: { queue: { count: 0, next: null }, reviews: 0, overdue: [], spoolmanOffline: false, slicing: [] } });
  assert.match(quiet, /href="#queue" class="status-empty">.*?Queue empty/);
  assert.doesNotMatch(quiet, /review|overdue|Disk|Spoolman/);
  const full = renderStatusLine({
    status: {
      queue: { count: 3, next: 'Hook' }, reviews: 2, overdue: ['Kobra: Belts'], diskFree: 5 * 1073741824, spoolmanOffline: true,
      slicing: [{ id: 's', name: 'a.stl', printer: 'Kobra' }],
    },
    uploads: [{ id: 1, name: 'big.stl', percent: 40 }],
  });
  for (const text of [/href="#queue">.*?3 in the queue/, /href="#requests\/pending">.*?2 to review/, /href="#maintenance" class="warn">.*?1 maintenance overdue/,
    /href="#settings\/storage" class="warn">.*?Disk: 5 GB free/, /Spoolman offline/, /Slicing <span class="status-name">a\.stl/, /big\.stl<\/span> 40%/])
    assert.match(full, text);
});

test('the file browser lists the open folder and searches those inside', () => {
  const { browsePrinter, browseLibrary, libraryFolders, sorted, crumbsOf } = componentModule.exports;
  const files = [{ name: 'cube.gcode', size: 5, modified: 2 }, { name: 'parts/clip.gcode', size: 7, modified: 9 }, { name: 'parts/old/clip_v1.gcode' }];
  const items = [
    { id: 'c', name: 'clip.gcode', addedAt: 1, sentAs: [{ printerId: 'sim', file: 'parts/clip.gcode' }] },
    { id: 'm', name: 'box.stl', kind: 'model', addedAt: 3, folder: 'boxes' },
    { id: 's', name: 'gift.gcode', addedAt: 2, access: 'use', sharedFolder: { id: 'x', name: 'Ana', path: '' } },
  ];
  const names = (list) => list.map((entry) => entry.name);
  const top = browsePrinter(files, '', '', items, 'sim');
  assert.deepEqual([names(top.folders), names(top.files), top.folders[0].count, top.folders[0].size], [['parts'], ['cube.gcode'], 2, 7]);
  const parts = browsePrinter(files, 'parts', '', items, 'sim');
  assert.deepEqual([names(parts.folders), names(parts.files), parts.files[0].item.id], [['old'], ['clip.gcode'], 'c']);
  assert.equal(browsePrinter(files, 'parts', '', items, 'other').files[0].item, undefined);
  assert.deepEqual(names(browsePrinter(files, '', 'clip', items, 'sim').files), ['clip.gcode', 'clip_v1.gcode']);

  const info = { mine: [], names: {}, shared: [{ id: 'x', name: 'Ana', ownerId: 'a', ownerName: 'ana', folders: [] }] };
  const mine = libraryFolders('mine', ['boxes'], info), shared = libraryFolders('shared', ['boxes'], info);
  const block = (item) => (item.kind === 'model' ? 'off' : '');
  assert.deepEqual(names(browseLibrary(items, mine, 'mine', '', '', block).files), []);
  assert.deepEqual(names(browseLibrary(items, [], 'loose', '', '', block).files), ['clip.gcode']);
  assert.equal(browseLibrary(items, mine, 'mine', 'boxes', '', block).files[0].blocked, 'off');
  assert.deepEqual(names(browseLibrary(items, shared, 'shared', '', '', block).folders), ['Ana']);
  assert.deepEqual(names(browseLibrary(items, shared, 'shared', 'x', '', block).files), ['gift.gcode']);

  const undated = [{ name: 'b', size: 1, modified: null }, { name: 'a', size: 2, modified: null }, { name: 'c', size: 3, modified: 4 }];
  assert.deepEqual(names(sorted(undated, { by: 'date', desc: true })), ['c', 'b', 'a']);
  assert.deepEqual(names(sorted(undated, { by: 'name', desc: false })), ['a', 'b', 'c']);
  assert.deepEqual(crumbsOf('a/b', 'Top').map((crumb) => crumb.path), ['', 'a', 'a/b']);
});

test('table columns sort text, numbers and dates, with no value always last', () => {
  const { compareValues, nextSort } = componentModule.exports;
  const sort = (values, desc) => [...values].sort((a, b) => compareValues(a, b, desc, 'en'));
  assert.deepEqual(sort(['b10', '', 'B9', null, 'a'], false), ['a', 'B9', 'b10', '', null]);
  assert.deepEqual(sort(['b10', '', 'B9', null, 'a'], true), ['b10', 'B9', 'a', '', null]);
  assert.deepEqual(sort([3, NaN, 0, 12], false), [0, 3, 12, NaN]);
  assert.deepEqual(sort([3, undefined, 0, 12], true), [12, 3, 0, undefined]);
  const old = new Date(2025, 0, 1), recent = new Date(2026, 0, 1), broken = new Date('x');
  assert.deepEqual(sort([recent, broken, old], false), [old, recent, broken]);
  assert.deepEqual(sort([old, broken, recent], true), [recent, old, broken]);
  assert.deepEqual(nextSort({ by: 'name', desc: false }, 'name'), { by: 'name', desc: true });
  assert.deepEqual(nextSort({ by: 'name', desc: true }, 'size'), { by: 'size', desc: false });
  assert.deepEqual(nextSort({ by: 'name', desc: true }, 'date', true), { by: 'date', desc: true });
});

test('row actions keep delete last in the menu and offer each action once per width', () => {
  const { renderRowActions } = componentModule.exports;
  const icon = 'path';
  const html = renderRowActions({
    label: 'More actions',
    main: { label: 'Print' },
    secondary: [{ label: 'Delete', icon, danger: true }, { label: 'Share', icon }, { label: 'Copy', icon }, { label: 'Pin', icon }],
    more: [{ label: 'Rename' }, false],
  });
  const [visible, menu] = html.split('class="row-menu"');
  assert.match(visible, />Print</);
  assert.match(visible, /aria-label="Share"[\s\S]*aria-label="Copy"/);
  assert.doesNotMatch(visible, /Delete|Pin|Rename/);
  assert.deepEqual([...menu.matchAll(/>([A-Za-z]+)<\/button>/g)].map((match) => match[1]), ['Share', 'Copy', 'Pin', 'Rename', 'Delete']);
  assert.equal((menu.match(/class="action-collapsed"/g) || []).length, 2);
  assert.match(menu, /class="danger">Delete</);
  const tight = renderRowActions({ label: 'More actions', tight: true, secondary: [{ label: 'Share', icon }] });
  assert.doesNotMatch(tight, /action-secondary|action-collapsed/);
  assert.match(renderRowActions({ label: 'More actions', main: { label: 'Print' } }), /class="action-more narrow-only"><\/span>/);
});

test('a field ties its control to the help and the error', () => {
  const { renderField } = componentModule.exports;
  const html = renderField({ label: 'Name', help: 'Shown in lists', error: 'Fill in this field', explanation: 'Long' });
  const described = html.match(/<input id="([^"]+)" aria-describedby="([^"]+)" aria-invalid="true" name="sample"/);
  assert.ok(described);
  assert.ok(html.includes(`<label for="${described[1]}">Name</label>`));
  for (const id of described[2].split(' ')) assert.ok(html.includes(`<p id="${id}"`));
  assert.ok(html.indexOf('<input') < html.indexOf('hub-field-help') && html.indexOf('hub-field-help') < html.indexOf('hub-field-error'));
  assert.match(html, /aria-label="More about Name"/);
});

test('a form without browser bubbles says what is wrong and focuses the first field', async () => {
  const { checkFields, testI18n } = componentModule.exports;
  await testI18n.changeLanguage('en');
  const focused = [];
  const control = (name, validity) => ({ willValidate: true, validity: { valid: !Object.keys(validity).length, ...validity }, minLength: 8, focus: () => focused.push(name) });
  const controls = { name: control('name', {}), password: control('password', { tooShort: true }), owner: control('owner', { valueMissing: true }) };
  const form = { elements: { namedItem: (name) => controls[name] || null } };
  assert.deepEqual(checkFields(form, ['name', 'password', 'owner', 'gone'], { owner: 'Choose who was paid' }), {
    password: 'Use at least 8 characters',
    owner: 'Choose who was paid',
  });
  assert.deepEqual(focused, ['password']);
});

test('file sizes use the decimal separator of the language', async () => {
  const { fileSize, testI18n } = componentModule.exports;
  assert.equal(fileSize(3040870), '2.9 MB');
  await testI18n.changeLanguage('pt-BR');
  try {
    assert.equal(fileSize(3040870), '2,9 MB');
    assert.equal(fileSize(450637070336), '419,7 GB');
    assert.equal(fileSize(119537664), '114 MB');
  } finally {
    await testI18n.changeLanguage('en');
  }
});

test('a print time leaves out seconds that say nothing', () => {
  const { shortTime } = componentModule.exports;
  assert.equal(shortTime('2h 5m 0s'), '2h 5m');
  assert.equal(shortTime('45m 12s'), '45m 12s');
  assert.equal(shortTime('10m 10s'), '10m 10s');
  assert.equal(shortTime('0s'), '0s');
  assert.equal(shortTime(null), undefined);
});

test('a long list of devices shows the last five used until asked for the rest', () => {
  const { renderSessions } = componentModule.exports;
  const session = (n) => ({ id: `s${n}`, userAgent: `Agent${n}`, ip: `10.0.0.${n}`, createdAt: n, lastSeen: n, current: n === 7 });
  const html = renderSessions([1, 2, 3, 4, 5, 6, 7].map(session));
  assert.match(html, /10\.0\.0\.7/);
  assert.match(html, /10\.0\.0\.3/);
  assert.doesNotMatch(html, /10\.0\.0\.2/);
  assert.match(html, /aria-expanded="false"[^>]*>Show all \(7\)/);
  assert.doesNotMatch(renderSessions([1, 2].map(session)), /Show all/);
});

test('the camera box follows the printer from its plug to its first answer', () => {
  const { powerPhase, powerMessages, renderCameraEmpty, WAKING_MS, GREETING_MS } = componentModule.exports;
  const now = 1e12;
  const phase = (online, reported, { since = null, target, onlineAt = null } = {}) =>
    powerPhase({ online, power: reported === undefined ? null : { reported, since } }, target, onlineAt, now);
  assert.equal(phase(false, 'off'), 'off');
  assert.equal(phase(true, 'off'), 'online', 'it still answers, so the report is out of date');
  assert.equal(phase(false, 'off', { target: true }), 'waking');
  assert.equal(phase(false, null, { target: true }), 'waking', 'without reports, from the click');
  assert.equal(phase(true, 'on', { target: false }), 'turning-off');
  assert.equal(phase(false, 'on', { since: now - 1000 }), 'waking');
  assert.equal(phase(false, 'on', { since: now - WAKING_MS }), 'silent');
  assert.equal(phase(false, 'on'), 'silent', 'it was on before the hub started');
  assert.equal(phase(true, 'on', { onlineAt: now - 1000 }), 'greeting');
  assert.equal(phase(true, 'on', { onlineAt: now - GREETING_MS }), 'online');
  assert.equal(phase(false, undefined), 'offline');
  assert.equal(phase(true, undefined), 'online');

  const box = (online, power) => renderCameraEmpty({ id: 'p', name: 'P', online, power });
  assert.match(box(true, null), /No camera.*Reload camera/);
  assert.match(box(false, null), /Printer offline.*Reload camera/);
  assert.doesNotMatch(box(false, { reported: 'off' }), /Reload camera|No camera/);
  const pt = require('../locales/pt-BR.json');
  for (const message of Object.values(powerMessages).flat()) assert.ok(pt[message], message);
});

test('a failure alert marks the picture, and only offers answers to who can control the printer', () => {
  const { renderFailureAlert, renderWatchBadge } = componentModule.exports;
  const alert = { id: 7, at: Date.now(), level: 'failure', pause: 'done', resumes: true, boxes: [{ x: 100, y: 60, w: 40, h: 20 }], width: 640, height: 360 };
  const show = (role, change) => signedIn(role, () => renderFailureAlert({ state: 'suspect', alert: { ...alert, ...change } }));
  const paused = show('admin');
  assert.match(paused, /src="\/api\/printers\/sim\/watch\/7"/);
  assert.match(paused, /<rect x="80" y="50" width="40" height="20"/);
  assert.match(paused, /Resume and keep watching/);
  assert.match(paused, /Resume and silence for this print/);
  const viewer = show('viewer');
  assert.match(viewer, /The hub paused the print/);
  assert.doesNotMatch(viewer, /<button/);
  const failed = show('admin', { pause: 'failed', resumes: false });
  assert.match(failed, /still printing/);
  assert.doesNotMatch(failed, /Resume/);
  assert.equal(renderFailureAlert({ state: 'watching' }), '');
  assert.match(renderWatchBadge({ state: 'blind', reason: 'camera' }), /Not watching · no picture from the camera/);
  assert.equal(renderWatchBadge(), '');
});
