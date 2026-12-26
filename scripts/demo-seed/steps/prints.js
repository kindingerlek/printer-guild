// Prints, from the start to who pays. Steps that say "it" mean the last print started.
const { When } = require('@cucumber/cucumber');
const { PRINTERS, story, ids, name, money, list, quote, duration, control, get, post, patch, until, printerState, now, wait, dayStart, dayOf, event } = require('../hub');
const { slotsOf } = require('../prints');

// The log entry of this print, not of an earlier one of the same file.
const jobOf = async (p) => (await get('admin', '/api/jobs')).find((j) => j.file === p.file && j.startedAt >= p.since);
const settledTimelapse = (file) => until('the timelapse is ready', async () =>
  !(await get('admin', '/api/timelapses')).some((t) => t.file === file && ['recording', 'encoding'].includes(t.status)));

// `what` is the title of a request or the name of a file in the library. `holdAt`
// keeps the print at that percentage until it's resumed, finished or stopped.
async function start(who, what, holdAt = null) {
  const r = story.requests[what], f = story.files[what];
  if (!r && !f) throw new Error(`There is no request or file called “${what}”`);
  const { print, file } = r || f, { printer } = print, title = `“${what}”`;
  const slots = slotsOf(print, await get(who, '/api/spools'));
  const since = await now();
  await event(`${name(who)} started printing ${title} on the ${PRINTERS[printer]} with ${list(print.filaments)}.`, async () => {
    await control('hold', { printer, progress: holdAt });
    const version = r && { id: r.id, version: r.version };
    if (r) await post(who, `/api/printers/${printer}/request-file`, version);
    else await post(who, `/api/library/${f.id}/send`, { printerId: printer });
    const options = await get(who, `/api/printers/${printer}/print-options?${r ? `request=${r.id}&version=${r.version}` : `file=${encodeURIComponent(file)}`}`);
    const mapping = {}, confirmedRolls = {};
    options.colors.forEach((color, i) => {
      mapping[color.index] = (slots[i] ?? slots[0]).slot;
      confirmedRolls[color.index] = options.slots.find((s) => s.index === mapping[color.index]).roll.id;
    });
    await post(who, `/api/printers/${printer}/print`, { ...(r ? { request: version } : { file }), mapping, confirmedRolls, autoLevel: true });
    await until('the print starts', async () => (await printerState(printer)).status !== 'idle');
    if (holdAt != null) await until('the print gets there', async () => { const p = await printerState(printer); return p.status === 'printing' && p.job.progress >= holdAt; });
  });
  story.print = { printer, file, title, print, since, holdAt };
}
When('{person} starts printing {string}', (who, what) => start(who, what));
When('{person} starts printing {string}, which gets to {int}%', (who, what, holdAt) => start(who, what, holdAt));

When('the print finishes and {person} clears the plate', async (who) => {
  const p = story.print;
  await control('hold', { printer: p.printer, progress: null });
  const job = await until('the print ends', async () => { const j = await jobOf(p); return j?.endedAt && j; });
  await until('the filament is taken off the roll', async () => {
    const debits = await get('admin', `/api/jobs/${job.id}/spool-debits`);
    return debits.length && debits.every((d) => d.status === 'applied');
  });
  await settledTimelapse(p.file);
  p.id = job.id;
  await event(`${p.title} finished after ${duration(p.print.min)}, using ${p.print.grams} g. ${name(who)} cleared the plate.`, () => post(who, `/api/printers/${p.printer}/clear`));
});

// ---- Along the way -------------------------------------------------------------------------

When('{person} pauses it to remove a loose strand', async (who) => {
  const p = story.print;
  p.pausedAt = await now();
  await event(`${name(who)} paused ${p.title} at ${p.holdAt}% to remove a loose strand.`, () => post(who, `/api/printers/${p.printer}/pause`));
});
When('{person} resumes it', async (who) => {
  const p = story.print, minutes = Math.round(((await now()) - p.pausedAt) / 6e4);
  await event(`${name(who)} resumed ${p.title} ${minutes} minutes later.`, () => post(who, `/api/printers/${p.printer}/resume`));
});
When('{person} switches it to Sport speed', (who) =>
  event(`${name(who)} switched ${story.print.title} to Sport speed.`, () => post(who, `/api/printers/${story.print.printer}/control`, { action: 'speed', value: 3 })));
