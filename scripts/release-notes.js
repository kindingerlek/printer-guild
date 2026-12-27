// Prints a version's section of CHANGELOG.md as the text of its GitHub release:
//   node scripts/release-notes.js v0.30.0
// Fails when the version has no section, so a tag can't go out without one.
const fs = require('node:fs');
const path = require('node:path');

const REPO = 'https://github.com/kindingerlek/printer-guild';
const TAG = /^v\d+\.\d+\.\d+(-\d+)?$/;

// The lines under "## <version> — <date>", up to the next version.
function section(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith('## ') && line.slice(3).split(' ')[0] === version);
  if (start < 0) return null;
  const length = lines.slice(start + 1).findIndex((line) => line.startsWith('## '));
  return lines.slice(start + 1, length < 0 ? undefined : start + 1 + length).join('\n').trim() || null;
}

// GitHub shows every line break of a release's text, so wrapped lines are joined.
function unwrap(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const starts = !line.trim() || /^\s*([-*]|\d+\.)\s|^#/.test(line);
    const previous = out.at(-1);
    if (starts || !previous || previous.startsWith('#')) out.push(line);
    else out[out.length - 1] = `${previous} ${line.trim()}`;
  }
  return out.join('\n');
}

function releaseNotes(changelog, tag) {
  if (!TAG.test(tag)) throw new Error(`${tag} isn't a version tag such as v0.30.0 or v0.30.0-1`);
  const version = tag.slice(1);
  // v0.31.0-1 can have a section of its own, or use the one of 0.31.0.
  const text = section(changelog, version) || section(changelog, version.split('-')[0]);
  if (!text) throw new Error(`CHANGELOG.md has nothing under "## ${version}"`);
  // Links to files of the repository only work there: point them at the tag.
  return `${unwrap(text).replace(/\]\((?![a-z]+:|#)/gi, `](${REPO}/blob/${tag}/`)}\n`;
}

module.exports = { releaseNotes };

if (require.main === module) {
  try {
    const changelog = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
    process.stdout.write(releaseNotes(changelog, process.argv[2] || ''));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
