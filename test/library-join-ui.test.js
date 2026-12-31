// Files joined as versions in the library page, in a real browser.
// Needs the same as responsive.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chrome, startBrowser } = require('./browser');
const { startHub } = require('./start-hub');

const built = fs.existsSync(path.join(__dirname, '../public/build/fork.js'));
const missing = !chrome ? 'Chrome not found' : !built ? 'frontend not built' : false;
const shots = process.env.SHOTS; // a folder for pictures of each step

const helpers = `
  window.until = async (check, what) => {
    for (let i = 0; i < 100; i++) { const value = check(); if (value) return value; await new Promise((r) => setTimeout(r, 50)); }
    throw new Error('Never happened: ' + what + ' | ' + (dialog() || document.querySelector('.lib-page'))?.innerText);
  };
  window.dialog = () => [...document.querySelectorAll('dialog[open]')].pop();
  window.button = (text, root = dialog() || document.querySelector('.lib-page')) =>
    [...root.querySelectorAll('button')].find((b) => b.checkVisibility() && (b.getAttribute('aria-label') || b.innerText.trim()) === text);
  window.press = async (text) => (await until(() => { const b = button(text); return b && !b.disabled && b; }, text)).click();
  window.row = (name) => [...document.querySelectorAll('.lib-table tbody tr')].find((r) => r.querySelector('.lib-name')?.innerText === name);
  window.act = async (name, action) => {
    (await until(() => row(name), name)).querySelector('.row-actions > .btn.icon:last-of-type, .row-actions [aria-haspopup]').click();
    (await until(() => [...document.querySelectorAll('.row-menu button')].find((b) => b.checkVisibility() && b.innerText === action), action)).click();
  };
  window.fill = (input, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  window.drop = (target, files) => {
    const dataTransfer = new DataTransfer();
    for (const [name, text] of files) dataTransfer.items.add(new File([text], name));
    for (const type of ['dragenter', 'dragover', 'drop'])
      target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
  };
  window.crumbs = () => document.querySelector('.lib-crumbs').innerText.replace(/\\s+/g, '');
  window.place = async (name) => (await until(() => [...document.querySelectorAll('.lib-folder')].find((b) => b.querySelector('.lib-folder-name').innerText === name), name)).click();
  true`;

