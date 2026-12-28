// The Guild theme's background: dealt at random, over the whole page, only while the theme is on.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/theme.js'), 'utf8');

function load(theme, { width = 1440, height = 900 } = {}) {
  const element = () => ({
    style: {}, children: [], attributes: {},
    get childElementCount() { return this.children.length; },
    append(child) { this.children.push(child); },
    prepend(child) { this.children.unshift(child); child.parent = this; },
    remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); },
    setAttribute(name, value) { this.attributes[name] = value; },
  });
  const root = { dataset: {}, clientWidth: width, scrollHeight: height };
  const page = { body: element(), root, watching: false };
  const saved = new Map([['theme', theme]]);
  const context = {
    window: {},
    localStorage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: (key) => saved.delete(key) },
    document: { documentElement: root, body: page.body, createElement: element, querySelectorAll: () => [] },
    ResizeObserver: class {
      constructor(callback) { page.resize = callback; }
      observe() { page.watching = true; }
      disconnect() { page.watching = false; }
    },
  };
  vm.runInNewContext(source, context);
  page.theme = context.window.Theme;
  page.names = () => page.body.children[0].children.map((sketch) => /sketches\/([\w-]+)\.webp/.exec(sketch.style.backgroundImage)[1]);
  return page;
}

test('the sketches fill the page, grow with it and never repeat close by', () => {
  const page = load('guild');
  assert.equal(page.names().length, 9); // three columns, three rows
  page.root.scrollHeight = 12000;
  page.resize();
  const names = page.names();
  assert.equal(names.length, 87);
  names.forEach((name, i) => assert.ok(!names.slice(i + 1, i + 9).includes(name), `${name} repeats`));
  const files = fs.readdirSync(path.join(__dirname, '../public/themes/guild/sketches')).map((file) => path.parse(file).name);
  assert.deepEqual([...new Set(names)].sort(), files.sort());
});

test('the order changes from one load to the next', () => {
  const orders = new Set(Array.from({ length: 5 }, () => load('guild', { height: 4000 }).names().join()));
  assert.ok(orders.size > 1);
});

test('other themes have no sketches, and leaving Guild removes them', () => {
  assert.equal(load('latte').body.children.length, 0);
  const page = load('guild');
  page.theme.set('mocha');
  assert.equal(page.body.children.length, 0);
  assert.equal(page.watching, false);
  page.theme.set('guild');
  assert.equal(page.body.children.length, 1);
});

test('every file the theme asks for is served', () => {
  const root = path.join(__dirname, '..');
  const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'public/styles.css'), 'utf8');
  const urls = new Set([...css.matchAll(/url\("(\/themes\/[^"]+)"\)/g)].map(([, url]) => url));
  assert.ok(urls.size >= 9);
  for (const url of urls) {
    assert.ok(fs.existsSync(path.join(root, 'public', url)), `${url} is missing`);
    assert.ok(server.includes(`'${url}': [`), `${url} isn't served`);
  }
});
