// What the security audit of December 2026 found, each as it could be done then.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const path = require('node:path');
const { startHub } = require('./start-hub');
const { sliceOutput } = require('./slice-output');
const { PRESETS } = require('../lib/permissions');
const { AuthStore } = require('../lib/auth');
const { ExpenseStore } = require('../lib/expenses');
const { SpoolDebits } = require('../lib/spool-debits');
const { embeddedThumbnail, sniff } = require('../lib/library');

const PASSWORD = 'some-password-1';
const gcode = (text) => Buffer.from(`; filament_type = PLA\n; filament used [g] = 10\n; estimated printing time = 1h\nG1 X1 ;${text}\n`);

async function listen(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}
async function hubWith(t, options) {
  const hub = await startHub(options);
  t.after(() => hub.stop());
  const admin = (url, body, method) => hub.call(url, { cookie: hub.admin, body, method });
  const add = async (username, more) => {
    const { status, data } = await admin('/api/users', { username, password: PASSWORD, ...more });
    assert.equal(status, 200, JSON.stringify(data));
    const { cookie } = await hub.call('/api/auth/login', { body: { username, password: PASSWORD } });
    return { id: data.id, cookie, call: (url, body, method) => hub.call(url, { cookie, body, method }) };
  };
  const upload = async (user, name, body) =>
    (await fetch(`${hub.base}/api/library?name=${name}${await hub.into(user.cookie)}`, { method: 'POST', headers: { Origin: hub.base, Cookie: user.cookie }, body })).json();
  return { ...hub, add, upload, as: admin };
}
const only = (...claims) => ({ role: 'member', permissions: { printers: 'all', claims: Object.fromEntries(claims.map((c) => [c, 'all'])) } });

test('a slicer can only hand over the file it made, and choosing it is a permission of its own', async (t) => {
  let answer;
  const url = await listen(t, async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    res.end(JSON.stringify(req.url === '/slice' ? { stats: {}, ...answer(JSON.parse(text)) } : { ok: true, version: 'x' }));
  });
  const hub = await hubWith(t, { printers: [{ id: 'sim', name: 'Sim', type: 'mock', slicer: { vendor: 'V', machine: 'M' } }], env: { SLICER_URL: url } });
  const settings = await hub.add('general', only('settings:manage'));
  assert.equal((await settings.call('/api/slicer-settings', { engine: 'orca', url }, 'PUT')).status, 403);

  const ana = await hub.add('ana', { role: 'operator' });
  const model = await hub.upload(ana, 'm.stl', 'solid a');
  const slice = () => ana.call(`/api/library/${model.id}/slice`, { printerId: 'sim', process: 'P', filament: 'F' });
  const secret = path.join(hub.dir, 'data', 'auth.json');
  const linked = (body) => {
    const made = sliceOutput(body, 'G1');
    fs.rmSync(made.output);
    fs.symlinkSync(secret, made.output);
    return made;
  };
  for (const attack of [
    () => ({ id: 'x', output: secret }),
    (body) => ({ ...sliceOutput(body, 'G1'), output: secret }),
    (body) => ({ ...sliceOutput(body, 'G1'), id: '..' }),
    linked,
  ]) {
    answer = attack;
    const { status, data } = await slice();
    assert.deepEqual([status, data.error], [400, 'The slicer’s answer has no valid file']);
  }
  answer = (body) => sliceOutput(body, 'G1 X1');
  assert.equal((await slice()).status, 200);
});

test('passwords can’t be guessed many at once, or by making up addresses', async (t) => {
  const hub = await hubWith(t, { env: { TRUST_PROXY: 'true' } });
  const login = async (address) =>
    (await fetch(`${hub.base}/api/auth/login`, {
      method: 'POST', headers: { Origin: hub.base, 'Content-Type': 'application/json', 'X-Forwarded-For': address }, body: JSON.stringify({ username: 'admin', password: 'wrong' }),
    })).status;
  const count = (list, status) => list.filter((s) => s === status).length;
  assert.equal(count(await Promise.all(Array.from({ length: 30 }, () => login('9.9.9.9'))), 401), 8);
  const forged = [];
  for (let i = 0; i < 12; i += 1) forged.push(await login(`8.8.8.${i}, 7.7.7.7`));
  assert.deepEqual([count(forged, 401), count(forged, 429)], [8, 4]);
  assert.equal(await login('6.6.6.6'), 401); // others can still try

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-auth-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const auth = new AuthStore(dir);
  const user = await auth.createUser({ username: 'ana', password: PASSWORD, role: 'member' });
  const change = (current) => auth.changeOwnPassword({ user, sessionId: 's' }, current, 'another-password-2');
  const tries = await Promise.allSettled(Array.from({ length: 12 }, () => change('wrong')));
  assert.equal(tries.filter((r) => r.reason?.status === 429).length, 4);
  await assert.rejects(change(PASSWORD), { status: 429 });
});