test('files are joined as versions, split again, and an upload can be a new version', { skip: process.env.CI ? false : missing, timeout: 60000 }, async () => {
  assert.equal(missing, false);
  const hub = await startHub();
  let browser;
  try {
    const cookie = hub.admin;
    const place = await hub.into(cookie, 'Fit');
    for (const name of ['0_fit_test_A_PETG_0.2_52m56s.gcode', '0_fit_test_first_PETG_0.2_48m37s.gcode', '0_fit_test_first_PLA_0.2_43m14s (1).gcode'])
      await fetch(`${hub.base}/api/library?name=${encodeURIComponent(name)}${place}`, { method: 'POST', headers: { Origin: hub.base, Cookie: cookie }, body: `; ${name}` });
    const files = async () => (await hub.call('/api/library', { cookie })).data.map((i) => `${i.name} v${i.version}`).sort();
    browser = await startBrowser();
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const page = (method, params) => browser.send(method, params, sessionId);
    const run = async (expression) => {
      const { result, exceptionDetails } = await page('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    };
    const size = (width) => page('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 500 });
    const shot = async (name) => {
      if (!shots) return;
      await new Promise((resolve) => setTimeout(resolve, 200));
      fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from((await page('Page.captureScreenshot')).data, 'base64'));
    };
    await size(1440);
    await page('Page.enable');
    const [name, value] = cookie.split(/=(.*)/s);
    await page('Network.setCookie', { name, value, url: hub.base });
    await page('Page.navigate', { url: `${hub.base}/#library` });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await page('Runtime.evaluate', { expression: helpers });
    await run(`
      window.picked = () => [...dialog().querySelectorAll('.lib-join-text > span:first-child')].map((e) => e.innerText);
      await until(() => row('Fit') || button('Close'), 'the page');
      if (dialog()) { button('Close').click(); await until(() => !dialog(), 'closed'); }
      await place('Fit');
      (await until(() => document.querySelector('.lib-table thead input'), 'the files')).click();
      await press('Join versions…');
      await until(() => dialog()?.querySelectorAll('.lib-join li').length === 3, 'the versions');
      if (dialog().querySelector('[name=name]').value !== '0_fit_test') throw new Error('named ' + dialog().querySelector('[name=name]').value);
      fill(dialog().querySelector('[name=name]'), 'Fit test');
      window.handles = () => [...dialog().querySelectorAll('.queue-handle')];
      window.middle = (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
      window.order = picked();
    `);
    // The handles, with a real pointer and with the keyboard.
    const mouse = (type, at) => page('Input.dispatchMouseEvent', { type, ...at, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    const key = async (name, code) => {
      for (const type of ['keyDown', 'keyUp']) await page('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code });
    };
    const drag = async (from, to, past = 14) => {
      const [a, b] = await run(`await until(() => !document.getAnimations().some((a) => a.playState === 'running'), 'rows at rest'); return [middle(handles()[${from}]), middle(handles()[${to}])];`);
      const end = { x: b.x, y: b.y + (to > from ? past : -past) };
      await mouse('mousePressed', a);
      await mouse('mouseMoved', { x: a.x, y: (a.y + end.y) / 2 });
      await mouse('mouseMoved', end);
      return () => mouse('mouseReleased', end);
    };
    const names = () => run('return picked();');
    const [a, b, c] = await names();
    let release = await drag(2, 0);
    await run(`await until(() => dialog().querySelector('.queue-placeholder') && dialog().querySelector('.queue-ghost'), 'where it goes');`);
    await shot('29-dragging');
    await key('Escape', 27);
    await release();
    assert.deepEqual(await names(), [a, b, c], 'Escape puts it back, and the dialog stays');
    release = await drag(2, 0);
    await release();
    await run(`await until(() => picked()[0] === order[2], 'dragged to the top');`);
    assert.deepEqual(await names(), [c, a, b]);
    await run(`handles()[0].focus();`);
    for (const [name, code] of [['Enter', 13], ['ArrowDown', 40], ['ArrowDown', 40], ['Enter', 13]]) await key(name, code);
    await run(`await until(() => picked()[2] === order[2], 'moved with the keyboard');`);
    release = await drag(0, 1);
    await release();
    await run(`await until(() => picked()[0] === order[1], 'dragged down');`);
    assert.deepEqual(await names(), [b, a, c]);
    await shot('30-join');
    await size(390);
    await shot('31-join-phone');
    assert.equal(await run(`const d = dialog(); return d.scrollWidth - d.clientWidth;`), 0);
    await size(1440);
    await run(`await press('Join'); await until(() => !dialog() && row('Fit test.gcode') && document.querySelectorAll('.lib-table tbody tr').length === 1, 'one file');`);
    assert.deepEqual(await files(), ['Fit test.gcode v3']);
    await shot('32-joined');

    // The next one like it is offered as a version.
    const last = '0_fit_test_first_PLA_0.2_40m1s.gcode';
    await run(`
      drop(document.querySelector('.lib-main'), [['${last}', '; newer']]);
      await until(() => /New version of Fit test.gcode/.test(dialog()?.innerText), 'the question');
    `);
    await shot('33-new-version');
    await run(`await press('Upload'); await until(() => !dialog() && /Added version 4 of Fit test.gcode/.test(document.querySelector('.lib-page').innerText), 'added');`);
    assert.deepEqual(await files(), ['Fit test.gcode v4']);
    // Or kept apart.
    await run(`
      drop(document.querySelector('.lib-main'), [['0_fit_test_A.gcode', '; other']]);
      (await until(() => dialog()?.querySelector('button.select, .select button'), 'the choice')).click();
      (await until(() => [...document.querySelectorAll('[role=option]')].find((o) => o.innerText === 'Separate file'), 'apart')).click();
      await press('Upload');
      await until(() => !dialog() && row('0_fit_test_A.gcode'), 'a file of its own');
    `);
    assert.deepEqual(await files(), ['0_fit_test_A.gcode v1', 'Fit test.gcode v4']);

    // A version goes back to being a file.
    await run(`
      await act('Fit test.gcode', 'Versions…');
      const more = await until(() => button('More actions for version 1'), 'the versions');
      more.click();
    `);
    await shot('34-versions');
    await run(`
      (await until(() => [...document.querySelectorAll('.row-menu button, [role=menuitem]')].find((b) => b.checkVisibility() && b.innerText === 'Split version…'), 'split')).click();
      await until(() => /Split version 1/.test(dialog()?.innerText), 'asked');
      await press('Split');
      await until(() => !button('More actions for version 1'), 'split off');
      await press('Close');
      await until(() => row('0_fit_test_first_PETG_0.2_48m37s.gcode'), 'a file again');
    `);
    assert.equal((await files()).length, 3);

    // The print queue has the same handles, and saves each move.
    const account = { username: 'member', password: 'member-password' };
    await hub.call('/api/users', { cookie, body: { ...account, role: 'member' } });
    const member = (await hub.call('/api/auth/login', { body: account })).cookie;
    for (const title of ['One', 'Two', 'Three']) {
      const { data } = await hub.call('/api/print-requests', { cookie: member, body: { title, notes: '', fileName: 'part.gcode', file: Buffer.from(`; ${title}\n; filament_type = PLA\n; filament used [g] = 10\n; estimated printing time = 1h\nG1 X1\n`) } });
      const decided = await hub.call(`/api/print-requests/${data.id}/decision`, { cookie, body: { decision: 'approved', reason: '', version: 1, enqueue: true, cost: { pending: true } } });
      assert.equal(decided.status, 200, JSON.stringify(decided.data));
    }
    const queued = async () => (await hub.call('/api/print-requests/queue', { cookie })).data.items.map((i) => i.title);
    assert.deepEqual(await queued(), ['One', 'Two', 'Three']);
    await run(`
      location.hash = '#queue';
      window.handles = () => [...document.querySelectorAll('.approved-queue .queue-handle')];
      await until(() => handles().length === 3, 'the queue');
    `);
    release = await drag(2, 0, 60); // its cards are taller
    await shot('35-queue');
    await release();
    await run(`await until(() => /^Three/.test(document.querySelector('.approved-queue .request-title').innerText) && !document.querySelector('.is-pending'), 'saved');`);
    assert.deepEqual(await queued(), ['Three', 'One', 'Two']);
  } finally {
    await browser?.stop();
    await hub.stop();
  }
});
