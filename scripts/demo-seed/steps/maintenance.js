// Maintenance plans, repairs and hour meters.
const { When } = require('@cucumber/cucumber');
const { PRINTERS, story, ids, personOf, printerOf, name, money, centsOf, rich, words, key, get, post, patch, upload, date, event } = require('../hub');
const { categoryOf } = require('../money');
const { picture } = require('../shapes');

// What each "repeats" of the table means to the hub.
function schedule(repeats, day) {
  const every = (unit) => new RegExp(`^every (\\d+) ${unit}$`).exec(repeats)?.[1];
  const from = day ? { date: date(Number(day)) } : {};
  if (every('printing hours')) return { hoursEvery: Number(every('printing hours')) };
  if (every('days')) return { ...from, rrule: `FREQ=DAILY;INTERVAL=${every('days')}` };
  if (every('weeks')) return { ...from, rrule: `FREQ=WEEKLY;INTERVAL=${every('weeks')}` };
  const after = /^(\d+) days after each time it’s done$/.exec(repeats);
  if (after) return { ...from, rrule: `FREQ=DAILY;INTERVAL=${after[1]}`, mode: 'completion' };
  if (repeats === 'once') return from;
  throw new Error(`The story can't repeat “${repeats}”`);
}
When('this maintenance is planned:', async (table) => {
  for (const row of table.hashes()) {
    const who = personOf(row.by), printer = printerOf(row.printer), title = row.task;
    await event(`${name(who)} planned “${title}” for the ${row.printer}, ${row.repeats}.`, async () => {
      const { id } = await post(who, '/api/maintenance/plans', { printer, title, notes: rich(row.notes) || undefined, ...schedule(row.repeats, row['first on day']) });
      story.plans[title] = { id, printer };
    });
  }
});

// Rows with a quantity are parts; the others are extra costs.
const costs = (table) => {
  const all = table ? table.hashes().map((row) => ({ name: row.part, quantity: Number(row.quantity), unitCents: centsOf(row.each) })) : [];
  const parts = all.filter((p) => p.quantity), extraCents = all.filter((p) => !p.quantity).reduce((sum, p) => sum + p.unitCents, 0);
  return { parts, extraCents, total: parts.reduce((sum, p) => sum + p.quantity * p.unitCents, extraCents) };
};
async function maintain(who, title, notes, share = null, table = null) {
  const { id, printer } = story.plans[title], { parts, extraCents, total } = costs(table);
  const categoryId = share && (await categoryOf(who, share.category)).id;
  await event(`${name(who)} did “${title}” on the ${PRINTERS[printer]}${total ? `, spending ${money(total)}${share ? ', shared by the printer’s owners' : ''}` : ''}: ${words(notes)}`, async () => {
    const { revision } = await get(who, `/api/maintenance/plans/${id}`);
    await post(who, `/api/maintenance/plans/${id}/complete`, { requestId: key(), revision, notes: rich(notes), ...(table ? { parts, extraCents } : {}), ...(share ? { share: { categoryId, paidBy: ids[share.paidBy] } } : {}) });
  });
}
When('{person} does {string}: {string}', (who, title, notes) => maintain(who, title, notes));
When('{person} does {string}: {string}, with these costs under {string}, shared by the printer’s owners:', (who, title, notes, category, table) =>
  maintain(who, title, notes, { category, paidBy: who }, table));
When('{person} skips this week’s {string}: {string}', (who, title, notes) =>
  event(`${name(who)} skipped this week’s “${title}”: the printer will be busy.`, async () => {
    const { id } = story.plans[title], { revision } = await get(who, `/api/maintenance/plans/${id}`);
    await post(who, `/api/maintenance/plans/${id}/skip`, { requestId: key(), revision, notes: rich(notes) });
  }));
When('{person} cancels the plan {string} because {string}', (who, title, reason) =>
  event(`${name(who)} cancelled the plan “${title}”: ${reason}.`, async () => {
    const { id } = story.plans[title], { revision } = await get(who, `/api/maintenance/plans/${id}`);
    await post(who, `/api/maintenance/plans/${id}/archive`, { revision });
  }));

// ---- Repairs -------------------------------------------------------------------------------

async function repair(who, title, printer, notes, table = null) {
  const { parts, total } = costs(table);
  const { id } = await event(`${name(who)} recorded a repair on the ${PRINTERS[printer]}, “${title}”${total ? `, for ${money(total)}` : ''}${notes ? `: ${words(notes)}` : '.'}`, () =>
    post(who, '/api/maintenance/records', { requestId: key(), printer, title, notes: rich(notes), parts: table ? parts : undefined }));
  story.repairs.push({ id, title, printer, parts });
}
When('{person} records the repair {string} on the {printer}: {string}', (who, title, printer, notes) => repair(who, title, printer, notes));
When('{person} records the repair {string} on the {printer}: {string}, with these parts:', (who, title, printer, notes, table) => repair(who, title, printer, notes, table));
When('{person} records that repair again by mistake', (who) => {
  const { title, printer } = story.repairs.at(-1);
  return repair(who, title, printer, undefined);
});
When('{person} undoes the second record of that repair because {string}', (who, reason) =>
  event(`${name(who)} undid the second record of that repair: ${reason}.`, () =>
    post(who, `/api/maintenance/records/${story.repairs.pop().id}/void`, { reason: 'Saved twice' })));
When('{person} attaches a photo of the fan to that repair', (who) =>
  event(`${name(who)} attached a photo of the fan to that repair.`, () =>
    upload(who, `/api/maintenance/records/${story.repairs.at(-1).id}/files?name=fan.png`, picture('gear', '#252525'), 'image/png')));
When('{person} corrects the price of the fan from {money} to {money}', (who, from, to) =>
  event(`${name(who)} corrected the price of the fan from ${money(from)} to ${money(to)}.`, () => {
    const { id, parts } = story.repairs.at(-1);
    return patch(who, `/api/maintenance/records/${id}`, { parts: parts.map((p) => (p.unitCents === from ? { ...p, unitCents: to } : p)) });
  }));

// ---- Hour meters ---------------------------------------------------------------------------

When('Admin sets the hour meter of the {printer} to {int} hours', (printer, hours) =>
  event(`Admin set the hour meter of the ${PRINTERS[printer]} to ${hours} hours.`, () =>
    post('admin', `/api/maintenance/meter/${printer}`, { kind: 'reading', hours, reason: 'First reading from the printer’s screen' })));
When('Admin adds {float} hours to the meter of the {printer} for prints made from its own screen', (hours, printer) =>
  event(`Admin added ${hours} hours to the meter of the ${PRINTERS[printer]} for prints made from its own screen.`, () =>
    post('admin', `/api/maintenance/meter/${printer}`, { kind: 'adjustment', hours, reason: 'Prints started on the printer’s own screen' })));
