// What a sliced file says about itself, and what the Kobra X needs added to it.
// Also used by the hub for files PancakeSlicer sliced.
const fs = require('node:fs');
const { usedColors } = require('./colors');

function rgbFromHex(hex) {
  const m = /^#?([0-9a-f]{6})/i.exec(String(hex || ''));
  if (!m) return [128, 128, 128];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Reads the stats Orca writes into the G-code header/footer.
function gcodeStats(file) {
  const fd = fs.openSync(file, 'r');
  const size = fs.fstatSync(fd).size;
  const read = (pos, len) => { const b = Buffer.alloc(Math.min(len, size)); fs.readSync(fd, b, 0, b.length, pos); return b.toString('latin1'); };
  const text = read(0, 64 * 1024) + '\n' + read(Math.max(0, size - 256 * 1024), 256 * 1024);
  fs.closeSync(fd);
  const pick = (re) => (text.match(re) || [])[1]?.trim() || null;
  return {
    grams: Number(pick(/; total filament used \[g\] = ([\d.]+)/)) || null,
    time: pick(/; estimated printing time \(normal mode\) = (.+)/),
    layers: Number(pick(/; total layer(?:s count| number)\s*[:=]\s*(\d+)/)) || null,
    material: pick(/; filament_type = (.+)/),
    color: pick(/; filament_colour = (.+)/),
    gramsPerFilament: pick(/; filament used \[g\] = (.+)/),
    layerHeight: Number(pick(/; layer_height = ([\d.]+)/)) || null,
    bedType: pick(/; curr_bed_type = (.+)/),
    bedTemp: Number(pick(/; first_layer_bed_temperature = (\d+)/)) || 0,
    nozzleTemp: Number(pick(/; first_layer_temperature = (\d+)/)) || 0,
  };
}

// Anycubic Slicer Next writes a "; paint_info" line that the Kobra X reads to
// report a file's colors; Orca doesn't, so add an equivalent one.
function injectPaintInfo(file, stats) {
  const info = usedColors(stats).map((c) => ({
    paint_index: c.index,
    paint_color: rgbFromHex(c.color),
    material_type: c.material,
    filament_used: c.grams,
  }));
  const line = `; paint_info = ${JSON.stringify(info)}\n`;
  const data = fs.readFileSync(file);
  const marker = data.indexOf('; HEADER_BLOCK_END');
  const at = marker >= 0 ? marker : 0;
  fs.writeFileSync(file, Buffer.concat([data.subarray(0, at), Buffer.from(line), data.subarray(at)]));
}

module.exports = { gcodeStats, injectPaintInfo };
