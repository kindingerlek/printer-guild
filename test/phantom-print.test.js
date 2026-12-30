// A printer that reports "printing" for a moment around the start or the end of
// a print hasn't printed anything: that must not show as a canceled print.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AnycubicDriver } = require('../drivers/anycubic');
const { JobLog } = require('../lib/jobs');

const FILE = 'Batente.gcode';

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phantom-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const log = new JobLog(dir);
  let now = Date.now();
  const opened = [];
  log.on('opened', (job) => opened.push(job));
  const d = new AnycubicDriver({ id: 'k', name: 'Kobra X', type: 'anycubic', host: 'unused' }, {});
  d.on('update', (state) => log.observe(state, now));
  const send = (type, message) => d.onMessage(`a/${type}/report`, Buffer.from(JSON.stringify({ type, ...message })));
  const info = (state, progress) => send('info', {
    action: 'query', data: { state: state === 'free' ? 'free' : 'busy', project: state === 'free' ? null : { filename: FILE, state, progress } },
  });
  const see = (status, progress = 0) => log.observe(
    { id: 'k', name: 'Kobra X', online: true, status, job: status === 'idle' || status === 'error' ? null : { file: FILE, progress } }, now);
  return {
    log, opened, info, see,
    late: (data) => send('print', { action: 'update', state: 'printing', data: { filename: FILE, ...data } }),
    wait: (seconds) => { now += seconds * 1000; },
    outcomes: () => log.jobs.map((j) => j.outcome),
  };
}
const print = (p) => { for (const progress of [5, 60, 99]) p.info('printing', progress); p.info('finished', 100); };

test('a late report after the printer went idle is not a print', (t) => {
  const p = setup(t);
  print(p); p.info('free'); p.late(); p.info('free');
  assert.deepEqual(p.outcomes(), ['completed']);
  assert.equal(p.opened.length, 1, 'nobody is told about it either');
});

test('nor is one between the finish and idle, at 0% or still at 100%', (t) => {
  for (const data of [{ progress: 0 }, {}]) {
    const p = setup(t);
    print(p); p.late(data); p.info('free');
    assert.deepEqual(p.outcomes(), ['completed']);
  }
});

test('a moment of printing before the real start is not a print of its own', (t) => {
  const p = setup(t);
  p.late(); p.info('free'); print(p);
  assert.deepEqual(p.outcomes(), ['completed']);
});

test('a print that stays at 0% is logged from when it was first seen', (t) => {
  const p = setup(t);
  p.see('printing');
  const first = Date.now();
  p.wait(29); p.see('printing');
  assert.equal(p.log.jobs.length, 0);
  p.wait(1); p.see('printing');
  assert.deepEqual(p.outcomes(), ['printing']);
  assert.ok(Math.abs(p.log.jobs[0].startedAt - first) < 5000);
  p.see('idle');
  assert.deepEqual(p.outcomes(), ['cancelled'], 'stopped for real');
});

test('one that moves on, fails, is canceled or was started from the hub is logged at once', (t) => {
  let p = setup(t);
  p.see('printing'); p.see('printing', 0.4);
  assert.deepEqual(p.outcomes(), ['printing']);
  p = setup(t);
  p.see('heating'); p.see('error');
  assert.deepEqual(p.outcomes(), ['failed']);
  p = setup(t);
  p.see('heating'); p.see('cancelling'); p.see('idle');
  assert.deepEqual(p.outcomes(), ['cancelled']);
  p = setup(t);
  p.log.startedAnew = () => true;
  p.see('printing');
  assert.deepEqual(p.outcomes(), ['printing']);
});
