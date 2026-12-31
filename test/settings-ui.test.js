// Settings: who sees each tab, and the form that covers one printer at a time.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const esbuild = require('esbuild');
const { bundle } = require('./frontend-bundle');
const { chrome, startBrowser } = require('./browser');

const { canOpenPage, settingsViews, toDraft, isChanged, problems, renderApp, guideWebhook, powerMqttYaml, restCommandYaml, stateWebhookYaml, moveAutomation, fitButtons } = bundle(`
  export { canOpenPage, settingsViews } from './frontend/components/SettingsTabs';
  export * from './frontend/settings/homeActions';
  export * from './frontend/settings/homeGuide';
  export * from './frontend/printers/fitButtons';
  export { renderApp } from './frontend/test-entry';
`);

const userWith = (...claims) => ({
  id: 'u', username: 'ana', role: 'member',
  permissions: { claims: Object.fromEntries(claims.map((claim) => [claim, 'all'])), printers: 'all' },
});
function open(hash, ...claims) {
  const user = userWith(...claims);
  Object.assign(global, {
    window: {
      Theme: { list: [], get: () => '' },
      Density: { get: () => 'comfortable' },
      HubChrome: { snapshot: () => ({ user, hub: null, slicer: null, live: true }) },
      PrinterDashboard: { list: () => [], recording: () => false },
      ControlBridge: { spools: () => [] },
      LibraryBridge: { snapshot: () => ({ library: [], folders: [], slicer: { available: false, printers: [] } }) },
    },
    location: { hash },
    localStorage: { getItem: () => null },
    document: { body: { dataset: {} } },
  });
  try {
    return renderApp();
  } finally {
    for (const name of ['window', 'location', 'localStorage', 'document']) delete global[name];
  }
}
const currentTab = (html) => /href="(#settings\/[^"]+)" aria-current="page"/.exec(html)?.[1];
const denied = (html) => html.includes('class="no-access"');

test('each settings tab shows only to those who may use it', () => {
  const tabs = (...claims) => settingsViews.filter((view) => canOpenPage(userWith(...claims), view));
  assert.deepEqual(tabs('settings:manage'), ['general']);
  assert.deepEqual(tabs('slicer:connect'), ['slicer-bridge']); // which slicer the hub uses
  assert.deepEqual(tabs('printers:manage'), ['settings']);
  assert.deepEqual(tabs('settings:manage', 'printers:manage', 'storage:view'), ['general', 'settings', 'storage']);
  assert.deepEqual(tabs(), []);
});

test('#settings opens the printers, or the general settings for those without them', () => {
  const both = ['printers:view', 'printers:manage', 'settings:manage'];
  assert.equal(currentTab(open('#settings', ...both)), '#settings/printers');
  assert.equal(currentTab(open('#settings/general', ...both)), '#settings/general');
  assert.match(open('#settings/general', ...both), /Display currency.*Energy tariff/);
  assert.doesNotMatch(open('#settings', ...both), /Display currency/);

  const general = open('#settings', 'settings:manage');
  assert.equal(currentTab(general), '#settings/general');
  assert.match(general, /class="menu-trigger" href="#settings"/);
  assert.equal(denied(general), false);
  assert.equal(denied(open('#settings/printers', 'settings:manage')), true);
  assert.equal(denied(open('#settings/general', 'printers:view', 'printers:manage')), true);
});

test('a printer counts as changed only while it differs from what is saved', () => {
  const stored = toDraft({
    power: { a: { via: 'webhook', target: '', saved: 'http://ha:8123/api/webhook/f48s...', state: null } },
    automations: [{ id: '1', name: 'Fan', printer: 'b', via: 'mqtt', target: 'hub/fan' }],
  });
  const typed = { ...stored, power: { a: { ...stored.power.a, target: 'http://ha/x' } } };
  assert.deepEqual(['a', 'b'].map((id) => isChanged(stored, typed, id)), [true, false]);
  assert.equal(isChanged(stored, { ...typed, power: { a: { ...typed.power.a, target: '' } } }, 'a'), false);
  assert.equal(isChanged(stored, { ...stored, automations: [] }, 'b'), true);
});

test('problems are named by field, and a saved webhook can stay blank', () => {
  const draft = {
    power: { a: { via: 'webhook', target: '', saved: 'http://ha:8123/api/webhook/f48s...', state: { via: 'mqtt', topic: 'hub/+' } }, b: { via: 'webhook', target: 'ha' } },
    automations: [{ key: 'n', name: ' ', printer: 'b', via: 'mqtt', target: '' }],
  };
  assert.deepEqual(Object.keys(problems(draft, 'a')), ['state-topic']);
  assert.deepEqual(Object.keys(problems(draft, 'b')), ['power-target', 'n-name', 'n-target']);
  assert.match(problems({ power: { a: { via: 'webhook', target: 'http://ha:8123/api/webhook/abcdefgh0123456' } }, automations: [] }, 'a')['power-target'], /at least 16 characters/);
  assert.deepEqual(problems({ power: { a: { via: 'webhook', target: 'http://ha:8123/api/webhook/x-0123456789abcdef' } }, automations: [] }, 'a'), {});
});

