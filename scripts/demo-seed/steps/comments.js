// Comments and photos: on library files, on printed requests, on filaments and on rolls.
const { When } = require('@cucumber/cucumber');
const { story, roll, name, rich, words, call, post, patch, put, event } = require('../hub');
const { photoOf } = require('../prints');

// "that comment" is the last one written. `everyone` is only asked on files.
async function comment(who, kind, id, place, text, { photo, everyone } = {}) {
  await event(`${name(who)} commented on ${place}${photo ? ' with a photo' : ''}${everyone === false ? ', only for its owner' : ''}: ${words(text)}`, async () => {
    const photos = photo ? [await photoOf(who, photo)] : [];
    const { comments } = await post(who, `/api/comments/${kind}/${id}`, { text: rich(text), photos, everyone });
    story.comment = { id: comments[0].id, who, place };
  });
}
const onFile = (who, file, text, more) => comment(who, 'file', story.files[file].id, `“${file}”`, text, { everyone: true, ...more });
When('{person} comments on the file {string}: {string}', (who, file, text) => onFile(who, file, text));
When('{person} comments on the file {string} with a photo: {string}', (who, file, text) => onFile(who, file, text, { photo: story.files[file].print }));
When('{person} comments on the file {string}, only for its owner: {string}', (who, file, text) => onFile(who, file, text, { everyone: false }));
When('{person} lets everyone who can open {string} comment on it', (who, file) =>
  event(`${name(who)} let everyone who can open “${file}” comment on it.`, () => put(who, `/api/comments/file/${story.files[file].id}/access`, { open: true })));

// The hub keeps the file of the request in the library of whoever asked for it.
const onRequest = (who, title, text, photo) =>
  comment(who, 'request', story.requests[title].id, `the print of “${title}”`, text, { photo: photo && story.requests[title].print, everyone: true });
When('{person} comments on the print of {string}: {string}', (who, title, text) => onRequest(who, title, text));
When('{person} comments on the print of {string} with a photo: {string}', (who, title, text) => onRequest(who, title, text, true));

const onFilament = (who, filament, text, photo) => comment(who, 'filament', story.filaments[filament].id, `the filament ${filament}`, text, { photo });
When('{person} comments on the filament {string}: {string}', (who, filament, text) => onFilament(who, filament, text));
When('{person} comments on the filament {string} with a photo of it: {string}', (who, filament, text) => onFilament(who, filament, text, story.print.print));
const onRoll = (who, filament, text, photo) => comment(who, 'spool', roll(filament).id, `the ${filament} roll`, text, { photo });
When('{person} comments on the {string} roll: {string}', (who, filament, text) => onRoll(who, filament, text));
When('{person} comments on the {string} roll with a photo of it: {string}', (who, filament, text) => onRoll(who, filament, text, story.print.print));

When('{person} changes that comment to {string}', (who, text) =>
  event(`${name(who)} changed that comment to ${words(text)}`, () => patch(who, `/api/comments/${story.comment.id}`, { text: rich(text) })));
When('Admin deletes that comment because {string}', (reason) =>
  event(`Admin deleted ${name(story.comment.who)}’s comment on ${story.comment.place}: ${reason}.`, () => call('admin', 'DELETE', `/api/comments/${story.comment.id}`)));
