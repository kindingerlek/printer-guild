// In a real browser: the wizard's errors below its fields, and the inline cost editor that asks before discarding.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const esbuild = require('esbuild');
const { chrome, startBrowser } = require('./browser');

const page = `
  import { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { Checked, Field, FieldError } from './frontend/components/Field';
  import { Select } from './frontend/components/Select';
  import { Wizard } from './frontend/components/Wizard';
  import { ConfirmDialogHost } from './frontend/components/ConfirmDialog';
  import { RecordDetails } from './frontend/maintenance/Details';
  import { leaveEditor } from './frontend/maintenance/editGuard';
  const record = { id: 'r', plan: null, printer: 'p', printerName: 'Kobra', title: 'Belts', status: 'done', doneOn: '2026-01-02',
    hours: 1, dueDate: null, dueHours: null, missed: 0, notes: '', actor: 'ana', createdAt: 0, voidedAt: null, voidedBy: null,
    voidReason: null, canChange: true, parts: [], extraCents: 500, totalCents: 500, files: [] };
  function Steps() {
    const [name, setName] = useState(''), [owner, setOwner] = useState(''), [amount, setAmount] = useState(''),
      [agree, setAgree] = useState(false), [error, setError] = useState('');
    return <Wizard busy={false} error={error} setError={setError} finish={() => { window.saved = true; }} submitLabel="Add" cancel={() => {}}
      stages={[
        { title: 'One', content: <>
          <Field label="Name"><input id="name" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Owner"><Select id="owner" required value={owner} pick={setOwner} options={[{ id: 'a', text: 'Ana' }]} /></Field>
          <Checked name="amount"><input name="amount" type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} /></Checked>
          <input type="radio" name="buyer" required checked={agree} onChange={() => setAgree(true)} />
          <FieldError name="buyer" message="Pick a buyer" />
        </> },
        { title: 'Two', check: () => (window.fine ? undefined : 'Not yet'), content: 'x' },
      ]} />;
  }
  function App() {
    const [shown, setShown] = useState('record');
    window.show = setShown;
    window.switchTab = () => leaveEditor(() => setShown('none'));
    return <>
      {shown === 'record' && <RecordDetails record={record} today="2026-01-03" changed={() => {}} undo={() => {}} />}
      {shown === 'wizard' && <Steps />}
      <ConfirmDialogHost />
    </>;
  }
  createRoot(document.getElementById('root')).render(<App />);
`;

