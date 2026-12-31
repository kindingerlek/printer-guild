// Projects in the library page, in a real browser. Needs the same as responsive.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chrome, startBrowser } = require('./browser');
const http = require('node:http');
const { startHub } = require('./start-hub');
const { sliceOutput } = require('./slice-output');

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

test('the library page keeps files in projects', { skip: process.env.CI ? false : missing, timeout: 60000 }, async () => {
  assert.equal(missing, false);
  const slicer = http.createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const profiles = { ok: true, version: '1', processes: ['0.20mm'], filaments: ['PLA'], defaults: { process: '0.20mm', filament: 'PLA' } };
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(req.url === '/slice' ? { ...sliceOutput(JSON.parse(text), 'G1 X1\n'), stats: { material: 'PLA', grams: 5, time: '1h', colors: [] } } : profiles));
  });
  await new Promise((resolve) => slicer.listen(0, '127.0.0.1', resolve));
  const hub = await startHub({
    printers: [{ id: 'sim', name: 'Sim', type: 'mock', slicer: { vendor: 'V', machine: 'M' } }],
    env: { SLICER_URL: `http://127.0.0.1:${slicer.address().port}` },
  });
  let browser;
  try {
    const password = 'a-long-password';
    const person = async (username) => {
      const { data } = await hub.call('/api/users', { cookie: hub.admin, body: { username, password, role: 'operator' } });
      return { id: data.id, cookie: (await hub.call('/api/auth/login', { body: { username, password } })).cookie };
    };
    const [ana, bia] = [await person('ana'), await person('bia')];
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
      await new Promise((resolve) => setTimeout(resolve, 250));
      fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from((await page('Page.captureScreenshot')).data, 'base64'));
    };
    const open = async (cookie) => {
      const [name, value] = cookie.split(/=(.*)/s);
      await page('Network.setCookie', { name, value, url: hub.base });
      await page('Page.navigate', { url: `${hub.base}/?${Date.now()}#library` });
      for (let i = 0; i < 100; i++) {
        if (await run(`return !!document.querySelector('.lib-folder') && !!document.querySelector('.me')?.innerText.trim()`).catch(() => false)) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      await page('Runtime.evaluate', { expression: helpers });
      // The question about notifications comes first, once.
      await run(`
        await new Promise((r) => setTimeout(r, 400));
        if (dialog()) { await press('Close'); await until(() => !dialog(), 'the question gone'); }
      `);
    };
    const library = async (cookie) => (await hub.call('/api/library', { cookie })).data;
    await size(1440);
    await open(ana.cookie);
    await shot('01-empty');

    // Files dropped outside a project ask for one, named after the first.
    await run(`
      drop(document.querySelector('.lib-main'), [['hook.stl', 'solid hook'], ['Hook_0.2mm.gcode', '; filament_type = PLA\\nG1 X1']]);
      const name = await until(() => dialog()?.querySelector('[name=projectName]'), 'the question');
      if (name.value !== 'hook') throw new Error(name.value);
      fill(name, '');
      await press('Continue');
      await until(() => dialog().querySelector('[aria-invalid=true]'), 'a name is needed');
      fill(name, 'Wall hook');
    `);
    await shot('02-ask');
    await run(`
      await press('Continue');
      await until(() => !dialog() && row('hook.stl') && crumbs() === 'Myfiles/Wallhook', 'the project open');
      const more = await until(() => row('hook.stl').querySelector('.lib-expand'), 'its print file linked');
      more.click();
      await until(() => row('Hook_0.2mm.gcode'), 'the print file below');
    `);
    await shot('03-project');

    // Marked as a test, a model goes to a section of its own with its print files.
    await run(`
      await act('hook.stl', 'Mark as test');
      const tests = await until(() => document.querySelector('.lib-tests .lib-expand'), 'the tests');
      if (row('hook.stl')) throw new Error('still among the others');
      tests.click();
      await until(() => row('hook.stl')?.querySelector('.hub-badge'), 'its label');
    `);
    await shot('04-tests');
    await run(`
      await act('hook.stl', 'Not a test');
      await until(() => !document.querySelector('.lib-tests'), 'no tests');
      // Several at once, and back.
      const all = () => document.querySelector('.lib-table thead input');
      all().click();
      await press('Mark as test');
      await until(() => document.querySelector('.lib-tests') && !document.querySelector('.lib-bulk'), 'all tests');
      if (!row('hook.stl')) document.querySelector('.lib-tests .lib-expand').click();
      await until(() => row('hook.stl')?.querySelector('.test-badge svg'), 'the flask');
    `);
    assert.ok((await library(ana.cookie)).filter((i) => i.folder === 'Wall hook').every((i) => i.isTest));
    await run(`document.querySelector('.lib-table thead input').click(); await until(() => button('Not a test'), 'the way back');`);
    await shot('04b-bulk');
    await size(390);
    await shot('04c-bulk-phone');
    assert.equal(await run(`return document.documentElement.scrollWidth - innerWidth;`), 0);
    await size(1440);
    await run(`
      await press('Not a test');
      await until(() => !document.querySelector('.lib-tests'), 'none again');
      await act('Hook_0.2mm.gcode', 'Link to a model…');
      const choice = await until(() => dialog()?.querySelector('.select button, button.select'), 'the models');
      choice.click();
    `);
    await shot('05-link');
    await run(`
      (await until(() => [...document.querySelectorAll('[role=option]')].find((o) => o.innerText === 'None'), 'none')).click();
      await press('Save');
      await until(() => !dialog() && row('Hook_0.2mm.gcode') && !row('hook.stl').querySelector('.lib-expand'), 'apart again');
    `);

    // A folder for projects, and a project inside it.
    await run(`
      await place('My files');
      document.querySelector('#lib-new-folder').click();
      fill(await until(() => dialog()?.querySelector('[name=folder]'), 'the folder form'), 'Home');
      await press('Save');
      await until(() => !dialog() && row('Home'), 'the folder');
      await place('Home');
      document.querySelector('#lib-new-project').click();
      fill(await until(() => dialog()?.querySelector('[name=folder]'), 'the project form'), 'Lamp');
    `);
    await shot('06-new-project');
    await run(`
      await press('Save');
      await until(() => !dialog() && crumbs() === 'Myfiles/Home/Lamp', 'the new project open');
      await until(() => document.querySelector('.table-empty')?.innerText === 'This project is empty.', 'nothing in it');
      const names = [...document.querySelectorAll('.lib-folder-name')].map((n) => n.innerText).filter((n) => n === 'Lamp');
      if (names.length !== 1) throw new Error('listed ' + names.length + ' times');
    `);

    // Moving picks the project in an explorer, by keyboard too: search, then the arrows.
    const key = async (name, text) => {
      const codes = { ArrowDown: 40, ArrowRight: 39, ArrowLeft: 37, Enter: 13 };
      await page('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code: name, windowsVirtualKeyCode: codes[name], ...(text ? { text } : {}) });
      await page('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: name, windowsVirtualKeyCode: codes[name] });
    };
    const rows = () => run(`await new Promise((r) => setTimeout(r, 60)); return [...dialog().querySelectorAll('.px-row')].map((r) => r.innerText.trim() + (r.classList.contains('on') ? '*' : ''));`);
    await run(`
      await place('Wall hook');
      await act('Hook_0.2mm.gcode', 'Move…');
      (await until(() => dialog()?.querySelector('.px input'), 'the explorer')).focus();
    `);
    assert.deepEqual(await rows(), ['No project (To organize)', 'Home', 'Lamp', 'Wall hook*']);
    await shot('06b-explorer');
    await key('ArrowDown');
    await key('ArrowDown');
    await key('ArrowLeft');
    assert.deepEqual(await rows(), ['No project (To organize)', 'Home', 'Wall hook*'], 'the folder closed');
    await key('ArrowRight');
    await key('ArrowRight');
    await key('Enter', '\r');
    assert.deepEqual(await rows(), ['No project (To organize)', 'Home', 'Lamp*', 'Wall hook']);
    await run(`fill(dialog().querySelector('.px input'), 'wal'); dialog().querySelector('.px input').focus();`);
    assert.deepEqual(await rows(), ['Wall hook']);
    await shot('06c-search');
    await key('Enter', '\r');
    assert.deepEqual(await rows(), ['Wall hook*'], 'Enter picks what was found, without saving');
    await run(`await press('Cancel'); await until(() => !dialog(), 'nothing to lose'); await until(() => row('Hook_0.2mm.gcode'), 'the page still there');`);

    // Someone who collaborates adds a file, which its owner can take out but not delete.
    await hub.share(ana.cookie, 'Wall hook', { users: { [bia.id]: 'edit' } });
    await open(bia.cookie);
    await run(`
      await place('Wall hook');
      await until(() => row('hook.stl'), 'the shared files');
      drop(document.querySelector('.lib-main'), [['hook_mine.gcode', '; filament_type = PLA\\nG1 X2']]);
      await until(() => row('hook_mine.gcode') || row('hook.stl').querySelector('.lib-expand'), 'her file');
    `);
    await shot('07-shared');
    await open(ana.cookie);
    const labels = await run(`
      await place('Wall hook');
      (await until(() => row('hook.stl')?.querySelector('.lib-expand'), 'her file linked')).click();
      (await until(() => row('hook_mine.gcode'), 'her file')).querySelector('.row-actions > .btn.icon:last-of-type, .row-actions [aria-haspopup]').click();
      return (await until(() => { const all = [...document.querySelectorAll('.row-menu button')].filter((b) => b.checkVisibility()); return all.length && all; }, 'the menu')).map((b) => b.innerText);
    `);
    assert.ok(labels.includes('Take out of the project…') && !labels.some((label) => /Delete/.test(label)), labels.join());
    await shot('08-menu');

    // Deleting the project moves its owner's files and gives hers back.
    await run(`
      document.body.click();
      document.querySelector('[aria-label="Actions for folder Wall hook"]').click();
      (await until(() => [...document.querySelectorAll('.row-menu button')].find((b) => b.checkVisibility() && b.innerText === 'Delete project…'), 'delete')).click();
      await until(() => /goes back to them/.test(dialog()?.innerText), 'what happens to hers');
    `);
    await shot('09-delete');
    await run(`await press('Delete project'); await until(() => !dialog() && !document.querySelector('[aria-label="Actions for folder Wall hook"]'), 'gone');`);
    assert.deepEqual((await library(ana.cookie)).map((i) => [i.name, i.folder]).sort(), [['Hook_0.2mm.gcode', 'Home/Lamp'], ['hook.stl', 'Home/Lamp']]);
    await open(bia.cookie);
    await run(`await place('To organize'); await until(() => row('hook_mine.gcode'), 'back with her');`);
    await shot('10-organize');

    // Renaming and tagging are apart, and each changes only its own.
    const mine = async () => {
      const { name, tags, folder } = (await library(bia.cookie)).find((i) => /^hook_/.test(i.name));
      return [name, tags || [], folder || ''];
    };
    await run(`
      await act('hook_mine.gcode', 'Tag…');
      fill(await until(() => dialog()?.querySelector('[name=tags]'), 'the tags'), 'PETG, gift');
    `);
    await shot('10b-tag');
    await run(`await press('Save'); await until(() => !dialog(), 'tagged');`);
    assert.deepEqual(await mine(), ['hook_mine.gcode', ['PETG', 'gift'], '']);
    await run(`
      await act('hook_mine.gcode', 'Rename…');
      const name = await until(() => dialog()?.querySelector('[name=name]'), 'the name');
      fill(name, '');
      await press('Rename');
      await until(() => dialog().querySelector('.hub-field-error'), 'it needs a name');
      fill(name, 'hook_new');
    `);
    await shot('10c-rename');
    await run(`await press('Rename'); await until(() => !dialog() && row('hook_new.gcode'), 'renamed');`);
    assert.deepEqual(await mine(), ['hook_new.gcode', ['PETG', 'gift'], '']);

    // Nothing sticks out on a phone.
    for (const width of [768, 390]) {
      await size(width);
      assert.equal(await run(`await new Promise((r) => setTimeout(r, 200)); return document.documentElement.scrollWidth - innerWidth;`), 0, `at ${width}`);
      await shot(`11-organize-${width}`);
    }
    await run(`
      await act('hook_new.gcode', 'Move…');
      const search = await until(() => dialog()?.querySelector('.px input'), 'the project explorer');
      if (/No project \\(/.test(dialog().innerText)) throw new Error('it has no project already');
      if (!button('Move').disabled) throw new Error('nothing chosen yet');
      search.focus();
    `);
    await shot('12-edit-phone');
    assert.equal(await run(`const d = dialog(); return d.scrollWidth - d.clientWidth;`), 0);

    // Who can only use a model keeps what they slice in a project of their own.
    await size(1440);
    await hub.share(ana.cookie, 'Home/Lamp', { users: { [bia.id]: 'use' } });
    await open(bia.cookie);
    await run(`
      await place('Lamp');
      await act('hook.stl', 'Slice…');
      const name = await until(() => dialog()?.querySelector('[name=projectName]'), 'the project for the result');
      await until(() => !button('Slice').disabled, 'ready to slice');
      fill(name, '');
      await until(() => button('Slice').disabled && /Choose a project/.test(dialog().innerText), 'it needs a name');
      fill(name, 'My hooks');
    `);
    await shot('13-slice');
    await run(`await press('Slice'); await until(() => /Sliced/.test(dialog().innerText) && dialog().querySelector('.sd-result'), 'sliced');`);
    const sliced = (await library(bia.cookie)).find((i) => i.folder);
    assert.deepEqual([sliced.folder, sliced.access], ['My hooks', 'owner']);
  } finally {
    await browser?.stop();
    await hub.stop();
    slicer.closeAllConnections();
    slicer.close();
  }
});
