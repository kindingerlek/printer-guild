// What the second security audit of December 2026 found, each as it could be done then.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startHub } = require('./start-hub');
const { PRESETS } = require('../lib/permissions');

const PASSWORD = 'some-password-1';
const gcode = (text) => Buffer.from(`; filament_type = PLA\n; filament used [g] = 10\n; estimated printing time = 1h\nG1 X1 ;${text}\n`);
const today = () => new Date().toLocaleDateString('sv-SE');
let address = 1;

async function hubWith(t) {
  const hub = await startHub({ env: { TRUST_PROXY: '1', SPOOLMAN_URL: '' } });
  t.after(() => hub.stop());
  const as = (cookie) => (url, body, method) => hub.call(url, { cookie, body, method });
  const admin = as(hub.admin);
  const login = async (username, password, ip = `10.9.0.${address++}`) => {
    const res = await fetch(`${hub.base}/api/auth/login`, {
      method: 'POST', headers: { Origin: hub.base, 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify({ username, password }),
    });
    return { status: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0] };
  };
  const add = async (username, more) => {
    const { status, data } = await admin('/api/users', { username, password: PASSWORD, ...more });
    assert.equal(status, 200, JSON.stringify(data));
    const { cookie } = await login(username, PASSWORD);
    return { id: data.id, cookie, call: as(cookie) };
  };
  // A request whose body only ends when `finish` is called.
  const slow = (method, url, cookie, body) => {
    const text = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const req = http.request(hub.base + url, { method, headers: { Origin: hub.base, Cookie: cookie } });
    const status = new Promise((resolve, reject) => {
      req.on('response', (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
    });
    req.write(text.subarray(0, 1));
    return { finish: () => { req.end(text.subarray(1)); return status; } };
  };
  const database = (work) => {
    const db = new DatabaseSync(path.join(hub.dir, 'data', 'kobra-x.sqlite'));
    try { return work(db); } finally { db.close(); }
  };
  const print = async (file, more) => {
    await admin('/api/jobs', { printerId: 'sim', file, outcome: 'completed', startedAt: Date.now() - 5000, endedAt: Date.now(), ...more });
    return (await admin('/api/jobs')).data.find((job) => job.file === file);
  };
  const link = async (user, job, target) => {
    const url = `/api/jobs/${job.id}/attempt`;
    return user(`${url}/link`, { reason: 'who it was for', revision: (await user(url)).data.revision, ...target });
  };
  const approve = (id, version = 1) => admin(`/api/print-requests/${id}/decision`, { decision: 'approved', reason: '', version, enqueue: true, cost: { pending: true } });
  return { ...hub, as: admin, add, login, slow, database, print, link, approve };
}
const operator = (...claims) => ({
  role: 'operator', partner: true,
  permissions: { printers: 'all', claims: { ...PRESETS.operator.claims, 'costs:view': 'all', ...Object.fromEntries(claims.map((c) => [c, 'all'])) } },
});

test('a request left open doesn’t outlive the access it started with', async (t) => {
  const hub = await hubWith(t);
  const boss = await hub.add('boss', { role: 'admin' });
  const promote = hub.slow('PATCH', `/api/users/${boss.id}`, boss.cookie, { role: 'admin' });
  const upload = hub.slow('POST', `/api/library?name=late.gcode${await hub.into(boss.cookie)}`, boss.cookie, gcode('late'));
  const create = hub.slow('POST', '/api/users', boss.cookie, { username: 'backdoor', password: PASSWORD, role: 'admin' });
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal((await hub.as(`/api/users/${boss.id}`, { role: 'viewer' }, 'PATCH')).status, 200);
  assert.deepEqual([await promote.finish(), await upload.finish()], [403, 403]);
  assert.equal((await boss.call('/api/auth/me')).data.user.role, 'viewer');
  assert.equal((await hub.as('/api/library')).data.length, 0);
  assert.equal((await hub.as(`/api/users/${boss.id}`, {}, 'DELETE')).status, 200);
  assert.equal(await create.finish(), 401);
  assert.equal((await hub.as('/api/users')).data.length, 1);
});

test('signing in to one account doesn’t allow more guesses at another', async (t) => {
  const hub = await hubWith(t);
  await hub.add('victim', { role: 'member' });
  await hub.add('mallory', { role: 'member' });
  const statuses = [];
  for (let i = 0; i < 7; i++) statuses.push((await hub.login('victim', `guess-${i}`, '7.7.7.7')).status);
  assert.equal((await hub.login('mallory', PASSWORD, '7.7.7.7')).status, 200);
  statuses.push((await hub.login('victim', 'guess-7', '7.7.7.7')).status, (await hub.login('victim', 'guess-8', '7.7.7.7')).status);
  assert.deepEqual(statuses, [...Array(8).fill(401), 429]);

  // Mistakes at one's own account are forgiven, and signing in often isn't one.
  for (let i = 0; i < 5; i++) await hub.login('mallory', 'typo', '7.7.7.8');
  for (let i = 0; i < 12; i++) assert.equal((await hub.login('mallory', PASSWORD, '7.7.7.8')).status, 200);

  const six = [];
  for (let i = 1; i <= 9; i++) six.push((await hub.login('victim', 'guess', `2001:db8:1:1::${i}`)).status);
  assert.deepEqual([six[7], six[8]], [401, 429]);
  assert.equal((await hub.login('victim', PASSWORD, '2001:db8:1:2::1')).status, 200); // another network
});

test('the rolls of one’s own print can’t be charged to someone else', async (t) => {
  const hub = await hubWith(t);
  const oper = await hub.add('oper', operator('costs:spools')), ana = await hub.add('ana', { role: 'member', partner: true });
  const owner = await hub.add('owner', { role: 'member', partner: true });
  await hub.as('/api/spool-accounts', { action: 'register', spool: 7, grams: 1000, owners: [{ id: owner.id, paid: 10000 }] });
  const job = await hub.print('mine.gcode');
  hub.database((db) => { // started by them, and nobody confirmed as whose it is
    db.prepare("INSERT INTO print_dispatches (id, printer_id, actor_id, created_at, closed_at, file_name, state) VALUES ('d1', 'sim', ?, 1, 1, 'mine.gcode', 'started')").run(oper.id);
    db.prepare("UPDATE print_attempts SET dispatch_id = 'd1' WHERE job_id = ?").run(job.id);
    db.prepare("INSERT INTO spool_debits VALUES (?, 7, 100, 'applied', 'x', 1, '', 1, '')").run(job.id);
  });
  const close = (user, consumer) => user('/api/spool-accounts', { action: 'close', spool: 7, job: job.id, consumer });
  assert.match((await close(oper.call, ana.id)).data.error, /Someone else has to/);
  assert.equal((await ana.call('/api/balance')).data.cents, 0);
  assert.equal((await close(hub.as, ana.id)).status, 200);
  assert.equal((await ana.call('/api/balance')).data.cents, 1000);
});

test('nobody leaves with prints left to charge, and their requests leave the queue', async (t) => {
  const hub = await hubWith(t);
  const leo = await hub.add('leo', { role: 'operator', partner: true });
  const { data: asked } = await leo.call('/api/print-requests', { title: 't', notes: '', fileName: 'q.gcode', file: gcode('q') });
  assert.equal((await hub.approve(asked.id)).data.queued, true);
  const job = await hub.print('leo.gcode');
  assert.equal((await hub.link(hub.as, job, { to: 'user', user: leo.id })).status, 200);
  const remove = () => hub.as(`/api/users/${leo.id}`, {}, 'DELETE');
  const refused = [await remove(), await hub.as(`/api/users/${leo.id}`, { partner: false }, 'PATCH')];
  assert.deepEqual(refused.map((r) => [r.status, /Close the cost/.test(r.data.error)]), [[409, true], [409, true]]);

  const attempt = `/api/jobs/${job.id}/attempt`;
  await hub.as(`${attempt}/reconcile`, { rolls: [{ roll: 'unknown', grams: 5 }], reason: 'weighed', revision: (await hub.as(attempt)).data.revision });
  const { revision } = (await hub.as(`/api/closings/${job.id}`)).data;
  assert.equal((await hub.as(`/api/closings/${job.id}`, { charge: false, revision, reason: 'a gift' })).status, 200);
  assert.equal((await remove()).status, 200);
  assert.deepEqual((await hub.as('/api/print-requests/queue')).data.items, []);
  assert.equal((await hub.as(`/api/print-requests/${asked.id}`)).data.status, 'cancelled');
});

test('undoing one’s own finished print sends the request back to review', async (t) => {
  const hub = await hubWith(t);
  const maker = await hub.add('maker', { role: 'operator' });
  const printed = async (name) => {
    const { data } = await maker.call('/api/print-requests', { title: name, notes: '', fileName: `${name}.gcode`, file: gcode(name) });
    await hub.approve(data.id);
    const job = await hub.print(`${name}.gcode`);
    assert.equal((await hub.link(hub.as, job, { to: 'request', request: data.id, version: 1 })).status, 200);
    return { job, get: async () => (await maker.call(`/api/print-requests/${data.id}`)).data, id: data.id };
  };
  const failed = { outcome: 'failed' };
  const one = await printed('one');
  assert.equal((await maker.call(`/api/jobs/${one.job.id}`, failed, 'PATCH')).status, 200);
  const back = await one.get();
  assert.deepEqual([back.status, back.version, back.queued], ['pending', 2, false]);
  assert.equal((await maker.call(`/api/print-requests/${one.id}/enqueue`, { version: 2 })).status, 409);
  // Cancelling and reopening isn't a way around it.
  await maker.call(`/api/print-requests/${one.id}/cancel`, { version: 2 });
  assert.equal((await maker.call(`/api/print-requests/${one.id}/reopen`, { version: 2 })).status, 409);

  // Nor is taking the print off the request.
  const two = await printed('two');
  assert.equal((await hub.link(maker.call, two.job, { to: 'user', user: maker.id })).status, 200);
  assert.deepEqual([(await two.get()).status, (await two.get()).version], ['pending', 2]);

  // Someone else's word is enough.
  const three = await printed('three');
  assert.equal((await hub.as(`/api/jobs/${three.job.id}`, failed, 'PATCH')).status, 200);
  assert.equal((await three.get()).status, 'approved');
  assert.equal((await maker.call(`/api/print-requests/${three.id}/enqueue`, { version: 1 })).status, 200);
});

test('taking someone’s filament or printer share needs their yes', async (t) => {
  const hub = await hubWith(t);
  const tess = await hub.add('tess', operator('costs:spools', 'costs:printers')), ana = await hub.add('ana', { role: 'member', partner: true });
  const bia = await hub.add('bia', { role: 'member', partner: true });
  await hub.as('/api/spool-accounts', { action: 'register', spool: 7, grams: 1000, owners: [{ id: ana.id, paid: 10000 }] });
  const send = (user, body) => user.call('/api/asset-transfers', body);
  const transfer = (id, more) => ({ action: 'transfer', id, kind: 'spool', asset: '7', seller: ana.id, buyer: tess.id, quantity: 100000, revision: 0, effective: today(), mode: 'gift', cents: 0, ...more });
  const left = async () => (await ana.call('/api/spool-accounts')).data.reserves.find((r) => r.owner === ana.id).remaining;
  const waiting = async (user) => (await user.call('/api/asset-transfers')).data.proposals.map((p) => p.id);
  const news = async (user) => (await user.call('/api/notifications')).data.items.filter((n) => n.type === 'asset.proposed').length;

  assert.equal((await send(tess, transfer('transfer-000000001', { quantity: 2000000 }))).status, 400); // more than there is
  const first = transfer('transfer-000000002');
  assert.deepEqual([(await send(tess, first)).status, (await send(tess, first)).status, await left()], [200, 200, 1000000]);
  assert.deepEqual([await waiting(ana), await waiting(tess), await waiting(bia), await news(ana)], [[first.id], [first.id], [], 1]);
  for (const user of [tess, bia]) assert.equal((await send(user, { action: 'accept', id: first.id })).status, 404);
  assert.equal((await send(ana, { action: 'refuse', id: first.id })).status, 200);
  assert.deepEqual([await left(), await waiting(ana), await news(ana), await news(tess)], [1000000, [], 0, 1]);
  assert.equal((await send(ana, { action: 'accept', id: first.id })).status, 409);

  const second = transfer('transfer-000000003'), third = transfer('transfer-000000004');
  await send(tess, second);
  await send(tess, third);
  assert.equal((await send(ana, { action: 'accept', id: second.id })).status, 200);
  assert.equal(await left(), 900000);
  assert.match((await send(ana, { action: 'accept', id: third.id })).data.error, /changed since/);
  assert.equal((await send(tess, { action: 'withdraw', id: third.id })).status, 200);
  assert.deepEqual([await waiting(ana), await left()], [[], 900000]);
  // Between others it's still recorded at once.
  assert.equal((await send(tess, transfer('transfer-000000005', { buyer: bia.id, revision: 1 }))).status, 200);
  assert.equal(await left(), 800000);

  const shares = (user, revision, owners) => user('/api/printer-assets', { action: 'ownership', printer: 'sim', revision, owners: Object.entries(owners).map(([id, weight]) => ({ id, weight })) });
  assert.equal((await shares(tess.call, 0, { [ana.id]: '1', [tess.id]: '1' })).status, 200);
  assert.equal((await shares(tess.call, 1, { [ana.id]: '1', [tess.id]: '3' })).status, 403);
  assert.equal((await shares(tess.call, 1, { [ana.id]: '3', [tess.id]: '1' })).status, 200);
  const printer = transfer('transfer-000000006', { kind: 'printer', asset: 'sim', quantity: 10000, revision: 2, mode: 'pending', cents: 5000 });
  assert.equal((await send(tess, printer)).status, 200);
  const owners = async () => (await hub.as('/api/printer-assets')).data.assets[0].owners.map((o) => o.id);
  assert.equal((await owners()).length, 2);
  assert.equal((await send(ana, { action: 'accept', id: printer.id })).status, 200);
  assert.deepEqual(await owners(), [tess.id]);
});

test('deleting others’ comments is a permission, not a role name', async (t) => {
  const hub = await hubWith(t);
  const named = await hub.add('named', { role: 'admin', permissions: { printers: 'all', claims: { 'library:view': 'all' } } });
  const mod = await hub.add('moderator', { role: 'member', permissions: { printers: 'all', claims: { 'library:view': 'all', 'comments:remove': 'all' } } });
  const ana = await hub.add('ana', { role: 'operator' });
  const file = await (await fetch(`${hub.base}/api/library?name=c.gcode${await hub.into(ana.cookie)}`, { method: 'POST', headers: { Origin: hub.base, Cookie: ana.cookie }, body: gcode('c') })).json();
  await ana.call(`/api/comments/file/${file.id}/access`, { open: true }, 'PUT');
  const { data } = await ana.call(`/api/comments/file/${file.id}`, { text: 'hello', everyone: true });
  const url = `/api/comments/${data.comments[0].id}`;
  assert.notEqual((await named.call(url, undefined, 'DELETE')).status, 200);
  assert.equal((await mod.call(url, undefined, 'DELETE')).status, 200);
});

test('a sign-in name stays on its line of the log', async (t) => {
  const { spawn } = require('node:child_process');
  const { freePort } = require('./free-port');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'hub-log-'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ printers: [] }));
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js'), '--config', path.join(dir, 'config.json')],
    { env: { ...process.env, PORT: String(port), DATA_DIR: path.join(dir, 'data'), SLICER_URL: '', HA_MQTT_URL: '' } });
  t.after(async () => {
    const gone = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await gone;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let log = '';
  const seen = (pattern) => new Promise((resolve) => {
    const look = () => pattern.test(log) && resolve();
    child.stdout.on('data', look);
    child.stderr.on('data', look);
    look();
  });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (log += chunk));
  await seen(/setup code/);
  await fetch(`http://127.0.0.1:${port}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'x\n*** forged\u2028line', password: 'y' }) });
  await seen(/Failed sign-in/);
  assert.match(log, /Failed sign-in for "x\?\*\*\* forged\?line"/);
});

test('a contribution of one’s own that takes others’ filament needs the yes of each', async (t) => {
  const hub = await hubWith(t);
  const tess = await hub.add('tess', operator('costs:spools')), ana = await hub.add('ana', { role: 'member', partner: true });
  const bia = await hub.add('bia', { role: 'member', partner: true }), leo = await hub.add('leo', { role: 'member', partner: true });
  await hub.as('/api/spool-accounts', { action: 'register', spool: 7, grams: 1000, owners: [{ id: ana.id, paid: 5000 }, { id: bia.id, paid: 5000 }] });
  const reserves = async () => Object.fromEntries((await hub.as('/api/spool-accounts')).data.reserves.map((r) => [r.owner, r.remaining]));
  const revision = async () => (await hub.as('/api/spool-accounts')).data.contributions.find((c) => c.spool === 7).revision;
  const contribute = async (user, owners, more) => {
    const body = { action: 'contribute', spool: 7, revision: await revision(), owners, ...more };
    const { data } = await user('/api/spool-accounts', { ...body, preview: true });
    return { waits: data.waits, ...(await user('/api/spool-accounts', { ...body, expected: data.preview, agreed: true })) };
  };
  const answer = (user, action, id) => user.call('/api/asset-transfers', { action, id });
  const waiting = async (user) => (await user.call('/api/asset-transfers')).data.contributions;
  const news = async (user) => (await user.call('/api/notifications')).data.items.filter((n) => n.type === 'asset.proposed').length;
  const before = { [ana.id]: 500000, [bia.id]: 500000 };

  // An invented number of shares, which would have taken nearly everything.
  const greedy = [{ id: tess.id, weight: '999' }], shares = { mode: 'shares', existingShares: 1 };
  const first = await contribute(tess.call, greedy, shares);
  assert.deepEqual([first.status, first.waits, await reserves()], [200, true, before]);
  assert.equal((await contribute(tess.call, greedy, shares)).status, 409); // one at a time
  assert.deepEqual([await news(ana), await news(bia), await news(leo), (await waiting(leo)).length], [1, 1, 0, 0]);
  assert.deepEqual((await waiting(ana))[0].balances.map((b) => b.id).sort(), [ana.id, tess.id].sort()); // not Bia's
  for (const user of [tess, leo]) assert.equal((await answer(user, 'accept', first.data.proposed)).status, 404);
  assert.equal((await answer(ana, 'accept', first.data.proposed)).status, 200);
  assert.equal((await answer(ana, 'accept', first.data.proposed)).status, 409);
  assert.deepEqual([await reserves(), await news(ana), await news(bia)], [before, 0, 1]); // one yes isn't enough
  assert.equal((await answer(bia, 'refuse', first.data.proposed)).status, 200);
  assert.deepEqual([await reserves(), await waiting(ana), await news(bia), await news(tess)], [before, [], 0, 1]);

  const fair = await contribute(tess.call, [{ id: tess.id, paid: 10000 }]);
  await answer(bia, 'accept', fair.data.proposed);
  assert.equal((await answer(ana, 'accept', fair.data.proposed)).status, 200);
  assert.deepEqual(await reserves(), { [ana.id]: 250000, [bia.id]: 250000, [tess.id]: 500000 });
  assert.equal((await answer(bia, 'accept', fair.data.proposed)).status, 409);

  // Someone else's word for it is recorded at once, and makes what waited out of date.
  const late = await contribute(tess.call, [{ id: tess.id, paid: 10000 }]);
  assert.equal((await contribute(hub.as, [{ id: leo.id, paid: 20000 }])).waits, false);
  const now = await reserves();
  assert.equal(now[leo.id], 500000);
  assert.match((await answer(ana, 'accept', late.data.proposed)).data.error, /changed since/);
  assert.equal((await answer(tess, 'withdraw', late.data.proposed)).status, 200);
  assert.deepEqual([await reserves(), await news(ana), await waiting(tess)], [now, 0, []]);

  // It goes with the permission of whoever recorded it.
  const last = await contribute(tess.call, [{ id: tess.id, paid: 10000 }]);
  await hub.as(`/api/users/${tess.id}`, { role: 'member', permissions: null }, 'PATCH');
  assert.equal((await answer(ana, 'accept', last.data.proposed)).status, 409);
  assert.deepEqual(await reserves(), now);
});
