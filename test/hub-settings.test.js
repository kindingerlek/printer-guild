// Limits and retention: the environment wins, then what was saved, then the default.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { HubSettings, pushPromptFromEnv } = require('../lib/hub-settings');
const { startHub } = require('./start-hub');

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-settings-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const quiet = () => { const said = []; return { said, warn: (text) => said.push(text) }; };

test('defaults, saved values and the environment, in that order', (t) => {
  const dir = folder(t);
  const first = new HubSettings(dir, { env: { VERSION_RETENTION_DAYS: '' } });
  assert.deepEqual(first.values(), { versionDays: 30, notificationDays: 90, sessionDays: 30, uploadMb: 512, requestMb: 100 });
  first.save({ versionDays: 0, uploadMb: 1000 });
  assert.equal(new HubSettings(dir, { env: {} }).get('versionDays'), 0);
  const fixed = new HubSettings(dir, { env: { VERSION_RETENTION_DAYS: '7' } });
  assert.equal(fixed.get('versionDays'), 7);
  assert.deepEqual([fixed.view().versionDays.managed, fixed.view().uploadMb.managed], [true, false]);
  assert.throws(() => fixed.save({ versionDays: 9 }), { status: 409 });
  fixed.save({ requestMb: 50 });
  assert.equal(new HubSettings(dir, { env: {} }).get('versionDays'), 0, 'what was saved comes back without the variable');
  for (const input of [null, [], { other: 1 }, { versionDays: -1 }, { versionDays: 1.5 }, { versionDays: '3' }, { sessionDays: 0 }, { uploadMb: 2001 }])
    assert.throws(() => first.save(input), { status: 400 });
});

test('a typo or a damaged file never makes the hub delete more', (t) => {
  const dir = folder(t), log = quiet();
  const typo = new HubSettings(dir, { env: { VERSION_RETENTION_DAYS: 'forever', MAX_UPLOAD_MB: '1e9' }, log });
  assert.deepEqual([typo.get('versionDays'), typo.get('uploadMb'), log.said.length], [0, 512, 2]);
  fs.writeFileSync(path.join(dir, 'hub-settings.json'), '{');
  const damaged = new HubSettings(dir, { env: {}, log });
  assert.deepEqual([damaged.get('versionDays'), damaged.get('notificationDays'), damaged.get('sessionDays')], [0, 0, 30]);
});

test('PUSH_PROMPT only turns the question off', () => {
  for (const off of ['false', '0', 'No', 'off']) assert.equal(pushPromptFromEnv({ PUSH_PROMPT: off }), false);
  for (const on of [undefined, '', 'true']) assert.equal(pushPromptFromEnv({ PUSH_PROMPT: on }), true);
});

test('the hub applies them: sign-in, uploads, requests and who may change them', async (t) => {
  const hub = await startHub({ env: { MAX_REQUEST_MB: '1', PUSH_PROMPT: 'false' } });
  t.after(() => hub.stop());
  const me = (cookie) => hub.call('/api/auth/me', { cookie });
  assert.equal((await me('')).data.hub, undefined);
  assert.equal((await me(hub.admin)).data.hub.pushPrompt, false);
  const patch = (body, cookie = hub.admin) => hub.call('/api/hub-settings', { method: 'PATCH', body, cookie });
  assert.equal((await patch({ requestMb: 5 })).status, 409);
  assert.equal((await patch({ versionDays: 0, sessionDays: 7, uploadMb: 1 })).data.versionDays.value, 0);
  assert.equal((await me('')).data.sessionDays, 7);
  assert.equal((await me(hub.admin)).data.hub.settings.versionDays, 0);

  await hub.call('/api/users', { cookie: hub.admin, body: { username: 'bia', password: 'bia-password-1', role: 'member' } });
  const login = await fetch(`${hub.base}/api/auth/login`, { method: 'POST', headers: { Origin: hub.base, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'bia', password: 'bia-password-1' }) });
  assert.match(login.headers.get('set-cookie'), /Max-Age=604800/);
  const bia = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await patch({ versionDays: 1 }, bia)).status, 403);
  assert.equal((await hub.call('/api/hub-settings', { cookie: bia })).status, 403);

  const big = Buffer.alloc(1024 * 1024 + 1, 65);
  const upload = await fetch(`${hub.base}/api/library?name=a.stl`, { method: 'POST', body: big, headers: { Origin: hub.base, Cookie: hub.admin } }).catch(() => null);
  if (upload) assert.equal(upload.ok, false);
  assert.equal((await hub.call('/api/library', { cookie: hub.admin })).data.length, 0);
  assert.equal((await hub.call('/api/print-requests', { cookie: hub.admin, body: { title: 'Big', fileName: 'a.gcode', file: big } })).status, 413);
});
