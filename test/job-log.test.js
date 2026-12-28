// The job log: order, long lists, the summary of a print, and its dialogs in a browser.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const esbuild = require('esbuild');
const { bundle } = require('./frontend-bundle');
const { chrome, startBrowser } = require('./browser');

const { sortJobs, sortItems, summarizeJobs, visibleRows, madeFor, renderSummary } = bundle(`
  import { renderToStaticMarkup } from 'react-dom/server';
  import { AttemptSummary } from './frontend/jobs/AttemptDialog';
  export { madeFor } from './frontend/jobs/AttemptDialog';
  export { sortJobs, sortItems, summarizeJobs, visibleRows } from './frontend/jobs/model';
  export const renderSummary = (props) => renderToStaticMarkup(<AttemptSummary {...props} />);
`);

const job = (id, props = {}) => ({
  id, item: id, file: `${id}.gcode`, printerId: 'sim', printerName: 'Simulator', startedAt: 1, outcome: 'completed',
  quantity: 1, quantitySet: true, printSeconds: 60, grams: 10, ...props,
});
const ids = (list) => list.map((entry) => entry.id);

test('every column sorts, with no value last both ways', () => {
  const jobs = [
    job('b10', { startedAt: 3, grams: null, printSeconds: 0, outcome: 'failed' }),
    job('B2', { startedAt: 1, grams: null, filamentPlan: [{ grams: 4 }, { grams: 3 }], quantitySet: false, printerName: 'Alpha' }),
    job('a', { startedAt: 2, grams: 5, printSeconds: 30, quantity: 4 }),
  ];
  assert.deepEqual(ids(sortJobs(jobs, { by: 'started', desc: true })), ['b10', 'a', 'B2']);
  assert.deepEqual(ids(sortJobs(jobs, { by: 'item', desc: false })), ['a', 'B2', 'b10']);
  assert.deepEqual(ids(sortJobs(jobs, { by: 'printer', desc: false }))[0], 'B2');
  assert.deepEqual(ids(sortJobs(jobs, { by: 'outcome', desc: true }))[0], 'b10');
  assert.deepEqual(ids(sortJobs(jobs, { by: 'quantity', desc: true })), ['a', 'b10', 'B2']);
  assert.deepEqual(ids(sortJobs(jobs, { by: 'filament', desc: false })), ['a', 'B2', 'b10']);
  assert.deepEqual(ids(sortJobs(jobs, { by: 'filament', desc: true })), ['B2', 'a', 'b10']);
  assert.deepEqual(ids(sortJobs(jobs, { by: 'time', desc: false })), ['a', 'B2', 'b10']);
  const { rows } = summarizeJobs([job('x', { quantity: 2 }), job('y', { quantity: 9 }), job('z', { outcome: 'failed' })]);
  const items = (by, desc) => sortItems(rows, { by, desc }).map((group) => group.item);
  assert.deepEqual(items('items', true), ['y', 'x', 'z']);
  assert.deepEqual(items('failed', false), ['z', 'y', 'x']);
  assert.deepEqual(items('last', true).at(-1), 'z');
});

test('a long list is drawn in parts, starting around a linked print', () => {
  assert.deepEqual(visibleRows(10, -1, 0, 0), { from: 0, to: 10 });
  assert.deepEqual(visibleRows(300, -1, 0, 0), { from: 0, to: 25 });
  assert.deepEqual(visibleRows(300, -1, 0, 2), { from: 0, to: 75 });
  assert.deepEqual(visibleRows(300, 24, 0, 0), { from: 0, to: 25 });
  assert.deepEqual(visibleRows(300, 200, 0, 0), { from: 195, to: 220 });
  assert.deepEqual(visibleRows(300, 30, 1, 0), { from: 0, to: 50 });
  assert.deepEqual(visibleRows(300, 299, 0, 1), { from: 294, to: 300 });
});

const detail = {
  revision: 1, certainty: 'external', decided: false, settled: false, outcome: 'completed', owner: null, request: null, rolls: [],
  unassigned: [{ slot: 0, grams: 3 }], issues: ['slot'], options: [{ roll: 'spool:7' }], people: [{ id: 'a', username: 'ana' }], requests: [],
  may: { link: true, requests: true, reconcile: true }, reconciled: false,
};

