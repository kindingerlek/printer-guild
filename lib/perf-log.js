// Recordings of the G-code preview, sent by development builds (frontend/gcode/perf).
const fs = require('node:fs');
const path = require('node:path');

const KEPT = 40;

function savePerf(dataDir, recording) {
  if (!Array.isArray(recording.frames) || !Array.isArray(recording.draws))
    throw Object.assign(new Error('Not a recording'), { status: 400 });
  const dir = path.join(dataDir, 'perf');
  fs.mkdirSync(dir, { recursive: true });
  const variant = String(recording.variant).replace(/[^a-z]/g, '').slice(0, 20);
  fs.writeFileSync(path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${variant}.json`), JSON.stringify(recording), { mode: 0o600 });
  const old = fs.readdirSync(dir).filter((name) => name.endsWith('.json')).sort().slice(0, -KEPT);
  for (const name of old) fs.rmSync(path.join(dir, name));
}

module.exports = { savePerf };
