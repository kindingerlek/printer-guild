// What the status bar asks for: each person gets only what they may see.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { startHub } = require('./start-hub');
const { sliceOutput } = require('./slice-output');
const { freePort } = require('./free-port');
const { lowDisk } = require('../lib/notifier');

const GB = 1e9;
test('little disk space needs both a small share and little left', () => {
  assert.equal(lowDisk({ free: 5 * GB, size: 100 * GB }), true);
  assert.equal(lowDisk({ free: 90 * GB, size: 1000 * GB }), false);
  assert.equal(lowDisk({ free: 5 * GB, size: 20 * GB }), false);
});

test('the status has the queue, reviews, overdue maintenance, slicing and Spoolman', async () => {
  let finish;
  const slicer = http.createServer((req, res) => {
    let text = '';
    req.on('data', (chunk) => (text += chunk));
    req.on('end', async () => {
      let data = { ok: true, version: 'fake', vendors: {}, profiles: [] };
      if (req.url === '/slice') {
        await new Promise((resolve) => (finish = resolve));
        data = { ...sliceOutput(JSON.parse(text), 'G1 X1'), stats: { material: 'PLA', layerHeight: 0.2 } };
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    });
  });
  await new Promise((resolve) => slicer.listen(0, '127.0.0.1', resolve));
  const profile = { type: 'mock', slicer: { vendor: 'V', machine: 'M' } };
  const hub = await startHub({
    printers: [{ id: 'one', name: 'One', ...profile }, { id: 'two', name: 'Two', ...profile }],
    env: { SLICER_URL: `http://127.0.0.1:${slicer.address().port}`, SPOOLMAN_URL: `http://127.0.0.1:${await freePort()}` },
  });
  const until = async (get, message) => {
    for (let i = 0; i < 100; i += 1) {
      const value = await get();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(message);
  };
  try {
    const status = async (cookie) => (await hub.call('/api/status', { cookie })).data;
    assert.equal((await hub.call('/api/status')).status, 401);
    const people = {};
    for (const [username, permissions] of [
      ['ana', { claims: { 'printers:view': 'all', 'requests:view': 'own', 'print:submit': 'all', 'queue:view': 'own', 'maintenance:view': 'all' }, printers: ['one'] }],
      ['chief', { claims: { 'printers:view': 'all', 'requests:view': 'own', 'print:submit': 'all' }, printers: 'all' }],
      ['bia', { claims: { 'printers:view': 'all' }, printers: 'all' }],
    ]) {
      const made = await hub.call('/api/users', { cookie: hub.admin, body: { username, password: 'some-password-1', role: 'member', permissions } });
      assert.ok(made.status < 300, JSON.stringify(made.data));
      people[username] = (await hub.call('/api/auth/login', { body: { username, password: 'some-password-1' } })).cookie;
    }
    const first = await status(hub.admin);
    assert.deepEqual([first.queue, first.reviews, first.overdue, first.slicing], [{ count: 0, next: null }, 0, [], []]);
    await until(async () => (await status(hub.admin)).spoolmanOffline, 'Spoolman is not told to be offline');

    const gcode = '; filament_type = PLA\n; filament used [g] = 10\n; estimated printing time (normal mode) = 1h 0m 0s\nG1 X1 E1';
    const ask = async (cookie, title) => {
      const { status: code, data } = await hub.call('/api/print-requests', {
        cookie, body: { title, notes: '', fileName: `${title}.gcode`, file: Buffer.from(gcode) },
      });
      assert.equal(code, 201, JSON.stringify(data));
      return data;
    };
    const secret = await ask(people.chief, 'Secret');
    await ask(people.ana, 'Hook');
    assert.equal((await status(hub.admin)).reviews, 2);
    const decided = await hub.call(`/api/print-requests/${secret.id}/decision`, {
      cookie: hub.admin, body: { decision: 'approved', reason: '', version: 1, enqueue: true, cost: { pending: true } },
    });
    assert.equal(decided.status, 200, JSON.stringify(decided.data));
    for (const [printer, title] of [['one', 'Belts'], ['two', 'Hidden']])
      await hub.call('/api/maintenance/plans', { cookie: hub.admin, body: { printer, title, date: '2020-01-01' } });

    const admin = await status(hub.admin);
    assert.deepEqual([admin.queue, admin.reviews, admin.overdue.sort()], [{ count: 1, next: 'Secret' }, 1, ['One: Belts', 'Two: Hidden']]);
    const ana = await status(people.ana);
    assert.deepEqual([ana.queue, ana.overdue], [{ count: 1, next: null }, ['One: Belts']], 'no titles or printers they may not see');
    assert.ok(!('reviews' in ana) && !('diskFree' in ana) && !('spoolmanOffline' in ana));
    assert.deepEqual(await status(people.bia), { slicing: [] });

    const model = await (await fetch(`${hub.base}/api/library?name=a.stl${await hub.into(hub.admin)}`, { method: 'POST', headers: { Origin: hub.base, Cookie: hub.admin }, body: 'solid a' })).json();
    const work = hub.call(`/api/library/${model.id}/slice`, { cookie: hub.admin, body: { printerId: 'one', process: '0.20mm', filament: 'PLA' } });
    const [slice] = await until(async () => { const { slicing } = await status(hub.admin); return slicing.length && slicing; }, 'slicing is not shown');
    assert.deepEqual([slice.name, slice.printer, slice.userId], ['a.stl', 'One', undefined]);
    assert.deepEqual((await status(people.ana)).slicing, [], 'only their own');
    (await until(() => finish, 'the slicer was not asked'))();
    assert.equal((await work).status, 200);
    assert.deepEqual((await status(hub.admin)).slicing, []);
  } finally {
    await hub.stop();
    slicer.close();
  }
});
