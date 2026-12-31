// The installer, with a pretend docker: what it leaves out, and that the hub starts anyway.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const GB = 1024 ** 3;

// Writes down every docker command, and answers those the installer reads.
const DOCKER = `#!/bin/sh
echo "$*" >> "$CALLS"
case "$*" in
  "info --format"*) echo "$MEMORY" ;;
  "container inspect printer-hub") exit 1 ;;
  "compose pull detector") [ -z "$NO_DETECTOR" ] || exit 1 ;;
  "image inspect"*) [ -n "$HAS_IMAGE" ] || exit 1 ;;
  "compose config --images") echo ghcr.io/thespaghettidetective/obico-ml-api-cpu:1 ;;
  "compose config --services") printf 'printer-guild\\nslicer\\ndetector\\n' ;;
  "inspect --format"*) echo healthy ;;
esac
exit 0
`;

function install({ memory = 8 * GB, machine = 'x86_64', env = {}, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'install-')) } = {}) {
  const bin = path.join(dir, 'bin'), calls = path.join(dir, 'calls');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(calls, '');
  fs.writeFileSync(path.join(bin, 'docker'), DOCKER, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'uname'), `#!/bin/sh\necho ${machine}\n`, { mode: 0o755 });
  const result = spawnSync('sh', [path.join(ROOT, 'install.sh')], {
    encoding: 'utf8', timeout: 20000,
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: dir, CALLS: calls, MEMORY: String(memory), PRINTER_GUILD_DIR: path.join(dir, 'hub'), PRINTER_GUILD_RAW: `file://${ROOT}`, ...env },
  });
  const file = path.join(dir, 'hub', 'docker-compose.override.yml');
  return {
    dir, out: result.stdout, calls: fs.readFileSync(calls, 'utf8').split('\n'),
    override: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null,
    ok: result.status === 0 && result.stdout.includes('Printer Guild is running'),
  };
}
const clean = (...runs) => runs.forEach(({ dir }) => fs.rmSync(dir, { recursive: true, force: true }));

test('everything goes in on a PC with memory to spare, also one sold with 2 GB', () => {
  for (const memory of [8 * GB, 1.8 * GB]) {
    const run = install({ memory });
    assert.ok(run.ok, run.out);
    assert.equal(run.override, null);
    assert.ok(run.calls.includes('compose pull detector') && run.calls.includes('compose pull printer-guild slicer'));
    clean(run);
  }
});

test('with little memory the detector is left out, said, and stopped if it was there', () => {
  const run = install({ memory: GB });
  assert.ok(run.ok, run.out);
  assert.match(run.out, /1024 MB of memory.*left out/);
  assert.match(run.override, /detector:\n {4}profiles: \["no-detector"\]/);
  assert.doesNotMatch(run.override, /slicer/i);
  assert.ok(!run.calls.includes('compose pull detector') && run.calls.includes('rm -f printer-guild-detector'));
  const more = install({ dir: run.dir });
  assert.equal(more.override, null, 'back once there is memory');
  clean(run);
});

test('ARM and little memory leave out both', () => {
  const run = install({ memory: GB, machine: 'aarch64' });
  assert.ok(run.ok, run.out);
  assert.match(run.override, /no-slicer[\s\S]*no-detector[\s\S]*SLICER_DEFAULT_URL: ""\n {6}DETECTOR_URL: "\$\{DETECTOR_URL:-\}"\n$/);
  const arm = install({ machine: 'aarch64' });
  assert.match(arm.override, /no-slicer/);
  assert.doesNotMatch(arm.override, /detector/i);
  clean(run, arm);
});

test('a detector that can’t be downloaded doesn’t stop the hub', () => {
  const run = install({ env: { NO_DETECTOR: '1' } });
  assert.ok(run.ok, run.out);
  assert.match(run.out, /couldn't be downloaded/);
  assert.match(run.override, /no-detector/);
  const kept = install({ env: { NO_DETECTOR: '1', HAS_IMAGE: '1' } });
  assert.ok(kept.ok, kept.out);
  assert.equal(kept.override, null);
  clean(run, kept);
});
