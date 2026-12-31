// Comments and photos: on library files, on filaments and with request reviews.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { ExpenseStore } = require('../lib/expenses');
const { Comments } = require('../lib/comments');
const { Spoolman, describePurchase } = require('../lib/spoolman');
const { startHub } = require('./start-hub');

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(20)]);
const HOUR = 3600 * 1000;
const GCODE = '; filament_type = PLA\n; filament used [g] = 10\n; estimated printing time = 1h\nG1 X1';

function local(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'comments-'));
  const store = new ExpenseStore(dir), comments = new Comments(store.db, dir);
  t.after(() => { store.db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { comments, files: () => (fs.existsSync(comments.dir) ? fs.readdirSync(comments.dir).length : 0) };
}

test('the author can change a comment for 2 hours, an admin can always delete it', (t) => {
  const { comments, files } = local(t);
  const [a, b, c] = [1, 2, 3].map(() => comments.addPhoto(PNG, 'ana', 0).id);
  const { id } = comments.add('file', 'f', { text: ' Good ', photos: [b, a], everyone: false }, 'ana', 0);
  assert.deepEqual(comments.list('file', 'f').map((x) => [x.text, x.photos, x.everyone]), [['Good', [b, a], false]]);
  comments.edit(id, { photos: [a, c] }, 'ana', HOUR);
  assert.deepEqual(comments.photosOf('comment', id), [a, c]);
  assert.equal(files(), 2);
  assert.throws(() => comments.edit(id, { text: '', photos: [] }, 'ana', HOUR), /Write a comment/);
  assert.throws(() => comments.edit(id, { text: 'x' }, 'bia', HOUR), { status: 404 });
  assert.throws(() => comments.edit(id, { text: 'x' }, 'ana', 2 * HOUR), { status: 403 });
  assert.throws(() => comments.remove(id, 'ana', {}, 2 * HOUR), { status: 403 });
  comments.remove(id, 'boss', { any: true }, 99 * HOUR);
  assert.equal(files(), 0);
});

test('photos must be images, one’s own and unused, and are dropped after a day', (t) => {
  const { comments, files } = local(t);
  assert.throws(() => comments.addPhoto(Buffer.from('%PDF-1.4'), 'ana'), /PNG, JPEG or WebP/);
  assert.throws(() => comments.addPhoto(Buffer.from('<svg/>'), 'ana'), /PNG, JPEG or WebP/);
  const { id } = comments.addPhoto(PNG, 'ana', 0);
  assert.throws(() => comments.add('file', 'f', { photos: [id] }, 'bia'), { status: 409 });
  assert.throws(() => comments.add('file', 'f', { photos: Array(11).fill(0).map((_, i) => String(i)) }, 'ana'), /up to 10/);
  comments.add('file', 'f', { photos: [id] }, 'ana');
  assert.throws(() => comments.add('file', 'g', { photos: [id] }, 'ana'), { status: 409 });
  comments.addPhoto(PNG, 'ana', 0);
  comments.dropUnused(25 * HOUR);
  assert.equal(files(), 1);
  comments.keepFiles((file) => file !== 'f');
  assert.equal(files(), 0);
});

test('comments written before spools had them are kept', () => {
  const { DatabaseSync } = require('node:sqlite');
  const { migration, spoolMigration } = require('../lib/comments');
  const db = new DatabaseSync(':memory:');
  db.exec(migration);
  db.exec("INSERT INTO comments VALUES ('c', 'filament', '4', 'ana', 'Good', 1, 5, 6)");
  db.exec(spoolMigration);
  assert.deepEqual(Object.values(db.prepare('SELECT * FROM comments').get()), ['c', 'filament', '4', 'ana', 'Good', 1, 5, 6]);
  db.exec("INSERT INTO comments VALUES ('d', 'spool', '7', 'ana', 'Dry', 1, 5, NULL)");
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 30);
  db.close();
});