test('the Home Assistant guides use what is in the form', () => {
  assert.deepEqual(guideWebhook('a', { via: 'webhook', target: ' https://ha/api/webhook/mine-0123456789ab ' }), { id: 'mine-0123456789ab', address: 'https://ha/api/webhook/mine-0123456789ab' });
  const made = guideWebhook('a', { via: 'webhook', target: '', saved: 'http://ha:8123/api/webhook/f48s...' });
  assert.match(made.id, /^[0-9a-f]{32}$/);
  assert.equal(made.address, `http://ha:8123/api/webhook/${made.id}`);
  assert.equal(guideWebhook('a', { via: 'webhook', target: 'http://' }).id, made.id);
  assert.notEqual(guideWebhook('b', { via: 'webhook', target: '' }).id, made.id);
  assert.match(powerMqttYaml('Ana\'s "X": 1', 'plug/set'), /^alias: "Ana's \\"X\\": 1: power"\n[^]*topic: "plug\/set"/);
  // The automation calls the command that the other step adds.
  const [, command] = /^  (\w+):$/m.exec(restCommandYaml('Kobra-X 2', 'http://hub/x'));
  assert.ok(stateWebhookYaml('K', 'Kobra-X 2').includes(`rest_command.${command}\n`));
});

test('a button moves among those of its printer only', () => {
  const list = ['a1', 'b1', 'a2', 'a3'].map((key) => ({ key, printer: key[0] }));
  const after = (key, by) => moveAutomation(list, key, by).map((entry) => entry.key).join(' ');
  assert.equal(after('a1', 1), 'a2 b1 a1 a3');
  assert.equal(after('a3', -1), 'a1 b1 a3 a2');
  for (const [key, by] of [['a1', -1], ['a3', 1], ['b1', 1], ['gone', 1]]) assert.equal(after(key, by), 'a1 b1 a2 a3');
});

test('buttons show names, then icons, then a menu, as the room shrinks', () => {
  const fit = (room) => fitButtons(room, [100, 100, 100], 38);
  assert.deepEqual(fit(316), { names: true, shown: 3 });
  assert.deepEqual(fit(315), { names: false, shown: 3 });
  assert.deepEqual(fit(130), { names: false, shown: 3 });
  assert.deepEqual(fit(129), { names: false, shown: 1 });
  assert.deepEqual(fit(38), { names: false, shown: 0 });
});