test('a password reset also ends the keys of desktop slicers', async (t) => {
  const hub = await hubWith(t);
  const ana = await hub.add('ana', { role: 'operator' });
  const { data } = await ana.call('/api/slicer-bridge/keys/sim', undefined, 'POST');
  const use = async () => (await fetch(`${hub.base}/api/version`, { headers: { 'X-Api-Key': data.key } })).status;
  assert.equal(await use(), 200);
  await hub.as(`/api/users/${ana.id}`, { password: 'another-password-2' }, 'PATCH');
  assert.equal(await use(), 401);
});

test('a printer’s saved key isn’t sent to another address', async (t) => {
  const keys = [];
  const url = await listen(t, (req, res) => { keys.push(req.headers['x-api-key']); res.writeHead(403).end('{}'); });
  const other = await listen(t, (req, res) => { keys.push(`other ${req.headers['x-api-key']}`); res.writeHead(403).end('{}'); });
  const hub = await hubWith(t);
  const { data } = await hub.as('/api/printer-setup', { type: 'octoprint', name: 'Octo', host: url, apiKey: 'SAVED' });
  const again = { id: data.id, type: 'octoprint', name: 'Octo', apiKey: '' };
  for (const [path_, method] of [['/api/printer-setup/test'], [`/api/printer-setup/${data.id}`, 'PATCH']]) {
    const refused = await hub.as(path_, { ...again, host: other }, method);
    assert.match(refused.data.error, /again after changing its address/);
  }
  assert.equal(keys.includes('other SAVED'), false);
  keys.length = 0;
  await hub.as('/api/printer-setup/test', { ...again, host: url });
  assert.ok(keys.includes('SAVED')); // same address: still kept
});

test('debts keep people in the group, and amounts have a limit', async (t) => {
  const hub = await hubWith(t);
  const op = await hub.add('oper', { role: 'operator', partner: true });
  const [ana, bia] = [await hub.add('ana', { role: 'member', partner: true }), await hub.add('bia', { role: 'member', partner: true })];
  const expense = (n, totalCents) => op.call('/api/expenses', {
    requestId: `expense-request-000${n}`, description: 'x', categoryId: 'other', reason: 'Single partner', totalCents, paidBy: bia.id, members: [{ id: ana.id, weight: '1' }],
  });
  const huge = await expense(1, Number.MAX_SAFE_INTEGER);
  assert.deepEqual([huge.status, huge.data.error], [400, 'This amount is too large']);
  assert.equal((await expense(2, 5000)).status, 201);
  for (const { id } of [ana, bia]) {
    assert.equal((await hub.as(`/api/users/${id}`, {}, 'DELETE')).status, 409);
    assert.equal((await hub.as(`/api/users/${id}`, { partner: false }, 'PATCH')).status, 409);
    assert.equal((await hub.as(`/api/users/${id}`, { role: 'viewer' }, 'PATCH')).status, 409);
  }
  const paid = await hub.as('/api/financial-entries', { requestId: 'payment-request-0001', userId: ana.id, kind: 'payment', cents: 5000, description: 'paid', recipientId: bia.id });
  assert.equal(paid.status, 201, JSON.stringify(paid.data));
  assert.equal((await hub.as(`/api/users/${ana.id}`, {}, 'DELETE')).status, 200);
});

test('broken JSON is refused instead of read as empty, and large bodies are answered', async (t) => {
  const hub = await hubWith(t);
  const [ana, bia] = [await hub.add('ana', { role: 'operator' }), await hub.add('bia', { role: 'operator' })];
  const file = await hub.upload(ana, 'a.gcode', gcode('a'));
  const url = '/api/library/folders/shares';
  assert.equal((await ana.call(url, { folder: 'Files', users: { [bia.id]: 'use' } }, 'PUT')).status, 200);
  const send = async (body) =>
    (await fetch(hub.base + url, { method: 'PUT', headers: { Origin: hub.base, Cookie: ana.cookie, 'Content-Type': 'application/json' }, body })).status;
  assert.equal(await send('{broken'), 400);
  assert.equal(await send(JSON.stringify({ users: 'x'.repeat(400000) })), 413);
  assert.ok((await bia.call('/api/library')).data.some((i) => i.id === file.id));
});

test('a print starts the file that was checked, not another of the same name', async (t) => {
  const hub = await hubWith(t);
  const direct = { printers: 'all', claims: { ...PRESETS.operator.claims, 'print:direct': 'all' } };
  const [ana, bia] = [await hub.add('ana', { role: 'operator', permissions: direct }), await hub.add('bia', { role: 'operator' })];
  const mine = await hub.upload(ana, 'same.gcode', gcode('mine')), other = await hub.upload(bia, 'same.gcode', gcode('other'));
  const send = async (user, item) => (await user.call(`/api/library/${item.id}/send`, { printerId: 'sim' })).data;
  const options = async () => (await ana.call('/api/printers/sim/print-options?file=same.gcode')).data;
  const { content } = await send(ana, mine);
  assert.equal((await options()).content, content);
  const replaced = await send(bia, other);
  assert.equal((await options()).content, replaced.content); // the dialog sees that it changed
  const start = (body) => ana.call('/api/printers/sim/print', { file: 'same.gcode', ...body });
  assert.equal((await start({ content })).status, 409);
  assert.equal((await start({})).status, 409); // without saying which
});

