// Files that are versions of the same thing become one, and a version goes back
// to being a file. Both build new copies first and only then save the library, so
// an interruption leaves everything as it was. `origin` keeps, on a version that
// was a file, what that file had: its name, tags and test mark, and in `from`
// the id and version others knew it by.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const failure = (message, status) => Object.assign(new Error(message), { status });
const unique = (list) => [...new Set(list)];
const without = (entry, ...keys) => Object.fromEntries(Object.entries(entry).filter(([key]) => !keys.includes(key)));

// Takes no more space until the original goes. Not every disk can link.
function copyFile(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    fs.linkSync(from, to);
  } catch {
    fs.copyFileSync(from, to);
  }
}
function copyVersion(library, id, entry, toId, toVersion, name) {
  if (entry.removedAt) return;
  const from = library.versionDir(id, entry.version), to = library.versionDir(toId, toVersion);
  if (!fs.existsSync(path.join(from, entry.name))) throw failure(`${entry.name} is missing from the library's storage`, 404);
  copyFile(path.join(from, entry.name), path.join(to, name));
  if (entry.thumb && fs.existsSync(path.join(from, 'thumb.png'))) copyFile(path.join(from, 'thumb.png'), path.join(to, 'thumb.png'));
}
// Copies on printers by the file's own name, kept as copies of that content.
const sentCopies = (file) => [
  ...(file.sentAs || []),
  ...(file.sentTo || []).map((printerId) => ({ printerId, file: file.name, sha256: file.sha256 })),
];

// Why these files can't be one, or nothing.
function assertAlike(files, placeOf) {
  const same = (read) => new Set(files.map(read)).size === 1;
  if (files.length < 2) throw new Error('Choose at least two files');
  if (files.some((i) => i.hidden || i.fileRemovedAt)) throw new Error('One of the files was removed');
  if (!same((i) => i.kind)) throw new Error('Models and print files can’t be versions of each other');
  if (!same((i) => i.ownerId || '')) throw new Error('Files of different people can’t be joined');
  if (!same(placeOf)) throw new Error('Only files of the same project can be joined');
  if (files.some((i) => i.modelId && !i.linked)) throw new Error('What the hub sliced already follows the versions of its model');
  if (new Set(files.map((i) => i.modelId).filter(Boolean)).size > 1) throw new Error('These print files are linked to different models');
}

// `order` has every version of every file as { id, version }, the oldest first.
// Returns the new entry and where each version went.
function joined(library, order, fileName, now = Date.now()) {
  const files = unique(order.map(({ id }) => id)).map((id) => library.get(id));
  const entries = new Map(files.flatMap((file) => library.versions(file).map((entry) => [`${file.id}:${entry.version}`, { file, entry }])));
  const keys = order.map(({ id, version }) => `${id}:${version}`);
  if (new Set(keys).size !== entries.size || keys.length !== entries.size || keys.some((key) => !entries.has(key)))
    throw failure('These files changed. Refresh and try again.', 409);
  const list = keys.map((key) => entries.get(key)), last = list[list.length - 1];
  if (last.entry.removedAt) throw new Error('The last one no longer has its file. Choose another as the current version.');
  const name = fileName(path.extname(last.entry.name));
  const id = crypto.randomUUID();
  try {
    const versions = list.map(({ file, entry }, index) => {
      const version = index + 1, current = entry === last.entry;
      copyVersion(library, file.id, entry, id, version, current ? name : entry.name);
      const origin = {
        ...(entry.origin || { name: entry.name, ...(file.tags ? { tags: file.tags } : {}), ...(file.test ? { test: true } : {}) }),
        from: { id: file.id, version: entry.version },
      };
      const kept = { ...without(entry, 'current', 'atlas', 'supersededAt'), version, origin };
      if (current) return { ...kept, name };
      // It was in use until now, so the cleanup of replaced versions leaves it.
      if (entry.current) return { ...without(kept, 'unpinnedAt'), pinned: true, supersededAt: now };
      return { ...kept, supersededAt: entry.supersededAt || now };
    });
    const linked = files.find((file) => file.modelId), base = last.file;
    const tags = unique(files.flatMap((file) => file.tags || []));
    const before = unique(files.flatMap((file) => [...library.versions(file).map((entry) => entry.name), ...(file.previousNames || [])]));
    const item = {
      id,
      ...versions.pop(),
      versions,
      addedAt: Math.min(...files.map((file) => file.addedAt)),
      ...(base.ownerId ? { ownerId: base.ownerId } : {}),
      ...(base.hostId ? { hostId: base.hostId } : {}),
      ...(base.folder ? { folder: base.folder } : {}),
      ...(base.test ? { test: true } : {}),
      ...(tags.length ? { tags } : {}),
      // By name it might not find its model any more.
      ...(linked ? { modelId: linked.modelId, linked: 'manual' } : files.every((file) => file.unlinked) ? { unlinked: true } : {}),
      previousNames: before.filter((entry) => entry !== name),
      sentTo: [],
      sentAs: files.flatMap(sentCopies).slice(-50),
    };
    const lastSent = Math.max(0, ...files.map((file) => file.lastSentAt || 0));
    if (lastSent) item.lastSentAt = lastSent;
    return { item, files, moves: list.map(({ file, entry }, index) => ({ id: file.id, version: entry.version, toId: id, toVersion: index + 1 })) };
  } catch (err) {
    fs.rmSync(path.join(library.dir, id), { recursive: true, force: true });
    throw err;
  }
}

