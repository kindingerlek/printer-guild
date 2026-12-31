// Several folders and projects at once in the library page, in a real browser.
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

test('several folders and projects are moved and deleted together', { skip: process.env.CI ? false : missing, timeout: 60000 }, async () => {
  assert.equal(missing, false);
  const hub = await startHub();
  let browser;
  try {
    const cookie = hub.admin;
    const upload = async (project, name) => {
      const place = await hub.into(cookie, project).catch(() => `&folder=${encodeURIComponent(project)}`);
      const res = await fetch(`${hub.base}/api/library?name=${name}${place}`, { method: 'POST', headers: { Origin: hub.base, Cookie: cookie }, body: `solid ${name}` });
      assert.equal(res.status, 200, await res.text());
    };
    for (const [project, name] of [['Hook', 'hook.stl'], ['Lamp', 'lamp.stl'], ['Vase', 'vase.stl'], ['Old/Box', 'box.stl']]) await upload(project, name);
    const folder = (body, method = 'POST') => hub.call('/api/library/folders', { cookie, method, body });
    await folder({ folder: 'Home' });
    await folder({ folder: 'Hook/Parts' });
    const folders = async () => (await hub.call('/api/library/folders', { cookie })).data.map((f) => f.path || f).sort();
    const files = async () => Object.fromEntries((await hub.call('/api/library', { cookie })).data.map((i) => [i.name, i.folder || '']));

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
      window.tick = async (name) => (await until(() => row(name)?.querySelector('.lib-check input'), name)).click();
      window.names = () => [...document.querySelectorAll('.lib-table tbody .lib-name')].map((n) => n.innerText);
      await until(() => row('Hook') || button('Close'), 'the page');
      if (dialog()) { button('Close').click(); await until(() => !dialog(), 'closed'); }
      await tick('Hook');
      await tick('Lamp');
      await until(() => /2 selected/.test(document.querySelector('.lib-bulk').innerText), 'both');
      if (button('Tag…').getAttribute('aria-disabled') !== 'true' && !button('Tag…').disabled) throw new Error('tags are for files');
    `);
    await shot('20-folders-picked');

    // Moved together, to a folder and not to a project.
    await run(`
      await press('Move…');
      const rows = await until(() => dialog()?.querySelectorAll('.px-row').length && [...dialog().querySelectorAll('.px-row')], 'the folders');
      const text = rows.map((r) => r.innerText.trim()).join();
      if (text !== 'None, at the top level,Home,Old') throw new Error('offered ' + text);
      if (!button('Move').disabled) throw new Error('they are there already');
      rows[1].click();
    `);
    await shot('21-move-folders');
    await run(`await press('Move'); await until(() => !dialog() && !row('Hook') && !document.querySelector('.lib-bulk'), 'moved');`);
    assert.deepEqual(await folders(), ['Home', 'Home/Hook', 'Home/Hook/Parts', 'Home/Lamp', 'Old', 'Old/Box', 'Vase']);
    assert.deepEqual(await files(), { 'hook.stl': 'Home/Hook', 'lamp.stl': 'Home/Lamp', 'vase.stl': 'Vase', 'box.stl': 'Old/Box' });

    // One, from its menu, back to the top.
    await run(`
      await place('Home');
      await act('Lamp', 'Move…');
      (await until(() => dialog()?.querySelector('.px-row'), 'the top level')).click();
      await press('Move');
      await until(() => !dialog() && !row('Lamp'), 'moved out');
    `);
    assert.ok((await folders()).includes('Lamp'));

    // Inside a project its folders and files go together to another project.
    await run(`
      await place('Hook');
      await until(() => row('hook.stl') && row('Parts'), 'the project');
      document.querySelector('.lib-table thead input').click();
      await until(() => /2 selected/.test(document.querySelector('.lib-bulk')?.innerText), 'all');
      await press('Move…');
      const lamp = await until(() => [...(dialog()?.querySelectorAll('.px-row') || [])].find((r) => /Lamp/.test(r.innerText)), 'the projects');
      lamp.click();
      await press('Move');
      await until(() => !dialog() && !row('hook.stl'), 'moved to the project');
    `);
    assert.equal((await files())['hook.stl'], 'Lamp');
    assert.ok((await folders()).includes('Lamp/Parts'));

    // Deleting projects and folders asks once.
    await run(`
      await place('My files');
      await tick('Lamp');
      await tick('Old');
      await tick('Home');
      await press('Delete…');
      await until(() => /Delete 3 items/.test(dialog()?.innerText) && /What happens to your 2 files/.test(dialog().innerText), 'what happens');
    `);
    await shot('22-delete-folders');
    await size(390);
    await shot('23-delete-phone');
    assert.equal(await run(`const d = dialog(); return d.scrollWidth - d.clientWidth;`), 0);
    await size(1440);
    const own = await run(`const text = dialog().innerText; await press('Delete'); await until(() => !dialog() && !row('Lamp') && !row('Old'), 'deleted'); return text;`);
    assert.match(own, /1 project is deleted/);
    // Its files went to another project, and what was in the folders is at the top.
    const left = await files();
    assert.equal(left['box.stl'], 'Box');
    assert.deepEqual([left['hook.stl'], left['lamp.stl']], ['Hook', 'Hook']);
    assert.deepEqual((await folders()).filter((f) => !f.includes('/')), ['Box', 'Hook', 'Vase']);
  } finally {
    await browser?.stop();
    await hub.stop();
  }
});
