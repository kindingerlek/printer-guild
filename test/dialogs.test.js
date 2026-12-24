// The shared dialog: what counts as a change, and closing without losing it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const esbuild = require('esbuild');
const { bundle } = require('./frontend-bundle');
const { chrome, startBrowser } = require('./browser');

const { trackChanges, wayBack } = bundle(`
  export { trackChanges } from './frontend/components/formChanges';
  export { wayBack } from './frontend/components/leaveGuard';
`);
const field = (props) => ({ type: 'text', value: '', isConnected: true, ...props });

test('typing counts as a change until the original is back', () => {
  const changes = trackChanges(),
    name = field({ value: 'Rack' });
  changes.remember([name]);
  assert.equal(changes.changed(), false);
  name.value = 'Rack 2';
  changes.touch(name);
  changes.remember([name]); // the next key doesn't move the starting point
  assert.equal(changes.changed(), true);
  name.value = 'Rack';
  changes.touch(name);
  assert.equal(changes.changed(), false);
});

test('values that load by themselves are not changes', () => {
  const changes = trackChanges(),
    name = field(),
    other = field();
  changes.remember([name, other]);
  name.value = other.value = 'loaded';
  assert.equal(changes.changed(), false);
  changes.remember([name, other]);
  name.value = 'typed';
  changes.touch(name);
  other.value = 'follows the name';
  assert.equal(changes.changed(), true);
  name.value = 'loaded';
  assert.equal(changes.changed(), false);
});

test('choices, files and fields that are gone', () => {
  let changes = trackChanges();
  const a = field({ type: 'radio', checked: true }),
    b = field({ type: 'radio', checked: false });
  changes.remember([a, b]);
  [a.checked, b.checked] = [false, true];
  changes.touch(b);
  assert.equal(changes.changed(), true);
  [a.checked, b.checked] = [true, false];
  changes.touch(a);
  assert.equal(changes.changed(), false);

  changes = trackChanges();
  const file = field({ type: 'file', files: [] });
  changes.remember([file]);
  file.files = [{}];
  changes.touch(file);
  file.files = []; // emptied once the file was taken
  assert.equal(changes.changed(), true);

  changes = trackChanges();
  const gone = field();
  changes.remember([gone]);
  gone.value = 'typed';
  changes.touch(gone);
  Object.assign(gone, { value: '', isConnected: false });
  assert.equal(changes.changed(), true);

  changes = trackChanges();
  const search = field({ type: 'search' });
  changes.remember([search]);
  search.value = 'pla';
  changes.touch(search);
  assert.equal(changes.changed(), false);
});

test('the way back undoes links, Back and replaced addresses', () => {
  assert.equal(wayBack({ index: 2, length: 3 }, { index: 3, length: 4 }), -1);
  assert.equal(wayBack({ index: 2, length: 3 }, { index: 1, length: 3 }), 1);
  assert.equal(wayBack({ index: 2, length: 3 }, { index: 2, length: 3 }), 'replace');
  assert.equal(wayBack({ index: -1, length: 3 }, { index: -1, length: 4 }), -1);
  assert.equal(wayBack({ index: -1, length: 3 }, { index: -1, length: 3 }), 'push');
});

// A page with one form, and what it hears about its address.
const page = `
  import { useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { Modal } from './frontend/components/Modal';
  import { Wizard } from './frontend/components/Wizard';
  import { ConfirmDialogHost } from './frontend/components/ConfirmDialog';
  window.routes = [];
  addEventListener('hashchange', () => routes.push(location.hash));
  function App() {
    const [kind, setKind] = useState(''), [busy, setBusy] = useState(false), [name, setName] = useState('Rack');
    const close = () => { setKind(''); setBusy(false); setName('Rack'); };
    window.setBusy = setBusy;
    window.save = () => { close(); location.hash = '#saved'; };
    return <>
      {['new', 'old', 'wizard'].map((id) => <button key={id} id={id} onClick={() => setKind(id)}>{id}</button>)}
      {kind === 'new' && <div className="panel"><Modal size="medium" title="New shelf" subtitle="For spools" onClose={close} busy={busy}>
        <Modal.Body className="form"><form className="form">
          <label>Name <input id="name" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <input type="file" id="file" />
          <div style={{ height: 1500 }} />
          <Modal.Actions><Modal.Cancel /><button className="btn primary" id="save" type="button">Add</button></Modal.Actions>
        </form></Modal.Body>
      </Modal></div>}
      {kind === 'old' && <Modal titleId="t" onClose={close}><Modal.Body><h3 id="t">Old</h3><input id="name" /></Modal.Body></Modal>}
      {kind === 'wizard' && <Modal size="medium" title="Steps" onClose={close}><Modal.Body>
        <Wizard stages={[{ title: 'One', content: <input id="name" /> }, { title: 'Two', content: 'x' }]} busy={false} error=""
          setError={() => {}} finish={close} submitLabel="Add" cancel={close} />
      </Modal.Body></Modal>}
      <ConfirmDialogHost />
    </>;
  }
  createRoot(document.getElementById('root')).render(<App />);
`;

