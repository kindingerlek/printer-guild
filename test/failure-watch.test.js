// Failure detection: what the scores mean, when it alerts or pauses, and who may answer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ExpenseStore } = require('../lib/expenses');
const { FailureWatch, imageSize, boxesIn, addScore, levelOf, newRound, watchOf, QUIET_FRAMES } = require('../lib/failure-watch');
const { fakeDetector } = require('./fake-detector');
const { startHub } = require('./start-hub');

const PNG = pngOf(200, 100);
function pngOf(width, height) {
  const head = Buffer.alloc(40);
  head.writeUInt32BE(0x89504e47, 0);
  head.writeUInt32BE(width, 16);
  head.writeUInt32BE(height, 20);
  return head;
}
const until = async (check, what, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) assert.fail(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
};

// Feeds `scores` and gives the level after each.
function levels(scores, { sensitivity, normal = { frames: 0, mean: 0 } } = {}) {
  const round = newRound();
  return scores.map((score) => { addScore(round, normal, score); return levelOf(round, normal, sensitivity); });
}
const quiet = (n = QUIET_FRAMES) => Array(n).fill(0);

test('one picture proves nothing, a trend does', () => {
  for (const score of [2, 9, 40])
    assert.ok(levels([...quiet(), score, ...quiet(20)]).every((level) => level === 'none'), `a single ${score}`);
  const seen = levels([...quiet(60), ...Array(12).fill(1.2)]);
  const suspect = seen.indexOf('suspect'), failure = seen.indexOf('failure');
  assert.ok(suspect >= 60 && failure > suspect, `${suspect} then ${failure}`);
});

test('the start of a print never alerts', () => {
  const seen = levels(Array(QUIET_FRAMES + 1).fill(5), { normal: { frames: 7200, mean: 0 } });
  assert.ok(seen.slice(0, QUIET_FRAMES).every((level) => level === 'none'));
  assert.equal(seen[QUIET_FRAMES], 'failure');
});

test('what a camera always scores is its normal', () => {
  assert.ok(levels(Array(100).fill(1), { normal: { frames: 7200, mean: 1 } }).every((level) => level === 'none'));
});

test('sensitivity moves the limits', () => {
  const normal = () => ({ frames: 7200, mean: 0 });
  const first = (sensitivity) => levels([...quiet(), ...Array(20).fill(1.2)], { sensitivity, normal: normal() }).findIndex((l) => l !== 'none');
  assert.ok(first('high') <= first('medium') && first('medium') < first('low'), [first('high'), first('medium'), first('low')].join());
});

test('reads picture sizes, and leaves out what the crop hides', () => {
  assert.deepEqual(imageSize(PNG), { width: 200, height: 100 });
  const jpeg = Buffer.from('ffd8ffe000040000ffc0001108007800a003012200021101031101ffd9', 'hex');
  assert.deepEqual(imageSize(jpeg), { width: 160, height: 120 });
  assert.throws(() => imageSize(Buffer.from('<html>not a picture</html>')));
  const found = [['failure', 0.5, [20, 50, 10, 10]], ['failure', 0.6, [150, 50, 10, 10]]];
  const size = { width: 200, height: 100 };
  assert.equal(boxesIn(found, size, null).length, 2);
  assert.deepEqual(boxesIn(found, size, { x: 0.5, y: 0, w: 0.5, h: 1 }).map((b) => b.x), [150]);
});

test('settings are checked and off by default', () => {
  assert.equal(watchOf(undefined), null);
  assert.deepEqual(watchOf({}), { action: 'notify', sensitivity: 'medium' });
  for (const wrong of [{ action: 'cancel' }, { sensitivity: 'constructor' }]) assert.throws(() => watchOf(wrong));
});

