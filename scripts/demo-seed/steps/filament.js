// The filament catalog and the rolls, with who paid for each.
const { When } = require('@cucumber/cucumber');
const { PRINTERS, story, ids, roll, personOf, name, money, rich, centsOf, list, key, spoolman, get, post, date, dayOf, now, event } = require('../hub');

const vendors = {};
When('Admin adds these filaments to the catalog:', async (table) => {
  for (const row of table.hashes()) {
    const { filament, brand, material } = row, price = centsOf(row['per kg']);
    await event(`Admin added ${filament} by ${brand} to the filament catalog, at ${money(price)} per kg.`, async () => {
      vendors[brand] ||= (await spoolman('POST', '/vendor', { name: brand, comment: 'Fictional brand', empty_spool_weight: 190 })).id;
      const { id } = await spoolman('POST', '/filament', { name: filament, vendor_id: vendors[brand], material, density: Number(row.density), diameter: 1.75, weight: 1000, spool_weight: 190,
        price: price / 100, color_hex: row.color.slice(1), settings_extruder_temp: Number(row.nozzle), settings_bed_temp: Number(row.bed), article_number: row.article });
      story.filaments[filament] = { id, material, color: row.color };
    });
  }
});

// Members can't register rolls, so Admin does it for them.
const REGISTER = ['admin', 'alice.carter', 'ben.walker'];
When('these rolls are bought:', async (table) => {
  for (const row of table.hashes()) {
    const { filament } = row, who = personOf(row.buyer), grams = Number(row.grams), price = centsOf(row.price);
    const by = REGISTER.includes(who) ? who : 'admin';
    const size = grams === 1000 ? 'a 1 kg roll' : `an opened roll with ${grams} g`;
    const shop = row['bought at'] || undefined; // a link or an address
    const text = price === 0 ? `${name(who)} brought in ${size} of ${filament} that is free to use${by === who ? '' : `, and ${name(by)} registered it`}.`
      : grams === 0 ? `${name(who)} registered an empty roll of ${filament}, bought long ago for ${money(price)}.`
      : `${name(who)} bought ${size} of ${filament} for ${money(price)}${shop ? ` at ${shop}` : ''}${by === who ? '' : `, and ${name(by)} registered it`}.`;
    await event(text, async () => {
      const { id } = await post(by, '/api/spoolman/spools', { filamentId: story.filaments[filament].id, initialWeight: 1000, remainingWeight: grams, price: price / 100, private: false,
        location: row.location, lotNumber: row.lot, spoolWeight: 190, comment: rich(row.comment) || undefined, purchase: shop, buyerId: ids[who] });
      story.rolls.push({ id, filament, price, bought: await now() });
    });
    // Such as "Admin $12.50, Alice $12.49".
    const owners = [...row['paid by'].matchAll(/(\w+) (\$[\d.]+)/g)].map(([, person, paid]) => ({ who: personOf(person), paid: centsOf(paid) }));
    if (!owners.length) continue;
    await event(owners.length === 1 ? `Admin put the ${filament} roll in ${name(owners[0].who)}’s name.`
      : `Admin split the ${filament} roll: ${list(owners.map((o) => `${name(o.who)} paid ${money(o.paid)}`))}.`, () =>
      post('admin', '/api/spool-accounts', { action: 'register', spool: roll(filament).id, grams, owners: owners.map((o) => ({ id: ids[o.who], paid: o.paid })) }));
  }
});

const load = (who, filament, printer, slot, where) =>
  event(`${name(who)} loaded ${filament} into ${where}.`, () => post(who, '/api/spools', { printerId: printer, slot, spoolmanId: roll(filament).id }));
When('{person} loads {string} into slot {int} of the {printer}', (who, filament, slot, printer) => load(who, filament, printer, slot - 1, `slot ${slot} of the ${PRINTERS[printer]}`));
When('{person} loads {string} into the {printer}', (who, filament, printer) => load(who, filament, printer, 0, `the ${PRINTERS[printer]}`));
When('Admin archives the empty {string} roll', (filament) =>
  event(`Admin archived the empty ${filament} roll.`, async () => {
    const empty = roll(filament);
    await spoolman('PATCH', `/spool/${empty.id}`, { archived: true });
    empty.archived = true;
  }));

// ---- Shares of a roll --------------------------------------------------------------------

When('{person} chips in {money} for a share of the {string} roll', (who, cents, filament) =>
  event(`${name(who)} chipped in ${money(cents)} for a share of the ${filament} roll.`, async () => {
    const spool = roll(filament).id;
    const { revision } = (await get('admin', '/api/spool-accounts')).contributions.find((c) => c.spool === spool);
    const body = { action: 'contribute', spool, revision, owners: [{ id: ids[who], paid: cents }] };
    const { preview } = await post('admin', '/api/spool-accounts', { ...body, preview: true });
    await post('admin', '/api/spool-accounts', { ...body, expected: preview });
  }));
const hand = async (from, to, grams, filament, terms) => post('admin', '/api/asset-transfers', { action: 'transfer', id: key(), kind: 'spool', asset: String(roll(filament).id),
  seller: ids[from], buyer: ids[to], quantity: grams * 1000, revision: 0, effective: date(dayOf(await now())), ...terms });
When('{person} gives {person} {int} g of the {string} roll', (from, to, grams, filament) =>
  event(`${name(from)} gave ${name(to)} ${grams} g of the ${filament} roll.`, () => hand(from, to, grams, filament, { mode: 'gift', cents: 0 })));
When('{person} sells {person} {int} g of the {string} roll for {money}, paid on the spot', (from, to, grams, filament, cents) =>
  event(`${name(from)} sold ${name(to)} ${grams} g of the ${filament} roll for ${money(cents)}, paid on the spot.`, () => hand(from, to, grams, filament, { mode: 'paid', cents })));