const page = `
  import { useEffect, useState } from 'react';
  import { createRoot } from 'react-dom/client';
  import { HomeActionsForm } from './frontend/settings/HomeActionsForm';
  import { PowerControls } from './frontend/printers/PowerControls';
  import { ProfilesPage } from './frontend/profiles/ProfilesPage';
  import { StoragePage } from './frontend/storage/StoragePage';
  import { GeneralSettings } from './frontend/settings/GeneralSettings';
  import { HomeAssistantPage } from './frontend/settings/HomeAssistantPage';
  import { PrinterDialog, PrinterSettings } from './frontend/settings/PrinterSettings';
  import { AccountPage } from './frontend/account/AccountPage';
  import { ConfirmDialogHost } from './frontend/components/ConfirmDialog';
  const user = { id: 'u', username: 'ana', role: 'admin' };
  window.sent = [];
  window.HubChrome = { snapshot: () => ({ user }), update: () => {} };
  window.Theme = { list: [], get: () => '' };
  window.Density = { get: () => 'comfortable' };
  window.PrinterDashboard = { list: () => [{ id: 'a', name: 'Ada', online: true, status: 'printing' }, { id: 'b', name: 'Voron', online: false, error: 'The printer did not answer at 192.168.1.61' }] };
  const answers = window.answers = {
    '/api/auth/me': { user },
    '/api/auth/sessions': [],
    '/api/auth/profile': { user: { ...user, name: 'Ana Lima' } },
    '/api/auth/password': {},
    '/api/notifications/settings': { publicKey: '', types: [] },
    '/api/slicer': { available: false, printers: [] },
    '/api/printers': [],
    '/api/display-settings': { currency: 'BRL' },
    '/api/cost-settings': { energyTariff: '0.95' },
    '/api/hub-settings': Object.fromEntries([['versionDays', 30, 0, 3650], ['notificationDays', 90, 0, 3650], ['sessionDays', 30, 1, 400], ['uploadMb', 512, 1, 2000], ['requestMb', 100, 1, 2000]]
      .map(([key, value, min, max]) => [key, { value, min, max, env: key === 'requestMb' ? 'MAX_REQUEST_MB' : key, managed: key === 'requestMb' }])),
    '/api/home-assistant': { managed: false, settings: { enabled: true, url: 'mqtt://broker', username: '', passwordSet: true, prefix: '', base: '', hubUrl: '', controls: false }, status: { state: 'connected', error: null } },
    '/api/printer-setup': [{ id: 'a', name: 'Ada', type: 'mock', host: '192.168.1.60' }, { id: 'b', name: 'Voron', type: 'moonraker', host: '192.168.1.61' }],
    '/api/printer-setup/types': [{ type: 'mock', label: 'Simulator', fields: [] }, { type: 'moonraker', label: 'Klipper (Moonraker)', fields: [] }],
    '/api/printer-setup/machines': [],
    '/api/printer-setup/test': { ok: true, model: 'Sim', status: 'idle' },
    '/api/storage': {
      printFiles: { count: 3, bytes: 5e6 }, models: { count: 9, bytes: 1e6 }, timelapses: { count: 1, bytes: 9e6 }, other: { bytes: 2e6 }, total: 17e6,
      disk: { size: 1e9, free: 5e8 },
      users: [{ id: 'a', username: 'zoe', count: 1, bytes: 9e6, used: 9e6, quota: null }, { id: 'b', username: 'bia', count: 12, bytes: 1e6, used: 1e6, quota: 2e6 }],
    },
  };
  window.fetch = async (url, options = {}) => {
    const body = options.body && JSON.parse(options.body);
    if (options.method && options.method !== 'GET') sent.push([url, body]);
    if (url.endsWith('/automation') && window.hold) await window.hold;
    const answer = url === '/api/home-assistant/actions' && !body ? info : url === '/api/home-assistant/actions'
      ? { power: body.power, automations: body.automations.map((entry, i) => ({ ...entry, id: String(i) })) }
      : answers[url.split('?')[0]];
    return new Response(JSON.stringify(answer), { headers: { 'Content-Type': 'application/json' } });
  };
  const info = { power: { a: { via: 'webhook', target: '', saved: 'http://ha:8123/api/webhook/f48s...', state: { via: 'webhook', token: 'secret' } } }, automations: [] };
  const views = {
    '': () => <div><HomeActionsForm info={info} printers={[{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bob' }]} /></div>,
    '#buttons': () => <div id="card" style={{ width: 590 }}><PowerControls user={user} printer={{ id: 'a', name: 'Ada', online: true, power: { on: true }, automations: [['Workshop lights', 'lightbulb'], ['Exhaust fan', 'fan'], ['Enclosure heater', null]].map(([name, icon]) => ({ id: name, name, icon })) }}
      actions={<button className="btn primary act-print">Start print…</button>} /></div>,
    '#cards': () => <div className="grid" style={{ width: 1100, gridTemplateColumns: '1fr 1fr' }}>{[null, 'Home Assistant did not answer'].map((error) => <div className="card" key={String(error)}><div className="body"><div className="card-footer">
      <div className="temps">24°</div><PowerControls user={user} printer={{ id: 'a', name: 'Ada', online: true, power: { on: true, scheduled: !!error, error }, automations: [] }} /></div></div></div>)}</div>,
    '#profiles': () => <ProfilesPage />,
    '#general': () => <GeneralSettings />,
    '#printers': () => <PrinterSettings />,
    '#home-assistant': () => <HomeAssistantPage />,
    '#storage': () => <StoragePage />,
    '#account': () => <AccountPage />,
    '#printer': () => <PrinterDialog printer={null} machines={null} close={() => { location.hash = '#closed'; }} saved={() => {}} types={[
      { type: 'mock', label: 'Simulator', fields: [] },
      { type: 'moonraker', label: 'Klipper', help: 'Any Klipper printer.', fields: [{ key: 'host', label: 'Address', type: 'text', required: true, help: 'Its IP address.' }] },
    ]} />,
  };
  function App() {
    const [hash, setHash] = useState(location.hash);
    useEffect(() => { const on = () => setHash(location.hash); addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);
    const View = views[hash];
    return <section className="view page">{View && <View />}<ConfirmDialogHost /></section>;
  }
  createRoot(document.getElementById('root')).render(<App />);
`;

// SCREENSHOTS=<folder> also saves what each step looks like.
const shots = process.env.SCREENSHOTS;