test('the summary says in words what the API answers with codes', () => {
  assert.equal(madeFor({ certainty: 'confirmed', decided: true, owner: 'ana' }), 'ana');
  assert.equal(madeFor({ certainty: 'external', decided: true, owner: null }), 'External print');
  assert.equal(madeFor({ certainty: 'external', decided: false, owner: null }), 'Not confirmed');
  assert.match(madeFor({ certainty: 'suggested', decided: false, owner: null }), /One request may match/);
  const source = fs.readFileSync(path.join(__dirname, '../lib/attempts.js'), 'utf8');
  const issues = [...source.matchAll(/issues\.add\('(\w+)'\)/g)].map((match) => match[1]);
  const html = renderSummary({
    job: job('Star'),
    data: { ...detail, outcome: 'cancelled', issues: [...issues, 'unlinked'], rolls: ['slicer', 'gcode', 'progress', 'manual', 'telemetry'].map((source, i) => ({ roll: `spool:${i}`, grams: 1, source })) },
  });
  assert.match(html, /data-tone="neutral">Cancelled</);
  assert.match(html, /Star\.gcode/);
  assert.doesNotMatch(html, />(external|cancelled|slicer|gcode|progress|manual|telemetry|snapshot|weight|slot|unlinked|debit)</);
});

// The page with 60 prints and a hub that only remembers what it was sent.
const page = `
  import { createRoot } from 'react-dom/client';
  import { ConfirmDialogHost } from './frontend/components/ConfirmDialog';
  import { JobLogPage } from './frontend/jobs/JobLogPage';
  import i18n from './frontend/i18n';
  i18n.changeLanguage(new URLSearchParams(location.search).get('lang') || 'en');
  const claims = { 'history:view': 'all', 'history:manage': 'all', 'inventory:reconcile': 'all', 'print:start': 'all', 'print:direct': 'all', 'costs:spools': 'all' };
  window.HubChrome = { snapshot: () => ({ user: { id: 'u', username: 'ana', role: 'member', permissions: { claims, printers: 'all' } } }) };
  window.PrinterDashboard = { list: () => [{ id: 'sim', name: 'Simulator', online: true, status: 'idle' }] };
  window.sent = []; window.broken = []; addEventListener('error', (e) => broken.push(e.message));
  let detail = ${JSON.stringify(detail)};
  const jobs = Array.from({ length: 60 }, (_, i) => ({ ...${JSON.stringify(job('x'))}, id: 'j' + i, item: i ? 'Print with a rather long name number ' + i : 'Star', startedAt: Date.now() - i * 3600000, outcome: ['completed', 'failed', 'cancelled'][i % 3] }));
  window.fetch = async (url, { method = 'GET', body } = {}) => {
    if (method !== 'GET') sent.push([method, url, body && JSON.parse(body)]);
    if (url.endsWith('/attempt/link')) detail = { ...detail, revision: 2, certainty: 'confirmed', decided: true, owner: 'ana' };
    if (url.endsWith('/attempt/reconcile')) detail = { ...detail, revision: 3, reconciled: true, rolls: [{ roll: 'spool:7', grams: 12, source: 'manual', reason: 'Weighed' }], unassigned: [], issues: [] };
    const answer = url === '/api/jobs' ? jobs : url === '/api/display-settings' ? { currency: 'BRL' } : url === '/api/spool-usage' ? [{ jobId: 'j0', spools: [{ spoolId: 7, grams: 3 }], review: false }]
      : url.includes('/attempt') ? detail
      : url.startsWith('/api/closings') ? { closed: null, blocks: [], revision: 2, consumerName: 'ana', rolls: [], otherCents: 90, people: [{ id: 'b', username: 'bia' }] }
      : url.endsWith('filament-telemetry') ? { source: null, latest: null, candidates: [], unassignedMm: 0, interruptions: 0 }
      : url.endsWith('spool-debits') ? [] : url.endsWith('filament-assessment') ? { available: true, observedAt: 1, lines: [], slots: [{ slot: 0, spoolmanId: 7, material: 'PLA' }] } : {};
    return new Response(JSON.stringify(answer), { headers: { 'Content-Type': 'application/json' } });
  };
  createRoot(document.getElementById('root')).render(<section className="view page"><div id="fork-jobs"><JobLogPage /></div><ConfirmDialogHost /></section>);
`;

