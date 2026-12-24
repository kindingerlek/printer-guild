// The hub has one currency, written and typed as in the person's language.
const test = require('node:test');
const assert = require('node:assert/strict');
const { bundle } = require('./frontend-bundle');

const { formatMoney, formatPrice, currencySymbol, parseMoney, moneyInput, setCurrency, decimalInput, parseDecimal, originOf, i18n, renderForecast, renderFinal, renderApproval, renderTariff } = bundle(`
  export * from './frontend/currency';
  export * from './frontend/number';
  export * from './frontend/requests/costText';
  export { default as i18n } from './frontend/i18n';
  import { renderToStaticMarkup as render } from 'react-dom/server';
  import { ForecastDetails, FinalCosts } from './frontend/requests/RequestForecast';
  import { ApprovalForm } from './frontend/requests/ApprovalDialog';
  import { EnergyTariffSettings } from './frontend/settings/EnergyTariffSettings';
  export const renderForecast = (forecast) => render(<ForecastDetails forecast={forecast} />);
  export const renderFinal = (list) => render(<FinalCosts list={list} />);
  export const renderApproval = (options) => render(<ApprovalForm item={{ title: 'Part' }} options={options} />);
  export const renderTariff = () => render(<EnergyTariffSettings />);
`);
const { buildForecast } = require('../lib/cost-forecast');
const plain = (text) => text.replace(/\s/g, ' ');
const use = (language, currency) => { i18n.changeLanguage(language); setCurrency(currency); };
test.beforeEach(() => use('en', 'BRL'));

test('money follows the language and the hub’s currency', () => {
  const seen = (language, currency) => {
    use(language, currency);
    return [formatMoney(123403), formatPrice(0.123456), currencySymbol()].map(plain);
  };
  assert.deepEqual(seen('en', 'USD'), ['$1,234.03', '$0.123456', '$']);
  assert.deepEqual(seen('en', 'BRL'), ['R$1,234.03', 'R$0.123456', 'R$']);
  assert.deepEqual(seen('pt-BR', 'BRL'), ['R$ 1.234,03', 'R$ 0,123456', 'R$']);
  assert.deepEqual(seen('pt-BR', 'USD'), ['US$ 1.234,03', 'US$ 0,123456', 'US$']);
  assert.equal(plain(formatPrice(90)), 'US$ 90,00');
});

test('typed amounts become whole cents, whichever separator is used', () => {
  for (const language of ['en', 'pt-BR']) {
    use(language, 'BRL');
    for (const [text, cents] of [
      ['12,50', 1250], ['12.50', 1250], ['12,5', 1250], ['12', 1200], ['0', 0], ['0,01', 1], [' 19.99 ', 1999],
      ['1.234,50', 123450], ['1,234.50', 123450], ['1.234.567', 123456700], ['1234,5', 123450], ['1.15', 115], ['R$ 12,50', 1250],
    ]) assert.equal(parseMoney(text), cents, text);
  }
});

test('ambiguous, negative and invalid amounts are refused', () => {
  for (const text of ['1.234', '1,234', '12.345', '0.500', '-1', '-0,50', '+5', '', ' ', '.', '12,', ',5', '1,2,3', '1.23,45', '12.34.567', '1.234.50',
    '1.234,567', '1e3', 'abc', '12 50', 'US$ 5', '€5', '9'.repeat(20)]) assert.equal(parseMoney(text), null, text);
});

test('an amount put in a text field reads back the same', () => {
  for (const [language, text] of [['en', '1234.50'], ['pt-BR', '1234,50']]) {
    use(language, 'EUR');
    assert.equal(moneyInput(123450), text);
    for (const cents of [0, 1, 10, 99, 100, 115, 123456, 100000000]) assert.equal(parseMoney(moneyInput(cents)), cents);
    assert.equal(parseDecimal(decimalInput('0.123456')), '0.123456');
  }
  assert.equal(decimalInput('0.95'), '0,95');
  assert.equal(decimalInput(null), '');
  assert.deepEqual(['12,50', '12.50', '1.234,50', '-1'].map(parseDecimal), ['12.50', '12.50', '1234.50', null]);
});

test('forecasts, approval and tariff keep their numbers and change only the symbol', () => {
  const pricing = { price: '90', netGrams: '1000', source: 'spool', missing: null };
  const roll = { key: 'spoolman:1', name: 'Red', spoolmanId: 1, rollId: null, detail: '', loaded: [], remaining: 1, pricing };
  const colors = [{ index: 0, material: 'PLA', color: null, grams: 10 }, { index: 1, material: 'PLA', color: null, grams: 5 }];
  const forecast = buildForecast({ colors: colors.slice(0, 1), choices: { 0: { roll } }, energy: { kwh: '0.5', tariff: '0.95', source: 'default' }, currency: 'BRL' });
  const options = { colors, rolls: [roll], suggested: { 0: roll.key }, energyTariff: '0.95' };
  const pages = () => [renderForecast(forecast), renderFinal([{ version: 1, state: 'closed', sharedCents: 90, otherCents: 48 }]), renderApproval(options), renderTariff()].map(plain);
  use('en', 'USD');
  const [approved, final, approval, tariff] = pages();
  assert.match(approved, /10 g × \$90\.00 per 1,000 g/);
  assert.match(approved, /0\.5 kWh × \$0\.95/);
  assert.match(approved, /<strong>\$1\.38<\/strong>/);
  assert.match(final, /<strong>\$1\.38<\/strong>/);
  assert.match(approval, /Price per kg, in \$</);
  assert.match(approval, /Tariff, in \$ per kWh<\/label><\/div><input[^>]+value="0\.95"/);
  assert.match(tariff, /Tariff, in \$ per kWh/);
  assert.doesNotMatch([approved, final, approval, tariff].join(), /R\$|BRL/);
  use('pt-BR', 'EUR');
  const [other, , form] = pages();
  assert.match(other, /10 g × € 90,00 por 1\.000 g/);
  assert.match(other, /<strong>€ 1,38<\/strong>/);
  assert.match(form, /value="0,95"/);
  assert.match(originOf({ price: null, grams: '1', missing: 'currency' }), /moeda do hub/);
});
