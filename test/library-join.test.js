// Files joined as versions of one, and taken apart again.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { Library, RETENTION_MS } = require('../lib/library');
const { startHub } = require('./start-hub');

const body = (text) => Readable.from([Buffer.from(text)]);
async function local(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-join-'));
  try {
    const lib = new Library(dir);
    for (const name of ['Fit', 'Other']) lib.addFolder(name, 'ana', { project: true });
    const add = (name, more = {}) => lib.addFromStream(name, body(more.text || name), { ownerId: 'ana', folder: 'Fit', ...more.extra });
    await run({ lib, add, dir });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const all = (...files) => files.map((file) => ({ id: file.id, version: 1 }));
const text = (lib, item, version) => fs.readFileSync(lib.filePath(lib.at(item, version)), 'utf8');

test('joined files are versions of one, each with its file, name and date, and old ones are kept', () =>
  local(async ({ lib, add, dir }) => {
    const a = await add('a.gcode'), b = await add('b.gcode'), c = await add('c.gcode');
    a.addedAt = 1000; b.addedAt = 2000; c.addedAt = 3000;
    a.tags = ['fit']; c.tags = ['PLA'];
    c.test = true;
    lib.markSent(a.id, 'p1');
    const moves = [];
    lib.on('versions-moved', (list) => moves.push(...list));
    const one = lib.join(all(a, b, c), 'Fit test');
    assert.deepEqual([one.name, one.version, one.folder, one.test, one.tags, one.addedAt], ['Fit test.gcode', 3, 'Fit', true, ['fit', 'PLA'], 1000]);
    assert.equal(lib.items.length, 1);
    assert.deepEqual(lib.versions(one).map((v) => [v.version, v.name, v.origin.name, v.versionAt, !!v.pinned]), [
      [3, 'Fit test.gcode', 'c.gcode', 3000, false], [2, 'b.gcode', 'b.gcode', 2000, true], [1, 'a.gcode', 'a.gcode', 1000, true]]);
    assert.deepEqual([1, 2, 3].map((v) => text(lib, one, v)), ['a.gcode', 'b.gcode', 'c.gcode']);
    assert.deepEqual(moves.map((m) => [m.id, m.version, m.toId, m.toVersion]), [[a.id, 1, one.id, 1], [b.id, 1, one.id, 2], [c.id, 1, one.id, 3]]);
    for (const old of [a, b, c]) assert.ok(!fs.existsSync(path.join(dir, 'library', old.id)), 'nothing left behind');
    // Found by the old names, also as the copy a printer has.
    assert.equal(lib.findByName('a.gcode'), one);
    assert.ok(lib.sentHash(one, 'p1', 'a.gcode'));
    assert.equal(lib.purge(() => false, Date.now() + 2 * RETENTION_MS), 0, 'the cleanup leaves them');
    // It's all there after a restart.
    const kept = (item) => JSON.stringify([item.name, item.tags, item.previousNames, item.versions.map((v) => [v.name, v.pinned, v.origin])]);
    assert.equal(kept(new Library(dir).get(one.id)), kept(one));
    // A new version keeps the name given.
    const next = await lib.addVersion(one.id, 'd_PLA.gcode', body('d'), { by: 'ana', base: 3 });
    assert.deepEqual([next.name, next.version, next.origin.name, text(lib, next, 4)], ['Fit test.gcode', 4, 'd_PLA.gcode', 'd']);
    assert.equal(lib.findByName('d_PLA.gcode'), next);
    // Joined again with another, all versions follow by the order given.
    const e = await add('e.gcode');
    const order = [{ id: next.id, version: 1 }, { id: e.id, version: 1 }, ...[2, 3, 4].map((version) => ({ id: next.id, version }))];
    const more = lib.join(order, 'Fit test');
    assert.deepEqual(lib.versions(more).map((v) => v.origin.name).reverse(), ['a.gcode', 'e.gcode', 'b.gcode', 'c.gcode', 'd_PLA.gcode']);
  }));

test('files that can’t be versions of each other are refused, and nothing changes', () =>
  local(async ({ lib, add, dir }) => {
    const a = await add('a.gcode'), b = await add('b.gcode'), model = await add('a.stl'), taken = await add('taken.gcode');
    const other = await add('o.gcode', { extra: { folder: 'Other' } }), bia = await add('x.gcode', { extra: { ownerId: 'bia', hostId: 'ana' } });
    const slice = await add('s.gcode', { extra: { modelId: model.id, modelVersion: 1 } });
    const before = JSON.stringify(lib.items);
    const refused = (files, reason, name = 'One') => assert.throws(() => lib.join(files, name), reason);
    refused(all(a), /at least two/);
    refused(all(a, model), /Models and print files/);
    refused(all(a, other), /same project/);
    refused(all(a, slice), /follows the versions of its model/);
    refused([...all(a, b), { id: a.id, version: 1 }], /changed/);
    refused([...all(a, b), { id: a.id, version: 2 }], /changed/);
    refused(all(a, b), /already has a file named taken.gcode/, 'taken');
    refused(all(a, b), /name/, ' ');
    if (lib.items.includes(bia) && bia.hostId) refused(all(a, bia), /different people/);
    fs.rmSync(lib.filePath(b));
    refused(all(a, b), /missing/);
    assert.equal(JSON.stringify(lib.items), before);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'library')).filter((name) => /^[0-9a-f-]{36}$/.test(name)).sort(), lib.items.map((i) => i.id).sort());
    lib.get(taken.id);
  }));

