// Collects the licenses of the packages bundled into the browser app: minifying
// drops most notices, and they have to come with every copy.
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const build = path.join(root, 'public/build');
const packages = new Set();
for (const name of ['fork.meta.json', 'gcode-worker.meta.json', 'editor.meta.json', 'icons.meta.json']) {
  const file = path.join(build, name);
  const { outputs } = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const { inputs } of Object.values(outputs))
    for (const input of Object.keys(inputs)) {
      const found = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input);
      if (found) packages.add(found[1]);
    }
  fs.rmSync(file);
}
const notices = [...packages].sort().map((dir) => {
  const { name, version, license } = JSON.parse(fs.readFileSync(path.join(root, dir, 'package.json'), 'utf8'));
  const files = fs.readdirSync(path.join(root, dir)).filter((file) => /^(licen[cs]e|copying|notice)/i.test(file)).sort();
  if (!files.length) throw new Error(`${name} has no license file to include`);
  const text = files.map((file) => fs.readFileSync(path.join(root, dir, file), 'utf8').trim()).join('\n\n');
  return `${name} ${version} (${license})\n\n${text}\n`;
});
fs.writeFileSync(path.join(build, 'licenses.txt'), `Software included in Printer Guild's browser app.\n\n${notices.join(`\n${'-'.repeat(72)}\n\n`)}`);