// The real thing against a printer made of plain data. Pictures are asked for by hand.
async function setup({ action = 'notify', scores = 0 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'failures-'));
  const expenses = new ExpenseStore(dir);
  const hub = { alerts: [], over: [], calls: [], score: scores, at: 1e12, job: { id: 'job-1' } };
  const driver = {
    cfg: { host: 'printer', failureWatch: { action, sensitivity: 'medium' } },
    state: { id: 'p', name: 'Kobra', online: true, status: 'printing', capabilities: { pause: true } },
    pause: async () => { hub.calls.push('pause'); if (hub.pauseError) throw new Error('no'); if (!hub.deaf) driver.state.status = 'paused'; },
    resume: async () => { hub.calls.push('resume'); driver.state.status = 'printing'; },
  };
  const build = () => {
    const watch = new FailureWatch(expenses.db, dir, {
      url: 'http://detector', hubUrl: 'http://hub', driver: () => driver, openJob: () => hub.job, log: { log() {}, warn() {}, error() {} },
      frame: async () => { if (hub.noCamera) throw new Error('No camera'); return { data: PNG, type: 'image/png' }; },
    });
    watch.detect = async () => {
      await hub.during?.();
      if (hub.noDetector) throw new Error('down');
      return hub.score ? [['failure', hub.score, [100, 50, 20, 20]]] : [];
    };
    watch.on('alert', (job, alert) => hub.alerts.push([alert.level, alert.pause]));
    watch.on('over', (job) => hub.over.push(job));
    return watch;
  };
  Object.assign(hub, { dir, driver, watch: build() });
  hub.restart = () => { hub.watch = build(); };
  hub.step = (ms = 0) => { hub.at += ms; hub.watch.step(driver, hub.at); };
  hub.look = async (n = 1, score = hub.score) => {
    hub.score = score;
    for (let i = 0; i < n; i++) {
      hub.step(10000);
      while (hub.watch.now('p').busy) await new Promise(setImmediate);
      hub.step();
    }
  };
  hub.view = () => hub.watch.view(driver);
  hub.answer = (action, more = {}) => {
    const { id, resumes } = hub.view().alert;
    return hub.watch.answer(driver, { alert: id, action, resume: resumes, ...more }, 'ana', () => driver.resume());
  };
  hub.done = () => { expenses.db.close(); fs.rmSync(dir, { recursive: true, force: true }); };
  return hub;
}

test('only notifying: one alert per level, a kept picture, and no command to the printer', async () => {
  const hub = await setup();
  try {
    await hub.look(40, 0);
    assert.deepEqual(hub.view(), { state: 'watching' });
    await hub.look(20, 1.2);
    assert.deepEqual(hub.alerts, [['suspect', null], ['failure', null]]);
    assert.deepEqual(hub.calls, []);
    const { state, alert } = hub.view();
    assert.deepEqual([state, alert.level, alert.resumes, alert.boxes.length], ['suspect', 'failure', false, 1]);
    assert.ok(fs.readFileSync(hub.watch.photo('job-1', alert.id).file).equals(PNG));
    assert.equal(hub.watch.photo('job-2', alert.id), null, 'not through another print');
    hub.watch.follow([{ id: 'job-1' }]);
    assert.equal(hub.watch.count(), 2);
    hub.watch.follow([]);
    assert.equal(hub.watch.count(), 0);
    assert.deepEqual(fs.readdirSync(hub.watch.dir), []);
  } finally { hub.done(); }
});

test('pausing: once, then either answer resumes', async () => {
  const hub = await setup({ action: 'pause' });
  try {
    await hub.look(40, 0);
    await hub.look(20, 1.2);
    assert.deepEqual(hub.calls, ['pause']);
    assert.equal(hub.view().alert.resumes, true);
    assert.equal(hub.watch.pausedPrint('job-1'), true);
    await assert.rejects(hub.answer('watch', { resume: false }), { status: 409 }); // wasn't told it resumes
    await assert.rejects(hub.answer('watch', { alert: 999 }), { status: 409 });
    await hub.answer('watch');
    assert.deepEqual(hub.calls, ['pause', 'resume']);
    assert.deepEqual(hub.view(), { state: 'watching' });
    await hub.look(30, 5); // quiet again for a while
    assert.equal(hub.calls.length, 2);
    await hub.look(1, 5);
    assert.deepEqual(hub.calls, ['pause', 'resume', 'pause']);
    await hub.answer('silence');
    await hub.look(60, 9);
    assert.equal(hub.calls.length, 4);
    assert.deepEqual(hub.view(), { state: 'blind', reason: 'silenced' });
    hub.job = { id: 'job-2' };
    await hub.look(1, 0);
    assert.deepEqual(hub.view(), { state: 'watching' }, 'the next print is watched again');
    assert.ok(hub.over.includes('job-1'));
  } finally { hub.done(); }
});