test('a version split off is a file again, as it was', () =>
  local(async ({ lib, add }) => {
    const a = await add('a.gcode'), b = await add('b.gcode'), c = await add('c.gcode');
    a.test = true; a.tags = ['old'];
    const one = lib.join(all(a, b, c), 'Fit');
    const back = lib.split(one.id, 1);
    assert.deepEqual([back.name, back.version, back.test, back.tags, back.folder, back.pinned, text(lib, back, 1)], ['a.gcode', 1, true, ['old'], 'Fit', undefined, 'a.gcode']);
    assert.deepEqual(lib.versions(one).map((v) => v.version), [3, 2]);
    assert.deepEqual([text(lib, one, 2), text(lib, one, 3)], ['b.gcode', 'c.gcode']);
    // The current one: the version before takes its place, and the name stays.
    const current = lib.split(one.id, 3);
    assert.deepEqual([current.name, text(lib, current, 1)], ['c.gcode', 'c.gcode']);
    assert.deepEqual([one.name, one.version, one.versions.length, one.pinned, text(lib, one, 2)], ['Fit.gcode', 2, 0, undefined, 'b.gcode']);
    assert.throws(() => lib.split(one.id, 2), /only one version/);
    // An ordinary version too, with a free name.
    const plain = await add('p.gcode');
    await lib.addVersion(plain.id, 'p.gcode', body('new'), { by: 'ana', base: 1 });
    const first = lib.split(plain.id, 1);
    assert.deepEqual([first.name, plain.name, text(lib, first, 1), text(lib, plain, 2)], ['p (2).gcode', 'p.gcode', 'p.gcode', 'new']);
  }));

test('print files stay with the version of the model they came from', () =>
  local(async ({ lib, add }) => {
    const a = await add('hook.stl'), b = await add('clip.stl');
    const slice = await add('s.gcode', { extra: { modelId: a.id, modelVersion: 1, plate: [{ modelId: a.id, modelVersion: 1 }, { modelId: b.id, modelVersion: 1 }] } });
    const linked = await add('hook_PLA.gcode');
    assert.equal(linked.modelId, a.id);
    const one = lib.join(all(a, b), 'Clamp');
    assert.deepEqual([slice.modelId, slice.modelVersion, slice.plate.map((p) => p.modelVersion)], [one.id, 1, [1, 2]]);
    assert.deepEqual([linked.modelId, linked.linked], [one.id, 'manual'], 'though the names differ now');
    const back = lib.split(one.id, 1);
    assert.deepEqual([slice.modelId, slice.modelVersion, slice.plate[1].modelId], [back.id, 1, one.id]);
    assert.equal(linked.modelId, one.id);
  }));

