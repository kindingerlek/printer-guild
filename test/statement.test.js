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
