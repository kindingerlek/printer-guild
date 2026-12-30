// The statement page: order, reversals, names and the payment form.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { bundle } = require('./frontend-bundle');
const { ExpenseStore } = require('../lib/expenses');

const ui = bundle(`
  import { renderToStaticMarkup } from 'react-dom/server';
  import { PaymentDialog } from './frontend/finance/PaymentDialog';
  import { ActivityTable, arrange, entryText } from './frontend/finance/StatementEntries';
  export { arrange, entryText };
  export { serverOrder } from './frontend/finance/Ledger';
  export { makeNames } from './frontend/finance/names';
  export { requestDone, requestId } from './frontend/finance/requestId';
  export { reversibleParts } from './frontend/finance/reversible';
  export const paymentDialog = (users) =>
    renderToStaticMarkup(<PaymentDialog users={users} close={() => {}} submit={async () => {}} />);
  export const table = (props) => renderToStaticMarkup(<ActivityTable {...props} />);
`);
const members = [{ id: 'ana', username: 'Ana' }, { id: 'bob', username: 'Bob' }];

test('dates and amounts keep their order from one page to the next', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'statement-'));
  const store = new ExpenseStore(dir);
  t.after(() => {
    store.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const exists = (id) => members.some((m) => m.id === id);
  [500, 100, 300].forEach((cents, n) =>
    store.record({ requestId: `payment-000000000${n}`, userId: 'ana', recipientId: 'bob', kind: 'payment', cents, description: 'p' }, 'ana', exists));
  [200, 400].forEach((totalCents, n) =>
    store.create({ requestId: `expense-000000000${n}`, description: 'e', totalCents, paidBy: 'bob', members: [{ id: 'ana', weight: '1' }] }, 'ana', exists));
  const shown = (order, column) => {
    const rows = [0, 2, 4].flatMap((offset) => store.ledger(['ana'], { offset, limit: 2, ...ui.serverOrder(order) }));
    assert.equal(rows.length, 5);
    return rows.map((row) => (column === 'cents' ? -row.cents : row.createdAt));
  };
  assert.deepEqual(shown({ by: 'cents', desc: false }, 'cents'), [-400, -200, 100, 300, 500]);
  assert.deepEqual(shown({ by: 'cents', desc: true }, 'cents'), [500, 300, 100, -200, -400]);
  const oldest = shown({ by: 'createdAt', desc: false }, 'createdAt');
  assert.deepEqual(oldest, [...oldest].sort((a, b) => a - b));
  const newest = shown({ by: 'createdAt', desc: true }, 'createdAt');
  assert.deepEqual(newest, [...newest].sort((a, b) => b - a));
});

test('a list that is all here sorts by what it shows', () => {
  const entry = (id, kind, cents, createdAt) => ({ id, kind, cents, createdAt, description: id });
  const rows = [entry('b', 'payment', -5, 1), entry('a', 'expense', 10, 2), entry('c', 'filament', 3, 3)];
  const ids = (kinds, by, desc) => ui.arrange(rows, kinds, { by, desc }).map((row) => row.id).join('');
  assert.equal(ids([], 'cents', false), 'acb');
  assert.equal(ids([], 'createdAt', true), 'cab');
  assert.equal(ids([], 'description', false), 'abc');
  assert.equal(ids([], 'kind', false), 'cba'); // Filament, Payment, Shared expense
  assert.equal(ids(['payment', 'expense'], 'description', true), 'ba');
});

test('every column sorts by what it shows, in the language it is shown in', () => {
  const { makeNames, sortEntries } = require('../lib/statement-text');
  const pt = require('../locales/pt-BR.json');
  const words = (language) => {
    const t = (key, values = {}) => (language === 'en' ? key : pt[key] || key).replace(/{{(\w+)}}/g, (_m, name) => values[name]);
    const names = makeNames([{ job: 'j1', print: { title: 'Zebra' } }, { job: 'j2' }], [{ id: 4, filament: { id: 1, name: 'Ocean' } }], t);
    return { t, language, names };
  };
  const filament = (job) => ({ type: 'filament', job, spool: 4, mg: 1000 });
  const rows = [
    { id: 'a', kind: 'filament', cents: 5, createdAt: 1, username: 'Zoe', description: '#4 · a', detail: filament('j1') },
    { id: 'b', kind: 'advance', cents: 0, createdAt: 2, username: 'ana', description: 'Item 10' },
    { id: 'c', kind: 'payment', cents: -9, createdAt: 3, username: 'Zoe', description: 'Item 9', partnerNames: ['Bob', 'Zoe'] },
    { id: 'd', kind: 'filament', cents: 7, createdAt: 4, username: 'Élio', description: '#4 · b', detail: filament('j2') },
  ];
  const ids = (by, desc, language = 'en') => sortEntries(rows, { by, desc }, words(language)).map((row) => row.id).join('');
  assert.equal(ids('description', false), 'cbda'); // Item 9, Item 10, Someone else’s print, Zebra
  assert.equal(ids('description', true), 'adbc');
  assert.equal(ids('partner', false), 'bcda'); // ana, Bob, Élio, Zoe
  assert.equal(ids('kind', false), 'dabc'); // Filament, newest first; Paid for others; Payment
  assert.equal(ids('kind', false, 'pt-BR'), sortedKinds(rows, pt));
  // No amount goes last both ways.
  assert.equal(ids('cents', false), 'dacb');
  assert.equal(ids('cents', true), 'cadb');
});
const sortedKinds = (rows, pt) => {
  const label = { filament: pt.Filament, advance: pt['Paid for others'], payment: pt.Payment };
  return [...rows].sort((a, b) => label[a.kind].localeCompare(label[b.kind], 'pt-BR') || b.createdAt - a.createdAt).map((row) => row.id).join('');
};

