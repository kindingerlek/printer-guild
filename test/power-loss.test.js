// A printer that loses power says nothing: the plug's report or the silence tells.
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const mqtt = require('mqtt');
const mqttPacket = require('mqtt-packet');
const { PrinterDriver } = require('../drivers/base');
const { AnycubicDriver } = require('../drivers/anycubic');
const { startHub } = require('./start-hub');
const { until } = require('./fake-broker');

test('a plug reported off takes the printer offline, until it answers again', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 });
  const d = new PrinterDriver({ id: 'p', type: 'mock' });
  const answer = () => d.update({ online: true, status: 'idle' });
  answer();
  d.powered(false);
  assert.deepEqual([d.state.online, d.state.status], [false, 'offline']);
  answer();
  assert.equal(d.state.online, false, 'an answer that was on its way');
  d.powered(true);
  answer();
  assert.equal(d.state.online, true);
  d.powered(false);
  t.mock.timers.tick(10000);
  answer();
  assert.equal(d.state.online, true, 'the report was wrong');
});

test('an Anycubic that goes silent is offline', { timeout: 20000 }, async (t) => {
  let silent = false;
  const sockets = [];
  const server = net.createServer((sock) => {
    sockets.push(sock);
    sock.on('error', () => {});
    const parser = mqttPacket.parser({ protocolVersion: 4 });
    const send = (packet) => !silent && sock.write(mqttPacket.generate(packet));
    parser.on('packet', (p) => {
      if (p.cmd === 'connect') send({ cmd: 'connack', returnCode: 0, sessionPresent: false });
      if (p.cmd === 'subscribe') send({ cmd: 'suback', messageId: p.messageId, granted: [0] });
      if (p.cmd === 'pingreq') send({ cmd: 'pingresp' });
    });
    sock.on('data', (data) => parser.parse(data));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  // Without the printer's TLS.
  const connectBroker = (opts) => mqtt.connect({ ...opts, protocol: 'mqtt', port: server.address().port, cert: undefined, key: undefined });
  const d = new AnycubicDriver({ id: 'k', type: 'anycubic', host: '127.0.0.1' }, { keepalive: 1, connectBroker });
  t.after(async () => {
    await d.stop();
    for (const sock of sockets) sock.destroy();
    server.close();
  });
  d.stopped = false;
  d.hs = { brokerHost: '127.0.0.1', brokerPort: 1, modelId: 'm', deviceId: 'd', modelName: 'Kobra X' };
  d.open();
  await until(() => d.state.online);
  await new Promise((resolve) => setTimeout(resolve, 2500));
  assert.equal(d.state.online, true, 'it still answers pings');
  silent = true;
  await until(() => !d.state.online);
  assert.equal(d.state.status, 'offline');
});

test('the hub refuses to print once the plug is off', async () => {
  const hub = await startHub();
  try {
    const cookie = hub.admin;
    const state = async () => (await hub.call('/api/printers', { cookie })).data.find((p) => p.id === 'sim');
    for (let i = 0; i < 50 && !(await state()).online; i++) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal((await state()).online, true);
    const saved = await hub.call('/api/home-assistant/actions', {
      cookie, method: 'PUT',
      body: { power: { sim: { via: 'webhook', target: 'http://127.0.0.1:9/api/webhook/secret-id-0123456789', state: { via: 'webhook' } } }, automations: [] },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    const { token } = saved.data.power.sim.state;
    const hook = await fetch(`${hub.base}/api/hooks/power/${token}`, { method: 'POST', body: JSON.stringify({ state: 'off' }), headers: { 'Content-Type': 'application/json' } });
    assert.ok(hook.ok, String(hook.status));
    const off = await state();
    assert.deepEqual([off.online, off.status], [false, 'offline']);
    const print = await hub.call('/api/printers/sim/print', { cookie, body: { file: 'a.gcode' } });
    assert.ok(print.status >= 400, String(print.status));
    assert.match(print.data.error, /offline|online|ready/i);
  } finally { await hub.stop(); }
});