const skip = process.env.CI || chrome ? false : 'Chrome not found';
test('wizard errors and the inline cost editor', { skip, timeout: 60000 }, async (t) => {
  const script = esbuild.buildSync({
    stdin: { contents: page, resolveDir: path.join(__dirname, '..'), loader: 'tsx' },
    bundle: true, format: 'iife', jsx: 'automatic', write: false, define: { 'process.env.NODE_ENV': '"production"' },
  }).outputFiles[0].text;
  const files = {
    '/': ['text/html', '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/styles.css"><div id="root"></div><script src="/page.js"></script>'],
    '/page.js': ['text/javascript', script],
    '/styles.css': ['text/css', fs.readFileSync(path.join(__dirname, '../public/styles.css'))],
  };
  const server = http.createServer((req, res) => {
    const [type, body] = files[req.url] || ['text/plain', ''];
    res.writeHead(files[req.url] ? 200 : 404, { 'Content-Type': type }).end(body);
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
  const key = async (name, code) => {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code });
    await settle();
  };
  const escape = () => key('Escape', 27);
  const press = async (selector) => {
    const [x, y] = await run(`(() => { const r = ${selector}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await settle();
  };
  const one = (css) => `document.querySelector(${JSON.stringify(css)})`;
  const button = (text) => `[...document.querySelectorAll('dialog button')].find((b) => b.textContent === ${JSON.stringify(text)})`;
  const titles = () => run(`[...document.querySelectorAll('dialog[open] h3')].map((h) => h.textContent)`);
  const type = async (text) => {
    await press(one('#name'));
    await send('Input.insertText', { text });
    await settle();
  };
  const asked = ['Discard changes?'];
  const all = (css) => run(`[...document.querySelectorAll(${JSON.stringify(css)})].map((e) => e.textContent)`);
  const byText = (text) => `[...document.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(text)})`;
  await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 800, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
  for (let i = 0; i < 100 && !(await run('!!document.querySelector(".filament-value")')); i++) await settle();
  const cancel = `[...document.querySelectorAll('.maintenance-costs button')].find((b) => b.textContent === 'Cancel')`;
  const open = () => press(one('[aria-label="Edit · Costs · Other costs"]'));
  const editing = () => run('!!document.querySelector(".maintenance-costs")');
  const extra = `document.querySelector('[name="extraCost"]')`;
  const change = async () => {
    await press(extra);
    await run(`${extra}.select()`);
    await send('Input.insertText', { text: '9' });
    await settle();
  };
  const questions = () => all('dialog[open] h3');

  await t.test('Escape and Cancel close an unchanged editor at once', async () => {
    await open();
    await press(extra);
    await escape();
    assert.equal(await editing(), false);
    await open();
    await press(cancel);
    assert.deepEqual([await editing(), await questions()], [false, []]);
  });

  await t.test('a changed one asks, also before the address or the tabs take it away', async () => {
    await open();
    await change();
    for (const leave of [escape, () => press(cancel), async () => { await run(`location.hash = '#other'`); await settle(); },
      async () => { await run('void switchTab()'); await settle(); }]) {
      await leave();
      assert.deepEqual(await questions(), ['Discard changes?']);
      await press(byText('Keep editing'));
      assert.deepEqual([await editing(), await run(`${extra}.value`), await run('location.hash')], [true, '9', '']);
    }
    await run('void switchTab()');
    await settle();
    await press(byText('Discard'));
    assert.equal(await run('!!document.querySelector(".finance-receipt")'), false);
    await run(`show('record')`);
    await settle();
    await open();
    await change();
    await run(`location.hash = '#other'`);
    await settle();
    await press(byText('Discard'));
    assert.deepEqual([await editing(), await run('location.hash')], [false, '#other']);
  });

  await t.test('the wizard writes each error below its field and drops it once corrected', async () => {
    await run(`show('wizard')`);
    await settle();
    await press(byText('Next'));
    const errors = () => all('.hub-field-error');
    assert.deepEqual(await errors(), ['Fill in this field', 'Fill in this field', 'Pick a buyer']);
    assert.deepEqual(await run('[document.activeElement.id, document.activeElement.getAttribute("aria-invalid")]'), ['name', 'true']);
    await send('Input.insertText', { text: 'Rack' });
    await settle();
    assert.deepEqual(await errors(), ['Fill in this field', 'Pick a buyer']);
    await press(one('#owner'));
    await press(one('[role="option"]'));
    await press(one('[name="buyer"]'));
    assert.deepEqual(await errors(), []);
    await press(one('[name="amount"]'));
    await send('Input.insertText', { text: '0' });
    await settle();
    assert.deepEqual(await errors(), []); // none appears while typing
    await press(byText('Next'));
    assert.deepEqual(await errors(), ['Use 1 or more']);
    await send('Input.insertText', { text: '2' });
    await run(`document.querySelector('[name="amount"]').select()`);
    await send('Input.insertText', { text: '2' });
    await settle();
    assert.deepEqual(await errors(), []);
  });

  await t.test('a step keeps the message of its check, and a field emptied later is pointed out', async () => {
    await press(byText('Next'));
    await press(byText('Add'));
    assert.deepEqual(await all('.err'), ['Not yet']);
    assert.equal(await run('window.saved'), undefined);
    await run('void (window.fine = true)');
    await press(byText('1. One'));
    await press(one('#name'));
    await run(`document.querySelector('#name').select()`);
    await key('Backspace', 8);
    await press(byText('2. Two'));
    assert.deepEqual(await all('.hub-field-error'), ['Fill in this field']);
    assert.equal(await run('document.activeElement.id'), 'name');
  });
});