test('the server sorts the whole statement before cutting it into pages', async (t) => {
  const { startHub } = require('./start-hub');
  const hub = await startHub();
  t.after(() => hub.stop());
  const add = async (username) => {
    const made = await hub.call('/api/users', { body: { username, password: 'password123', partner: true }, cookie: hub.admin });
    assert.ok(made.status < 300, JSON.stringify(made.data));
    return made.data.id || made.data.user.id;
  };
  const people = [await add('zoe'), await add('bob')];
  for (let n = 1; n <= 24; n++) {
    const made = await hub.call('/api/financial-entries', {
      body: { requestId: `statement-order-${String(n).padStart(4, '0')}`, userId: people[n % 2], recipientId: people[(n + 1) % 2], kind: 'payment', cents: n, description: `Part ${(n * 7) % 25}` },
      cookie: hub.admin,
    });
    assert.ok(made.status < 300, JSON.stringify(made.data));
  }
  const pages = async (sort, direction) => {
    const rows = [];
    for (const offset of [0, 10, 20]) {
      const page = await hub.call(`/api/statement-page?scope=general&language=en&sort=${sort}&direction=${direction}&offset=${offset}`, { cookie: hub.admin });
      assert.equal(page.status, 200);
      assert.equal(page.data.entries.length, offset === 20 ? 4 : 11);
      rows.push(...page.data.entries.slice(0, 10));
    }
    assert.equal(new Set(rows.map((row) => row.id)).size, 24);
    return rows;
  };
  const numbers = (await pages('description', 'asc')).map((row) => Number(row.description.slice(5)));
  assert.deepEqual(numbers, Array.from({ length: 24 }, (_, n) => n + 1)); // Part 2 before Part 10
  const names = (await pages('partner', 'desc')).map((row) => row.partnerNames[0]);
  assert.deepEqual(names, [...Array(12).fill('zoe'), ...Array(12).fill('bob')]);
  assert.equal((await hub.call('/api/statement-page?sort=userId', { cookie: hub.admin })).status, 400);
});

test('only what the server can reverse is offered', () => {
  const parts = (row) => ui.reversibleParts(row, members).map((part) => part.userId);
  const payment = { id: 'p', userId: 'ana', username: 'Ana', cents: -100, detail: { type: 'payment', reversedAt: null } };
  assert.deepEqual(ui.reversibleParts(payment, members), [{ userId: 'ana', username: 'Ana', cents: -100 }]);
  assert.deepEqual(parts({ ...payment, detail: { type: 'payment', reversedAt: 5 } }), []);
  const share = (id, reversed = 0) => ({ id, username: id, weight: '1', cents: 50, reversed });
  const expense = (...applied) => ({ id: 'expense:e', userId: 'ana', cents: 100, detail: { expense: 'e', applied } });
  assert.deepEqual(parts(expense(share('ana'), share('bob'))), ['ana', 'bob']);
  assert.deepEqual(parts(expense(share('ana', 1), share('bob'))), ['bob']);
  assert.deepEqual(parts(expense(share('gone'))), []);
  for (const type of ['transfer', 'reversal', 'filament']) assert.deepEqual(parts({ ...payment, detail: { type } }), []);
  assert.deepEqual(parts({ ...payment, detail: undefined }), []);

  const props = { entries: [payment], canReverse: (row) => ui.reversibleParts(row, members).length > 0 };
  assert.match(ui.table({ ...props, onReverse: () => {} }), />Reverse</);
  assert.doesNotMatch(ui.table(props), />Reverse<|finance-actions/);
});

test('filament entries name the print and the spool', () => {
  const row = { description: '#4 · 52.4 g · 6616e44b-ce74', detail: { type: 'filament', job: '6616e44b-ce74', spool: 4, mg: 52400 } };
  assert.equal(ui.entryText(row), 'Print job · Spool #4 · 52.4 g');
  const names = ui.makeNames(
    [{ job: '6616e44b-ce74', print: { title: 'Benchy' } }, { job: 'other' }, { job: 'gone', print: {} }],
    [{ id: 4, filament: { id: 1, material: 'PLA', name: 'Ocean' } }]
  );
  assert.equal(ui.entryText(row, names), 'Benchy · PLA · Ocean (#4) · 52.4 g');
  assert.equal(ui.entryText({ ...row, detail: { ...row.detail, owner: 'Ben' } }, names), 'Benchy · PLA · Ocean (#4) · 52.4 g · owed to Ben');
  assert.equal(names.print('other'), 'Someone else’s print');
  assert.equal(names.print('gone'), 'Print removed from the log');
});

test('a payment starts without people and asks for money, not cents', () => {
  const html = ui.paymentDialog(members);
  for (const name of ['userId', 'recipientId'])
    assert.match(html, new RegExp(`<input[^>]*class="select-value"[^>]*name="${name}"[^>]*value=""`));
  assert.match(html, /inputMode="decimal"[^>]*name="cents"|name="cents"[^>]*inputMode="decimal"/i);
  assert.doesNotMatch(html, /in cents|type="number"/);
});

test('trying the same entry again keeps its request ID until it is saved', () => {
  const id = ui.requestId('payment', { cents: 1 });
  assert.match(id, /^[a-f0-9]{32}$/);
  assert.equal(ui.requestId('payment', { cents: 1 }), id);
  assert.notEqual(ui.requestId('payment', { cents: 2 }), id);
  const next = ui.requestId('payment', { cents: 1 });
  ui.requestDone('payment');
  assert.notEqual(ui.requestId('payment', { cents: 1 }), next);
});