test('where a spool was bought is a Spoolman field, made on first use', async () => {
  const calls = [];
  const client = new Spoolman('http://inventory', async (url, init = {}) => {
    calls.push([init.method || 'GET', url.replace('http://inventory/api/v1', ''), init.body && JSON.parse(init.body)]);
    return Response.json(url.endsWith('/field/spool') ? [{ key: 'printer_hub_buyer' }] : { id: 5 });
  });
  const original = { filamentId: '4', initialWeight: '1000', remainingWeight: '900', purchase: '' };
  await client.updateSpool(5, { ...original, original, purchase: ' https://shop.example/pla ' });
  assert.deepEqual(calls.slice(1), [
    ['POST', '/field/spool/printer_guild_purchase', { name: 'Where it was bought', field_type: 'text', order: 1 }],
    ['PATCH', '/spool/5', { extra: { printer_guild_purchase: '"https://shop.example/pla"' } }],
  ]);
  calls.length = 0;
  await client.updateSpool(5, { ...original, original, remainingWeight: '800' });
  assert.deepEqual(calls, [['PATCH', '/spool/5', { remaining_weight: 800 }]]);
  await assert.rejects(client.updateSpool(5, { ...original, original, purchase: 'x'.repeat(1001) }), /Invalid spool details/);
  assert.equal(describePurchase({ extra: { printer_guild_purchase: '"Main St"' } }).purchase, 'Main St');
  assert.equal(describePurchase({ extra: { printer_guild_purchase: 'broken' } }).purchase, '');
});

// ---- Through the hub -----------------------------------------------------------

const PASSWORD = 'long-enough-1';
async function withHub(t, options) {
  const hub = await startHub(options);
  t.after(() => hub.stop());
  const people = {};
  for (const [name, role] of [['ana', 'member'], ['bia', 'operator'], ['caio', 'operator'], ['vera', 'viewer']]) {
    const { data } = await hub.call('/api/users', { cookie: hub.admin, body: { username: name, password: PASSWORD, role } });
    const { cookie } = await hub.call('/api/auth/login', { body: { username: name, password: PASSWORD } });
    people[name] = { id: data.id, cookie };
  }
  const as = (who) => (p, method, body) => hub.call(p, { method, body, cookie: who === 'admin' ? hub.admin : people[who].cookie });
  const send = async (who, p, data) => {
    const res = await fetch(hub.base + p, { method: 'POST', body: data, headers: { Origin: hub.base, Cookie: who === 'admin' ? hub.admin : people[who].cookie } });
    return { status: res.status, data: await res.json() };
  };
  const status = async (who, p) => (await fetch(hub.base + p, { headers: { Cookie: who === 'admin' ? hub.admin : people[who].cookie } })).status;
  // Someone's finished print, as if made earlier.
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(hub.dir, 'data', 'kobra-x.sqlite'));
  t.after(() => db.close());
  const printed = (job, owner, request) => db.prepare(`INSERT INTO print_attempts (job_id, outcome, certainty, request_id, owner_id, version, started_at)
    VALUES (?, 'completed', 'confirmed', ?, ?, 1, 1)`).run(job, request, owner);
  const request = async (who) => {
    const { data } = await as(who)('/api/print-requests', 'POST', { title: 'Part', fileName: 'part.gcode', file: Buffer.from(GCODE) });
    return data;
  };
  return { hub, people, as, send, status, printed, request, db };
}

