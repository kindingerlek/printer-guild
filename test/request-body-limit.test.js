// What the hub accepts is limited, answered with a reason and never piles up in memory.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { startHub } = require('./start-hub');
const { bundle } = require('./frontend-bundle');

const MB = 1024 * 1024;
const TOO_LARGE = 'This file is larger than the hub accepts for review';
const stored = (hub) => fs.readdirSync(path.join(hub.dir, 'data', 'request-files')).length;

// Sends `mb` MB in pieces. Without `length` the hub can't know the size beforehand.
function send(hub, method, url, mb, { length = false, form = false, agent, type = 'application/json' } = {}) {
  const start = Buffer.from(form ? '--x\r\nContent-Disposition: form-data; name="title"\r\n\r\nBig\r\n--x\r\nContent-Disposition: form-data; name="file"; filename="a.gcode"\r\n\r\n' : '');
  const end = Buffer.from(form ? '\r\n--x--\r\n' : '');
  return new Promise((resolve, reject) => {
    const req = http.request(hub.base + url, {
      method, agent,
      headers: {
        Origin: hub.base, Cookie: hub.admin, 'Content-Type': form ? 'multipart/form-data; boundary=x' : type,
        ...(length ? { 'Content-Length': start.length + mb * MB + end.length } : {}),
      },
    });
    req.on('error', reject);
    req.on('response', async (res) => {
      let text = '';
      for await (const chunk of res) text += chunk;
      resolve({ status: res.statusCode, data: JSON.parse(text) });
    });
    const piece = Buffer.alloc(MB, 65);
    let left = mb;
    const next = () => {
      while (left-- > 0) if (!req.write(piece)) return req.once('drain', next);
      req.end(end);
    };
    req.write(start);
    next();
  });
}

test('a request’s file can have up to 100 MB; a larger one gets 413 and leaves nothing', async (t) => {
  const hub = await startHub();
  t.after(() => hub.stop());
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  t.after(() => agent.destroy());
  const small = { fileName: 'part.gcode', file: Buffer.from('G1 X1\n') };
  const { status, data } = await hub.call('/api/print-requests', { cookie: hub.admin, body: { title: 'Part', ...small } });
  assert.equal(status, 201);
  const file = `/api/print-requests/${data.id}/file`;
  for (const [method, url] of [['POST', '/api/print-requests'], ['PUT', file]])
    for (const length of [true, false])
      assert.deepEqual(await send(hub, method, url, 140, { length, form: true, agent }), { status: 413, data: { error: TOO_LARGE } }, `${method}, length ${length}`);
  assert.equal((await hub.call('/api/print-requests', { cookie: hub.admin })).data.length, 1);
  assert.equal(stored(hub), 1);
  assert.equal((await send(hub, 'POST', '/api/print-requests', 100, { form: true, agent })).status, 201);
  assert.equal(stored(hub), 2);
  // Refused for another reason once its file is in: the file goes too.
  assert.equal((await hub.call('/api/print-requests', { cookie: hub.admin, body: { title: ' ', fileName: 'b.gcode', file: Buffer.from('G1 X2') } })).status, 400);
  assert.equal(stored(hub), 2);
});

test('a request’s file comes back as it was sent, also in part', async (t) => {
  const hub = await startHub();
  t.after(() => hub.stop());
  const { data } = await hub.call('/api/print-requests', { cookie: hub.admin, body: { title: 'Peça', fileName: 'peça "1".gcode', file: Buffer.from('G1 X1 é\n') } });
  assert.equal(data.fileName, 'peça "1".gcode');
  const get = (headers = {}) => fetch(`${hub.base}/api/print-requests/${data.id}/file?version=1`, { headers: { Cookie: hub.admin, ...headers } });
  const whole = await get();
  assert.deepEqual([await whole.text(), whole.headers.get('cache-control')], ['G1 X1 é\n', 'no-store']);
  assert.equal(await (await get({ Range: 'bytes=0-1' })).text(), 'G1');
});

test('other bodies over their limit get 413 too, also before signing in', async (t) => {
  const hub = await startHub();
  t.after(() => hub.stop());
  const big = 'That’s too much to send at once';
  assert.deepEqual(await send({ ...hub, admin: '' }, 'POST', '/api/auth/login', 1), { status: 413, data: { error: big } });
  assert.deepEqual(await send(hub, 'POST', '/api/print-requests', 1), { status: 413, data: { error: big } });
  assert.deepEqual(await send(hub, 'POST', '/api/photos', 20), { status: 413, data: { error: 'Attachments can be up to 10 MB' } });
  const model = await (await fetch(`${hub.base}/api/library?name=a.stl${await hub.into(hub.admin)}`, { method: 'POST', body: 'solid a', headers: { Origin: hub.base, Cookie: hub.admin } })).json();
  assert.deepEqual(await send(hub, 'POST', `/api/library/${model.id}/thumb`, 6), { status: 413, data: { error: 'Preview is too large' } });
  assert.equal((await hub.call('/api/health')).status, 200);
});

test('the browser refuses a file over 100 MB before sending it, and sends others as a form', async () => {
  const { requestBody, i18n } = bundle(`
    export { requestBody } from './frontend/library/RequestFromLibrary';
    export { default as i18n } from './frontend/i18n';
  `);
  i18n.changeLanguage('en');
  assert.throws(() => requestBody({}, { name: 'part.gcode', size: 100 * MB + 1 }, ''), { message: 'Files over 100 MB can’t be sent for review' });
  const form = requestBody({ version: 2, photos: ['a'] }, new File(['G1'], 'part.gcode'), '');
  assert.deepEqual([form.get('version'), form.get('photos'), form.get('file').name], ['2', '["a"]', 'part.gcode']);
});