test('icons are found in Portuguese and in English', () => {
  const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../frontend/icons/library.ts')], bundle: true, format: 'cjs', write: false }).outputFiles[0].text;
  const found = { exports: {} };
  new Function('module', 'exports', code)(found, found.exports);
  const { find, entries, icons } = found.exports;
  const first = (query) => find(query)[0]?.name;
  assert.equal(first('lampada'), 'lamp');
  assert.equal(first('ventilador'), 'fan');
  assert.equal(first('Máquina de lavar'), 'washing-machine');
  assert.equal(first('fan'), 'fan');
  assert.equal(find('luz')[0].name, 'lightbulb');
  assert.equal(find('').length, Object.keys(icons).length);
  assert.deepEqual(find('nothing-like-this'), []);
  const called = (name) => entries.find((entry) => entry.name === name).pt;
  assert.equal(called('house-plug'), 'casa com tomada');
  assert.equal(called('lightbulb-off'), 'lâmpada com risco');
  assert.equal(called('square-letter-x'), 'quadrado com letra x');
});

test('settings in a browser', { skip: process.env.CI ? false : !chrome && 'Chrome not found', timeout: 60000 }, async (t) => {
  const script = esbuild.buildSync({
    stdin: { contents: page, resolveDir: path.join(__dirname, '..'), loader: 'tsx' },
    bundle: true, format: 'iife', jsx: 'automatic', write: false,
  }).outputFiles[0].text;
  const css = fs.readFileSync(path.join(__dirname, '../public/styles.css'));
  const icons = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../frontend/icons/library.ts')], bundle: true, format: 'esm', write: false }).outputFiles[0].text;
  const server = http.createServer((req, res) => {
    const [type, body] = req.url === '/app.js' ? ['text/javascript', script] : req.url === '/build/icons.js' ? ['text/javascript', icons] : req.url === '/styles.css' ? ['text/css', css]
      : ['text/html', '<!doctype html><html data-theme="graphite"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/styles.css"><body><div id="root"></div><script src="/app.js"></script>'];
    res.writeHead(200, { 'Content-Type': type });
    res.end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await startBrowser();
  try {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params) => browser.send(method, params, sessionId);
    const run = async (expression) => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    };
    const until = async (condition) => {
      for (let i = 0; i < 100; i++) {
        if (await run(`return !!(${condition})`)) return;
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      assert.fail(`never happened: ${condition}\n${await run('return document.body.innerText')}`);
    };
    const size = (width) => send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    const shot = async (name) => {
      if (!shots) return;
      const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(data, 'base64'));
    };
    const click = (find) => run(`(${find}).click()`);
    const button = (text) => `[...document.querySelectorAll('button')].find((b) => b.checkVisibility() && b.textContent.trim() === ${JSON.stringify(text)})`;
    const type = async (find, text) => {
      await run(`(${find}).focus()`);
      await send('Input.insertText', { text });
    };
    const pick = async (combobox, option) => {
      await click(combobox);
      await until("document.querySelector('.select-menu:popover-open')");
      await click(`[...document.querySelectorAll('.select-menu:popover-open [role=option]')].find((o) => o.textContent.startsWith(${JSON.stringify(option)}))`);
    };
    const printer = "document.querySelector('.home-form [role=combobox], form [role=combobox]')";
    const go = async (hash, ready) => {
      await send('Page.navigate', { url: 'about:blank' });
      await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/${hash}` });
      await until(`document.body && (${ready})`); // there is none yet right after navigating
    };
    await size(1280);

    await t.test('typed values stay while changing printer, and one save sends them all', async () => {
      await go('', "document.querySelector('[name=power-target]')");
      await shot('actions');
      assert.equal(await run("return document.querySelectorAll('fieldset').length"), 1);
      assert.equal(await run("return document.querySelector('[name=power-target]').placeholder"), 'http://ha:8123/api/webhook/f48s...');
      await type("document.querySelector('[name=power-target]')", 'http://ha:8123/api/webhook/x-0123456789abcdef');
      await until("document.body.innerText.includes('Not saved yet: Ada')");
      await pick(printer, 'Bob');
      await until("!document.querySelector('[name=power-target]')");
      await click(button('Add automation button'));
      await until("document.body.innerText.includes('Not saved yet: Ada, Bob')");
      await pick(printer, 'Ada');
      await until("document.querySelector('[name=power-target]')?.value === 'http://ha:8123/api/webhook/x-0123456789abcdef'");
      // What is missing is on the other printer.
      await click(button('Save all printers'));
      await until("document.activeElement.name?.endsWith('-name') && document.body.innerText.includes('Fill in this field')");
      await shot('actions-missing');
      assert.match(await run(`return ${printer}.innerText`), /Bob/);
      assert.equal(await run('return sent.length'), 0);
      await size(390);
      await shot('actions-phone');
      assert.ok((await run('return document.documentElement.scrollWidth')) <= 390);
      await size(1280);
      await type('document.activeElement', 'Fan');
      await type("document.querySelector('[name$=-target]')", 'http://ha:8123/api/webhook/fan-0123456789abcdef');
      await click(button('Save all printers'));
      await until("sent.length === 1 && document.body.innerText.includes('Saved')");
      const [, body] = await run('return sent[0]');
      assert.equal(body.power.a.target, 'http://ha:8123/api/webhook/x-0123456789abcdef');
      assert.deepEqual(body.automations, [{ name: 'Fan', printer: 'b', via: 'webhook', target: 'http://ha:8123/api/webhook/fan-0123456789abcdef' }]);
      assert.doesNotMatch(await run('return document.body.innerText'), /Not saved yet/);
    });

    await t.test('the guides open in a dialog and follow what is chosen', async () => {
      await go('', "document.querySelector('[name=power-target]')");
      const select = (label) => `[...document.querySelectorAll('.hub-field')].find((f) => f.querySelector('label')?.textContent === '${label}').querySelector('[role=combobox]')`;
      const how = (n) => `[...document.querySelectorAll('.ps-section > button')].filter((b) => b.textContent === 'Show me how')[${n}]`;
      const guide = async (n, name) => {
        await run(`const b = ${how(n)}; b.focus(); b.click()`);
        await until("document.querySelector('dialog[open] .ps-guide')");
        await shot(name);
        const text = await run("return document.querySelector('dialog[open]').textContent");
        await click("document.querySelector('dialog[open] [data-modal-close]')");
        await until(`!document.querySelector('dialog[open]') && document.activeElement === ${how(n)}`);
        return text;
      };
      assert.match(await run(`return (${select('Reported by')}).innerText`), /printer-guild webhook/);
      assert.match(await guide(0, 'guide-power-webhook'), /trigger: webhook[^]*http:\/\/ha:8123\/api\/webhook\/[0-9a-f]{32}/);
      assert.match(await guide(1, 'guide-state-webhook'), /rest_command:[^]*\/api\/hooks\/power\/secret/);
      // The colors change nothing in what is copied, and long lines wrap.
      await run("Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { window.copiedText = text; } } })");
      await click(how(0));
      await until("document.querySelector('dialog[open] .yaml-key')");
      const copy = "document.querySelector('dialog[open] .ps-code button')";
      assert.equal(await run(`return (${copy}).textContent`), '');
      await click(copy);
      await until("document.querySelector('dialog[open] .ps-code [role=status]').textContent === 'Copied'");
      assert.ok(await run("return copiedText.startsWith('alias: ') && copiedText === document.querySelector('dialog[open] pre').textContent"));
      assert.ok(await run("return [...document.querySelectorAll('dialog[open] pre')].every((pre) => pre.scrollWidth <= pre.clientWidth)"));
      await click("document.querySelector('dialog[open] [data-modal-close]')");
      await until("!document.querySelector('dialog[open]')");
      await size(390);
      await guide(1, 'guide-phone');
      assert.ok((await run('return document.documentElement.scrollWidth')) <= 390);
      await size(1280);
      await pick(select('Send with'), 'MQTT');
      await pick(select('Reported by'), 'MQTT');
      await until("document.querySelector('[name=state-topic]')");
      await type("document.querySelector('[name=power-target]')", 'plug/set');
      const power = await guide(0, 'guide-power-mqtt');
      assert.match(power, /topic: "plug\/set"/);
      assert.doesNotMatch(power, /webhook/i);
      assert.match(await guide(1, 'guide-state-mqtt'), /mqtt\.publish[^]*printer-hub\/a\/power\/state/);
      await pick(select('Reported by'), 'Not reported');
      await until(`!${how(1)}`);
      // Another printer has no address until it is saved.
      await pick(printer, 'Bob');
      await click("document.querySelector('.ps-section input[type=checkbox]')");
      await until(select('Reported by'));
      await pick(select('Reported by'), 'printer-guild webhook');
      await until(how(1));
      assert.match(await guide(1, 'guide-state-unsaved'), /save the settings and open it again/);
    });

    await t.test('automation buttons get an icon and change places', async () => {
      await go('', "document.querySelector('[name=power-target]')");
      const names = () => run("return [...document.querySelectorAll('.home-automation strong')].map((e) => e.textContent)");
      for (const name of ['Fan', 'Light']) {
        await click(button('Add automation button'));
        await until("[...document.querySelectorAll('.home-automation input')].some((i) => i.name.endsWith('-name') && !i.value)");
        await type("[...document.querySelectorAll('.home-automation [name$=-name]')].find((i) => !i.value)", name);
      }
      assert.deepEqual(await names(), ['Fan', 'Light']);
      await run("const b = document.querySelector('[aria-label=\"Move Light up\"]'); b.focus(); b.click()");
      assert.deepEqual(await names(), ['Light', 'Fan']);
      assert.equal(await run('return document.activeElement.ariaLabel'), 'Move Light up');
      const icon = "document.querySelector('.home-automation .icon-choice')";
      await click(icon);
      await until("document.querySelectorAll('.icon-grid button').length === 120");
      await shot('icons');
      await type("document.querySelector('.icon-dialog input')", 'lâmpada');
      await until("document.querySelector('.icon-grid [aria-label=lightbulb]')");
      await shot('icons-found');
      await size(390);
      await shot('icons-phone');
      await size(1280);
      await click("document.querySelector('.icon-grid [aria-label=lightbulb]')");
      await until("!document.querySelector('dialog[open]')");
      assert.match(await run(`return (${icon}).ariaLabel`), /lightbulb/);
      // The icon is inside the field, and a line parts the buttons from the one that adds more.
      const inside = await run("const f = document.querySelector('.icon-input'), i = f.querySelector('input').getBoundingClientRect(), b = f.querySelector('button').getBoundingClientRect(), s = f.querySelector('.select').getBoundingClientRect(); return b.left > i.left && b.top > i.top && b.bottom < i.bottom && b.width >= 44 && s.right < i.right && s.top > i.top && s.bottom < i.bottom && s.left > b.right");
      assert.ok(inside);
      // The select starts where the arrows above it do.
      const starts = await run("const g = document.querySelector('.home-automation'); return ['.icon-input > .select', '[aria-label^=Move]'].map((s) => Math.round(g.querySelector(s).getBoundingClientRect().left))");
      assert.equal(starts[0], starts[1]);
      const send = "document.querySelector('.home-automation .icon-input [data-select]')";
      assert.equal(await run(`return (${send}).ariaLabel`), 'Send with');
      await pick(send, 'MQTT');
      await until("document.querySelector('.home-automation [name$=-target]').placeholder.startsWith('printer-hub/')");
      await pick(send, 'Webhook');
      const lines = await run("return [...document.querySelectorAll('.home-automation')].map((e) => { const s = getComputedStyle(e); return [s.borderTopWidth, s.borderBottomWidth]; })");
      assert.deepEqual(lines, [['0px', '0px'], ['1px', '1px']]);
      await shot('automations');
      await size(390);
      await shot('automations-phone');
      assert.ok((await run('return document.documentElement.scrollWidth')) <= 390);
      await size(1280);
      assert.equal(await run('return sent.length'), 0);
    });

    await t.test('automation buttons stay on the line of the others at any width', async () => {
      await go('#buttons', "document.querySelector('.automation-buttons button svg path')");
      await until("[...document.querySelectorAll('.automation-buttons button svg')].every((icon) => icon.childElementCount)");
      // Running one leaves the rest of the card as it was, before and after the answer.
      await run("window.hold = new Promise((done) => { window.release = done; }); window.changes = []; window.watcher = new MutationObserver((list) => { for (const { target, attributeName, type } of list) if (type === 'childList' || attributeName !== 'aria-busy') window.changes.push([type, attributeName, target.outerHTML.slice(0, 160)].join(' ')); }); watcher.observe(document.getElementById('card'), { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'class', 'aria-busy', 'aria-checked'] })");
      await run("document.querySelector('.automation-buttons button').click()");
      await until("document.querySelector('.automation-buttons button[aria-busy=true]')");
      assert.equal(await run("return document.querySelectorAll('#card :disabled, #card .power-spinner').length"), 0);
      await run('window.release(); window.hold = null; sent.length = 0');
      await until("!document.querySelector('#card [aria-busy]')");
      assert.deepEqual(await run('watcher.disconnect(); return window.changes'), []);
      const seen = async (width) => {
        await run(`document.querySelector('#card').style.width = '${width}px'; await new Promise((r) => setTimeout(r, 120))`);
        await shot(`buttons-${width}`);
        return run(`const all = [...document.querySelectorAll('#card button')].filter((b) => b.checkVisibility()), card = document.querySelector('#card').getBoundingClientRect();
          return { names: document.querySelectorAll('.automation-buttons > .named').length, buttons: document.querySelectorAll('.automation-buttons > button').length, lines: new Set(all.map((b) => Math.round(b.getBoundingClientRect().top))).size, inside: all.every((b) => b.getBoundingClientRect().right <= card.right + 1) }`);
      };
      assert.deepEqual(await seen(800), { names: 3, buttons: 3, lines: 1, inside: true });
      assert.deepEqual(await seen(400), { names: 0, buttons: 3, lines: 1, inside: true });
      assert.deepEqual(await seen(290), { names: 0, buttons: 2, lines: 1, inside: true });
      assert.deepEqual(await seen(220), { names: 0, buttons: 1, lines: 1, inside: true });
      await click("document.querySelector('.automation-buttons > button')");
      await until("document.querySelectorAll('.row-menu:popover-open button').length === 3");
      await click("[...document.querySelectorAll('.row-menu:popover-open button')][1]");
      await until("sent.length === 1");
      assert.deepEqual(await run('return sent[0]'), ['/api/printers/a/automation', { id: 'Exhaust fan' }]);
    });

    await t.test('a message on a card leaves its temperatures and buttons in line with the others', async () => {
      await go('#cards', "document.querySelectorAll('.act-power').length === 2 && document.querySelector('.err')");
      await shot('cards');
      const tops = (find) => run(`return [...document.querySelectorAll('${find}')].map((e) => Math.round(e.getBoundingClientRect().top))`);
      for (const find of ['.temps', '.act-power']) {
        const [first, second] = await tops(find);
        assert.equal(first, second, find);
      }
    });

    await t.test('leaving with something unsaved asks', async () => {
      await go('', "document.querySelector('[name=power-target]')");
      await type("document.querySelector('[name=power-target]')", 'x');
      await run("location.hash = '#storage'");
      await until("document.body.innerText.includes('Discard changes?')");
      await click(button('Keep editing'));
      await until("document.querySelector('[name=power-target]')?.value === 'x' && location.hash === ''");
      await run("location.hash = '#storage'");
      await until(button('Discard'));
      await click(button('Discard'));
      await until("document.querySelector('.storage-table')");
    });

    await t.test('storage tables sort, with the total last', async () => {
      await go('#storage', "document.querySelector('.storage-users')");
      await shot('storage');
      const names = () => run("return [...document.querySelectorAll('.storage-table tbody')].map((b) => [...b.rows].map((r) => r.cells[0].innerText.trim()))");
      assert.deepEqual((await names())[0].slice(0, 2), ['Timelapses', 'Print files']);
      await click(`[...document.querySelectorAll('.sort-by')].find((b) => b.textContent.startsWith('Items'))`);
      await until("document.querySelector('.storage-table tbody td').innerText === 'Models'");
      assert.match(await run("return document.querySelector('.storage-table tfoot').innerText"), /Total/);
      await size(390);
      await shot('storage-phone');
      assert.ok((await run('return document.documentElement.scrollWidth')) <= 390);
      await size(1280);
    });

    await t.test('removing a printer is in its menu, and asks', async () => {
      await go('#printers', "document.querySelectorAll('.ps-list li').length === 2");
      await shot('printers');
      await size(390);
      await shot('printers-phone');
      assert.ok((await run('return document.documentElement.scrollWidth')) <= 390);
      await size(1280);
      await click("document.querySelector('[aria-label=\"More actions for Ada\"]')");
      await click("[...document.querySelectorAll('.row-menu:popover-open button')].find((b) => b.textContent === 'Remove')");
      await until("document.querySelector('dialog[open]')?.innerText.includes('Remove Ada?')");
      assert.equal(await run('return sent.length'), 0);
      await click("[...document.querySelectorAll('dialog button')].find((b) => b.textContent === 'Remove')");
      await until("sent.length === 1 && document.body.innerText.includes('Removed Ada')");
    });

    await t.test('a wrong tariff and a missing broker are said below their field', async () => {
      await go('#general', "document.querySelector('input[inputmode=decimal]')?.value === '0.95'");
      await type("document.querySelector('input[inputmode=decimal]')", 'x');
      await click(button('Save'));
      await until("document.body.innerText.includes('Enter a valid value')");
      await shot('general');
      assert.equal(await run('return sent.length'), 0);
      await go('#home-assistant', "document.querySelector('[name=url]')");
      await shot('home-assistant');
      await run("const url = document.querySelector('[name=url]'); url.focus(); url.select(); document.execCommand('delete')");
      await click(button('Save'));
      await until("document.querySelector('.hub-field-error') && document.activeElement.name === 'url'");
      assert.equal(await run('return sent.length'), 0);
    });

    await t.test('limits: a fixed one is locked, and keeping versions for less time asks', async () => {
      await go('#general', "document.querySelector('[name=versionDays]')?.value === '30'");
      assert.equal(await run("return document.querySelector('[name=requestMb]').disabled && document.body.innerText.includes('MAX_REQUEST_MB')"), true);
      const save = "document.querySelector('[name=versionDays]').form.querySelector('[type=submit]')";
      const fill = async (value) => { await run("const field = document.querySelector('[name=versionDays]'); field.focus(); field.select()"); await run(`document.execCommand('insertText', false, '${value}')`); };
      const sent = await run('return sent.length');
      await fill('5000');
      await click(save);
      await until("document.body.innerText.includes('Use 3650 or less')");
      await fill('7');
      await click(save);
      await until("document.querySelector('dialog[open]')?.innerText.includes('more than 7 days ago')");
      await shot('limits-less');
      await click("[...document.querySelectorAll('dialog button')].find((b) => b.textContent === 'Cancel')");
      await until("!document.querySelector('dialog[open]')");
      assert.equal(await run('return sent.length'), sent);
      await fill('0');
      await shot('limits');
      await size(390);
      await shot('limits-phone');
      await size(1280);
      await click(save);
      await until(`sent.length === ${sent + 1}`);
      assert.deepEqual(await run('return sent.pop()'), ['/api/hub-settings', { versionDays: 0 }]);
    });

    await t.test('without the slicer, profiles say so instead of an empty list', async () => {
      await go('#profiles', "document.body.innerText.includes('isn\\'t running')");
      await shot('profiles');
      assert.equal(await run("return !!document.querySelector('[role=combobox]')"), false);
      await run(`answers['/api/slicer'] = { available: true, printers: ['a'] };
        answers['/api/printers'] = [{ id: 'a', name: 'Ada', type: 'anycubic' }];
        answers['/api/slicer/imported'] = [{ kind: 'process', name: 'Fine 0.12', inherits: '0.12mm', at: Date.now() - 7200000 }];`);
      await click(button('Try again'));
      await until("document.body.innerText.includes('2 hours ago')");
      assert.match(await run("return document.querySelector('[role=combobox]').innerText"), /Ada/);
      await shot('profiles-on');
    });

    await t.test('testing a connection is not a change, and what is missing is said below its field', async () => {
      await go('#printer', "document.querySelector('dialog[open]')");
      await click(button('Test connection'));
      await until("document.querySelector('.ps-result.ok')?.innerText.includes('Sim · Ready')");
      await shot('printer');
      await click("document.querySelector('[data-modal-close]')");
      await until("location.hash === '#closed'");
      await go('#printer', "document.querySelector('dialog[open]')");
      await pick("document.querySelector('dialog [role=combobox]')", 'Klipper');
      await until("document.querySelector('[name=host]')");
      await click(button('Add printer'));
      await until("document.querySelectorAll('dialog .hub-field-error').length === 2 && document.activeElement.name === 'name'");
      await size(390);
      await shot('printer-phone');
      await size(1280);
      await click("document.querySelector('[data-modal-close]')");
      await until("document.body.innerText.includes('Discard changes?')");
    });

    await t.test('the account page asks before losing what was typed', async () => {
      const asked = "document.body.innerText.includes('Discard changes?')", ready = "document.querySelector('[name=username]')";
      const leave = () => run("location.hash = '#storage'");
      const left = "document.body.innerText.includes('zoe')";
      await go('#account', ready);
      await leave();
      await until(left);

      await go('#account', ready);
      await type("document.querySelector('[name=name]')", ' Lima');
      await leave();
      await until(asked);
      await click(button('Keep editing'));
      await until(`!${asked} && location.hash === '#account'`);
      assert.match(await run("return document.querySelector('[name=name]').value"), / Lima$/);
      // Signing out would lose it too.
      await click(button('Sign out'));
      await until(asked);
      await click(button('Keep editing'));
      await until(`!${asked}`);
      assert.equal(await run('return sent.length'), 0);
      await click(button('Save'));
      await until("document.body.innerText.includes('Profile updated')");
      assert.match(JSON.stringify(await run('return sent[0]')), /"name":"[^"]* Lima[^"]*","username":"ana"/);
      assert.equal(await run("return document.querySelector('[name=name]').value"), 'Ana Lima');
      await leave();
      await until(left);

      // The current password alone may have been filled in by the browser.
      await go('#account', ready);
      await type("document.querySelector('[name=current]')", 'old-password');
      await type("document.querySelector('[name=password]')", 'new-password');
      await leave();
      await until(asked);
      await click(button('Keep editing'));
      await until(`!${asked}`);
      await type("document.querySelector('[name=password2]')", 'new-password');
      await click(button('Change password'));
      await until("document.body.innerText.includes('Password changed')");
      await type("document.querySelector('[name=current]')", 'old-password');
      await leave();
      await until(left);
      assert.equal(await run(`return ${asked}`), false);
    });
  } finally {
    await browser.stop();
    server.closeAllConnections();
    server.close();
  }
});
