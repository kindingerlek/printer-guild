// Drops files on the file browser in a real browser. Needs the same as responsive.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chrome, startBrowser } = require('./browser');
const { startHub } = require('./start-hub');

const built = fs.existsSync(path.join(__dirname, '../public/build/fork.js'));
const missing = !chrome ? 'Chrome not found' : !built ? 'frontend not built' : false;

// Helpers for the page: waiting, finding by text and dropping files.
const helpers = `
  window.until = async (check, what) => {
    for (let i = 0; i < 100; i++) { const value = check(); if (value) return value; await new Promise((r) => setTimeout(r, 50)); }
    throw new Error('Never happened: ' + what + ' | ' + document.querySelector('.files-dialog')?.innerText);
  };
  window.dialog = () => document.querySelector('.files-dialog');
  window.button = (text) => [...dialog().querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.innerText.trim()) === text);
  window.entry = (name) => [...dialog().querySelectorAll('.fx-entry')].find((e) => e.querySelector('.fx-name').innerText === name);
  window.drop = (target, files) => {
    const dataTransfer = new DataTransfer();
    for (const [name, text] of files) dataTransfer.items.add(new File([text], name));
    for (const type of ['dragenter', 'dragover', 'drop'])
      target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
  };
  window.selected = () => dialog().querySelector('.fx-entry.on .fx-name')?.innerText;
  true`;