test('a printed request keeps its comments with the file, in its owner’s library', async (t) => {
  const { people, as, send, status, printed, request } = await withHub(t);
  const { id } = await request('ana'), url = `/api/comments/request/${id}`;
  assert.equal((await as('ana')(url)).status, 404); // not printed yet
  printed('job-1', people.ana.id, id);
  assert.deepEqual((await as('ana')(url)).data.comments, []);
  assert.equal((await as('bia')(url)).status, 404);
  assert.equal((await as('ana')(url, 'POST', { text: '' })).status, 400);
  assert.equal((await as('admin')('/api/library')).data.length, 0); // nothing kept for a refused comment

  const photo = (await send('ana', '/api/photos', PNG)).data.id;
  assert.equal(await status('admin', `/api/photos/${photo}`), 404);
  const added = await as('ana')(url, 'POST', { text: 'Came out well', photos: [photo], everyone: false });
  assert.equal(added.status, 201);
  assert.deepEqual([added.data.comments[0].author, added.data.comments[0].photos], ['ana', [photo]]);
  const files = (await as('admin')('/api/library')).data;
  assert.deepEqual(files.map((f) => [f.name, f.ownerId]), [['part.gcode', people.ana.id]]);
  await as('ana')(url, 'POST', { text: 'Again', everyone: true });
  assert.equal((await as('admin')('/api/library')).data.length, 1);

  // Private: not even an admin sees it, or its photo.
  const onFile = (await as('admin')(`/api/comments/file/${files[0].id}`)).data;
  assert.deepEqual(onFile.comments.map((c) => c.text), ['Again']);
  assert.equal(await status('admin', `/api/photos/${photo}`), 404);
  assert.equal(await status('ana', `/api/photos/${photo}`), 200);
  // Deleting the file takes them along.
  await as('admin')(`/api/library/${files[0].id}`, 'DELETE');
  assert.equal(await status('ana', `/api/photos/${photo}`), 404);
  assert.deepEqual((await as('ana')(url)).data.comments, []);
});

test('only those who printed a file comment on it, until its owner opens it', async (t) => {
  const { hub, as, send, people } = await withHub(t);
  const file = (await send('bia', `/api/library?name=part.gcode${await hub.into(people.bia.cookie)}`, GCODE)).data, url = `/api/comments/file/${file.id}`;
  assert.equal((await as('caio')(url)).status, 404); // not shared
  await hub.share(people.bia.cookie, 'Files', { everyone: 'use' });
  // The owner has no special right to comment.
  for (const who of ['bia', 'caio']) {
    assert.equal((await as(who)(url)).data.may.comment, false);
    assert.equal((await as(who)(url, 'POST', { text: 'Hi' })).status, 403);
  }
  assert.equal((await as('caio')(`${url}/access`, 'PUT', { open: true })).status, 403);
  assert.equal((await as('bia')(`${url}/access`, 'PUT', { open: true })).data.may.comment, true);
  const { data } = await as('caio')(url, 'POST', { text: 'Only for you', everyone: false });
  const { id } = data.comments[0];
  assert.equal((await as('bia')(url)).data.comments.length, 1);
  assert.equal((await as('vera')(url)).data.comments.length, 0);
  assert.equal((await as('bia')(`/api/comments/${id}`, 'PATCH', { text: 'x' })).status, 404);
  assert.equal((await as('caio')(`/api/comments/${id}`, 'PATCH', { text: 'For all', everyone: true })).status, 200);
  assert.equal((await as('vera')(url)).data.comments[0].text, 'For all');
  assert.equal((await as('vera')(`/api/comments/${id}`, 'DELETE')).status, 404);
  assert.equal((await as('admin')(`/api/comments/${id}`, 'DELETE')).status, 200);
  assert.ok(people.vera);
});

test('photos go with a decision and a new version, and need their own permission', async (t) => {
  const { as, send, status, request } = await withHub(t);
  const { id } = await request('ana');
  assert.equal((await send('vera', '/api/photos', PNG)).status, 403);
  const why = (await send('bia', '/api/photos', PNG)).data.id;
  const decide = (photos) => as('bia')(`/api/print-requests/${id}/decision`, 'POST', { decision: 'rejected', reason: 'Too thin', version: 1, photos });
  assert.equal((await decide(['nope'])).status, 409);
  assert.equal((await decide([why])).status, 200);
  const fix = (await send('ana', '/api/photos', PNG)).data.id;
  const replaced = await as('ana')(`/api/print-requests/${id}/file`, 'PUT', {
    version: 1, message: 'Thicker', fileName: 'part2.gcode', file: Buffer.from(GCODE), photos: [fix],
  });
  assert.equal(replaced.status, 200);
  const { data } = await as('ana')(`/api/print-requests/${id}/timeline`);
  assert.deepEqual(data.map((e) => [e.kind, e.version, e.actor, e.photos]), [
    ['submitted', 1, 'ana', []], ['rejected', 1, 'bia', [why]], ['revised', 2, 'ana', [fix]],
  ]);
  assert.equal(await status('ana', `/api/photos/${why}`), 200);
  assert.equal(await status('caio', `/api/photos/${why}`), 200);
  assert.equal((await as('bia')(`/api/photos/${why}`, 'DELETE')).status, 404); // part of the decision for good
});

