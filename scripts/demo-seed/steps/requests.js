// Print requests: asking, reviewing and the queue.
const { When } = require('@cucumber/cucumber');
const { buildForecast } = require('../../../lib/cost-forecast');
const { story, name, money, rich, words, get, post, put, dayStart, dayOf, now, event } = require('../hub');
const { gcode } = require('../shapes');
const { printOf, slotsOf, photoOf } = require('../prints');

const { requests } = story;
const update = (r, item) => Object.assign(r, { version: item.version, status: item.status });
// The fields of a request with its file, as the browser sends them.
const formOf = (fields, fileName, print) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, typeof value === 'object' ? JSON.stringify(value) : value);
  form.set('file', new Blob([gcode(print).data]), fileName);
  return form;
};
const onlyRow = (table) => {
  const [row, ...more] = table.hashes();
  if (!row || more.length) throw new Error('This step takes one file');
  return row;
};

const ask = (who, title, notes, table) =>
  event(`${name(who)} requested “${title}”${notes ? `, noting: ${words(notes)}` : '.'}`, async () => {
    const row = onlyRow(table), print = printOf(row);
    const item = await post(who, '/api/print-requests', formOf({ title, notes: rich(notes) }, row.file, print));
    requests[title] = { ...item, title, file: row.file, print };
  });
When('{person} requests {string}:', (who, title, table) => ask(who, title, '', table));
When('{person} requests {string}, noting {string}:', ask);
When('{person} requests {string} with the file {string} from the library', (who, title, file) =>
  event(`${name(who)} requested “${title}” with the file “${file}” from the library.`, async () => {
    const { id, version, print } = story.files[file];
    const item = await post(who, '/api/print-requests', { title, notes: '', libraryId: id, libraryVersion: version });
    requests[title] = { ...item, title, file, print };
  }));
const withPhoto = (photo) => (photo ? ', with a photo' : '');
const photosOf = async (who, r, photo) => (photo ? [await photoOf(who, r.print)] : []);
const revise = (who, title, message, table, photo) =>
  event(`${name(who)} sent a new file for “${title}”${withPhoto(photo)}: ${words(message)}`, async () => {
    const r = requests[title], { file } = onlyRow(table), print = printOf(onlyRow(table));
    const photos = await photosOf(who, { print }, photo);
    update(r, await put(who, `/api/print-requests/${r.id}/file`, formOf({ version: r.version, message: rich(message), photos }, file, print)));
    Object.assign(r, { file, print });
  });
When('{person} sends a new file for {string}, saying {string}:', (who, title, message, table) => revise(who, title, message, table));
When('{person} sends a new file for {string} with a photo, saying {string}:', (who, title, message, table) => revise(who, title, message, table, true));
When('{person} cancels {string} before anyone reviews it', (who, title) =>
  event(`${name(who)} cancelled “${title}” before anyone reviewed it.`, async () =>
    update(requests[title], await post(who, `/api/print-requests/${requests[title].id}/cancel`, { version: requests[title].version }))));

// ---- Reviewing -----------------------------------------------------------------------------

async function approve(who, title, energy, enqueue, reason = '', photo = false) {
  const r = requests[title], kwh = energy.toFixed(2);
  const options = await get(who, `/api/print-requests/${r.id}/cost-options`);
  const slots = slotsOf(r.print, await get(who, '/api/spools'));
  // The hub only reads roll prices in BRL, so in dollars the approver types the price per kg.
  const choices = {}, colors = options.colors.map((color, i) => {
    const { spoolmanId } = slots[i] ?? slots[0];
    const chosen = options.rolls.find((entry) => entry.spoolmanId === spoolmanId);
    const manualPrice = (story.rolls.find((entry) => entry.id === spoolmanId).price / 100).toFixed(2);
    choices[color.index] = { roll: chosen, manualPrice };
    return { index: color.index, roll: chosen.key, manualPrice };
  });
  const forecast = buildForecast({ colors: options.colors, choices, energy: { kwh, tariff: options.energyTariff, source: 'default' } });
  await event(`${name(who)} approved “${title}” with an expected cost of ${money(forecast.totalCents)}${enqueue ? ' and put it in the queue' : ''}${withPhoto(photo)}${reason ? `: ${words(reason)}` : '.'}`, async () =>
    update(r, await post(who, `/api/print-requests/${r.id}/decision`, { decision: 'approved', reason: rich(reason), photos: await photosOf(who, r, photo), version: r.version, enqueue,
      cost: { colors, energy: { kwh, tariff: null }, expectedCents: forecast.totalCents, pending: false } })));
}
When('{person} approves {string} at {float} kWh and puts it in the queue', (who, title, kwh) => approve(who, title, kwh, true));
When('{person} approves {string} at {float} kWh and puts it in the queue: {string}', (who, title, kwh, reason) => approve(who, title, kwh, true, reason));
When('{person} approves {string} at {float} kWh and puts it in the queue, with a photo: {string}', (who, title, kwh, reason) => approve(who, title, kwh, true, reason, true));
When('{person} approves {string} at {float} kWh, without queueing it', (who, title, kwh) => approve(who, title, kwh, false));
When('{person} approves {string} at {float} kWh, without queueing it: {string}', (who, title, kwh, reason) => approve(who, title, kwh, false, reason));
const reject = (who, title, reason, photo) =>
  event(`${name(who)} rejected “${title}”${withPhoto(photo)}: ${words(reason)}`, async () => {
    const r = requests[title];
    update(r, await post(who, `/api/print-requests/${r.id}/decision`, { decision: 'rejected', reason: rich(reason), photos: await photosOf(who, r, photo), version: r.version }));
  });
When('{person} rejects {string}: {string}', (who, title, reason) => reject(who, title, reason));
When('{person} rejects {string} with a photo: {string}', (who, title, reason) => reject(who, title, reason, true));
When('Admin puts off reviewing {string} for two days', (title) =>
  event(`Admin put off reviewing “${title}” for two days.`, async () => {
    const time = await now(), day = dayOf(time);
    const { items } = await get('admin', '/api/notifications');
    const found = items.find((n) => n.type === 'request.review' && n.params.title === title);
    const hour = Math.floor((time - dayStart(day)) / 36e5);
    await post('admin', `/api/notifications/${found.id}`, { action: 'snooze', until: dayStart(day + 2) + hour * 36e5 });
  }));

// ---- The queue -----------------------------------------------------------------------------

When('{person} puts {string} in the queue', (who, title) =>
  event(`${name(who)} put “${title}” in the queue.`, async () =>
    update(requests[title], await post(who, `/api/print-requests/${requests[title].id}/enqueue`, { version: requests[title].version }))));
When('{person} takes {string} out of the queue because {string}', (who, title, reason) =>
  event(`${name(who)} took “${title}” out of the queue: ${reason}.`, async () => {
    const { revision } = await get(who, '/api/print-requests/queue');
    await post(who, `/api/print-requests/${requests[title].id}/withdraw`, { version: requests[title].version, revision });
  }));
When('Admin moves {string} to the front of the queue because {string}', (title, reason) =>
  event(`Admin moved “${title}” to the front of the queue: ${reason}.`, async () => {
    const { revision, items } = await get('admin', '/api/print-requests/queue');
    const first = requests[title].id;
    await put('admin', '/api/print-requests/queue', { revision, order: [first, ...items.map((i) => i.id).filter((id) => id !== first)], reason: reason[0].toUpperCase() + reason.slice(1) });
  }));