test('resuming any other way keeps watching', async () => {
  const hub = await setup({ action: 'pause' });
  try {
    await hub.look(40, 0);
    await hub.look(20, 1.2);
    hub.driver.state.status = 'printing';
    hub.step();
    assert.deepEqual(hub.view(), { state: 'watching' });
    assert.equal(hub.watch.ofJob('job-1').at(-1).answer, 'watch');
  } finally { hub.done(); }
});

test('a pause that fails or is ignored is said at once, or after a minute', async () => {
  const refused = await setup({ action: 'pause' });
  const ignored = await setup({ action: 'pause' });
  try {
    refused.pauseError = true;
    ignored.deaf = true;
    for (const hub of [refused, ignored]) { hub.at = Date.now(); await hub.look(40, 0); await hub.look(20, 1.2); }
    assert.deepEqual(refused.alerts.at(-1), ['failure', 'failed']);
    assert.equal(refused.view().alert.resumes, false);
    ignored.step(61000);
    assert.deepEqual(ignored.alerts.at(-1), ['failure', 'failed']);
    assert.equal(ignored.calls.length, 1);
  } finally { refused.done(); ignored.done(); }
});

test('no pause if the print ended, changed or stopped while it was looking', async () => {
  for (const change of [
    (hub) => { hub.job = null; },
    (hub) => { hub.job = { id: 'job-2' }; },
    (hub) => { hub.driver.state.status = 'paused'; },
    (hub) => { hub.driver.cfg.failureWatch = null; },
  ]) {
    const hub = await setup({ action: 'pause' });
    try {
      await hub.look(QUIET_FRAMES, 5);
      hub.during = () => change(hub);
      await hub.look(1, 9);
      assert.deepEqual([hub.calls, hub.alerts], [[], []], String(change));
    } finally { hub.done(); }
  }
});

test('without a camera or detector the print goes on, and it says so', async () => {
  const hub = await setup({ action: 'pause' });
  try {
    await hub.look(2, 0);
    for (const [key, reason] of [['noCamera', 'camera'], ['noDetector', 'detector']]) {
      hub[key] = true;
      await hub.look(1);
      assert.deepEqual(hub.view(), { state: 'watching' }, 'a blip isn’t news');
      hub.watch.now('p').failingSince -= 60000;
      await hub.look(1);
      assert.deepEqual(hub.view(), { state: 'blind', reason });
      hub[key] = false;
      await hub.look(1);
      assert.deepEqual(hub.view(), { state: 'watching' });
    }
    assert.equal(hub.watch.state('p').print.round.frames, 4, 'missed pictures aren’t zeros');
    hub.watch.url = '';
    assert.deepEqual(hub.view(), { state: 'blind', reason: 'missing' });
    assert.deepEqual([hub.calls, hub.alerts], [[], []]);
  } finally { hub.done(); }
});

test('a restart keeps the averages, the silence and what was already told', async () => {
  const hub = await setup();
  try {
    await hub.look(40, 0);
    await hub.look(20, 1.2);
    const before = JSON.stringify(hub.watch.state('p'));
    hub.restart();
    assert.equal(JSON.stringify(hub.watch.state('p')), before);
    await hub.look(5, 3);
    assert.equal(hub.alerts.length, 2);
    await hub.answer('silence');
    hub.restart();
    hub.step();
    assert.deepEqual(hub.view(), { state: 'blind', reason: 'silenced' });
  } finally { hub.done(); }
});

test('another crop starts a new normal for the camera', async () => {
  const hub = await setup();
  try {
    await hub.look(5, 1);
    hub.driver.cfg.cameraCrop = { x: 0, y: 0, w: 0.4, h: 1 };
    await hub.look(1, 1);
    const { normal, print } = hub.watch.state('p');
    assert.deepEqual([normal.frames, normal.mean, print.round.frames], [1, 0, 6], 'and what it hides doesn’t count');
  } finally { hub.done(); }
});