// One version as a file again. Returns it, and the entry without that version.
function split(library, item, version, freeName, versionKeys) {
  const all = library.versions(item), entry = all.find((v) => v.version === version);
  if (!entry) throw failure('Unknown version', 404);
  if (all.length < 2) throw new Error('This file has only one version');
  if (entry.removedAt) throw failure('This file was removed', 410);
  const id = crypto.randomUUID(), origin = entry.origin || {};
  const own = without(entry, 'current', 'atlas', 'supersededAt', 'pinned', 'unpinnedAt', 'restoredFrom', 'origin');
  const wasOf = (sent) => sent.sha256 === entry.sha256;
  let rest = { ...item, versions: (item.versions || []).filter((v) => v.version !== version) };
  const sent = sentCopies(item);
  rest.sentAs = sent.filter((copy) => !wasOf(copy) || all.some((v) => v !== entry && v.sha256 === entry.sha256));
  rest.sentTo = [];
  try {
    if (entry.current) {
      // The one before takes its place, under the name given when they were joined.
      const before = rest.versions[rest.versions.length - 1];
      if (before.removedAt) throw new Error('The version before this one no longer has its file');
      const sameType = path.extname(before.name).toLowerCase() === path.extname(item.name).toLowerCase();
      const name = before.origin && sameType ? item.name : before.name;
      if (name !== before.name) copyFile(path.join(library.versionDir(item.id, before.version), before.name), path.join(library.versionDir(item.id, before.version), name));
      rest = {
        ...without(rest, ...versionKeys, 'atlas'),
        ...without(before, 'supersededAt', 'pinned', 'unpinnedAt'),
        name,
        versions: rest.versions.slice(0, -1),
        previousNames: unique([...(item.previousNames || []), item.name, before.name]).filter((n) => n !== name),
      };
    }
    const name = freeName(origin.name || entry.name, rest);
    copyVersion(library, item.id, entry, id, 1, name);
    const file = {
      id,
      ...own,
      name,
      version: 1,
      addedAt: entry.versionAt,
      ...(item.ownerId ? { ownerId: item.ownerId } : {}),
      ...(item.hostId ? { hostId: item.hostId } : {}),
      ...(item.folder ? { folder: item.folder } : {}),
      ...((entry.origin ? origin.test : item.test) ? { test: true } : {}),
      ...((entry.origin ? origin.tags : item.tags)?.length ? { tags: [...(entry.origin ? origin.tags : item.tags)] } : {}),
      ...(item.modelId ? { modelId: item.modelId, linked: item.linked } : item.unlinked ? { unlinked: true } : {}),
      ...(name === entry.name ? {} : { previousNames: [entry.name] }),
      sentTo: [],
      sentAs: sent.filter(wasOf),
    };
    return { file, rest, entry, moves: [{ id: item.id, version, toId: id, toVersion: 1 }] };
  } catch (err) {
    fs.rmSync(path.join(library.dir, id), { recursive: true, force: true });
    throw err;
  }
}

module.exports = { assertAlike, joined, split };