const skip = process.env.CI || chrome ? false : 'Chrome not found';
test('a changed dialog asks before it closes', { skip, timeout: 60000 }, async (t) => {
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
  await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` });
  for (let i = 0; i < 100 && !(await run('!!document.querySelector("#new")')); i++) await settle();

  await t.test('header, footer and focus', async () => {
    await press(one('#new'));
    const look = await run(`(() => {
      const box = (css) => document.querySelector(css).getBoundingClientRect(), d = document.querySelector('dialog'), h = getComputedStyle(d.querySelector('h3'));
      return { width: box('dialog').width, head: box('.modal-head').top - box('dialog').top, foot: box('dialog').bottom - box('.dlg-actions').bottom,
        inside: box('.dlg-actions').bottom <= innerHeight, size: h.fontSize, transform: h.textTransform, focus: document.activeElement.id,
        named: document.getElementById(d.getAttribute('aria-labelledby')).textContent, titled: !!d.querySelector('[title]'),
        closers: d.querySelectorAll('[aria-label="Close"]').length };
    })()`);
    assert.deepEqual(look, { width: 620, head: 1, foot: 1, inside: true, size: '17px', transform: 'none', focus: 'name', named: 'New shelf', titled: false, closers: 1 });
    await escape();
    assert.deepEqual(await titles(), []);
    assert.equal(await run('document.activeElement.id'), 'new');
  });

  await t.test('Escape, ✕ and Cancel ask, and what was typed stays', async () => {
    await press(one('#new'));
    await type('Z');
    for (const ask of [escape, () => press(one('[data-modal-close]')), () => press(button('Cancel'))]) {
      await ask();
      assert.deepEqual(await titles(), ['New shelf', ...asked]);
      const question = await run(`(({ width, height }) => ({ width, height }))(${one('dialog.modal-small')}.getBoundingClientRect())`);
      assert.equal(question.width, 460);
      assert.ok(question.height < 300, `${question.height}`);
      await escape();
      assert.deepEqual(await titles(), ['New shelf']);
      assert.match(await run(`${one('#name')}.value`), /Z/);
    }
    // Twice without touching the page: Chrome would close it on its own.
    for (let i = 0; i < 4; i++) await escape();
    assert.deepEqual(await titles(), ['New shelf']);
    await press(one('#name'));
    await run(`${one('#name')}.select()`);
    await send('Input.insertText', { text: 'Rack' });
    await escape();
    assert.deepEqual(await titles(), []); // the original again
  });

  await t.test('focus returns to the field, and Discard closes', async () => {
    await press(one('#new'));
    await type('Z');
    await escape();
    await press(button('Keep editing'));
    assert.equal(await run('document.activeElement.id'), 'name');
    await escape();
    await press(button('Discard'));
    assert.deepEqual(await titles(), []);
    assert.equal(await run('document.activeElement.id'), 'new');
  });

  await t.test('dismissing the file chooser keeps the dialog', async () => {
    await press(one('#new'));
    await run(`${one('#file')}.dispatchEvent(new Event('cancel', { bubbles: true }))`);
    assert.deepEqual(await titles(), ['New shelf']);
    await escape();
  });

  await t.test('leaving the page asks and keeps the history', async () => {
    await run(`location.hash = '#a'`);
    await settle();
    await run(`location.hash = '#b'`);
    await settle();
    await press(one('#new'));
    await type('Z');
    await run('routes.length = 0, void 0');
    const length = await run('history.length');
    await run('history.back()');
    await settle();
    assert.deepEqual([await titles(), await run('location.hash')], [['New shelf', ...asked], '#b']);
    await run('history.back()'); // again, with the question open
    await settle();
    assert.deepEqual([await titles(), await run('location.hash')], [['New shelf', ...asked], '#b']);
    await press(button('Keep editing'));
    assert.deepEqual([await titles(), await run('location.hash'), await run('routes')], [['New shelf'], '#b', []]);
    await run('history.back()');
    await settle();
    await press(button('Discard'));
    assert.deepEqual([await titles(), await run('location.hash'), await run('routes')], [[], '#a', ['#a']]);
    await run('history.forward()');
    await settle();
    assert.deepEqual([await run('location.hash'), await run('history.length')], ['#b', length]);

    await press(one('#new'));
    await type('Z');
    await run(`location.hash = '#c'`);
    await settle();
    assert.deepEqual([await titles(), await run('location.hash')], [['New shelf', ...asked], '#b']);
    await press(button('Discard'));
    assert.deepEqual([await titles(), await run('location.hash')], [[], '#c']);
    await run('history.back()');
    await settle();
    assert.equal(await run('location.hash'), '#b');

    await press(one('#new'));
    await type('Z');
    await run(`location.replace('#d')`);
    await settle();
    assert.deepEqual([await titles(), await run('location.hash')], [['New shelf', ...asked], '#b']);
    await press(button('Discard'));
    assert.deepEqual([await titles(), await run('location.hash')], [[], '#d']);
  });

  await t.test('a save closes and moves on without asking, and nothing closes it meanwhile', async () => {
    await press(one('#new'));
    await type('Z');
    await run('setBusy(true)');
    await escape();
    await run('history.back()');
    await settle();
    assert.deepEqual([await titles(), await run('location.hash')], [['New shelf'], '#d']);
    await run('routes.length = 0, save()');
    await settle();
    assert.deepEqual([await titles(), await run('routes')], [[], ['#saved']]);
  });

  await t.test('dialogs with their own heading, and the wizard', async () => {
    await press(one('#old'));
    assert.equal(await run(`document.querySelectorAll('dialog button').length`), 0);
    await type('Z');
    await escape();
    assert.deepEqual(await titles(), ['Old', ...asked]);
    await press(button('Discard'));
    await press(one('#wizard'));
    assert.deepEqual(await run(`[...document.querySelectorAll('.dlg-actions button')].map((b) => b.textContent)`), ['Cancel', 'Next']);
    await type('Z');
    await press(button('Next'));
    await press(button('Cancel'));
    assert.deepEqual(await titles(), ['Steps', ...asked]);
    await press(button('Discard'));
    assert.deepEqual(await titles(), []);
  });

  await t.test('on a phone, a small one is a sheet and the others fill the screen', async () => {
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await press(one('#new'));
    // Neither the field, which opens the keyboard, nor ✕, whose tooltip covers the content.
    assert.equal(await run('document.activeElement.tagName'), 'DIALOG');
    assert.equal(await run("document.querySelectorAll('[role=tooltip]').length"), 0);
    const box = (n) => run(`(() => { const r = document.querySelectorAll('dialog')[${n}].getBoundingClientRect(); return [r.left, r.width, r.bottom, r.height]; })()`);
    assert.deepEqual(await box(0), [0, 390, 800, 800]);
    await type('Z');
    await press(one('[data-modal-close]'));
    assert.equal(await run('document.activeElement.textContent'), 'Keep editing');
    const [left, width, bottom, height] = await box(1);
    assert.deepEqual([left, width, bottom], [0, 390, 800]);
    assert.ok(height < 400, `${height}`);
    if (process.env.SHOTS) {
      const shot = async (name) => fs.writeFileSync(path.join(process.env.SHOTS, name), Buffer.from((await send('Page.captureScreenshot', {})).data, 'base64'));
      await shot('phone.png');
      await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });
      await settle();
      await shot('desktop-confirm.png');
      await press(button('Keep editing'));
      await shot('desktop.png');
    }
  });
});
