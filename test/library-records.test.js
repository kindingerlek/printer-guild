// When folders were made and what happened to files, kept in the database.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { ExpenseStore } = require('../lib/expenses');
const { Library } = require('../lib/library');
const { LibraryRecords } = require('../lib/library-records');
const { PRESETS } = require('../lib/permissions');
const { startHub } = require('./start-hub');

const body = (text) => Readable.from([Buffer.from(text)]);

test('folders keep the date they were made when renamed or handed on, and older ones have none', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-records-'));
  const store = new ExpenseStore(dir);
  try {
    const lib = new Library(dir);
    lib.addFolder('Old', 'a');
    const records = new LibraryRecords(store.db, lib);
    records.start();
    const dates = (owner) =>
      Object.fromEntries(store.db.prepare('SELECT path, created_at AS at FROM library_folders WHERE owner=? ORDER BY path').all(owner).map((r) => [r.path, r.at]));
    assert.deepEqual(dates('a'), { Old: null });
    lib.addFolder('New', 'a');
    // A project, and a folder in it made by an upload.
    lib.addFolder('New/Work', 'a', { project: true });
    const file = await lib.addFromStream('p.stl', body('one'), { ownerId: 'a', folder: 'New/Work/Sub' });
    const made = dates('a');
    assert.ok(made.New > 0 && made['New/Work/Sub'] > 0);
    records.file('tagged', file, 'a');
    store.db.prepare("UPDATE library_folders SET created_at=5 WHERE path='New/Work/Sub'").run();
    lib.renameFolder('New', 'Fresh', 'a');
    assert.deepEqual(dates('a'), { Fresh: made.New, 'Fresh/Work': made['New/Work'], 'Fresh/Work/Sub': 5, Old: null });
    assert.deepEqual(records.ofFolder('a', 'Fresh').map((e) => [e.action, e.folder]), [['tagged', 'Fresh/Work/Sub']]);
    assert.equal(records.ofFolder('a', 'Old').length, 0);
    // Joining one that exists keeps that one's date.
    lib.addFolder('Old/Work', 'a', { project: true });
    const older = dates('a')['Old/Work'];
    lib.renameFolder('Fresh/Work', 'Old/Work', 'a');
    assert.equal(dates('a')['Old/Work'], older);
    lib.leave('a', 'b');
    assert.deepEqual(dates('a'), {});
    assert.deepEqual(dates('b'), { Fresh: made.New, Old: null, 'Old/Work': older, 'Old/Work/Sub': 5 });
    assert.equal(records.ofFolder('b', 'Old').length, 1);
    lib.removeFolder('Old', 'b');
    assert.deepEqual(dates('b'), { Fresh: made.New, Work: older, 'Work/Sub': 5 });
    // The next start changes nothing.
    new LibraryRecords(store.db, new Library(dir)).start();
    assert.deepEqual(dates('b'), { Fresh: made.New, Work: older, 'Work/Sub': 5 });
    records.forget('b');
    assert.equal(records.ofFolder('b', '').length, 0);
  } finally {
    store.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a folder stays when the last file or folder in it is moved out', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-keep-'));
  try {
    const lib = new Library(dir);
    lib.addFolder('A/Sub', 'a');
    lib.addFolder('B', 'a');
    lib.renameFolder('A/Sub', 'B/Sub', 'a');
    lib.addFolder('Up', 'a', { project: true });
    const file = await lib.addFromStream('p.stl', body('one'), { ownerId: 'a', folder: 'Up/Load' });
    lib.update(file.id, { folder: '' });
    lib.removeFolder('B/Sub', 'a');
    const left = ['A', 'B', 'Up', 'Up/Load'];
    assert.deepEqual(lib.folders('a'), left);
    assert.deepEqual(new Library(dir).folders('a'), left, 'also after a restart');
    // Removing or renaming it leaves nothing behind.
    lib.removeFolder('A', 'a');
    lib.renameFolder('Up', 'Down', 'a');
    assert.deepEqual(lib.folders('a'), ['B', 'Down', 'Down/Load']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('activity is shown to those who work on a file, without the owner’s folders', async () => {
  const hub = await startHub();
  try {
    const { call, base, admin } = hub;
    const { claims } = PRESETS.operator;
    const made = await call('/api/users', { cookie: admin, body: { username: 'bia', password: 'bia-password-1', role: 'member', permissions: { claims, printers: 'all' } } });
    assert.equal(made.status, 200, JSON.stringify(made.data));
    const bia = (await call('/api/auth/login', { body: { username: 'bia', password: 'bia-password-1' } })).cookie;
    const upload = async (name, folder, text) =>
      (await fetch(`${base}/api/library?name=${name}${await hub.into(bia, folder)}`, { method: 'POST', headers: { Origin: base, Cookie: bia }, body: text })).json();
    const file = await upload('part.stl', 'Secret', 'solid one');
    const url = `/api/library/${file.id}`;
    const activity = async (cookie, at = `${url}/activity`) => { const res = await call(at, { cookie }); assert.equal(res.status, 200, JSON.stringify(res)); return res.data; };
    await call(url, { method: 'PATCH', cookie: bia, body: { name: 'piece.stl', folder: 'Secret/Sub', tags: ['PLA'] } });
    assert.deepEqual((await activity(bia)).map((e) => e.action).sort(), ['added', 'moved', 'renamed', 'tagged']);
    const moved = (await activity(bia)).find((e) => e.action === 'moved');
    assert.deepEqual([moved.by, moved.from, moved.to], ['bia', 'Secret', 'Secret/Sub']);
    // An admin sees every file, but not where its owner keeps it.
    assert.deepEqual((await activity(admin)).map((e) => e.action).sort(), ['added', 'renamed', 'tagged']);
    // Saving with nothing changed isn't activity.
    await call(url, { method: 'PATCH', cookie: bia, body: { name: 'piece.stl', folder: 'Secret/Sub', tags: ['PLA'] } });
    assert.equal((await activity(bia)).length, 4);

    const folder = (name) => `/api/library/folders/activity?folder=${encodeURIComponent(name)}`;
    await call('/api/library/folders', { method: 'PATCH', cookie: bia, body: { from: 'Secret', to: 'Work' } });
    const seen = (await activity(bia, folder('Work'))).map((e) => e.action);
    for (const action of ['added', 'moved', 'folder-created', 'folder-renamed']) assert.ok(seen.includes(action), action);
    assert.equal((await call(folder('Work'), { cookie: admin })).status, 400, 'folders are each person’s own');
    await call(url, { method: 'DELETE', cookie: bia });
    const last = (await activity(bia, folder('Work/Sub'))).find((e) => e.action === 'deleted');
    assert.equal(last.name, 'piece.stl');
    assert.equal((await call(`${url}/activity`, { cookie: bia })).status, 400);

    // Someone it's only shared with to use has no history.
    const mine = await (await fetch(`${base}/api/library?name=mine.stl${await hub.into(admin)}`, { method: 'POST', headers: { Origin: base, Cookie: admin }, body: 'solid two' })).json();
    const users = { [made.data.id]: 'use' };
    assert.equal((await hub.share(admin, 'Files', { users })).status, 200);
    assert.equal((await call(`/api/library/${mine.id}`, { cookie: bia })).status !== 200, true);
    assert.equal((await call(`/api/library/${mine.id}/activity`, { cookie: bia })).status, 403);
  } finally {
    await hub.stop?.();
  }
});
