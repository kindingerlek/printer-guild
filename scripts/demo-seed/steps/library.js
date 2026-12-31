// The shared library: models, print files, folders and versions.
const { When } = require('@cucumber/cucumber');
const { story, ids, personOf, name, quote, patch, put, post, upload, event } = require('../hub');
const { gcode, stl, picture } = require('../shapes');
const { printOf } = require('../prints');

const query = (values) => new URLSearchParams(Object.entries(values).filter(([, v]) => v)).toString().replaceAll('+', '%20');
// Files go in a project, made with the first one.
const made = new Set();
async function projectFor(who, folder) {
  if (made.has(`${who}/${folder}`)) return;
  made.add(`${who}/${folder}`);
  await post(who, '/api/library/folders', { folder, project: true });
}
async function addFiles(table, kind, make) {
  for (const row of table.hashes()) {
    const who = personOf(row.owner), { file, project } = row;
    await event(`${name(who)} uploaded ${kind} “${file}” to the project ${project}.`, async () => {
      await projectFor(who, project);
      const print = make === stl ? { shape: row['looks like'] } : printOf(row);
      const item = await upload(who, `/api/library?${query({ name: file, folder: project })}`, make === stl ? stl(print.shape) : gcode(print).data);
      if (make === stl) await upload(who, `/api/library/${item.id}/thumb`, picture(print.shape), 'image/png');
      const test = row.test === 'yes';
      if (row.tags || test) await patch(who, `/api/library/${item.id}`, { ...(row.tags ? { tags: row.tags.split(', ') } : {}), ...(test ? { test } : {}) });
      story.files[file] = { id: item.id, file, owner: who, version: 1, print };
    });
  }
}
When('these models are uploaded:', (table) => addFiles(table, 'the model', stl));
When('these print files are uploaded:', (table) => addFiles(table, 'the print file', gcode));

When('{person} shares the folder {string} with everyone', (who, folder) =>
  event(`${name(who)} shared the folder ${folder} with everyone.`, () => put(who, '/api/library/folders/shares', { folder, everyone: 'use', users: {} })));
When('{person} lets {person} collaborate on the project {string} and lets {person} use it', (who, editor, folder, user) =>
  event(`${name(who)} let ${name(editor)} collaborate on the project ${folder} and let ${name(user)} use it.`, () =>
    put(who, '/api/library/folders/shares', { folder, users: { [ids[editor]]: 'edit', [ids[user]]: 'use' } })));
When('{person} lets {person} use the project {string}', (who, user, folder) =>
  event(`${name(who)} let ${name(user)} use the project ${folder}.`, () => put(who, '/api/library/folders/shares', { folder, users: { [ids[user]]: 'use' } })));
When('{person} renames the folder {string} to {string}', (who, from, to) =>
  event(`${name(who)} renamed the folder ${from} to ${to}.`, () => patch(who, '/api/library/folders', { from, to })));
When('{person} renames {string} to {string} and moves it to the new project {string}', (who, from, to, folder) =>
  event(`${name(who)} renamed “${from}” to “${to}” and moved it to the new project ${folder}.`, async () => {
    await projectFor(who, folder);
    await patch(who, `/api/library/${story.files[from].id}`, { name: to, folder });
    story.files[to] = { ...story.files[from], file: to };
    delete story.files[from];
  }));

// ---- Versions ------------------------------------------------------------------------------

When('{person} uploads version {int} of {string}, {int}% larger: {string}', (who, version, title, percent, message) => {
  const file = story.files[title];
  return event(`${name(who)} uploaded version ${version} of “${title}”: ${quote(message)}`, async () => {
    await upload(who, `/api/library/${file.id}/versions?${query({ name: title, message, base: file.version })}`, stl(file.print.shape, 1 + percent / 100));
    // Only the owner may set the picture, as their browser does when it sees the new version.
    await upload(file.owner, `/api/library/${file.id}/thumb`, picture(file.print.shape), 'image/png');
    file.version = version;
  });
});
When('{person} goes back to version {int} of {string}', (who, version, title) => {
  const file = story.files[title];
  return event(`${name(who)} went back to version ${version} of “${title}”, which became version ${file.version + 1}.`, async () => {
    await post(who, `/api/library/${file.id}/versions/${version}/restore`, { base: file.version });
    file.version += 1;
  });
});
When('{person} pins version {int} of {string} so its file is kept', (who, version, title) =>
  event(`${name(who)} pinned version ${version} of “${title}” so its file is kept.`, () => put(who, `/api/library/${story.files[title].id}/versions/${version}/pin`, { pinned: true })));