test('prints, requests, comments and activity follow joined files, for those who manage them', async () => {
  let hub = await startHub();
  try {
    const cookie = hub.admin, place = await hub.into(cookie, 'Fit');
    const upload = async (name) => {
      const res = await fetch(`${hub.base}/api/library?name=${name}${place}`, { method: 'POST', headers: { Origin: hub.base, Cookie: cookie }, body: `; ${name}\nG1 X1\n` });
      return res.json();
    };
    const call = (url, more = {}) => hub.call(url, { cookie, ...more });
    const a = await upload('a.gcode'), b = await upload('b.gcode');
    await call(`/api/comments/file/${b.id}/access`, { method: 'PUT', body: { open: true } });
    await call(`/api/comments/file/${a.id}/access`, { method: 'PUT', body: { open: true } });
    const said = await call(`/api/comments/file/${a.id}`, { body: { text: 'Too tight', everyone: true } });
    assert.equal(said.status, 201, JSON.stringify(said.data));
    const asked = await call('/api/print-requests', { body: { libraryId: a.id, title: 'Fit', material: 'PLA', color: 'Any', quantity: 1 } });
    await call('/api/users', { body: { username: 'bia', password: 'a-long-password', role: 'operator' } });
    const bia = (await hub.call('/api/auth/login', { body: { username: 'bia', password: 'a-long-password' } })).cookie;
    const order = all(a, b);
    assert.equal((await hub.call('/api/library/join', { cookie: bia, body: { order, name: 'Fit' } })).status, 400, 'she can’t see them');
    const { status, data: one } = await call('/api/library/join', { body: { order, name: 'Fit' } });
    assert.equal(status, 200, JSON.stringify(one));
    assert.ok(!('origin' in one));
    const comments = (await call(`/api/comments/file/${one.id}`)).data;
    assert.match(JSON.stringify(comments), /Too tight/);
    assert.equal(comments.open, true);
    const activity = async () => (await call(`/api/library/${one.id}/activity`)).data.map((e) => e.action);
    assert.ok((await activity()).includes('joined'));
    const versions = (await call(`/api/library/${one.id}/versions`)).data;
    assert.deepEqual(versions.map((v) => [v.version, v.name, v.originalName, v.pinned]), [[2, 'Fit.gcode', 'b.gcode', false], [1, 'a.gcode', null, true]]);
    if (asked.status === 201) {
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(path.join(hub.dir, 'data', 'kobra-x.sqlite'), { readOnly: true });
      assert.deepEqual({ ...db.prepare('SELECT library_id AS id, library_version AS version FROM request_versions').get() }, { id: one.id, version: 1 });
      db.close();
    } else assert.fail(JSON.stringify(asked.data));
    const split = await call(`/api/library/${one.id}/versions/1/split`, { method: 'POST', body: {} });
    assert.deepEqual([split.status, split.data.name], [200, 'a.gcode'], JSON.stringify(split.data));
    assert.ok((await activity()).includes('split'));
    assert.match(JSON.stringify((await call(`/api/comments/file/${one.id}`)).data), /Too tight/, 'comments stay');
  } finally {
    await hub.stop();
  }
});

test('prints without a file, or known by an id that is gone, find their version', async () => {
  const jobs = (dir) => path.join(dir, 'data', 'jobs.json');
  const hub = await startHub();
  let again;
  try {
    const cookie = hub.admin, place = await hub.into(cookie, 'Fit');
    const upload = async (name) => (await fetch(`${hub.base}/api/library?name=${name}${place}`, { method: 'POST', headers: { Origin: hub.base, Cookie: cookie }, body: `; ${name}\n` })).json();
    const a = await upload('a.gcode'), b = await upload('b.gcode');
    await hub.stop({ keep: true });
    const at = Date.now() - 1e6;
    const job = (id, more) => ({ id, printerId: 'sim', file: 'a.gcode', startedAt: at, endedAt: at + 1000, outcome: 'completed', ...more });
    const file = JSON.parse(fs.existsSync(jobs(hub.dir)) ? fs.readFileSync(jobs(hub.dir), 'utf8') : '{"jobs":[],"defaults":{}}');
    file.jobs = [job('old'), job('known', { libraryFile: { id: b.id, version: 1 } }), job('request', { libraryFile: null })];
    fs.writeFileSync(jobs(hub.dir), JSON.stringify(file));
    again = await startHub({ dir: hub.dir });
    const { data: one } = await again.call('/api/library/join', { cookie, body: { order: all(a, b), name: 'Fit' } });
    const read = () => Object.fromEntries(JSON.parse(fs.readFileSync(jobs(hub.dir), 'utf8')).jobs.map((j) => [j.id, j.libraryFile]));
    assert.deepEqual(read(), { old: { id: one.id, version: 1 }, known: { id: one.id, version: 2 }, request: null });
    // As if it had stopped before the prints were changed.
    await again.stop({ keep: true });
    const left = JSON.parse(fs.readFileSync(jobs(hub.dir), 'utf8'));
    left.jobs.find((j) => j.id === 'known').libraryFile = { id: b.id, version: 1 };
    fs.writeFileSync(jobs(hub.dir), JSON.stringify(left));
    again = await startHub({ dir: hub.dir });
    assert.deepEqual(read().known, { id: one.id, version: 2 });
  } finally {
    await again?.stop();
    fs.rmSync(hub.dir, { recursive: true, force: true });
  }
});
