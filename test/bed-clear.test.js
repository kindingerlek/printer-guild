// After a finished print, the next start needs a yes that the bed is clear, and
// the hub clears the printer's finished-print notice before starting.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startHub } = require('./start-hub');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FILE = 'calibration_cube.gcode';

async function hubWith(t, printer) {
  const hub = await startHub({ pollIntervalMs: 200, printers: [{ id: 'sim', name: 'Sim', type: 'mock', multiColor: true, ...printer }] });
  t.after(() => hub.stop());
  const call = (path, body) => hub.call(path, { cookie: hub.admin, body });
  const state = async () => (await call('/api/printers')).data[0];
  const until = async (...wanted) => {
    let now;
    for (let i = 0; i < 100; i++, await sleep(100)) if (wanted.includes((now = await state())?.status)) return now;
    throw new Error(`still ${now?.status}`);
  };
  const roll = (await call('/api/spools', { printerId: 'sim', slot: 0, material: 'PLA' })).data;
  const start = (more) => call('/api/printers/sim/print', { file: FILE, mapping: { 0: 0 }, confirmedRolls: { 0: roll.id }, ...more });
  const options = async () => (await call(`/api/printers/sim/print-options?file=${FILE}`)).data;
  return { state, until, start, options };
}

test('a printer with a finished print starts only once the bed is said to be clear', async (t) => {
  // Already printing and fast, so it finishes within a tick or two.
  const { state, until, start, options } = await hubWith(t, { startPrinting: true, speed: 500 });
  await until('completed');
  assert.equal((await options()).finished, true);
  for (const more of [{}, { bedClear: false }, { bedClear: 'yes' }]) {
    const refused = await start(more);
    assert.equal(refused.status, 400);
    assert.match(refused.data.error, /bed is clear/);
  }
  assert.equal((await start({ bedClear: true, confirmedRolls: { 0: 'old' } })).status, 400);
  assert.equal((await state()).status, 'completed', 'a start turned down clears nothing');

  const ok = await start({ bedClear: true });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal((await until('preparing', 'heating', 'printing')).job.file, FILE);
});

test('a printer that is ready needs no answer about the bed', async (t) => {
  const { until, start, options } = await hubWith(t);
  await until('idle');
  assert.equal((await options()).finished, false);
  const ok = await start();
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
});
