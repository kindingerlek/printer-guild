// Projects: where files go, what is linked, who a file is of, and how older libraries move.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { Library, RETENTION_MS } = require('../lib/library');
const { nameMatch } = require('../lib/library-projects');
const { startHub } = require('./start-hub');

const body = (text) => Readable.from([Buffer.from(text)]);
async function local(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-projects-'));
  try {
    const lib = new Library(dir);
    const add = (name, folder, more = {}) =>
      lib.addFromStream(name, body(more.text || `${name} ${folder}`), { ownerId: 'ana', ...(folder ? { folder } : {}), ...more.extra }, more.options);
    const project = (name, owner = 'ana') => lib.addFolder(name, owner, { project: true });
    await run({ lib, add, project, dir });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const now = (lib, item) => lib.get(item.id);

test('a file’s name starts with its model’s, whatever the case and separators, and ends there', () => {
  for (const [file, model] of [
    ['Oval_Magnet_0.2mm_PLA.gcode', 'oval magnet'], ['oval-magnet.gcode', 'OvalMagnet'], ['ovalmagnet_v2.gcode', 'Oval_Magnet'],
    ['Peça (1).gcode', 'peça'], ['box.gcode.3mf', 'box'],
  ]) assert.ok(nameMatch(file, model), `${file} / ${model}`);
  for (const [file, model] of [['part2.gcode', 'part'], ['boxer.gcode', 'box'], ['old_box.gcode', 'box'], ['x.gcode', ' - ']])
    assert.equal(nameMatch(file, model), 0, `${file} / ${model}`);
});

test('folders hold folders and projects, and only projects hold files', () =>
  local(async ({ lib, add, project, dir }) => {
    lib.addFolder('Clients', 'ana');
    project('Clients/Acme/Box');
    assert.throws(() => project('Clients/Acme/Box/Inner'), /inside another project/);
    assert.throws(() => project('Clients'), { status: 409 });
    assert.throws(() => lib.addFolder('Clients/Acme/Box', 'ana'), { status: 409 });
    lib.addFolder('Clients/Acme/Box/Tests', 'ana');
    project('Lid');
    const file = await add('box.stl', 'Clients/Acme/Box/Tests');
    for (const folder of ['Clients', 'Clients/Acme', 'Nowhere']) assert.throws(() => lib.update(file.id, { folder }), /go in a project/);
    assert.throws(() => lib.renameFolder('Clients/Acme/Box', 'Lid/Box', 'ana'), /inside another project/);
    assert.throws(() => lib.renameFolder('Clients', 'Lid/Clients', 'ana'), /inside another project/);
    assert.throws(() => lib.renameFolder('Clients/Acme/Box/Tests', 'Tests', 'ana'), /stay in a project/);
    lib.addFolder('Box', 'ana');
    assert.throws(() => lib.renameFolder('Clients/Acme/Box', 'Box', 'ana'), /can’t become one/);
    assert.equal(now(lib, file).folder, 'Clients/Acme/Box/Tests', 'nothing moved');
    lib.renameFolder('Clients/Acme', 'Acme', 'ana');
    assert.deepEqual([now(lib, file).folder, lib.projects.ana], ['Acme/Box/Tests', ['Acme/Box', 'Lid']]);
    lib.renameFolder('Acme/Box/Tests', 'Lid/Tests', 'ana');
    assert.equal(now(lib, file).folder, 'Lid/Tests');
    // Removing a folder brings its projects up a level.
    lib.removeFolder('Box', 'ana');
    lib.removeFolder('Acme', 'ana');
    assert.deepEqual(new Library(dir).projects.ana, ['Box', 'Lid']);
  }));

test('print files sent from elsewhere are linked by name, also when the model comes later', () =>
  local(async ({ lib, add, project }) => {
    project('A');
    project('B');
    const print = await add('box_lid_0.2mm.gcode', 'A/Prints');
    await add('box_lid.stl', 'B');
    assert.equal(now(lib, print).modelId, undefined, 'only within the project');
    const box = await add('box.stl', 'A');
    assert.deepEqual([now(lib, print).modelId, now(lib, print).linked], [box.id, 'auto']);
    const lid = await add('Box Lid.stl', 'A');
    assert.equal(now(lib, print).modelId, lid.id, 'the longest name wins');
    const twin = await add('box-lid.step', 'A');
    assert.equal(now(lib, print).modelId, undefined, 'a tie links nothing');
    lib.update(print.id, { model: box.id });
    lib.remove(twin.id);
    assert.deepEqual([now(lib, print).modelId, now(lib, print).linked], [box.id, 'manual'], 'what someone chose stays');
    lib.update(print.id, { model: null });
    lib.save();
    assert.equal(now(lib, print).modelId, undefined, 'and so does undoing it');
    lib.update(print.id, { model: lid.id });
    lib.update(print.id, { folder: 'B' });
    assert.notEqual(now(lib, print).modelId, lid.id, 'the link ends with the project');
    assert.throws(() => lib.update(print.id, { model: lid.id }), /same project/);
    // It has versions of its own, and doesn't go with an old version of the model.
    await lib.addVersion(print.id, 'box_lid_0.2mm.gcode', body('; new'), { by: 'ana', base: 1 });
    const sliced = await add('box_sim.gcode', 'A', { extra: { modelId: box.id, modelVersion: 1 } });
    assert.throws(() => lib.update(sliced.id, { model: null }), /sliced elsewhere/);
    lib.update(print.id, { folder: 'A', model: box.id });
    await lib.addVersion(box.id, 'box.stl', body('two'), { by: 'ana', base: 1 });
    lib.purge(undefined, Date.now() + RETENTION_MS + 1000);
    assert.deepEqual([!!now(lib, sliced).fileRemovedAt, !!now(lib, print).fileRemovedAt], [true, false]);
  }));

test('a test marks its print files too', () =>
  local(async ({ lib, add, project }) => {
    project('A');
    const model = await add('fit.stl', 'A'), print = await add('fit_0.2.gcode', 'A');
    assert.equal(lib.isTest(now(lib, print)), false);
    lib.update(model.id, { test: true });
    assert.deepEqual([model, print].map((i) => lib.isTest(now(lib, i))), [true, true]);
    lib.update(model.id, { test: false });
    lib.update(print.id, { test: true });
    assert.deepEqual([model, print].map((i) => lib.isTest(now(lib, i))), [false, true]);
  }));

test('a file sent by a slicer finds its project by name, models first, and never guesses', () =>
  local(async ({ lib, add, project }) => {
    project('Magnets/Oval');
    project('Gear');
    project('Other', 'bia');
    await add('clip.stl', 'Gear/Parts');
    await add('oval.stl', 'Gear');
    await add('hers.stl', 'Other', { extra: { ownerId: 'bia' } });
    const at = (name) => lib.placeByName('ana', name);
    assert.deepEqual(['clip_0.2.gcode', 'gear_x.gcode', 'oval_1.gcode', 'nothing.gcode', 'hers.gcode'].map(at), ['Gear/Parts', 'Gear', 'Gear', '', '']);
    await add('oval.stl', 'Magnets/Oval', { text: 'other' });
    assert.equal(at('oval_1.gcode'), '', 'models of two projects');
    project('Magnets/Gear');
    assert.equal(at('gear_x.gcode'), '', 'two projects of that name');
  }));

const edit = { users: { bia: 'edit' } };
test('files added by a colleague stay theirs until they lose access to the project', () =>
  local(async ({ lib, add, project }) => {
    project('Team');
    project('Private');
    lib.setFolderShares('ana', 'Team', { users: { bia: 'edit', caio: 'use' } });
    const hers = { extra: { ownerId: 'bia', hostId: 'ana' } };
    const file = await add('part.stl', 'Team/Sub', hers);
    const late = await add('late.stl', 'Private', hers);
    assert.deepEqual([now(lib, late).folder, now(lib, late).ownerId], [undefined, 'bia'], 'not where she can’t add');
    assert.deepEqual(['ana', 'bia', 'caio', 'dora'].map((u) => lib.access(now(lib, file), u)), ['edit', 'owner', 'use', null]);
    assert.ok(lib.usage('bia') > 0 && lib.usage('ana') === 0, 'it takes her space');
    assert.ok(lib.folders('ana').includes('Team/Sub'));
    assert.deepEqual(lib.folders('bia'), []);
    // Seeing less isn't losing access.
    lib.setFolderShares('ana', 'Team', { users: { bia: 'use' } });
    assert.equal(now(lib, file).ownerId, 'bia');
    lib.quota = () => 1; // no room: it goes to the owner all the same
    lib.setFolderShares('ana', 'Team', {});
    assert.deepEqual([now(lib, file).ownerId, now(lib, file).hostId, now(lib, file).folder], ['ana', undefined, 'Team/Sub']);
  }));

test('deleting a project moves or deletes its owner’s files, and gives the others back', () =>
  local(async ({ lib, add, project }) => {
    for (const name of ['Team', 'Next']) project(name);
    lib.setFolderShares('ana', 'Team', edit);
    const own = await add('a.stl', 'Team/Sub'), hers = await add('b.stl', 'Team', { extra: { ownerId: 'bia', hostId: 'ana' } });
    assert.throws(() => lib.removeProject('Team', 'ana'), { status: 409 });
    assert.throws(() => lib.removeProject('Team', 'ana', { to: 'Team/Sub' }), /another project/);
    assert.throws(() => lib.removeProject('Team', 'ana', { to: 'Nope' }), /go in a project/);
    lib.removeProject('Team', 'ana', { to: 'Next' });
    assert.equal(now(lib, own).folder, 'Next/Sub');
    assert.deepEqual([now(lib, hers).ownerId, now(lib, hers).folder, now(lib, hers).hostId], ['bia', undefined, undefined]);
    assert.deepEqual([lib.projects.ana, lib.folderShares], [['Next'], {}]);
    const file = path.join(lib.dir, own.id);
    lib.removeProject('Next', 'ana', { deleteFiles: true });
    assert.deepEqual([fs.existsSync(file), lib.items.map((i) => i.id)], [false, [hers.id]]);
  }));

test('accounts that go leave each file with who should have it', () =>
  local(async ({ lib, add, project }) => {
    project('Team');
    project('Hers', 'bia');
    lib.setFolderShares('ana', 'Team', edit);
    lib.setFolderShares('bia', 'Hers', { users: { ana: 'edit' } });
    const inTeam = await add('b.stl', 'Team', { extra: { ownerId: 'bia', hostId: 'ana' } });
    const inHers = await add('a.stl', 'Hers', { extra: { hostId: 'bia' } });
    const own = await add('own.stl', 'Hers', { extra: { ownerId: 'bia' } });
    lib.leave('bia');
    assert.deepEqual([now(lib, inTeam).ownerId, now(lib, inTeam).folder], ['ana', 'Team']);
    assert.deepEqual([now(lib, inHers).ownerId, now(lib, inHers).folder], ['ana', undefined]);
    assert.equal(lib.items.some((i) => i.id === own.id), false);
    // Handed on, a project keeps its name unless there is one already.
    project('Team', 'caio');
    lib.leave('ana', 'caio');
    assert.deepEqual([lib.projects, now(lib, inTeam).folder], [{ caio: ['Team', 'Team (2)'] }, 'Team (2)']);
  }));

test('a hidden copy isn’t in the library, makes room for others, and goes after 30 days', () =>
  local(async ({ lib, add, project }) => {
    project('A');
    const hide = (name, text) => add(name, '', { text, extra: { hidden: true } });
    const copy = await hide('a.gcode', 'a'.repeat(40));
    assert.deepEqual([lib.usage('ana'), lib.owned('ana').length, lib.findByName('a.gcode').id], [0, 0, copy.id]);
    const kept = await add('a.gcode', 'A', { text: 'a'.repeat(40) });
    assert.notEqual(kept.id, copy.id, 'kept in a project, it’s a file of its own');
    lib.quota = () => 100;
    const next = await hide('b.gcode', 'b'.repeat(50));
    assert.deepEqual([copy, next].map((i) => lib.items.some((e) => e.id === i.id)), [false, true], 'the oldest copy goes first');
    await assert.rejects(hide('c.gcode', 'c'.repeat(61)), { status: 413 });
    const due = Date.now() + RETENTION_MS + 1000;
    lib.purge(undefined, due, (id) => id === next.id);
    assert.ok(lib.items.some((i) => i.id === next.id), 'still printing');
    lib.reveal(next.id);
    lib.purge(undefined, due);
    assert.equal(lib.usage('ana'), 90, 'a copy someone needs is in the library from then on');
  }));

test('a library from before projects moves once: folders with files, loose models and shares', () =>
  local(async ({ lib, dir }) => {
    const item = (id, name, more = {}) => {
      fs.mkdirSync(path.join(lib.dir, id));
      fs.writeFileSync(path.join(lib.dir, id, name), id);
      return { id, name, kind: /stl$/.test(name) ? 'model' : 'print', size: 1, sha256: id, version: 1, addedAt: 1, ownerId: 'ana', thumb: false, metaChecked: 2, sentTo: [], ...more };
    };
    const save = (file, value) => fs.writeFileSync(path.join(lib.dir, file), JSON.stringify(value));
    save('index.json', [
      item('1', 'top.stl', { folder: 'Work/Acme' }), item('2', 'deep.gcode', { folder: 'Work/Acme/Old/Parts' }), item('3', 'x.stl', { folder: 'Work/Beta/X' }),
      item('4', 'Box.stl', { shares: { users: { bia: 'use' } } }), item('5', 'box_sim.gcode', { modelId: '4', modelVersion: 1 }), item('6', 'box_other.gcode'),
      item('7', 'work.stl'), item('8', 'stray.gcode'), item('9', 'hers.stl', { ownerId: 'bia', folder: 'Mine' }),
    ]);
    save('folders.json', { ana: ['Empty'] });
    save('folder-shares.json', { ana: [{ id: 's', folder: 'Work', users: { bia: 'use' } }] });
    const next = new Library(dir);
    assert.equal(next.toProjects(), true);
    assert.deepEqual(next.projects, { ana: ['Work/Acme', 'Work/Beta/X', 'Box', 'work (2)'], bia: ['Mine'] });
    const at = Object.fromEntries(next.items.map((i) => [i.id, i.folder]));
    assert.deepEqual(at, { 1: 'Work/Acme', 2: 'Work/Acme/Old/Parts', 3: 'Work/Beta/X', 4: 'Box', 5: 'Box', 6: 'Box', 7: 'work (2)', 8: undefined, 9: 'Mine' });
    assert.deepEqual([next.get('6').modelId, next.get('6').linked, next.get('5').linked], ['4', 'auto', undefined]);
    assert.deepEqual([next.access(next.get('1'), 'bia'), next.access(next.get('4'), 'bia')], ['use', null]);
    assert.deepEqual(next.endedShares, { ana: [{ id: '4', name: 'Box.stl', users: { bia: 'use' } }] });
    assert.ok(next.folders('ana').includes('Empty'));
    assert.ok(JSON.parse(fs.readFileSync(path.join(lib.dir, 'index.json.before-projects'), 'utf8')).some((i) => i.shares), 'the old lists are kept');
    const again = new Library(dir);
    assert.equal(again.toProjects(), false);
    again.forgetEnded('ana');
    assert.deepEqual([new Library(dir).endedShares, new Library(dir).projects], [{}, next.projects]);
  }));

const GCODE = '; printer_model = Sim\n; filament_type = PLA\nG1 X1\n';
test('over the API: collaborators add to a project, and its owner arranges but never deletes', async () => {
  const hub = await startHub();
  try {
    const password = 'a-long-password', people = {};
    for (const username of ['ana', 'bia', 'caio']) {
      const { data } = await hub.call('/api/users', { cookie: hub.admin, body: { username, password, role: 'operator' } });
      people[username] = { id: data.id, cookie: (await hub.call('/api/auth/login', { body: { username, password } })).cookie };
    }
    const { ana, bia, caio } = people;
    const send = async (user, url, text) => {
      const res = await fetch(hub.base + url, { method: 'POST', headers: { Origin: hub.base, Cookie: user.cookie }, body: text });
      return { status: res.status, data: await res.json() };
    };
    const patch = (user, id, body) => hub.call(`/api/library/${id}`, { cookie: user.cookie, method: 'PATCH', body });
    const list = async (user) => (await hub.call('/api/library', { cookie: user.cookie })).data;
    assert.equal((await send(ana, '/api/library?name=a.stl', 'solid a')).status, 400, 'a file needs a project');
    const team = await hub.into(ana.cookie, 'Secret/Team');
    await hub.into(ana.cookie, 'Next');
    await hub.into(bia.cookie, 'Own');
    const model = (await send(ana, `/api/library?name=part.stl${team}`, 'solid a')).data;
    const twin = (await send(ana, '/api/library?name=part.stl&folder=Next', 'solid a')).data;
    assert.notEqual(twin.id, model.id, 'the same file in another project is a copy');
    assert.equal((await send(ana, `/api/library?name=part.stl${team}`, 'solid a')).data.id, model.id);

    await hub.share(ana.cookie, 'Secret/Team', { users: { [bia.id]: 'edit', [caio.id]: 'use' } });
    const [root] = (await hub.call('/api/library/info', { cookie: bia.cookie })).data.shared;
    assert.deepEqual([root.name, root.projects, root.inProject, root.access], ['Team', [''], true, 'edit']);
    const into = `&share=${root.id}&folder=Prints`;
    assert.equal((await send(caio, `/api/library?name=x.gcode${into}`, GCODE)).status, 403);
    assert.equal((await send(caio, '/api/library?name=x.gcode&share=nope', GCODE)).status, 404);
    const added = (await send(bia, `/api/library?name=part_0.2.gcode${into}`, GCODE)).data;
    assert.deepEqual([added.access, added.folder, added.sharedFolder.path, added.modelId, added.can.remove], ['owner', undefined, 'Prints', model.id, true]);
    const seen = (await list(ana)).find((i) => i.id === added.id);
    assert.deepEqual([seen.access, seen.folder, seen.can.edit, seen.can.move, seen.can.remove], ['edit', 'Secret/Team/Prints', true, true, false]);

    assert.equal((await hub.call(`/api/library/${added.id}`, { cookie: ana.cookie, method: 'DELETE' })).status, 403);
    assert.equal((await patch(ana, added.id, { folder: 'Secret/Team', test: true })).data.folder, 'Secret/Team');
    assert.equal((await patch(ana, added.id, { folder: 'Next' })).status, 400, 'not to another project');
    assert.equal((await patch(caio, added.id, { test: false })).status, 403);
    assert.equal((await patch(ana, added.id, { folder: '' })).status, 200);
    const back = (await list(bia)).find((i) => i.id === added.id);
    assert.deepEqual([back.access, back.folder, back.sharedFolder, back.isTest], ['owner', undefined, undefined, true]);
    assert.equal((await list(ana)).some((i) => i.id === added.id), false);
    // She files it again herself, in her project or the shared one.
    assert.equal((await patch(bia, added.id, { folder: 'Own' })).data.folder, 'Own');
    assert.equal((await patch(bia, added.id, { folder: '', share: root.id })).data.sharedFolder.name, 'Team');
    const activity = await hub.call(`/api/library/${added.id}/activity`, { cookie: bia.cookie });
    assert.doesNotMatch(JSON.stringify([activity.data, await list(bia)]), /Secret/);

    // Closed to her, what she added goes to the project's owner.
    await hub.share(ana.cookie, 'Secret/Team', {});
    assert.equal((await list(ana)).find((i) => i.id === added.id).access, 'owner');
    assert.equal((await list(bia)).length, 0);
    const events = (await hub.call(`/api/library/${added.id}/activity`, { cookie: ana.cookie })).data;
    assert.equal(events.find((e) => e.action === 'taken-over').from, 'bia');

    const remove = (body) => hub.call('/api/library/folders', { cookie: ana.cookie, method: 'DELETE', body: { folder: 'Secret/Team', ...body } });
    assert.equal((await remove({})).status, 409);
    assert.equal((await remove({ to: 'Next' })).status, 200);
    assert.deepEqual((await list(ana)).map((i) => i.folder), ['Next', 'Next', 'Next']);
  } finally {
    await hub.stop();
  }
});

test('over the API: a file sent to a printer is only a hidden copy, and models join the library', async () => {
  const hub = await startHub();
  try {
    const cookie = hub.admin;
    const send = async (name, text) => (await fetch(`${hub.base}/api/printers/sim/upload?name=${name}`, { method: 'POST', headers: { Origin: hub.base, Cookie: cookie }, body: text })).json();
    const list = async () => (await hub.call('/api/library', { cookie })).data;
    const sent = await send('quick.gcode', GCODE);
    const [copy] = await list();
    assert.deepEqual([copy.id, copy.hidden, copy.sentTo], [sent.libraryId, true, ['sim']]);
    assert.equal(await hub.raw(`/api/library/${copy.id}/download`, { Cookie: cookie }), 200, 'for its preview');
    assert.equal((await hub.call('/api/library/info', { cookie })).data.space.used, 0);
    const model = await send('m.stl', 'solid m');
    assert.equal(model.model, true);
    const item = (await list()).find((i) => i.id === model.libraryId);
    assert.deepEqual([item.hidden, item.folder], [undefined, undefined]);

    // A print of a test is one too, unless the dialog says otherwise; the history can change it.
    const roll = (await hub.call('/api/spools', { cookie, body: { printerId: 'sim', slot: 0, material: 'PLA' } })).data;
    const started = await hub.call('/api/printers/sim/print', { cookie, body: { file: 'quick.gcode', mapping: { 0: 0 }, confirmedRolls: { 0: roll.id }, content: sent.content, test: true } });
    assert.equal(started.status, 200, started.data.error);
    let job;
    for (let n = 0; n < 100 && !job; n += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      [job] = (await hub.call('/api/jobs', { cookie })).data;
    }
    assert.equal(job.test, true);
    await hub.call(`/api/jobs/${job.id}`, { cookie, method: 'PATCH', body: { test: false } });
    assert.equal((await hub.call('/api/jobs', { cookie })).data[0].test, undefined);
  } finally {
    await hub.stop();
  }
});