test('the file browser takes dropped files and offers what fits them', { skip: process.env.CI ? false : missing, timeout: 60000 }, async () => {
  assert.equal(missing, false);
  const hub = await startHub();
  let browser;
  try {
    const cookie = hub.admin;
    const gcode = (note) => `; ${note}\n; filament_type = PLA\n; filament used [g] = 10\nG1 X1`;
    const post = (url, body) => fetch(hub.base + url, { method: 'POST', headers: { Origin: hub.base, Cookie: cookie }, body });
    assert.equal((await post(`/api/library?name=clip.gcode${await hub.into(cookie, 'parts')}`, gcode('clip'))).status, 200);
    assert.equal((await post('/api/printers/sim/upload?name=gear.gcode&folder=gears', gcode('gear'))).status, 200);

    browser = await startBrowser();
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const page = (method, params) => browser.send(method, params, sessionId);
    const run = async (expression) => {
      const { result, exceptionDetails } = await page('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    };
    const [name, value] = cookie.split(/=(.*)/s);
    await page('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await page('Network.setCookie', { name, value, url: hub.base });
    await page('Page.navigate', { url: `${hub.base}/#printers` });
    for (let i = 0; i < 100; i++) {
      if (await run(`return !!document.querySelector('.me')?.innerText.trim() && window.LibraryBridge?.snapshot().library.length === 2`).catch(() => false)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    await page('Runtime.evaluate', { expression: helpers });

    // The whole screen on a phone, and nothing sticks out.
    await page('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
    const phone = await run(`
      PrinterDashboard.openFiles('sim');
      await until(() => dialog()?.open && document.activeElement.closest('.files-dialog') && entry('parts'), 'the list on a phone');
      const inside = dialog().querySelector('.dlg');
      const size = [dialog().offsetWidth, inside.scrollWidth - inside.clientWidth, document.activeElement.innerText.trim()];
      button('Close').click();
      await until(() => !dialog(), 'closing');
      return size;
    `);
    assert.deepEqual(phone, [390, 0, 'In the library']);
    await page('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

    // It opens in the library, where two clicks open a folder and one picks a file.
    await run(`
      PrinterDashboard.openFiles('sim');
      const folder = await until(() => dialog()?.open && document.activeElement.closest('.files-dialog') && entry('parts'), 'the folder');
      folder.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      await until(() => entry('parts')?.classList.contains('on'), 'the folder picked');
      folder.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
      (await until(() => entry('clip.gcode'), 'the file inside')).click();
      await until(() => selected() === 'clip.gcode' && !button('Only send').disabled && !button('Send and print…').disabled, 'both ways to send');
      await until(() => !dialog().querySelector('.fx-note'), 'the hint gone');
    `);
    // The icons say what they do, in front of the dialog.
    const at = await run(`const r = button('Only send').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };`);
    await page('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
    assert.equal(await run(`return (await until(() => dialog().querySelector('[role="tooltip"]'), 'the tooltip')).innerText;`), 'Only send');
    await page('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
    // Dropped files go to the open folder and are picked. Without a slicer, models can't be.
    await run(`
      drop(dialog().querySelector('.fx-area'), [['hook.gcode', ${JSON.stringify(gcode('hook'))}]]);
      await until(() => selected() === 'hook.gcode', 'the new file picked');
      drop(dialog().querySelector('.fx-area'), [['box.stl', 'solid box']]);
      await until(() => entry('box.stl')?.classList.contains('off') && button('Slice…')?.disabled, 'a model that cannot be sliced');
      await until(() => dialog().querySelector('.fx-note.warn'), 'the reason');
    `);
    const library = (await hub.call('/api/library', { cookie })).data;
    assert.equal(library.find((i) => i.name === 'hook.gcode').folder, 'parts');

    // While it's sent something moves. Then it's picked on the printer, ready to print.
    await run(`
      const real = window.fetch;
      window.fetch = async (url, ...rest) => {
        if (String(url).endsWith('/send')) await new Promise((r) => setTimeout(r, 600));
        return real(url, ...rest);
      };
      entry('hook.gcode').click();
      (await until(() => !button('Only send')?.disabled && button('Only send'), 'Only send')).click();
      await until(() => dialog().querySelector('.progress.waiting:not([hidden])')?.innerText.includes('hook.gcode'), 'the loader');
      await until(() => button('On the printer').getAttribute('aria-pressed') === 'true' && selected() === 'hook.gcode', 'the file on the printer');
      await until(() => !button('Print…').disabled && !dialog().querySelector('.progress:not([hidden])'), 'ready to print');
      window.fetch = real;
      // The result is below the list, and only the title names the printer.
      const note = dialog().querySelector('.fx-note.ok'), area = dialog().querySelector('.fx-area');
      if (!(area.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING)) throw new Error('The message is above the list');
      if (dialog().querySelector('.fx-crumbs')) throw new Error('The printer is named twice');
    `);

    // On the printer: its folders, and drops on one of them.
    await run(`
      drop(await until(() => entry('gears'), 'the folder on the printer'), [['wheel.gcode', ${JSON.stringify(gcode('wheel'))}]]);
      await until(() => selected() === 'wheel.gcode' && entry('gear.gcode'), 'the file in that folder');
      if (!button('On the printer') || !dialog().querySelector('.fx-crumbs [aria-label="On the printer"]')) throw new Error('No way back to the top');
    `);
    const files = (await hub.call('/api/printers/sim/files', { cookie })).data.map((f) => f.name);
    assert.ok(files.includes('gears/wheel.gcode') && files.includes('hook.gcode'));
    assert.ok((await hub.call('/api/library', { cookie })).data.some((i) => i.name === 'wheel.gcode' && !i.folder));

    // A model can't be printed, so it goes to the library and is picked there.
    await run(`
      drop(dialog().querySelector('.fx-area'), [['lid.stl', 'solid lid']]);
      await until(() => selected() === 'lid.stl' && button('In the library').getAttribute('aria-pressed') === 'true', 'the model in the library');
    `);
    // Print only opens the usual dialog; nothing starts by itself.
    await run(`
      button('On the printer').click();
      (await until(() => entry('hook.gcode'), 'the file sent')).click();
      (await until(() => !button('Print…')?.disabled && button('Print…'), 'Print')).click();
      await until(() => !dialog() && document.querySelector('.print-dialog'), 'the print dialog');
    `);
    assert.equal((await hub.call('/api/printers', { cookie })).data[0].status, 'idle');
  } finally {
    await browser?.stop();
    await hub.stop();
  }
});
