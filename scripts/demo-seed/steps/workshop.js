// The accounts, the printers and Home Assistant.
const fs = require('node:fs');
const path = require('node:path');
const { When, Then } = require('@cucumber/cucumber');
const { PRESETS } = require('../../../lib/permissions');
const { need, PASSWORD, PRINTERS, PHONE, ids, sessions, name, money, list, answer, spoolman, signIn, signUp, call, get, post, patch, put, until, printerState, event } = require('../hub');

When('Admin signs up for the first time', () => event('Admin signed up for the first time.', () => signUp(need('SETUP_CODE'))));
When('Admin sets the currency to US dollars and the energy price to {money} per kWh', (price) =>
  event(`Admin set the currency to US dollars and the energy price to ${money(price)} per kWh.`, async () => {
    await patch('admin', '/api/display-settings', { currency: 'USD' });
    await patch('admin', '/api/cost-settings', { energyTariff: (price / 100).toFixed(2) });
    await spoolman('POST', '/setting/currency', JSON.stringify('USD'));
  }));
When('Admin adds these users:', async (table) => {
  for (const { username, name: fullName, profile, 'shares costs': shares } of table.hashes()) {
    const partner = shares === 'yes';
    await event(`Admin added the user ${username} (${fullName}) with the base profile ${profile}${partner ? ', as a partner who shares costs' : ''}.`, async () => {
      ids[username] = (await post('admin', '/api/users', { username, name: fullName, password: PASSWORD, role: profile.toLowerCase(), partner })).id;
    });
  }
});
When('Admin joins the partners who share costs', () => event('Admin joined the partners who share costs.', () => patch('admin', `/api/users/${ids.admin}`, { partner: true })));
When('Admin gives {person} a library limit of {int} MB', (who, quotaMb) =>
  event(`Admin gave ${name(who)} a library limit of ${quotaMb} MB.`, () => patch('admin', `/api/users/${ids[who]}`, { quotaMb })));
When('Admin limits {person} to the {printer}', (who, printer) =>
  event(`Admin limited ${name(who)} to the ${PRINTERS[printer]}.`, () => patch('admin', `/api/users/${ids[who]}`, { permissions: { ...PRESETS.member, printers: [printer] } })));
When('Admin lets {person} print without a request', (who) =>
  event(`Admin let ${name(who)} print without a request.`, () =>
    patch('admin', `/api/users/${ids[who]}`, { permissions: { ...PRESETS.operator, claims: { ...PRESETS.operator.claims, 'print:direct': 'all' } } })));
When('{person} adds the profile photo {string}', (who, file) =>
  event(`${name(who)} added a profile photo.`, () => patch(who, '/api/auth/avatar', { photo: fs.readFileSync(path.join(__dirname, '../avatars', file)).toString('base64') })));
When('{person} leaves the workshop, and Admin deletes the account and moves its files to {person}', (who, heir) =>
  event(`${name(who)} left the workshop. Admin deleted the account and moved its files to ${name(heir)}.`, async () => {
    await call('admin', 'DELETE', `/api/users/${ids[who]}`, { library: 'transfer', to: ids[heir] });
    delete sessions[who];
  }));
When('{person} signs in from a phone', (who) =>
  event(`${name(who)} signed in from a phone.`, async () => {
    const phone = await signIn(who, { ip: '192.168.1.77', userAgent: PHONE });
    await answer(await phone('POST', '/api/auth/logout', {}), 'phone signs out');
  }));
When('{person} signs in after a month away and looks at the printers', (who) =>
  event(`${name(who)} signed in after a month away and looked at the printers.`, () => get(who, '/api/printers')));

// ---- Printers ------------------------------------------------------------------------

When('Admin sets the {printer} to wait for work instead of starting with a sample print', (printer) =>
  event(`Admin set the ${PRINTERS[printer]} to wait for work instead of starting with a sample print.`, () => patch('admin', `/api/printer-setup/${printer}`, { startPrinting: false })));
When('Admin sets the {printer} timelapses to one picture every {int} layers and {int} seconds long', (printer, layers, seconds) =>
  event(`Admin set the ${PRINTERS[printer]} timelapses to one picture every ${layers} layers and ${seconds} seconds long.`, () =>
    patch('admin', `/api/printer-setup/${printer}`, { timelapseEvery: { layers }, timelapseLength: seconds })));