const skip = process.env.CI || chrome ? false : 'Chrome not found';
test('the job log in a browser', { skip, timeout: 60000 }, async (t) => {
  const script = esbuild.buildSync({
    stdin: { contents: page, resolveDir: path.join(__dirname, '..'), loader: 'tsx' },
    bundle: true, format: 'iife', jsx: 'automatic', write: false, define: { 'process.env.NODE_ENV': '"production"' },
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
    assert.equal(exceptionDetails, undefined, exceptionDetails?.exception?.description);
    return result.value;
  };
  const settle = () => run('new Promise((r) => setTimeout(r, 250))');
  const press = async (element) => {
    const [x, y] = await run(`(() => { const e = ${element}; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await settle();
  };
  const one = (css) => `document.querySelector(${JSON.stringify(css)})`;
  const button = (text, within = 'body') => `[...document.querySelectorAll(${JSON.stringify(`${within} :is(button, a)`)})].find((b) => b.textContent === ${JSON.stringify(text)} && b.getClientRects().length)`;
  const titles = () => run(`[...document.querySelectorAll('dialog[open] .modal-head h3')].map((h) => h.textContent)`);
  const saves = () => run(`[...document.querySelectorAll('dialog[open] .btn.primary')].map((b) => b.textContent)`);
  const type = async (css, text) => {
    await press(one(css));
    await send('Input.insertText', { text });
    await settle();
  };
  const open = async (width, height, query = '', hash = '#jobs') => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
    await send('Page.navigate', { url: 'about:blank' });
    await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/${query}${hash}` });
    for (let i = 0; i < 60 && !(await run('!!document.querySelector("tbody tr")')); i++) await settle();
  };
  const shot = async (name) => {
    if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, name), Buffer.from((await send('Page.captureScreenshot', {})).data, 'base64'));
  };
  const rows = () => run('document.querySelectorAll("tbody tr").length');

  await t.test('it sorts the whole list, remembers it and grows in parts', async () => {
    await open(1280, 800);
    await shot('desktop.png');
    assert.equal(await rows(), 25);
    await press(button('Show more'));
    assert.equal(await rows(), 50);
    assert.notEqual(await run('getComputedStyle(document.querySelector(".action-secondary")).display'), 'none');
    await press(`${one('th:first-child')}.querySelector('button')`);
    assert.match(await run(`${one('tbody tr')}.textContent`), /number 59/);
    assert.equal(await rows(), 25);
    assert.deepEqual(await run('JSON.parse(localStorage.jobsSort)'), { by: 'started', desc: false });
    assert.equal(await run('document.querySelectorAll("#root select, #root [title]").length'), 0);
    await run('localStorage.clear()');
  });

  await t.test('a link shows its print, however far down the list', async () => {
    await open(1280, 800, '', '#jobs/print/j55');
    assert.equal(await run(`!!${one('[data-link="#jobs/print/j55"]')}`), true);
    assert.ok((await rows()) <= 25);
    await press(button('Show previous rows'));
    assert.ok((await rows()) > 25);
    await run('location.hash = "#jobs/print/j2"');
    await settle();
    assert.equal(await run(`!!${one('[data-link="#jobs/print/j2"]')}`), true);
  });

  await t.test('tabs ask before losing changes and show one save button', async () => {
    await open(1280, 800);
    await press(button('Details'));
    assert.deepEqual([await titles(), await saves()], [['Star'], []]);
    await shot('summary.png');
    await press(button('Assignment', 'dialog'));
    assert.deepEqual(await saves(), ['Confirm assignment']);
    await type('[name=reason]', 'Made for ana');
    await press(button('Filament', 'dialog'));
    assert.deepEqual(await titles(), ['Star', 'Discard changes?']);
    await press(button('Keep editing'));
    assert.equal(await run(`${one('[name=reason]')}.value`), 'Made for ana');
    await press(button('Confirm assignment'));
    assert.match(await run(`${one('dialog .hub-field-error')}.textContent`), /Fill in/);
    await press(one('dialog .select'));
    await press(`[...document.querySelectorAll('dialog [role=option]')].find((o) => o.textContent.includes('ana'))`);
    await shot('assignment.png');
    await press(button('Confirm assignment'));
    assert.deepEqual(await run('sent.at(-1)'), ['POST', '/api/jobs/j0/attempt/link', { to: 'user', user: 'a', reason: 'Made for ana', revision: 1 }]);
    await press(button('Filament', 'dialog')); // saved, so nothing to ask
    assert.deepEqual([await titles(), await saves()], [['Star'], ['Reconcile usage']]);
    await shot('usage.png');
    await type('[name="spool:7"]', '12');
    await type('[name=reason]', 'Weighed');
    await press(button('Reconcile usage'));
    assert.deepEqual(await run('sent.at(-1)[2]'), { rolls: [{ roll: 'spool:7', grams: 12 }], reason: 'Weighed', revision: 2 });
    await press(button('Cost', 'dialog'));
    assert.deepEqual(await run('broken'), []);
    assert.deepEqual([await titles(), await saves()], [['Star'], ['Close this print']]);
    await shot('cost.png');
    await press(one('[data-modal-close]'));
    assert.deepEqual(await titles(), []);
  });

  await t.test('the menu changes the outcome, records usage and names what it deletes', async () => {
    const menu = async (text) => {
      await press(one('tbody .action-more button'));
      await press(button(text, '.row-menu'));
    };
    await run('sent.length = 0');
    await menu('Change outcome…');
    await shot('outcome.png');
    await press(one('dialog .select'));
    assert.deepEqual(await run(`[...document.querySelectorAll('dialog [role=option]')].map((o) => o.textContent)`), ['Completed', 'Cancelled', 'Failed', 'Unknown']);
    await press(`[...document.querySelectorAll('dialog [role=option]')][3]`);
    await press(button('Change outcome', 'dialog'));
    assert.deepEqual([await titles(), await run('sent.at(-1)')], [[], ['PATCH', '/api/jobs/j0', { outcome: 'unknown' }]]);
    await menu('Record 3 g');
    assert.deepEqual(await titles(), ['Record 3 g in Spoolman?']);
    await press(button('Cancel', 'dialog'));
    await menu('Delete');
    assert.deepEqual(await titles(), ['Delete Star?']);
    await shot('delete.png');
    await press(button('Delete', 'dialog'));
    assert.deepEqual(await run('sent.at(-1).slice(0, 2)'), ['DELETE', '/api/jobs/j0']);
  });

  await t.test('on a phone, rows take two lines and open the details', async () => {
    for (const lang of ['en', 'pt-BR']) {
      await open(390, 800, `?lang=${lang}`);
      const look = await run(`(() => {
        const rows = [...document.querySelectorAll('tbody tr')];
        return { wide: document.documentElement.scrollWidth, tallest: Math.max(...rows.map((r) => r.offsetHeight)), page: document.documentElement.scrollHeight };
      })()`);
      assert.equal(look.wide, 390);
      assert.ok(look.tallest <= 100, `${look.tallest}`);
      assert.ok(look.page < 3000, `${look.page}`);
      await shot(`phone-${lang}.png`);
      assert.equal(await run(`${one('.jobs-sort')}.getClientRects().length`), 0);
      await press(one('.filter-toggle'));
      await press(one('.jobs-sort .job-icon-button'));
      assert.match(await run(`${one('tbody tr')}.textContent`), /number 59/);
      await shot(`phone-filters-${lang}.png`);
      await press(one('.jobs-sort .job-icon-button'));
      await press(one('tbody .job-name'));
      assert.deepEqual(await titles(), ['Star']);
      await shot(`phone-details-${lang}.png`);
      await press(one('[data-modal-close]'));
      await run('location.hash = "#jobs/items"');
      await settle();
      await shot(`phone-items-${lang}.png`);
      await press(one('tbody .job-name'));
      assert.equal((await titles()).length, 1);
      await press(one('[data-modal-close]'));
    }
  });

  await t.test('the filament estimate and past prints keep one save button', async () => {
    await open(1280, 800);
    await press(one('tbody .action-secondary button'));
    assert.deepEqual([await titles(), await saves()], [['Filament estimate'], ['Prepare debit']]);
    await shot('filament.png');
    await press(one('[data-modal-close]'));
    await press(button('Add past prints…'));
    await shot('past.png');
    await press(button('Add', 'dialog'));
    assert.match(await run(`${one('dialog .hub-field-error')}.textContent`), /Fill in/);
  });
});
