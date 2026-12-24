// The library page's words and lists for shared folders and space.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const esbuild = require('esbuild');

const output = esbuild.buildSync({
  entryPoints: [path.join(__dirname, '..', 'frontend', 'test-entry.tsx')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['react', 'react-dom', 'react-dom/server'],
  write: false,
});
const ui = new Module(path.join(__dirname, 'library-folders-ui.cjs'), module);
ui.filename = path.join(__dirname, 'library-folders-ui.cjs');
ui.paths = module.paths;
ui._compile(output.outputFiles[0].text, ui.filename);
const { renderSidebar, renderLibraryRow, moveWarning, folderWarning, selectItems, spaceText, renderStorage } = ui.exports;

const info = {
  mine: [
    { folder: 'Work', users: { bia: 'use' } },
    { folder: 'Team', everyone: 'edit', users: {} },
  ],
  names: { bia: 'Bia', caio: 'Caio' },
  shared: [],
};
const item = (more) => ({ id: 'a', name: 'a.stl', kind: 'model', addedAt: 1, ownerId: 'ana', access: 'owner', ...more });

test('moving warns only when it changes who can open the file', () => {
  const warn = (moving, to, all = [moving]) => moveWarning(info, [moving], all, to);
  assert.equal(warn(item(), 'Work/Sub'), 'This opens the files to: Bia.');
  assert.equal(warn(item(), 'Private'), '');
  assert.equal(warn(item(), 'Workshop'), '');
  assert.equal(warn(item({ folder: 'Work' }), 'Work/Sub'), '');
  assert.equal(warn(item({ folder: 'Work' }), ''), 'No longer able to open the files: Bia.');
  assert.equal(warn(item({ shares: { users: { bia: 'use' } } }), 'Work'), '');
  assert.equal(warn(item({ folder: 'Work', shares: { users: { bia: 'edit' } } }), ''), '');
  assert.equal(warn(item(), 'Team'), 'This opens the files to: everyone.');
  assert.equal(warn(item({ shares: { users: { caio: 'use' } } }), 'Team'), 'This opens the files to: everyone. Access level changes for: Caio.');
  // The print file beside it moves along, without the model's own sharing.
  const shared = item({ shares: { users: { bia: 'use' } } });
  const print = item({ id: 'p', kind: 'print', modelId: 'a' });
  assert.equal(warn(shared, 'Work', [shared, print]), 'This opens the files to: Bia.');
});

test('renaming or removing a folder warns when its files end up open to others', () => {
  const folders = ['Work', 'Team', 'Private', 'Other', 'Other/Team'];
  const items = [item({ folder: 'Work' }), item({ id: 'b', folder: 'Other' }), item({ id: 'c', folder: 'Other/Team' })];
  const warn = (from, to) => folderWarning(info, folders, items, from, to);
  assert.equal(warn('Other', ''), 'This opens the files to: everyone.', 'its subfolder joins the shared Team');
  assert.equal(warn('Work', ''), 'No longer able to open the files: Bia.');
  assert.equal(warn('Work', 'Jobs'), '');
  assert.equal(warn('Work', 'Private'), 'No longer able to open the files: Bia.');
  assert.equal(warn('Other', 'Work'), 'This opens the files to: Bia.');
  assert.equal(warn('Other', 'Work/Other'), 'This opens the files to: Bia.');
});

test('folders shared by others are listed under Shared with me and can be searched', () => {
  const theirs = item({ access: 'use', ownerId: 'ana', sharedFolder: { id: 'f1', name: 'Acme', path: 'Parts' } });
  const html = renderSidebar({
    items: [theirs],
    folders: ['Work'],
    info: { ...info, shared: [{ id: 'f1', name: 'Acme', ownerId: 'ana', ownerName: 'Ana', folders: ['Parts'] }] },
    scope: 'shared',
    folder: 'f1/Parts',
    canFolder: true,
    share: () => {},
  });
  assert.match(html, /aria-description="Acme \(Ana\)"[\s\S]*?Acme<\/span><span class="count">1</);
  assert.match(html, /aria-description="Acme\/Parts \(Ana\)" aria-current="true"/);
  assert.doesNotMatch(html, /Actions for folder f1/);
  assert.match(html, /Share folder…/);
  assert.match(html, /aria-label="Shared"/);
  assert.equal(selectItems([theirs], 'f1', new Set(), 'acme/parts').length, 1);
  assert.equal(selectItems([theirs], 'f2', new Set(), '').length, 0);
  assert.match(renderLibraryRow({ viaFolder: { users: { bia: 'use' } } }), /aria-label="Shared"/);
});

test('space says what is used, left or over, also at zero', () => {
  const MB = 1024 * 1024;
  assert.equal(spaceText({ used: 0, quota: null }), '0 KB used, no limit');
  assert.equal(spaceText({ used: 20 * MB, quota: 20 * MB }), '20 MB of 20 MB used, 0 KB available');
  assert.equal(spaceText({ used: 15 * MB, quota: 40 * MB }), '15 MB of 40 MB used, 25 MB available');
  assert.equal(spaceText({ used: 50 * MB, quota: 20 * MB }), '50 MB of 20 MB used, 30 MB over the limit');
});

test('storage splits files, older versions and what is free', () => {
  const MB = 1024 * 1024;
  const widths = (html) => [...html.matchAll(/lib-space-(\w+)" style="width:([\d.]+)%/g)].map((m) => [m[1], Number(m[2])]);
  const limited = renderStorage({ space: { used: 40 * MB, older: 10 * MB, quota: 100 * MB }, disk: 5000 * MB });
  assert.deepEqual(widths(limited), [['files', 30], ['older', 10]]);
  for (const text of ['40 MB of 100 MB used', 'Files <strong>30 MB', 'Older versions <strong>10 MB', 'Free <strong>60 MB']) assert.ok(limited.includes(text), text);
  // Without a limit it's the disk that runs out, and with one the disk can be first.
  const free = renderStorage({ space: { used: 25 * MB, older: 0, quota: null }, disk: 75 * MB });
  assert.deepEqual(widths(free), [['files', 25]]);
  assert.match(free, /Free <strong>75 MB/);
  assert.match(renderStorage({ space: { used: 40 * MB, older: 0, quota: 100 * MB }, disk: 20 * MB }), /Free <strong>20 MB/);
  const over = renderStorage({ space: { used: 50 * MB, older: 25 * MB, quota: 20 * MB }, disk: 75 * MB });
  assert.deepEqual(widths(over), [['files', 50], ['older', 50]]);
  assert.match(over, /30 MB over the limit[\s\S]*Your library is full/);
  assert.doesNotMatch(renderStorage({ space: { used: 0, older: 0, quota: null }, disk: null }), /Free|NaN|Infinity/);
});
