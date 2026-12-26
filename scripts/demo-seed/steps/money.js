// Shared expenses, payments between people and the sale of a printer's share.
const { When } = require('@cucumber/cucumber');
const { PRINTERS, story, ids, name, money, quote, key, get, post, date, dayOf, now, event } = require('../hub');
const { categoryOf } = require('../money');

async function spend(who, cents, paidBy, text, title, printer = null) {
  const { id: categoryId } = await categoryOf(who, title);
  const options = await get(who, '/api/expense-options');
  const asset = printer && options.assets.find((a) => a.kind === 'printer' && a.id === printer);
  story.expense = await event(`${name(who)} recorded ${money(cents)} paid by ${name(paidBy)} for “${text}” (${title}), shared by ${asset ? `the owners of the ${PRINTERS[printer]}` : 'all partners'}.`, () =>
    post(who, '/api/expenses', { requestId: key(), kind: asset ? 'printer' : 'none', ...(asset ? { asset: printer, revision: asset.revision } : {}), categoryId, paidBy: ids[paidBy],
      description: text, totalCents: cents, members: asset ? asset.ownership : options.partners.map(({ id }) => ({ id, weight: '1' })) }));
}
When('{person} records {money} paid by {person} for {string} under {string}, shared by all partners', (who, cents, paidBy, text, category) => spend(who, cents, paidBy, text, category));
When('{person} records {money} paid by {person} for {string} under {string}, shared by the owners of the {printer}', (who, cents, paidBy, text, category, printer) =>
  spend(who, cents, paidBy, text, category, printer));
When('Admin creates the expense category {string}', (title) =>
  event(`Admin created the expense category ${title}.`, () => post('admin', '/api/expense-categories', { action: 'create', name: title, scopes: [] })));
When('Admin reverses that expense because {string}', (reason) =>
  event(`Admin reversed that expense: ${reason}.`, async () => {
    const { id, shares } = story.expense;
    for (const { userId } of shares) await post('admin', '/api/financial-entries', { requestId: key(), userId, kind: 'reversal', originalId: `expense:${id}`, description: `Reversal: ${reason}` });
  }));
When('{person} pays {person} {money}: {string}', (from, to, cents, text) =>
  event(`${name(from)} paid ${name(to)} ${money(cents)}: ${quote(text)}`, () =>
    post('admin', '/api/financial-entries', { requestId: key(), userId: ids[from], kind: 'payment', cents, description: text, recipientId: ids[to] })));

// ---- A printer sold in installments ----------------------------------------------------------

When('{person} sells a quarter of {person}’s share of the {printer} to {person} for {money}, in {int} monthly installments, the first due on day {int}', async (seller, _same, printer, buyer, cents, count, due) => {
  const id = key();
  await event(`${name(seller)} sold a quarter of ${name(seller)}’s share of the ${PRINTERS[printer]} to ${name(buyer)} for ${money(cents)}, in ${count} monthly installments.`, async () => {
    const { revision } = (await get('admin', '/api/printer-assets')).assets.find((a) => a.id === printer);
    await post('admin', '/api/asset-transfers', { action: 'transfer', id, kind: 'printer', asset: printer, seller: ids[seller], buyer: ids[buyer], quantity: 2500, revision, effective: date(dayOf(await now())), mode: 'installments', cents, count, firstDue: date(due) });
  });
  story.sale = { id, installment: cents / count };
});
const payInstallment = (number) => post('admin', '/api/asset-transfers', { action: 'pay', id: story.sale.id, number });
When('{person} pays {person} the first installment of the {printer}', (buyer, seller, printer) =>
  event(`${name(buyer)} paid ${name(seller)} the first installment of the ${PRINTERS[printer]}, ${money(story.sale.installment)}.`, () => payInstallment(1)));
When('{person} asks {person} for the second installment, and the payment is recorded', (seller, buyer) =>
  event(`${name(seller)} asked ${name(buyer)} for the second installment, and ${name(buyer)}’s payment of ${money(story.sale.installment)} was recorded.`, () => payInstallment(2)));
