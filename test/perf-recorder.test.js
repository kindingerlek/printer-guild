// The G-code preview's recorder is only for development.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { options } = require('../scripts/build-app');
const { startHub } = require('./start-hub');

const recording = { variant: 'now', frames: [0, 16], draws: [] };

test('only a build for development has the recorder', async () => {
  const has = async (devTools) => {
    const { outputFiles } = await esbuild.build({ ...options(devTools), write: false });
    return ['/api/dev/perf', 'EXT_disjoint_timer_query', 'Gravador de desempenho', 'turn right after the details'].map((text) => outputFiles[0].text.includes(text));
  };
  assert.deepEqual(await has(false), [false, false, false, false]);
  assert.deepEqual(await has(true), [true, true, true, true]);
});

test('a hub in development keeps recordings from people signed in', async () => {
  const hub = await startHub({ env: { NODE_ENV: 'development' } });
  try {
    assert.equal((await hub.call('/api/dev/perf', { body: recording })).status, 401);
    assert.equal((await hub.call('/api/dev/perf', { body: { variant: '../x' }, cookie: hub.admin })).status, 400);
    assert.equal((await hub.call('/api/dev/perf', { body: { ...recording, variant: '../x' }, cookie: hub.admin })).status, 200);
    const dir = path.join(hub.dir, 'data/perf');
    const [name, ...others] = fs.readdirSync(dir);
    assert.equal(others.length, 0);
    assert.match(name, /-x\.json$/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')).frames, [0, 16]);
  } finally {
    await hub.stop();
  }
});

test('other hubs refuse recordings', async () => {
  const hub = await startHub({ env: { NODE_ENV: 'production', HUB_BRANCH: '', HUB_WORKTREE: '' } });
  try {
    assert.notEqual((await hub.call('/api/dev/perf', { body: recording, cookie: hub.admin })).status, 200);
    assert.equal(fs.existsSync(path.join(hub.dir, 'data/perf')), false);
  } finally {
    await hub.stop();
  }
});
