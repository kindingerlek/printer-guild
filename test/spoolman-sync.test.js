const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SpoolmanSync } = require('../lib/spoolman-sync');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// A busy machine runs timers late, so wait for what should happen, not for a time.
const until = async (check, what) => {
  for (const end = Date.now() + 5000; !check(); await pause(5)) assert.ok(Date.now() < end, `never happened: ${what}`);
};
class FakeSocket {
  static sockets = [];
  constructor(url) { this.url = url; FakeSocket.sockets.push(this); }
  open() { this.onopen?.(); }
  message(data) { this.onmessage?.({ data: JSON.stringify(data) }); }
  send(data) { this.sent = data; }
  close() { this.onclose?.(); }
}

test('websocket events invalidate once, reconnect refreshes, and polling covers outages', async () => {
  FakeSocket.sockets = [];
  let refreshes = 0, notifications = 0;
  const sync = new SpoolmanSync({ client: { url: new URL('https://example.test/spoolman') }, refresh: async () => { refreshes++; }, notify: () => { notifications++; }, WebSocketImpl: FakeSocket, pollMs: 500, debounceMs: 5, reconnectMs: 10 });
  try {
    sync.start();
    const first = FakeSocket.sockets[0];
    assert.equal(first.url, 'wss://example.test/spoolman/api/v1/');
    first.open();
    await until(() => refreshes, 'first refresh');
    await pause(20);
    assert.equal(refreshes, 1);
    first.message({ resource: 'spool', type: 'updated' });
    first.message({ resource: 'filament', type: 'updated' });
    first.message({ status: 'healthy' });
    await until(() => refreshes >= 2, 'refresh after messages');
    await pause(20);
    assert.equal(refreshes, 2, 'burst is coalesced');
    first.close();
    await until(() => FakeSocket.sockets[1], 'reconnection');
    FakeSocket.sockets[1].open();
    await until(() => refreshes >= 3 && notifications === refreshes, 'reconnect or fallback rereads data');
    assert.equal(notifications, refreshes);
  } finally { sync.stop(); }
  const before = refreshes;
  await pause(80);
  assert.equal(refreshes, before, 'stop clears timers');
});

test('an event during an in-flight refresh is reread without overlapping requests', async () => {
  let count = 0, inFlight = 0, max = 0, release;
  const sync = new SpoolmanSync({ client: { url: new URL('http://example.test') }, refresh: async () => {
    count++; inFlight++; max = Math.max(max, inFlight);
    if (count === 1) await new Promise((resolve) => { release = resolve; });
    inFlight--;
  }, notify: () => {}, WebSocketImpl: null, pollMs: 10000, debounceMs: 1 });
  try {
    sync.start(); await until(() => release, 'first refresh');
    sync.invalidate(); sync.invalidate();
    release(); await until(() => count >= 2, 'second refresh'); await pause(20);
    assert.equal(count, 2);
    assert.equal(max, 1);
  } finally { sync.stop(); }
});

test('polling refreshes when websocket is unavailable', async () => {
  let count = 0;
  const sync = new SpoolmanSync({ client: { url: new URL('http://example.test') }, refresh: async () => { count++; }, notify: () => {}, WebSocketImpl: null, pollMs: 20, debounceMs: 1 });
  try { sync.start(); await until(() => count >= 2, 'refresh by polling'); } finally { sync.stop(); }
});
