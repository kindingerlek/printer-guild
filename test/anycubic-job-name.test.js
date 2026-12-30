// A file in a folder, started on the printer's screen: the printer reports its
// name with the folder in some messages and without it in others.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AnycubicDriver } = require('../drivers/anycubic');
const { JobLog } = require('../lib/jobs');

const NAME = 'Dinosaur_plate(01)_PLA_0.2_50m34s.gcode';
const FULL = `/test_model/${NAME}`;

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anycubic-name-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const log = new JobLog(dir);
  const d = new AnycubicDriver({ id: 'k', name: 'Kobra X', type: 'anycubic', host: 'unused' }, {});
  d.on('update', (state) => log.observe(state));
  const send = (type, data) => d.onMessage(`a/${type}/report`, Buffer.from(JSON.stringify({ type, action: 'query', data })));
  return {
    d, log,
    info: (filename, progress, state = 'printing') => send('info', { state: state === 'printing' ? 'busy' : 'free', project: { filename, state, progress, print_time: progress / 2 } }),
    print: (filename, progress) => send('print', { filename, state: 'printing', progress, print_time: progress / 2 }),
  };
}

for (const [first, second] of [[FULL, NAME], [NAME, FULL]]) {
  test(`one print is one job when ${first} is reported first`, (t) => {
    const { d, log, info, print } = setup(t);
    for (const progress of [0, 1, 50, 99]) {
      info(first, progress);
      print(second, progress);
    }
    assert.equal(log.list().length, 1);
    assert.equal(log.list()[0].outcome, 'printing');
    assert.equal(d.state.job.file, NAME);
    info(first, 100, 'finished');
    assert.equal(log.list().length, 1);
    assert.equal(log.list()[0].outcome, 'completed');
  });
}

test('another file is still another job', (t) => {
  const { log, info } = setup(t);
  log.confirmMs = 0;
  info(FULL, 40);
  info('/test_model/Boat.gcode', 0);
  assert.deepEqual(log.list().map((j) => j.file).sort(), ['Boat.gcode', NAME]);
});

test('the printer is asked about the running file by its path, and about others by name', async (t) => {
  const { d, info, print } = setup(t);
  const asked = [];
  d.request = async (type, action, data) => { if (action === 'fileDetails') asked.push(data.filename); return { data: {} }; };
  info(FULL, 10);
  print(NAME, 10);
  await d.printOptions(NAME, { printing: true });
  await d.printOptions(NAME);
  info('Boat.gcode', 0);
  await d.printOptions('Boat.gcode', { printing: true });
  assert.deepEqual(asked, [FULL, NAME, 'Boat.gcode']);
});