When('Admin adds a simulated printer called {string}', (title) =>
  event(`Admin added a simulated printer called ${title}.`, () => post('admin', '/api/printer-setup', { type: 'mock', name: title })));
When('Admin removes {string} after trying it', (title) =>
  event(`Admin removed ${title} after trying it.`, () => call('admin', 'DELETE', `/api/printer-setup/${title.toLowerCase().replaceAll(' ', '-')}`)));
Then('both printers are ready', () => until('both printers are ready', async () => {
  for (const printer of Object.keys(PRINTERS)) if ((await printerState(printer))?.status !== 'idle') return false;
  return true;
}));
When('Admin records who owns the {printer}: {shares}', (printer, shares) =>
  event(`Admin recorded who owns the ${PRINTERS[printer]}: ${list(shares.map(([who, weight]) => `${name(who)} ${weight}%`))}.`, () =>
    post('admin', '/api/printer-assets', { action: 'ownership', printer, revision: 0, owners: shares.map(([who, weight]) => ({ id: ids[who], weight })) })));

const heat = (who, printer, heater, target) => post(who, `/api/printers/${printer}/control`, { action: 'temp', heater, target });
When('{person} preheats the {printer} to {int} °C and the bed to {int} °C', (who, printer, nozzle, bed) =>
  event(`${name(who)} preheated the ${PRINTERS[printer]} to ${nozzle} °C and the bed to ${bed} °C.`, async () => {
    await heat(who, printer, 'nozzle', nozzle);
    await heat(who, printer, 'bed', bed);
  }));
When('{person} turns off the heaters of the {printer}', (who, printer) =>
  event(`${name(who)} turned off the heaters of the ${PRINTERS[printer]}.`, async () => {
    await heat(who, printer, 'nozzle', 0);
    await heat(who, printer, 'bed', 0);
  }));
When('{person} homes the {printer}', (who, printer) =>
  event(`${name(who)} homed the ${PRINTERS[printer]}.`, () => post(who, `/api/printers/${printer}/control`, { action: 'home', axes: 'xyz' })));
When('{person} switches off the light of the {printer}', (who, printer) =>
  event(`${name(who)} switched off the light of the ${PRINTERS[printer]}.`, () => post(who, `/api/printers/${printer}/light`, { on: false })));

// ---- Home Assistant and notifications ----------------------------------------------------

When('Admin connects the {printer}’s smart plug and the buttons {string} and {string} to Home Assistant', (printer, lights, desk) =>
  event(`Admin connected the ${PRINTERS[printer]}’s smart plug and the buttons “${lights}” and “${desk}” to Home Assistant.`, async () => {
    // The simulated one in compose.demo.yaml, so the buttons can't reach a real device.
    const host = 'simulated-home-assistant';
    await put('admin', '/api/home-assistant', { enabled: true, url: `mqtt://${host}:1883` });
    const webhook = (id) => ({ via: 'webhook', target: `http://${host}:8123/api/webhook/${id}` });
    const button = (name, icon) => ({ name, icon, printer, ...webhook(`${name.toLowerCase().replaceAll(' ', '-')}-demo-webhook`) });
    return put('admin', '/api/home-assistant/actions', {
      power: { [printer]: { ...webhook(`${printer}-power-simulated`), state: { via: 'mqtt', topic: `plugs/${printer}/state` } } },
      automations: [button(lights, 'lightbulb'), button(desk, 'lamp-desk')],
    });
  }));
When('Home Assistant reports that the {printer}’s plug is on', (printer) =>
  event(`Home Assistant reported that the ${PRINTERS[printer]}’s plug is on.`, () =>
    until('the plug is reported', async () => (await printerState(printer)).power?.reported === 'on', 60)));
When('{person} turns off notifications about printers coming back online', (who) =>
  event(`${name(who)} turned off notifications about printers coming back online.`, () =>
    put(who, '/api/notifications/settings', { types: [{ type: 'printer.online', bell: false, push: false }] })));
When('{person} reads every notification', (who) =>
  event(`${name(who)} read every notification.`, async () => {
    const { items } = await get(who, '/api/notifications');
    await post(who, '/api/notifications/seen', { items: items.map(({ id, at }) => ({ id, at })) });
  }));
