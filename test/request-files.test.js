// The files of print requests on disk: kept once per content, and moved out of the database.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { ExpenseStore } = require('../lib/expenses');
const { PrintRequests } = require('../lib/print-requests');

const ana = { id: 'ana', role: 'member' };
const failed = () => new Error('Too large');
function open(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'request-files-'));
  const s = { dir, names: () => fs.readdirSync(path.join(dir, 'request-files')) };
  s.start = () => { s.store = new ExpenseStore(dir); s.db = s.store.db; s.requests = new PrintRequests(s.db); };
  s.start();
  t.after(() => { s.db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return s;
}

test('the same content is kept once, and only while a request has it', async (t) => {
  const s = open(t);
  const { files } = s.requests;
  const add = (text) => files.add(Readable.from([Buffer.from(text)]), 10, failed);
  const [one, two] = [await add('same'), await add('same')];
  assert.equal(one.sha256, two.sha256);
  s.requests.releaseFile(one.sha256); // refused, while the other is still coming in
  assert.equal(s.names().length, 1);
  const { id } = s.requests.create(ana, { title: 'Part', fileName: 'a.stl', file: two });
  s.requests.releaseFile(two.sha256);
  s.requests.create(ana, { title: 'Again', ...s.requests.copy(id, ana, 1) });
  assert.deepEqual([s.names(), s.requests.fileUsage()], [[one.sha256], { count: 1, bytes: 4 }]);
  assert.equal(fs.statSync(files.path(one.sha256)).mode & 0o077, 0);

  s.requests.releaseFile((await add('other')).sha256);
  await assert.rejects(add('far too large'), /Too large/);
  await assert.rejects(add(''), /empty/);
  assert.equal(s.names().length, 1);
  fs.writeFileSync(path.join(files.dir, 'incoming-crash'), 'x');
  fs.writeFileSync(path.join(files.dir, 'f'.repeat(64)), 'x');
  s.requests.tidyFiles();
  assert.deepEqual(s.names(), [one.sha256]);
});

test('files kept in the database by version 30 move to disk', (t) => {
  const s = open(t);
  const texts = ['; filament_type = PLA\nold', '; filament_type = ABS\nnew'];
  const { id } = s.requests.create(ana, { title: 'Part', fileName: 'a.gcode', file: Buffer.from(texts[0]) });
  s.requests.replace(id, ana, { fileName: 'b.gcode', file: Buffer.from(texts[1]), version: 1, message: 'New' });
  // Back to how version 30 kept them.
  s.db.exec('DROP INDEX request_versions_file; ALTER TABLE print_requests ADD COLUMN file_data BLOB; ALTER TABLE request_versions ADD COLUMN file_data BLOB; PRAGMA user_version = 30;');
  s.db.prepare('UPDATE print_requests SET file_data = ?').run(Buffer.from(texts[1]));
  texts.forEach((text, i) => s.db.prepare('UPDATE request_versions SET file_data = ? WHERE version = ?').run(Buffer.from(text), i + 1));
  const before = s.requests.history(id);
  fs.rmSync(s.requests.files.dir, { recursive: true });
  for (let i = 0; i < 2; i++) {
    s.db.close();
    s.start();
    assert.equal(s.db.prepare('PRAGMA user_version').get().user_version, 31);
    assert.deepEqual(s.requests.history(id), before);
    assert.deepEqual(before.map((v) => s.requests.files.read(v.fileSha256).toString()), [texts[1], texts[0]]);
    assert.equal(s.requests.get(id).material, 'ABS');
  }
  // A backup restored without the files still opens.
  fs.rmSync(s.requests.files.dir, { recursive: true });
  s.requests = new PrintRequests(s.db);
  assert.deepEqual([s.requests.list(ana).length, s.requests.thumbnail(id)], [1, null]);
  assert.throws(() => s.requests.create(ana, { title: 'Again', ...s.requests.copy(id, ana, 2) }), /empty/);
});