test('through the hub: settings, alert, picture, permissions, answer and record', async () => {
  const detector = fakeDetector();
  const url = await detector.listen();
  const hub = await startHub({
    printers: [{ id: 'sim', name: 'Sim', type: 'mock', startPrinting: true }],
    config: { detectorIntervalMs: 60 }, env: { DETECTOR_URL: url, DETECTOR_HUB_URL: '' },
  });
  const as = async (role) => {
    await hub.call('/api/users', { cookie: hub.admin, body: { username: role, password: 'password-123', role } });
    return (await hub.call('/api/auth/login', { body: { username: role, password: 'password-123' } })).cookie;
  };
  const get = (p, cookie = hub.admin) => hub.call(p, { cookie });
  const sim = async () => (await get('/api/printers')).data.find((p) => p.id === 'sim');
  try {
    assert.deepEqual((await get('/api/failure-detector')).data, { installed: true, ready: true });
    const [operator, viewer] = [await as('operator'), await as('viewer')];
    assert.equal((await get('/api/failure-detector', operator)).status, 403);
    assert.equal((await sim()).watch, undefined, 'off by default');
    const turnOn = (cookie, failureWatch) => hub.call('/api/printer-setup/sim', { method: 'PATCH', cookie, body: { failureWatch } });
    assert.equal((await turnOn(operator, {})).status, 403);
    assert.equal((await turnOn(hub.admin, { action: 'cancel' })).status, 400);
    assert.deepEqual((await turnOn(hub.admin, { action: 'pause' })).data.failureWatch, { action: 'pause', sensitivity: 'medium' });

    await until(() => detector.pictures >= 15, 'pictures', 45000);
    assert.equal(await hub.raw(new URL(detector.lastUrl).pathname), 404, 'a picture can’t be fetched once it was read');
    assert.equal(await hub.raw('/api/detector/'), 404);
    detector.level = 'failure';
    const { watch, status } = await until(async () => { const p = await sim(); return p.watch?.alert?.level === 'failure' && p.status === 'paused' && p; }, 'the pause', 60000);
    assert.equal(status, 'paused');
    assert.equal(watch.alert.resumes, true);
    const bell = async (cookie) => (await get('/api/notifications', cookie)).data.items.map((n) => n.type);
    await until(async () => (await bell(hub.admin)).includes('print.failure'), 'the notification');
    assert.ok(!(await bell(hub.admin)).includes('print.paused'), 'one notification, not two');

    const photo = `/api/printers/sim/watch/${watch.alert.id}`;
    const status2 = async (p, cookie) => (await fetch(hub.base + p, { headers: { Cookie: cookie } })).status;
    assert.deepEqual([await status2(photo, viewer), await status2(photo, ''), await status2('/api/printers/sim/watch/999', viewer)], [200, 401, 404]);
    const answer = { alert: watch.alert.id, action: 'silence', resume: true };
    assert.equal((await hub.call('/api/printers/sim/watch', { cookie: viewer, body: answer })).status, 403);
    assert.equal((await hub.call('/api/printers/sim/watch', { cookie: operator, body: answer })).status, 200);
    assert.deepEqual((await until(async () => { const p = await sim(); return p.status === 'printing' && p; }, 'resuming')).watch, { state: 'blind', reason: 'silenced' });
    assert.ok(!(await bell(hub.admin)).includes('print.failure'), 'answered, so archived');

    const [job] = (await get('/api/jobs')).data;
    const { alerts } = (await get(`/api/jobs/${job.id}/attempt`)).data;
    assert.deepEqual([alerts.at(-1).level, alerts.at(-1).pause, alerts.at(-1).answer, alerts.at(-1).answeredBy], ['failure', 'done', 'silence', 'operator']);
    assert.equal(await status2(`/api/jobs/${job.id}/failures/${alerts[0].id}`, hub.admin), 200);
    assert.ok((await get('/api/storage')).data.failures.bytes > 0);

    // Turning it off mid-print takes it off the screen.
    await turnOn(hub.admin, null);
    assert.equal((await sim()).watch, undefined);
  } finally { await hub.stop(); await detector.stop(); }
});