test('nobody approves their own request or closes the cost of their own print', async (t) => {
  const hub = await hubWith(t);
  const permissions = { printers: 'all', claims: { ...PRESETS.operator.claims, 'costs:view': 'all', 'costs:spools': 'all' } };
  const op = await hub.add('oper', { role: 'operator', partner: true, permissions }), other = await hub.add('second', { role: 'operator', partner: true, permissions });
  const { data } = await op.call('/api/print-requests', { title: 't', notes: '', fileName: 'p.gcode', file: gcode('p') });
  const decide = (user) => user.call(`/api/print-requests/${data.id}/decision`, { decision: 'approved', reason: '', version: 1, cost: { pending: true } });
  const reviews = async (user) => (await user.call('/api/status')).data.reviews;
  assert.deepEqual([await reviews(op), await reviews(other)], [0, 1]);
  assert.equal((await decide(op)).status, 403);
  assert.equal((await decide(other)).status, 200);

  await other.call('/api/jobs', { printerId: 'sim', file: 'p.gcode', outcome: 'completed', startedAt: Date.now() - 5000, endedAt: Date.now() });
  const [job] = (await other.call('/api/jobs')).data;
  const attempt = `/api/jobs/${job.id}/attempt`;
  const link = async (user, target) => user.call(`${attempt}/link`, { ...target, reason: 'who it was for', revision: (await user.call(attempt)).data.revision });
  assert.equal((await link(op, { to: 'user', user: op.id })).status, 200); // taking it on is fine
  assert.equal((await link(op, { to: 'external' })).status, 403);
  const blocks = async (user) => (await user.call(`/api/closings/${job.id}`)).data.blocks;
  assert.deepEqual([(await blocks(op)).includes('own'), (await blocks(other)).includes('own')], [true, false]);
  assert.equal((await op.call(`/api/jobs/${job.id}`, undefined, 'DELETE')).status, 403);
  assert.equal((await link(other, { to: 'external' })).status, 200);
});

test('pages, printers’ answers and files run no foreign scripts', async (t) => {
  const hub = await hubWith(t);
  for (const page of ['/', '/login', '/api/health']) {
    const { headers } = await fetch(hub.base + page);
    assert.match(headers.get('content-security-policy') || '', /script-src 'self'(;|$)/, page);
  }
});

test('a debit is one its owners can be charged for', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-debits-'));
  const store = new ExpenseStore(dir);
  t.after(() => { store.db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const spools = (input) => store.spools.save({ spool: 1, ...input }, 'op', (id) => ['ana', 'bia'].includes(id));
  spools({ action: 'register', grams: 1000, owners: [{ id: 'ana', paid: 5000 }, { id: 'bia', paid: 5000 }] });
  const debits = new SpoolDebits(store.db, {});
  debits.assertReserved(1, 1000);
  debits.assertReserved(2, 5000); // nobody's in particular
  assert.throws(() => debits.assertReserved(1, 1000.001), { status: 409 });
  store.db.prepare("INSERT INTO spool_debits VALUES ('j', 1, 12.3456, 'applied', 'op', 1, 'confirmed', 1, 'demo')").run();
  assert.throws(() => debits.assertReserved(1, 990), { status: 409 }); // what waits counts too
  spools({ action: 'close', job: 'j', consumer: 'ana' }); // old ones with more decimals can be closed
});

test('reading a print file takes time in line with its size', () => {
  const real = sniff(Buffer.from('; generated by OrcaSlicer 2.3.0 on 2026-12-01 at 10:00\r\n; estimated printing time (normal mode) = 1h 2m\n'));
  assert.deepEqual([real.slicer, real.estimate], ['OrcaSlicer 2.3.0', '1h 2m']);
  const png = Buffer.from('89504e470d0a1a0a00000000', 'hex').toString('base64');
  assert.ok(embeddedThumbnail(Buffer.from(`; thumbnail begin 32x32 16\n; ${png}\n; thumbnail end\n`)));
  const started = Date.now();
  for (const text of ['generated by ', ';estimated printing time', '; thumbnail begin 1x1 1\n']) {
    const file = Buffer.from(text.repeat((512 * 1024) / text.length));
    sniff(file);
    embeddedThumbnail(file);
  }
  assert.ok(Date.now() - started < 2000, `${Date.now() - started} ms`);
});
