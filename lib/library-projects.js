// Projects keep a library's files together: a model, its print files and its
// tests. They're marked folders. Plain folders only hold folders and projects.
const inside = (folder, parent) => folder === parent || !!folder?.startsWith(`${parent}/`);
const parentOf = (folder) => folder.split('/').slice(0, -1).join('/');
const stem = (name) => String(name).replace(/\.gcode\.3mf$/i, '').replace(/\.[^.]+$/, '');
const plain = (text) => text.normalize('NFC').toLowerCase().replace(/[\s_-]/g, '');

// How much of a file's name another name takes up, from its start, or 0 if it
// doesn't begin with it. Case, spaces, _ and - don't count, but the name has to
// end there: "part2.gcode" isn't of "part.stl".
function nameMatch(fileName, name) {
  const wanted = plain(name);
  if (!wanted) return 0;
  const text = stem(fileName).normalize('NFC').toLowerCase();
  let found = '', at = 0;
  for (; at < text.length && found.length < wanted.length; at += 1) if (!/[\s_-]/.test(text[at])) found += text[at];
  if (found !== wanted || /[\p{L}\p{N}]/u.test(text[at] || '')) return 0;
  return wanted.length;
}

// The entries whose name a file starts with: only the longest, several if they tie.
function bestMatches(fileName, entries, nameOf) {
  let best = 0, found = [];
  for (const entry of entries) {
    const length = nameMatch(fileName, nameOf(entry));
    if (!length || length < best) continue;
    if (length > best) found = [];
    best = length;
    found.push(entry);
  }
  return found;
}

// "Box (2)" when there is a "Box" already.
function freeFolder(name, taken) {
  const known = new Set(taken.map((entry) => entry.toLowerCase()));
  let free = name;
  for (let n = 2; known.has(free.toLowerCase()); n += 1) free = `${name.slice(0, 60 - ` (${n})`.length)} (${n})`;
  return free;
}

// A project's name for a model without one.
const nameFor = (fileName) => {
  const name = stem(fileName).replace(/[\x00-\x1f\\/]/g, ' ').trim().slice(0, 60).trim();
  return !name || name === '.' || name === '..' ? 'Project' : name;
};

module.exports = { inside, parentOf, stem, nameMatch, bestMatches, freeFolder, nameFor };
