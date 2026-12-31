// Taking back a cancelled request, and the space that files of requests take.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ExpenseStore } = require('../lib/expenses');
const { PrintRequests } = require('../lib/print-requests');
const { startHub } = require('./start-hub');

const ana = { id: 'ana', role: 'member' }, bia = { id: 'bia', role: 'member' }, admin = { id: 'admin', role: 'admin' };
const gcode = (text) => Buffer.from(`; filament_type = PLA\n; filament used [g] = 10\n; estimated printing time = 1h\nG1 X1 ;${text}\n`);
const DAY = 24 * 3600 * 1000;

function setup(t, options) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reopen-'));
  const store = new ExpenseStore(dir);
  t.after(() => { store.db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const requests = new PrintRequests(store.db, (id) => id, options);
  const ask = (text) => requests.create(ana, { title: text, fileName: 'a.gcode', file: gcode(text) });
  return { requests, ask, db: store.db };
}

test('a cancelled request keeps its approval, for the same file and its author only', (t) => {
  const { requests, ask, db } = setup(t);
  const { id } = ask('a');
  requests.cancel(id, ana, 1);
  assert.throws(() => requests.reopen(id, ana, 1), { status: 409 }); // nobody had approved it

  const next = ask('b').id;
  requests.decide(next, admin, { decision: 'approved', reason: '', version: 1, enqueue: true });
  assert.throws(() => requests.reopen(next, ana, 1), { status: 409 }); // not cancelled
  requests.cancel(next, ana, 1);
  assert.equal(requests.get(next).canReopen, true);
  assert.throws(() => requests.reopen(next, bia, 1), { status: 403 });
  const back = requests.reopen(next, ana, 1);
  assert.deepEqual([back.status, back.queued, back.decidedBy], ['approved', false, 'admin']);
  assert.equal(requests.enqueue(next, ana, { version: 1 }).queued, true);
  const none = { events: () => [], ofRequest: () => [] };
  assert.deepEqual(requests.timeline(requests.get(next), none, none).map((e) => e.kind).filter((k) => /cancelled|reopened/.test(k)), ['cancelled', 'reopened']);

  // Another file is a new version, and that one was never approved.
  requests.replace(next, ana, { fileName: 'b.gcode', file: gcode('other'), version: 1, message: 'Changed' });
  requests.cancel(next, ana, 2);
  assert.throws(() => requests.reopen(next, ana, 2), { status: 409 });

  // One that its author approved, back when that was possible.
  const own = ask('c').id;
  requests.decide(own, admin, { decision: 'approved', reason: '', version: 1 });
  db.prepare("UPDATE request_versions SET decided_by = 'ana' WHERE request_id = ?").run(own);
  requests.cancel(own, ana, 1);
  assert.throws(() => requests.reopen(own, ana, 1), { status: 409 });
});

test('files of requests count while they are open or recent, each content once', (t) => {
  const { requests, ask } = setup(t);
  const size = gcode('a').length, later = Date.now() + 31 * DAY;
  const first = ask('a');
  ask('a');
  assert.deepEqual([requests.usage('ana'), requests.usage('bia')], [size, 0]);
  const second = ask('b');
  assert.equal(requests.usage('ana'), 2 * size);
  requests.cancel(second.id, ana, 1);
  assert.equal(requests.usage('ana'), 2 * size); // cancelling makes no room right away
  assert.equal(requests.usage('ana', later), size); // later only the open ones do
  assert.equal(first.status, 'pending');
});

test('over the API: a request that does not fit is refused, and reopening works', async (t) => {
  const hub = await startHub();
  t.after(() => hub.stop());
  const { data: user } = await hub.call('/api/users', { cookie: hub.admin, body: { username: 'ana', password: 'some-password-1', role: 'operator' } });
  await hub.call(`/api/users/${user.id}`, { cookie: hub.admin, method: 'PATCH', body: { quotaMb: 1 } });
  const { cookie } = await hub.call('/api/auth/login', { body: { username: 'ana', password: 'some-password-1' } });
  const big = (letter) => Buffer.concat([gcode(letter), Buffer.alloc(600 * 1024, `;${letter}`)]);
  const ask = (letter) => hub.call('/api/print-requests', { cookie, body: { title: letter, notes: '', fileName: 'a.gcode', file: big(letter) } });
  const made = await ask('x');
  assert.equal(made.status, 201, JSON.stringify(made.data));
  assert.equal((await ask('x')).status, 201); // the same content takes no more
  assert.equal((await ask('y')).status, 413);
  assert.equal(fs.readdirSync(path.join(hub.dir, 'data', 'request-files')).length, 1); // the refused one isn't kept
  const upload = await fetch(`${hub.base}/api/library?name=z.gcode${await hub.into(cookie)}`, { method: 'POST', headers: { Origin: hub.base, Cookie: cookie }, body: big('z') });
  assert.equal(upload.status, 413); // both share the limit

  const url = `/api/print-requests/${made.data.id}`;
  await hub.call(`${url}/decision`, { cookie: hub.admin, body: { decision: 'approved', reason: '', version: 1, cost: { pending: true } } });
  for (let i = 0; i < 2; i += 1) {
    assert.equal((await hub.call(`${url}/cancel`, { cookie, body: { version: 1 } })).status, 200);
    const unread = (await hub.call('/api/notifications', { cookie: hub.admin })).data;
    assert.match(JSON.stringify(unread), /request\.cancelled/);
    const { status, data } = await hub.call(`${url}/reopen`, { cookie, body: { version: 1 } });
    assert.deepEqual([status, data.status], [200, 'approved']);
  }
});
