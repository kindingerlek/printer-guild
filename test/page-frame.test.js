// The page header, the density choice and what people see where they have no access.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { bundle } = require('./frontend-bundle');

const { renderApp, renderPageHeader, cutEdges } = bundle("export * from './frontend/test-entry';");

function openPage(hash, { claims = {}, role = 'member', live = true, printers = [] } = {}) {
  const user = { id: 'u', username: 'ana', role, permissions: { claims, printers: 'all' } };
  global.window = {
    Theme: { list: [], get: () => '' },
    Density: { get: () => 'compact' },
    HubChrome: { snapshot: () => ({ user, hub: null, slicer: null, live }) },
    PrinterDashboard: { list: () => printers, recording: () => false },
    ControlBridge: { spools: () => [] },
    LibraryBridge: { snapshot: () => ({ library: [], folders: [], slicer: { available: false, printers: [] } }) },
  };
  global.location = { hash };
  global.localStorage = { getItem: () => null };
  global.document = { body: { dataset: {} } };
  try {
    return renderApp();
  } finally {
    for (const name of ['window', 'location', 'localStorage', 'document']) delete global[name];
  }
}
const noAccess = (html) => html.match(/<div class="no-access">.*?<\/a><\/div>/)?.[0];

test('a page without access offers the first one the person can open', () => {
  const html = openPage('#users', { claims: { 'library:view': 'own' } });
  assert.match(noAccess(html), /stuck to someone else/);
  assert.match(noAccess(html), /Ask an admin/);
  assert.match(noAccess(html), /href="#library">Go to Library</);
  assert.match(noAccess(openPage('#users')), /href="#account">Go to Account</);
  assert.equal(noAccess(openPage('#account')), undefined);
});

test('an unknown printer shows no access once the printers are known', () => {
  const claims = { 'printers:view': 'own' };
  const missing = noAccess(openPage('#control/ghost', { claims }));
  assert.match(missing, /href="#printers">Go to Printers</);
  assert.doesNotMatch(missing, /ghost/);
  // The same for an admin, whose missing printer really doesn't exist, and for a broken address.
  assert.equal(noAccess(openPage('#control/ghost', { role: 'admin', claims })), missing);
  assert.equal(noAccess(openPage('#control/%', { claims })), missing);
  assert.equal(noAccess(openPage('#control', { claims })), missing);
  assert.equal(noAccess(openPage('#control/ghost', { claims, live: false })), undefined);
  assert.equal(noAccess(openPage('#printers', { claims })), undefined);
});

test('the page header keeps title, description, actions and tabs in order', () => {
  const html = renderPageHeader({ title: 'Spools', description: 'About', actions: 'Add', tabs: 'Tabs' });
  assert.match(html, /^<header class="page-header">.*<h2[^>]*>Spools<.*<p>About<.*Add<.*Tabs<\/header>$/);
  assert.doesNotMatch(renderPageHeader({ title: 'Spools' }), /<p>|page-header-actions|tabindex/);
});

test('tabs fade only the edges that hide something', () => {
  assert.equal(cutEdges({ scrollLeft: 0, clientWidth: 300, scrollWidth: 300 }), '');
  assert.equal(cutEdges({ scrollLeft: 0, clientWidth: 300, scrollWidth: 500 }), 'end');
  assert.equal(cutEdges({ scrollLeft: 100, clientWidth: 300, scrollWidth: 500 }), 'start end');
  assert.equal(cutEdges({ scrollLeft: 199.5, clientWidth: 300, scrollWidth: 500 }), 'start');
});

test('the account page offers both densities', () => {
  assert.match(openPage('#account'), /aria-pressed="false">Comfortable<.*?aria-pressed="true">Compact</);
});

test('density is applied before the page draws and survives without storage', () => {
  const source = fs.readFileSync(path.join(__dirname, '../public/theme.js'), 'utf8');
  const load = (localStorage) => {
    const page = { window: {}, localStorage, document: { documentElement: { dataset: {} }, querySelectorAll: () => [] } };
    vm.runInNewContext(source, page);
    return { density: page.window.Density, root: page.document.documentElement.dataset };
  };
  const saved = new Map([['density', 'compact']]);
  const storage = {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
    removeItem: (key) => saved.delete(key),
  };
  const page = load(storage);
  assert.equal(page.root.density, 'compact');
  page.density.set('comfortable');
  assert.equal(page.root.density, undefined);
  assert.equal(page.density.get(), 'comfortable');
  assert.equal(saved.has('density'), false);
  saved.set('density', 'other');
  assert.equal(load(storage).density.get(), 'comfortable');

  const fail = () => { throw new Error('blocked'); };
  const blocked = load({ getItem: fail, setItem: fail, removeItem: fail });
  assert.equal(blocked.density.get(), 'comfortable');
  blocked.density.set('compact');
  assert.equal(blocked.root.density, 'compact');
});
