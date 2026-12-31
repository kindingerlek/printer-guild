// Errors in the status bar, and their history, in a real browser.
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

test('an error shows in the status bar, which opens the history above it', { skip: process.env.CI ? false : missing, timeout: 60000 }, async () => {
  assert.equal(missing, false);
  const hub = await startHub();
  let browser;
  try {
    const cookie = hub.admin;
    for (const project of ['Hook', 'Lamp']) await hub.into(cookie, project);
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
    const text = 'A project can’t go inside another project';
    const begin = async () => {
      await page('Runtime.evaluate', { expression: helpers });
      await run(`
        window.panel = () => document.querySelector('.status-log');
        window.bar = () => document.querySelector('.status-notice.bad');
        window.beside = (name) => [...document.querySelectorAll('.lib-folder')].find((b) => b.querySelector('.lib-folder-name').innerText === name);
        window.wrong = () => {
          const dataTransfer = new DataTransfer();
          const from = beside('Hook').closest('.lib-place'), to = beside('Lamp');
          from.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer }));
          for (const type of ['dragenter', 'dragover', 'drop']) to.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
          from.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer }));
        };
        await until(() => beside('Hook') || button('Close'), 'the page');
        if (dialog()) { button('Close').click(); await until(() => !dialog(), 'closed'); }
      `);
    };
    const click = async (selector) => {
      const at = await run(`const r = (await until(() => document.querySelector('${selector}'), '${selector}')).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };`);
      for (const type of ['mousePressed', 'mouseReleased']) await page('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
    };
    const messages = () => run(`return [...panel().querySelectorAll('li > p')].map((p) => p.innerText);`);
    await begin();
    await run(`wrong(); await until(() => bar()?.innerText === '${text}', 'the error in the bar');`);
    assert.equal(await run(`return document.querySelector('.lib-page').innerText.includes('${text}');`), false, 'not in the page');
    await shot('50-error');
    await click('.status-notice.bad');
    await run(`await until(() => panel(), 'the history');`);
    assert.deepEqual(await messages(), [text]);
    assert.ok(await run(`return Math.abs(panel().getBoundingClientRect().left - bar().getBoundingClientRect().left) < 2;`), 'over the error');
    await shot('50b-over-error');
    assert.ok(await run(`const p = panel().getBoundingClientRect(), b = document.querySelector('.status-line').getBoundingClientRect(); return p.bottom <= b.top && b.top - p.bottom < 12 && p.top > 0 && p.right <= innerWidth;`), 'right above the bar');
    // The same click closes it, and so does Escape.
    await click('.status-notice.bad');
    await run(`await until(() => !panel(), 'closed');`);
    await run(`wrong();`);
    await click('.status-log-item button');
    await run(`await until(() => /2 times/.test(panel()?.innerText), 'counted as one');`);
    for (const type of ['keyDown', 'keyUp']) await page('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await run(`await until(() => !panel(), 'closed');`);
    // An alert is noted too, once, and all of it outlives a reload.
    await new Promise((resolve) => setTimeout(resolve, 5500));
    await page('Page.reload');
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await begin();
    await new Promise((resolve) => setTimeout(resolve, 5500));
    await click('.status-log-item button');
    await run(`await until(() => panel(), 'the history');`);
    const kept = await messages();
    assert.equal(kept.length, 2, kept.join());
    assert.match(kept[0], /^Slicer offline/);
    assert.equal(kept[1], text);
    await shot('51-history');
    await size(390);
    await shot('52-history-phone');
    assert.ok(await run(`const p = panel().getBoundingClientRect(); return p.left >= 0 && p.right <= innerWidth && p.bottom <= document.querySelector('.status-line').getBoundingClientRect().top;`), 'fits a phone');
    await run(`[...panel().querySelectorAll('button')].find((b) => b.innerText === 'Clear history').click(); await until(() => !panel() && !document.querySelector('.status-log-item').innerText.trim(), 'cleared');`);
    // The icon stays, for an empty history too.
    await click('.status-log-item button');
    await run(`await until(() => /will show here/.test(panel()?.innerText), 'empty');`);
    await shot('53-empty-phone');
  } finally {
    await browser?.stop();
    await hub.stop();
  }
});
