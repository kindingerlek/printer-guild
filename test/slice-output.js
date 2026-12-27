// Where a stand-in slicer leaves its G-code: like the real one, in the slice's
// own folder of the hub's data, found from a model it was given.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function sliceOutput(body, content) {
  const input = body.inputs?.[0]?.input || body.input;
  const id = crypto.randomUUID();
  const dir = path.join(input.slice(0, input.lastIndexOf(`${path.sep}library${path.sep}`)), 'slices', id);
  fs.mkdirSync(dir, { recursive: true });
  const output = path.join(dir, 'plate.gcode');
  fs.writeFileSync(output, content);
  return { id, output };
}

module.exports = { sliceOutput };
