const test = require('node:test');
const assert = require('node:assert/strict');
const { startHub } = require('./start-hub');

test('development worktrees keep separate sessions on the same host', async () => {
  const first = await startHub({ env: { NODE_ENV: 'development' } });
  const second = await startHub({ env: { NODE_ENV: 'production', HUB_WORKTREE: 'other' } });
  try {
    assert.notEqual(first.admin.split('=')[0], second.admin.split('=')[0]);
    const cookies = `${first.admin}; ${second.admin}`;
    assert.equal((await first.call('/api/printers', { cookie: cookies })).status, 200);
    assert.equal((await second.call('/api/printers', { cookie: cookies })).status, 200);
    await first.call('/api/auth/logout', { method: 'POST', cookie: cookies });
    assert.equal((await second.call('/api/printers', { cookie: cookies })).status, 200);
  } finally {
    await first.stop();
    await second.stop();
  }
});

test('production keeps its existing session cookie name', async () => {
  const hub = await startHub({ env: { NODE_ENV: 'production', HUB_WORKTREE: '' } });
  try {
    assert.match(hub.admin, /^hub_session=/);
  } finally {
    await hub.stop();
  }
});