test('comments on a filament and the prints made with it', async (t) => {
  const inventory = http.createServer((req, res) => {
    const found = !/\/(filament|spool)\/9$/.test(req.url);
    const all = req.url.includes('allow_archived=true') && req.url.includes('filament.id=4');
    res.writeHead(found ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(req.url.startsWith('/api/v1/spool') ? (all ? [{ id: 7, archived: true, filament: { id: 4 } }] : []) : { id: 4 }));
  });
  await new Promise((resolve) => inventory.listen(0, '127.0.0.1', resolve));
  t.after(() => inventory.close());
  const { as, people, send, status, db } = await withHub(t, { env: { SPOOLMAN_URL: `http://127.0.0.1:${inventory.address().port}` } });
  assert.equal((await as('ana')('/api/comments/filament/4', 'POST', { text: 'Strings a lot' })).status, 201);
  assert.equal((await as('ana')('/api/comments/filament/9', 'POST', { text: 'x' })).status, 404);
  const seen = (await as('vera')('/api/comments/filament/4')).data;
  assert.deepEqual([seen.may.comment, seen.comments[0].text], [false, 'Strings a lot']);
  assert.equal((await as('vera')('/api/comments/filament/4', 'POST', { text: 'x' })).status, 403);

  // A spool's comments are for those the Spools page shows it to.
  const image = (await send('admin', '/api/photos', PNG)).data.id;
  const wrote = await as('admin')('/api/comments/spool/7', 'POST', { text: 'Dry it first', photos: [image] });
  assert.deepEqual([wrote.status, wrote.data.comments[0].everyone], [201, true]);
  assert.equal((await as('admin')('/api/comments/filament/4')).data.comments.length, 1); // apart from the filament's
  assert.equal((await as('admin')('/api/comments/spool/9', 'POST', { text: 'x' })).status, 404);
  const { id: written } = wrote.data.comments[0];
  db.exec("INSERT INTO spool_records(spool, private, actor, updated) VALUES (7, 1, 'x', 1)"); // only for its owners
  assert.equal((await as('ana')('/api/comments/spool/7')).status, 404);
  assert.equal(await status('ana', `/api/photos/${image}`), 404);
  assert.equal((await as('ana')(`/api/comments/${written}`, 'DELETE')).status, 404);
  db.prepare("INSERT INTO spool_reserves (spool, owner, paid, initial, remaining, actor, created) VALUES (7, ?, 100, 1000, 1000, 'x', 1)").run(people.ana.id);
  const own = (await as('ana')('/api/comments/spool/7')).data;
  assert.deepEqual([own.may.comment, own.comments[0].text], [true, 'Dry it first']);
  assert.equal(await status('ana', `/api/photos/${image}`), 200);
  assert.equal((await as('ana')('/api/comments/spool/7', 'POST', { text: 'Thanks' })).status, 201);

  assert.equal((await as('ana')('/api/filament-prints/4')).status, 403); // no job log
  await as('admin')('/api/jobs', 'POST', { file: 'vase.gcode', startedAt: Date.now() - HOUR, printerId: 'sim' });
  const [job] = (await as('admin')('/api/jobs')).data;
  db.prepare(`UPDATE print_attempts SET certainty = 'confirmed', owner_id = ?, reconciled_at = 1, usage = ? WHERE job_id = ?`)
    .run(people.ana.id, JSON.stringify([{ roll: 'spool:7', spoolmanId: 7, grams: 12.34 }]), job.id);
  const prints = (await as('vera')('/api/filament-prints/4')).data;
  assert.deepEqual(prints.map((p) => [p.file, p.grams, p.confirmed, p.person]), [['vase.gcode', 12.3, true, 'ana']]);
});
