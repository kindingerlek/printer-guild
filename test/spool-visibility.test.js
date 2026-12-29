// Private and public spools, their price, and the permissions that were split for them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startHub } = require('./start-hub');
const { ExpenseStore } = require('../lib/expenses');
const { AuthStore } = require('../lib/auth');
const { PRESETS, upgrade } = require('../lib/permissions');

const PASSWORD = 'some-password-1';
const gcode = (body = 'G1 X1') => Buffer.from(`; filament_type = PLA\n; filament used [g] = 10\n; estimated printing time = 1h\n${body}\n`);

// Enough of Spoolman to register, read and change spools.
async function fakeSpoolman(t) {
  const fake = { spools: [], fields: [], filament: { id: 1, name: 'Ocean', material: 'PLA', weight: 1000, vendor: { id: 1, name: 'Acme' } } };
  const server = http.createServer((req, res) => {
    let text = '';
    req.on('data', (d) => (text += d));
    req.on('end', () => {
      const url = req.url.replace('/api/v1', '').split('?')[0], body = text ? JSON.parse(text) : null;
      const send = (data, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
      const id = Number(/^\/spool\/(\d+)$/.exec(url)?.[1]);
      const found = fake.spools.find((s) => s.id === id);
      if (url === '/spool' && req.method === 'POST') {
        fake.spools.push({ id: fake.spools.length + 1, archived: false, filament: fake.filament, ...body });
        return send(fake.spools.at(-1));
      }
      if (url === '/spool') return send(fake.spools);
      if (id) return !found ? send({}, 404) : send(req.method === 'PATCH' ? Object.assign(found, body) : found);
      if (url === '/filament') return send([fake.filament]);
      if (url === '/setting/currency') return send({ value: '"USD"' });
      if (url.startsWith('/field/spool')) {
        if (body) fake.fields.push({ key: url.split('/').pop(), ...body });
        return send(fake.fields);
      }
      send({ status: 'healthy' });
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return Object.assign(fake, { url: `http://127.0.0.1:${server.address().port}` });
}

async function hubWith(t, printers) {
  const spoolman = await fakeSpoolman(t);
  const hub = await startHub({ printers, env: { SPOOLMAN_URL: spoolman.url } });
  t.after(() => hub.stop());
  const as = (cookie) => (url, body, method) => hub.call(url, { cookie, body, method });
  const admin = as(hub.admin);
  const add = async (username, more) => {
    const { status, data } = await admin('/api/users', { username, password: PASSWORD, ...more });
    assert.equal(status, 200, JSON.stringify(data));
    const { cookie } = await hub.call('/api/auth/login', { body: { username, password: PASSWORD } });
    return { id: data.id, call: as(cookie) };
  };
  const spool = (buyer, more) => ({ filamentId: 1, initialWeight: 1000, remainingWeight: 1000, price: 100, private: false, buyerId: buyer.id, ...more });
  const database = (work) => {
    const db = new DatabaseSync(path.join(hub.dir, 'data', 'kobra-x.sqlite'));
    try { return work(db); } finally { db.close(); }
  };
  return { hub, spoolman, admin, add, spool, database };
}
const listed = async (user) => (await user.call('/api/spool-accounts/spools')).data.spools;

test('registering says who can see a spool and what it cost, with a permission of its own', async (t) => {
  const { add, spool, spoolman } = await hubWith(t);
  const claims = { 'costs:view': 'own', 'spools:register': 'all' };
  const ana = await add('ana', { role: 'member', partner: true, permissions: { claims, printers: 'all' } });
  const bia = await add('bia', { role: 'member', partner: true });
  const post = (user, body) => user.call('/api/spoolman/spools', body);
  assert.equal((await post(bia, spool(bia))).status, 403);
  const { private: _access, ...unsaid } = spool(ana);
  assert.match((await post(ana, unsaid)).data.error, /who can see/);
  for (const price of [undefined, null, '']) assert.match((await post(ana, spool(ana, { price }))).data.error, /Enter the price/);
  assert.equal(spoolman.spools.length, 0);
  assert.equal((await post(ana, spool(ana, { price: 0 }))).status, 201);
  assert.equal((await listed(bia))[0].free, true);
});

test('a private spool is only for its owners and who manages them, and a public one hides its price', async (t) => {
  const { add, spool, admin } = await hubWith(t);
  const ana = await add('ana', { role: 'member', partner: true }), bia = await add('bia', { role: 'member', partner: true });
  const oper = await add('oper', { role: 'operator' });
  await oper.call('/api/spoolman/spools', spool(ana, { private: true, purchase: 'Shop' }));
  await oper.call('/api/spoolman/spools', spool(ana, { purchase: 'Shop' }));
  assert.deepEqual((await listed(ana)).map((s) => [s.id, s.price, s.purchase]), [[1, 100, 'Shop'], [2, 100, 'Shop']]);
  for (const other of [bia, oper]) {
    const [seen, ...rest] = await listed(other);
    assert.deepEqual([seen.id, rest.length, 'price' in seen, 'purchase' in seen, seen.buyers[0].username], [2, 0, false, false, 'ana']);
    assert.equal((await other.call('/api/comments/spool/1')).status, 404);
    assert.equal((await other.call('/api/comments/spool/2')).status, 200);
    assert.equal((await other.call('/api/spoolman/spools/1', { private: false }, 'PATCH')).status, 404);
    assert.equal((await other.call('/api/spoolman/spools/2', { private: true }, 'PATCH')).status, 403);
  }
  assert.deepEqual((await oper.call('/api/spoolman')).data.spools.map((s) => s.id), [2]);
  assert.equal((await admin('/api/spool-accounts/spools')).data.spools.length, 2);
  // Nor can it be loaded by its number.
  const load = (user, id) => user.call('/api/spools', { printerId: 'sim', slot: 0, spoolmanId: id });
  assert.equal((await load(oper, 1)).status, 400);
  assert.equal((await load({ call: admin }, 1)).status, 200);
  // Loaded, others see what it is, not what it cost, and can't use it.
  const [roll] = (await oper.call('/api/spools')).data;
  assert.deepEqual([roll.private, roll.usable, roll.material, 'spoolPrice' in roll], [true, false, 'PLA', false]);
  assert.equal(JSON.stringify(roll).includes('spoolPrice'), false);
  // Its buyer shows it to everyone again.
  assert.equal((await ana.call('/api/spoolman/spools/1', { private: false }, 'PATCH')).data.private, false);
  assert.equal((await listed(bia)).length, 2);
  // A share is enough to see it.
  await ana.call('/api/spoolman/spools/1', { private: true }, 'PATCH');
  await admin('/api/spool-accounts', { action: 'register', spool: 1, grams: 1000, owners: [{ id: bia.id, paid: 10000 }] });
  assert.equal((await listed(bia)).length, 2);
});

test('the buyer changes the price until the first print; then it takes who manages spools, who confirms', async (t) => {
  const { add, spool, admin, database, spoolman } = await hubWith(t);
  const ana = await add('ana', { role: 'member', partner: true });
  await admin('/api/spoolman/spools', spool(ana));
  const price = (user, body) => user('/api/spoolman/spools/1', body, 'PATCH');
  const preview = async (user, value) => (await price(user, { price: value, preview: true })).data.preview;
  const none = await preview(ana.call, 80);
  assert.deepEqual(none, { prints: 0, people: 0, cents: 0, shares: 0, endsShares: false });
  assert.equal((await price(ana.call, { price: 80 })).status, 409, 'nobody confirmed it');
  assert.equal((await price(ana.call, { price: 80, expected: none })).data.price, 80);
  for (const bad of ['', -1, 'x']) assert.equal((await price(ana.call, { price: bad, preview: true })).status, 400);
  database((db) => db.exec("INSERT INTO spool_debits VALUES ('j',1,10,'applied','x',1,'',1,'')"));
  assert.match((await price(ana.call, { price: 60, preview: true })).data.error, /already made/);
  assert.equal((await price(admin, { price: 60, expected: none })).data.price, 60);
  // The other details can't carry a price along.
  const original = { filamentId: '1', initialWeight: '1000', remainingWeight: '1000', price: '60' };
  assert.equal((await price(admin, { ...original, price: '5', location: 'Shelf', original })).status, 200);
  assert.deepEqual([spoolman.spools[0].price, spoolman.spools[0].location], [60, 'Shelf']);
  // A free spool takes no shares.
  await price(admin, { price: 0, expected: none });
  const register = await admin('/api/spool-accounts', { action: 'register', spool: 1, grams: 1000, owners: [{ id: ana.id, paid: 100 }] });
  assert.match(register.data.error, /no shares/);
});

test('a free spool says who used it to who sees all costs, and only the total of the others to a member', async (t) => {
  const { add, spool, admin, database } = await hubWith(t);
  const ana = await add('ana', { role: 'member', partner: true }), bia = await add('bia', { role: 'member', partner: true });
  await admin('/api/spoolman/spools', spool(ana, { price: 0 }));
  await admin('/api/spoolman/spools', spool(ana)); // paid for, so nobody else is told who used it
  await admin('/api/spoolman/spools', spool(ana, { price: 0, private: true }));
  database((db) => {
    const print = (job, id, grams, owner, status = 'applied') => {
      db.prepare("INSERT INTO spool_debits VALUES (?,?,?,?,'x',1,'',1,'')").run(job, id, grams, status);
      db.prepare("INSERT OR IGNORE INTO print_attempts(job_id,outcome,certainty,owner_id) VALUES (?,'completed',?,?)").run(job, owner ? 'confirmed' : 'external', owner);
    };
    print('j1', 1, 500, ana.id);
    print('j2', 1, 50, bia.id);
    print('j3', 1, 7, null);
    print('j4', 1, 9, ana.id, 'prepared'); // not taken off the spool yet
    print('j5', 2, 10, bia.id);
    print('j6', 3, 20, ana.id);
  });
  const seen = async (call) => (await call('/api/spool-accounts')).data.consumed.map((r) => [r.spool, r.others ? 'others' : (r.consumerName ?? null), r.mg]);
  assert.deepEqual(await seen(admin), [[1, 'ana', 500000], [1, 'bia', 50000], [1, null, 7000], [3, 'ana', 20000]]);
  assert.deepEqual(await seen(ana.call), [[1, 'ana', 500000], [3, 'ana', 20000], [1, 'others', 57000]]);
  assert.deepEqual(await seen(bia.call), [[1, 'bia', 50000], [1, 'others', 507000]]);
});

test('each kind of ownership has its permission, and saved ones are upgraded once', async (t) => {
  const { add } = await hubWith(t);
  const claims = (id) => ({ role: 'operator', permissions: { claims: { 'costs:view': 'all', [id]: 'all' }, printers: 'all' } });
  const printers = await add('printers', claims('costs:printers')), spools = await add('spools', claims('costs:spools'));
  const move = (user, kind) => user.call('/api/asset-transfers', { action: 'transfer', kind }).then((r) => r.status);
  assert.deepEqual([await move(printers, 'printer'), await move(printers, 'spool')], [400, 403]);
  assert.deepEqual([await move(spools, 'printer'), await move(spools, 'spool')], [403, 400]);
  assert.equal((await printers.call('/api/spool-accounts', { action: 'register' })).status, 403);

  assert.deepEqual(upgrade({ printers: ['a'], claims: { 'costs:assets': 'all', 'inventory:manage': 'all' } }),
    { printers: ['a'], claims: { 'inventory:manage': 'all', 'costs:printers': 'all', 'costs:spools': 'all', 'spools:register': 'all' } });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-claims-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'auth.json');
  const saved = { id: 'u', username: 'u', role: 'operator', permissions: { claims: { 'inventory:manage': 'all' }, printers: 'all' } };
  fs.writeFileSync(file, JSON.stringify({ users: [saved], sessions: [] }));
  assert.equal(new AuthStore(dir).users[0].permissions.claims['spools:register'], 'all');
  const later = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete later.users[0].permissions.claims['spools:register'];
  fs.writeFileSync(file, JSON.stringify(later));
  assert.equal('spools:register' in new AuthStore(dir).users[0].permissions.claims, false, 'taken away stays away');
  assert.equal(PRESETS.operator.claims['spools:register'], 'all');
});

test('a loaded private spool only prints for those it belongs to', async (t) => {
  const { add, spool, admin } = await hubWith(t, [{ id: 'sim', name: 'Sim', type: 'mock', multiColor: true }]); // simulated
  const ana = await add('ana', { role: 'member', partner: true }), bia = await add('bia', { role: 'member', partner: true });
  const oper = await add('oper', { role: 'operator' });
  await admin('/api/spoolman/spools', spool(ana, { private: true }));
  const { data: roll } = await admin('/api/spools', { printerId: 'sim', slot: 0, spoolmanId: 1 });
  const ask = async (user, title) => {
    const { data } = await user.call('/api/print-requests', { title, notes: '', fileName: 'part.gcode', file: gcode(`; ${title}`) });
    const done = await oper.call(`/api/print-requests/${data.id}/decision`, { decision: 'approved', reason: '', version: 1, enqueue: true, cost: { pending: true } });
    assert.equal(done.status, 200, JSON.stringify(done.data));
    return data.id;
  };
  const start = (id) => oper.call('/api/printers/sim/print', { request: { id, version: 1 }, mapping: { 0: 0 }, confirmedRolls: { 0: roll.id } });
  const refused = await start(await ask(bia, 'Hers'));
  assert.deepEqual([refused.status, refused.data.error], [403, 'This spool is private. Only those it belongs to can print with it.']);
  const allowed = await start(await ask(ana, 'Mine'));
  assert.equal(allowed.status, 200, JSON.stringify(allowed.data));
});

// ---- What a new price does to prints already charged ----
function ledger(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-price-'));
  const store = new ExpenseStore(dir);
  t.after(() => { store.db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const exists = () => true, { spools } = store, { records } = spools;
  const print = (job, grams, consumer) => {
    store.db.prepare("INSERT INTO spool_debits VALUES (?,1,?,'applied','x',1,'',1,'')").run(job, grams);
    spools.save({ action: 'close', spool: 1, job, consumer }, 'admin', exists);
  };
  const reprice = (old, next, buyer = null) => {
    const { summary } = records.plan(1, old, next, 1000000, buyer);
    records.reprice(1, old, next, 1000000, buyer, 'admin', summary);
    return summary;
  };
  return { store, spools, records, exists, print, reprice };
}

test('a new price adjusts every charged print and keeps the original charges', (t) => {
  const { store, spools, exists, print, reprice } = ledger(t);
  spools.save({ action: 'register', spool: 1, grams: 1000, owners: [{ id: 'a', paid: 7500 }, { id: 'b', paid: 2500 }] }, 'admin', exists);
  print('j1', 100, 'c');
  print('j2', 100, 'a'); // from their own share: costs them, owes nobody
  assert.equal(store.balance('c'), 1000);
  assert.deepEqual(reprice(10000, 15000), { prints: 2, people: 1, cents: 500, shares: 2, endsShares: false });
  assert.deepEqual([store.balance('c'), store.balance('a')], [1500, 0]);
  assert.deepEqual(store.db.prepare("SELECT SUM(cents) n FROM spool_usage WHERE job='j1'").get().n, 1000);
  assert.deepEqual(store.debts().transfers.reduce((sum, d) => sum + (d.from === 'c' ? d.cents : 0), 0), 1500);
  assert.deepEqual(spools.reserves(1).map((r) => r.paid), [11250, 3750]);
  // What is printed next follows the new price, and going back restores the old costs.
  print('j3', 100, 'c');
  assert.equal(store.balance('c'), 3000);
  reprice(15000, 10000);
  assert.equal(store.balance('c'), 2000);
  const rows = store.ledger(['c'], { limit: 50 }).filter((r) => r.kind === 'adjustment');
  assert.ok(rows.length >= 2);
  assert.equal(store.statementDetails(rows, null, (id) => id)[0].detail.type, 'adjustment');
});

test('a spool that becomes free gives everything back and loses its shares, and can start again', (t) => {
  const { store, spools, exists, print, reprice, records } = ledger(t);
  spools.save({ action: 'register', spool: 1, grams: 1000, owners: [{ id: 'a', paid: 10000 }] }, 'admin', exists);
  print('j1', 100, 'c');
  const { cents, endsShares } = reprice(10000, 0);
  assert.deepEqual([cents, endsShares, store.balance('c'), store.debts().transfers], [-1000, true, 0, []]);
  const report = spools.report(null, (id) => id);
  assert.deepEqual([report.reserves, report.usage.map((u) => [u.mg, u.cents])], [[], [[100000, 0]]], 'the history stays');
  assert.equal(records.current(1, Date.now() + 1000).price, '0.00');
  // Priced again, its prints cost what the weight says.
  reprice(0, 5000);
  assert.equal(store.balance('c'), 500);
  spools.save({ action: 'register', spool: 1, grams: 900, owners: [{ id: 'b', paid: 4500 }] }, 'admin', exists);
  assert.deepEqual(spools.report(null, (id) => id).reserves.map((r) => [r.owner, r.remaining, r.capacity]), [['b', 900000, 900000]]);
  print('j2', 100, 'c');
  assert.equal(store.balance('c'), 1000);
});

test('a print closed without shares follows the price, unless its amount was decided by hand', (t) => {
  const { store, reprice } = ledger(t);
  const db = store.db;
  const close = (job, other, consumer = 'c') => {
    db.prepare("INSERT INTO print_attempts(job_id,outcome,certainty) VALUES (?,'completed','external')").run(job);
    store.create({ requestId: `closing-${job}-0000000000`, description: job, totalCents: other, paidBy: 'b', members: [{ id: consumer, weight: '1' }] }, 'x', () => true);
    const { id } = db.prepare('SELECT id FROM expenses WHERE description=?').get(job);
    const cost = { lines: [{ kind: 'material', roll: { spoolmanId: 1 }, grams: '100', cents: 1000 }, { kind: 'energy', cents: 50 }], rolls: [{ spoolmanId: 1, shared: false }] };
    db.prepare('INSERT INTO attempt_closings VALUES (?,1,?,1,?,?,?,?,?,?,?,?)').run(job, 'completed', consumer, other, 'b', id, 'because', JSON.stringify(cost), 'x', 5);
  };
  close('calculated', 1050);
  close('by-hand', 700);
  assert.deepEqual(reprice(10000, 20000), { prints: 1, people: 1, cents: 1000, shares: 0, endsShares: false });
  assert.equal(store.balance('c'), 1050 + 700 + 1000);
});
