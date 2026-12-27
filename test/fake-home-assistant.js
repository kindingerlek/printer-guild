// A pretend Home Assistant with one smart plug per printer, for trying the
// power button without a real one. Each plug takes commands by webhook or MQTT
// and reports its state on a retained MQTT topic:
//   POST /api/webhook/<id>-power-simulated   {"action":"power_on"} or {"action":"power_off"}
//   POST /api/webhook/<any other>    an automation: a name with "desk" switches the desk
//                                  lamp, one with "light" the workshop's lights, and the
//                                  rest only get logged. The simulated cameras show both.
//   plugs/<id>/set                 ON or OFF
//   plugs/<id>/state               ON or OFF (published)
//   any other topic                PRESS runs an automation too, called like the topic
//   GET or POST /plugs/<id>        {"state":"on"}: read it, with the room's lights, or flip it like someone at the plug
const http = require('node:http');
const { fakeBroker } = require('./fake-broker');

async function fakeHomeAssistant({ plugs = ['sim'], host = '127.0.0.1', port = 0, mqttPort = 0, successRate = 1, random = Math.random, log = () => {} } = {}) {
  if (typeof successRate !== 'number' || !Number.isFinite(successRate) || successRate < 0 || successRate > 1)
    throw new Error('successRate must be a number between 0 and 1');
  const states = new Map(plugs.map((id) => [id, 'on']));
  const calls = []; // every webhook call that switches a plug: { id, action }
  const automations = []; // the names of the others
  const room = { workshop: true, desk: false }; // the lights around the printers
  const press = (name) => {
    automations.push(name);
    const light = /desk|mesa/i.test(name) ? 'desk' : /light|luz/i.test(name) ? 'workshop' : null;
    if (light) room[light] = !room[light];
    log(`Ran the automation ${JSON.stringify(name)}${light ? `: ${light} lights ${room[light] ? 'on' : 'off'}` : ''}`);
  };
  const set = (id, state) => {
    if (!states.has(id) || !['on', 'off'].includes(state)) return false;
    states.set(id, state);
    log(`Plug ${id} is ${state}`);
    broker.inject(`plugs/${id}/state`, state.toUpperCase(), { retain: true });
    return true;
  };
  const broker = await fakeBroker({
    host,
    port: mqttPort,
    onPublish: (topic, payload) => {
      const id = /^plugs\/([^/]+)\/set$/.exec(topic)?.[1];
      if (id) set(id, payload.toLowerCase());
      else if (payload === 'PRESS') press(topic);
    },
  });
  for (const id of plugs) set(id, 'on');

  const server = http.createServer(async (req, res) => {
    const reply = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    try {
      let text = '';
      for await (const chunk of req) text += chunk;
      const body = text ? JSON.parse(text) : {};
      const { pathname } = new URL(req.url, 'http://x');
      const hook = pathname === '/api/webhook/shared-test-webhook' ? body.printer : /^\/api\/webhook\/(.+)-power-simulated$/.exec(pathname)?.[1];
      if (pathname === '/api/webhook/shared-test-webhook' && req.method === 'POST' && (!states.has(hook) || !['power_on', 'power_off'].includes(body.action)))
        return reply(400, { error: 'Unknown printer or power action' });
      if (hook && req.method === 'POST') {
        calls.push({ id: hook, action: body.action });
        if (random() >= successRate) return reply(503, { error: 'Simulated Home Assistant failure' });
        set(hook, String(body.action).replace('power_', ''));
        return reply(200, {});
      }
      if (req.method === 'POST' && /^\/api\/webhook\/[^/]+$/.test(pathname)) {
        if (random() >= successRate) return reply(503, { error: 'Simulated Home Assistant failure' });
        press(String(body.automation));
        return reply(200, {}); // the real one also accepts webhooks it doesn't know
      }
      const plug = /^\/plugs\/([^/]+)$/.exec(pathname)?.[1];
      if (!states.has(plug)) return reply(404, { error: 'Not found' });
      if (req.method === 'POST' && !set(plug, body.state)) return reply(400, { error: 'Send the state as on or off' });
      return reply(200, { state: states.get(plug), room });
    } catch (err) {
      return reply(400, { error: err.message });
    }
  });
  await new Promise((resolve) => server.listen(port, host, resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    broker, states, calls, automations, room, set,
    close: async () => {
      await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
      await broker.close();
    },
  };
}

module.exports = { fakeHomeAssistant };

// `node test/fake-home-assistant.js ad5m kobrax` runs it on fixed ports (docs/development.md).
if (require.main === module) {
  const plugs = process.argv.slice(2);
  const host = process.env.HOST || '127.0.0.1';
  fakeHomeAssistant({ plugs: plugs.length ? plugs : ['ad5m', 'kobrax'], host, port: 8123, mqttPort: 1883, log: console.log, successRate: process.env.SUCCESS_RATE === undefined ? 1 : Number(process.env.SUCCESS_RATE) }).then(({ states }) =>
    console.log(`Fake Home Assistant on ${host}:8123, MQTT on ${host}:1883, plugs: ${[...states.keys()].join(', ')}`)
  );
}
