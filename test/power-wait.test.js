const { test } = require('node:test');
const assert = require('node:assert/strict');
const esbuild = require('esbuild');
const Module = require('node:module');
const path = require('node:path');

test('power waits for a change in printer connectivity and warns after two minutes', () => {
  const originalWindow = global.window;
  const originalSetTimeout = global.setTimeout;
  const originalClearTimeout = global.clearTimeout;
  const window = new EventTarget();
  let printers = [{ id: 'p', online: false }];
  window.PrinterDashboard = { list: () => printers };
  global.window = window;
  let timer, delay;
  global.setTimeout = (fn, ms) => { timer = fn; delay = ms; return 1; };
  global.clearTimeout = () => {};
  try {
    const source = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../frontend/printers/power-wait.ts')], bundle: true, platform: 'node', format: 'cjs', write: false }).outputFiles[0].text;
    const mod = new Module(path.join(__dirname, 'power-wait-bundle.cjs'), module);
    mod.filename = path.join(__dirname, 'power-wait-bundle.cjs');
    mod.paths = module.paths;
    mod._compile(source, mod.filename);
    const { beginPowerWait, powerWaiting, powerTarget } = mod.exports;
    let warning;
    window.addEventListener('hub:persistent-notice', (event) => { warning = event.detail; });
    const report = (online, reported) => {
      printers = [{ id: 'p', online, power: { reported } }];
      window.dispatchEvent(new CustomEvent('hub:printers', { detail: printers }));
    };
    beginPowerWait('p', 'Printer', true, false);
    assert.equal(delay, 120000);
    report(false);
    assert.equal(powerWaiting('p'), true);
    report(true);
    assert.equal(powerWaiting('p'), false);
    // Home Assistant's report ends the wait, with the printer still starting.
    report(false, 'off');
    beginPowerWait('p', 'Printer', true, false);
    assert.equal(powerTarget('p'), true);
    report(false, 'off');
    assert.equal(powerWaiting('p'), true);
    report(false, 'on');
    assert.equal(powerWaiting('p'), false);
    // Also when it came before the answer to the click.
    beginPowerWait('p', 'Printer', true, false);
    assert.equal(powerWaiting('p'), false);
    report(true);
    beginPowerWait('p', 'Printer', false, true);
    report(true);
    assert.equal(powerWaiting('p'), true);
    timer();
    assert.equal(powerWaiting('p'), false);
    assert.equal(warning.bad, true);
    assert.match(warning.message, /Printer/);
    assert.equal(warning.persistent, undefined); // the status bar makes this event persistent
  } finally {
    global.window = originalWindow;
    global.setTimeout = originalSetTimeout;
    global.clearTimeout = originalClearTimeout;
  }
});