When('{person} stops it because {string}', async (who, why) => {
  const p = story.print;
  await event(`${name(who)} stopped ${p.title} at ${p.holdAt}%: ${why}.`, async () => {
    await post(who, `/api/printers/${p.printer}/cancel`);
    await control('hold', { printer: p.printer, progress: null });
  });
  const job = await until('the print is cancelled', async () => { const j = await jobOf(p); return j?.endedAt && j; });
  await wait(2); // the recording ends once the printer has been still for a minute
  await settledTimelapse(p.file);
  await get('admin', `/api/jobs/${job.id}/attempt`); // measures what it used
  p.id = job.id;
});

// ---- Settling ------------------------------------------------------------------------------

When('{person} marks it as failed: {string}', (who, notes) =>
  event(`${name(who)} marked that print of ${story.print.title} as failed.`, () => patch(who, `/api/jobs/${story.print.id}`, { outcome: 'failed', notes })));
When('{person} notes {int} pieces on its plate: {string}', (who, quantity, notes) =>
  event(`${name(who)} noted ${quantity} pieces on the plate of ${story.print.title}.`, () => patch(who, `/api/jobs/${story.print.id}`, { quantity, notes })));
When('{person} notes it was printed for {person}: {string}', (by, who, reason) => {
  const p = story.print;
  return event(`${name(by)} noted that ${p.title} was printed for ${name(who)}: ${quote(reason)}`, async () =>
    post(by, `/api/jobs/${p.id}/attempt/link`, { to: 'user', user: ids[who], reason, revision: (await get(by, `/api/jobs/${p.id}/attempt`)).revision }));
});
// For a print that stopped: takes what it used off the roll and settles it.
When('{person} takes what it used off the roll', async (who) => {
  const p = story.print, reason = 'Measured up to the layer it stopped at';
  const used = (await get(who, `/api/jobs/${p.id}/attempt`)).rolls.filter((r) => r.grams > 0);
  await event(`${name(who)} took the ${used.reduce((sum, r) => sum + r.grams, 0)} g used by ${p.title} off the roll.`, async () => {
    for (const { spoolmanId, grams } of used) {
      await post(who, `/api/jobs/${p.id}/spool-debits`, { spoolId: spoolmanId, grams, reason, soleWriter: true, confirmed: true });
      await post(who, `/api/jobs/${p.id}/spool-debits/${spoolmanId}/send`);
    }
    const { revision } = await get(who, `/api/jobs/${p.id}/attempt`);
    await post(who, `/api/jobs/${p.id}/attempt/reconcile`, { rolls: used.map(({ roll, grams }) => ({ roll, grams })), reason, revision });
  });
});

async function close({ charge = true, creditor = 'admin', reason = '' }) {
  const p = story.print, preview = await get('admin', `/api/closings/${p.id}`);
  if (preview.blocks.length) throw new Error(`${p.title} can't be closed: ${preview.blocks}`);
  const consumer = Object.keys(ids).find((who) => ids[who] === preview.consumer), energy = preview.otherCents;
  const text = charge ? `charged it to ${name(consumer)}${energy ? `, with ${money(energy)} of energy owed to ${name(creditor)}` : ''}` : 'charged nobody';
  await event(`Admin closed the cost of ${p.title} and ${text}${reason ? `: ${quote(reason)}` : '.'}`, () =>
    post('admin', `/api/closings/${p.id}`, { charge, revision: preview.revision, reason, ...(charge ? { otherCents: energy, creditor: energy ? ids[creditor] : null } : {}) }));
}
When('Admin closes its cost', () => close({}));
When('Admin closes its cost: {string}', (reason) => close({ reason }));
When('Admin closes its cost, with the energy owed to {person}', (creditor) => close({ creditor }));
When('Admin closes its cost, charging nobody: {string}', (reason) => close({ charge: false, reason }));

When('Admin logs {int} plates of wall hooks, {int} pieces each, printed before the hub was watching', (plates, quantity) =>
  event(`Admin logged ${plates} plates of wall hooks, ${quantity} pieces each, printed before the hub was watching.`, async () =>
    post('admin', '/api/jobs', { file: 'Wall hooks', printerId: 'ad5m', plates, quantity, hours: 1.5, date: `${new Date(dayStart(dayOf(await now()))).toISOString().slice(0, 10)}T08:00:00Z` })));
