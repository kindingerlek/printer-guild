// The right-click menu of the places beside the library list, in a real browser.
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

test('a right click on a place beside the list opens its actions', { skip: process.env.CI ? false : missing, timeout: 60000 }, async () => {
  assert.equal(missing, false);
  const hub = await startHub();
  let browser;
  try {
    const cookie = hub.admin;
    for (const project of ['Home/Lamp', 'Hook']) await hub.into(cookie, project);
    await hub.call('/api/library/folders', { cookie, body: { folder: 'Work' } });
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
      window.beside = (name) => [...document.querySelectorAll('.lib-folder')].find((b) => b.querySelector('.lib-folder-name').innerText === name);
      window.entries = () => [...document.querySelectorAll('.row-menu button')].filter((b) => b.checkVisibility());
      await until(() => beside('Hook') || button('Close'), 'the page');
      if (dialog()) { button('Close').click(); await until(() => !dialog(), 'closed'); }
      await place('Hook');
    `);
    const menuOf = async (name) => {
      const at = await run(`const r = (await until(() => beside('${name}'), '${name}')).getBoundingClientRect(); return { x: r.x + 40, y: r.y + r.height / 2 };`);
      for (const type of ['mousePressed', 'mouseReleased']) await page('Input.dispatchMouseEvent', { type, ...at, button: 'right', clickCount: 1 });
      return run(`return (await until(() => entries().length && entries(), 'the menu')).map((b) => b.innerText);`);
    };
    const choose = (label) => run(`(await until(() => entries().find((b) => b.innerText === '${label}'), '${label}')).click(); await until(() => !entries().length, 'closed');`);
    const escape = async () => {
      for (const type of ['keyDown', 'keyUp']) await page('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await run(`await until(() => !entries().length, 'closed');`);
    };
    // A folder that isn't the open one, which stays open.
    assert.deepEqual(await menuOf('Work'), ['Open', 'View details', 'Upload files', 'New project', 'New folder', 'Share folder…', 'Rename folder…', 'Move…', 'Remove folder…']);
    assert.equal(await run(`return document.querySelector('.lib-place.marked .lib-folder-name').innerText;`), 'Work');
    await shot('40-sidebar-menu');
    await escape();
    assert.match(await run('return crumbs();'), /Hook$/);
    assert.equal(await run(`return !document.querySelector('.lib-place.marked');`), true);
    // A project has its own words, and no other project in it.
    assert.deepEqual(await menuOf('Lamp'), ['Open', 'View details', 'Upload files', 'New folder', 'Share project…', 'Rename project…', 'Move…', 'Delete project…']);
    await escape();
    assert.deepEqual(await menuOf('My files'), ['Open', 'View details', 'Upload files', 'New project', 'New folder']);
    await escape();
    assert.deepEqual(await menuOf('To organize'), ['Open', 'View details']);
    await choose('Open');
    await run(`await until(() => /Toorganize$/.test(crumbs()), 'opened');`);

    // What is made goes where the click was.
    const folders = async () => (await hub.call('/api/library/folders', { cookie })).data;
    await menuOf('Work');
    await choose('New folder');
    await run(`fill((await until(() => dialog()?.querySelector('input'), 'the name')), 'Drafts'); dialog().querySelector('[type=submit]').click(); await until(() => !dialog() && beside('Drafts') && row('Drafts') && /Work$/.test(crumbs()), 'in Work');`);
    assert.match(JSON.stringify(await folders()), /Work\/Drafts/);
    await menuOf('Home');
    await choose('New project');
    await run(`fill((await until(() => dialog()?.querySelector('input'), 'the name')), 'Shelf'); dialog().querySelector('[type=submit]').click(); await until(() => !dialog() && beside('Shelf') && /Home\\/Shelf$/.test(crumbs()), 'in Home');`);
    assert.match(JSON.stringify(await folders()), /Home\/Shelf/);
    // Files too, while another place is open.
    const file = path.join(hub.dir, 'part.gcode');
    fs.writeFileSync(file, '; part');
    await page('Page.setInterceptFileChooserDialog', { enabled: true });
    await menuOf('Hook');
    await choose('Upload files');
    const { result } = await page('Runtime.evaluate', { expression: `document.querySelector('.lib-page input[type=file][multiple]')` });
    await page('DOM.setFileInputFiles', { files: [file], objectId: result.objectId });
    await run(`await until(() => /Saved part.gcode to/.test(document.querySelector('.lib-page').innerText), 'saved');`);
    assert.deepEqual((await hub.call('/api/library', { cookie })).data.map((i) => [i.name, i.folder]), [['part.gcode', 'Hook']]);
    await menuOf('Hook');
    await choose('Rename project…');
    await run(`await until(() => dialog()?.querySelector('input')?.value === 'Hook', 'rename'); await press('Cancel'); await until(() => !dialog(), 'closed');`);
    await size(390);
    await run(`document.querySelector('.lib-places').click(); await until(() => beside('Hook')?.checkVisibility(), 'the places');`);
    await menuOf('Hook');
    await shot('41-sidebar-menu-phone');
  } finally {
    await browser?.stop();
    await hub.stop();
  }
});
