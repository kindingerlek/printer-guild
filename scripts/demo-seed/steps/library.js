// The shared library: models, print files, folders and versions.
const { When } = require('@cucumber/cucumber');
const { story, ids, personOf, name, quote, patch, put, post, upload, event } = require('../hub');
const { gcode, stl, picture } = require('../shapes');
const { printOf } = require('../prints');

const query = (values) => new URLSearchParams(Object.entries(values).filter(([, v]) => v)).toString().replaceAll('+', '%20');
async function addFiles(table, kind, make) {
  for (const row of table.hashes()) {
    const who = personOf(row.owner), { file, folder } = row;
    await event(`${name(who)} uploaded ${kind} “${file}”${folder ? ` to the folder ${folder}` : ''}.`, async () => {
      const print = make === stl ? { shape: row['looks like'] } : printOf(row);
      const item = await upload(who, `/api/library?${query({ name: file, folder })}`, make === stl ? stl(print.shape) : gcode(print).data);
      if (make === stl) await upload(who, `/api/library/${item.id}/thumb`, picture(print.shape), 'image/png');
      if (row.tags) await patch(who, `/api/library/${item.id}`, { tags: row.tags.split(', ') });
      story.files[file] = { id: item.id, file, owner: who, version: 1, print };
    });
  }
}
When('these models are uploaded:', (table) => addFiles(table, 'the model', stl));
When('these print files are uploaded:', (table) => addFiles(table, 'the print file', gcode));

When('{person} shares the folder {string} with everyone', (who, folder) =>
  event(`${name(who)} shared the folder ${folder} with everyone.`, () => put(who, '/api/library/folders/shares', { folder, everyone: 'use', users: {} })));
When('{person} lets {person} add versions to {string} and lets {person} use it', (who, editor, file, user) =>
  event(`${name(who)} let ${name(editor)} add versions to “${file}” and let ${name(user)} use it.`, () =>
    put(who, `/api/library/${story.files[file].id}/shares`, { users: { [ids[editor]]: 'edit', [ids[user]]: 'use' } })));
When('{person} lets {person} use {string}', (who, user, file) =>
  event(`${name(who)} let ${name(user)} use “${file}”.`, () => put(who, `/api/library/${story.files[file].id}/shares`, { users: { [ids[user]]: 'use' } })));
When('{person} renames the folder {string} to {string}', (who, from, to) =>
  event(`${name(who)} renamed the folder ${from} to ${to}.`, () => patch(who, '/api/library/folders', { from, to })));
When('{person} renames {string} to {string} and moves it to the folder {string}', (who, from, to, folder) =>
  event(`${name(who)} renamed “${from}” to “${to}” and moved it to the folder ${folder}.`, async () => {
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
