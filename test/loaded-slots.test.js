// Where the slots of the print dialog come from: the printer, what it last said, or the saved rolls.
const test = require('node:test');
const assert = require('node:assert/strict');
const { AnycubicDriver } = require('../drivers/anycubic');

function printer(box) {
  const d = new AnycubicDriver({ id: 'k', name: 'Kobra X', type: 'anycubic', host: 'unused' }, {});
  d.onMessage('a/multiColorBox/report', Buffer.from(JSON.stringify({ type: 'multiColorBox', action: 'getInfo', data: { multi_color_box: [{ slots: [{ index: 0, type: 'PLA', color: [1, 2, 3], status: 5 }] }] } })));
  const sent = [];
  d.request = async (type, action) => {
    sent.push(`${type}:${action}`);
    if (type === 'multiColorBox') return box();
    return { data: { file_details: { paint_infos: [{ paint_index: 0, paint_color: [1, 2, 3], material_type: 'PLA' }] } } };
  };
  d.fileRecord = async () => ({});
  return { d, sent };
}
const silent = () => Promise.reject(new Error('Printer did not respond'));

test('an Anycubic says what is loaded now', async () => {
  const { d } = printer(() => ({ data: { multi_color_box: [{ slots: [{ index: 0, type: 'PETG', color: [9, 9, 9], status: 5 }] }] } }));
  const options = await d.printOptions('a.gcode');
  assert.deepEqual([options.reported, options.slots], [true, [{ index: 0, type: 'PETG', color: [9, 9, 9], ready: true }]]);
});

test('without an answer it shows what it last said, but never starts from that', async () => {
  const { d, sent } = printer(silent);
  const options = await d.printOptions('a.gcode');
  assert.deepEqual([options.reported, options.slots, options.colors[0].slot], [false, [{ index: 0, type: 'PLA', color: [1, 2, 3], ready: true }], 0]);
  await assert.rejects(d.startPrint('a.gcode', { mapping: { 0: 0 } }), /did not respond/);
  assert.ok(!sent.includes('print:start'));
});
