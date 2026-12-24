// Dates as people read them, in the person's language and their own time zone.
process.env.TZ = 'America/Sao_Paulo';
const test = require('node:test');
const assert = require('node:assert/strict');
const { bundle } = require('./frontend-bundle');

const { formatDate, formatFullDate, machineDate, i18n, renderDate } = bundle(`
  export * from './frontend/dates';
  export { default as i18n } from './frontend/i18n';
  import { renderToStaticMarkup } from 'react-dom/server';
  import { DateTime } from './frontend/components/DateTime';
  export const renderDate = (props) => renderToStaticMarkup(<DateTime {...props} />);
`);
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const now = new Date(2026, 5, 10, 12, 0).getTime();
// ICU versions differ in which space goes before "PM".
const show = (value, at = now) => formatDate(value, at).replace(/\s/g, ' ');
const speak = (language) => i18n.changeLanguage(language);
const inZone = (zone, run) => {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try { run(); } finally { process.env.TZ = before; }
};
test.beforeEach(() => speak('en'));

test('near moments are relative, in both directions', () => {
  for (const [away, past, future] of [
    [0, 'now', 'now'],
    [MINUTE - 1, 'now', 'now'],
    [MINUTE, '1 minute ago', 'in 1 minute'],
    [HOUR - 1, '59 minutes ago', 'in 59 minutes'],
    [2 * HOUR, '2 hours ago', 'in 2 hours'],
    [DAY - 1, '23 hours ago', 'in 23 hours'],
    [DAY, 'yesterday', 'tomorrow'],
    [3 * DAY, '3 days ago', 'in 3 days'],
    [7 * DAY, '7 days ago', 'in 7 days'],
  ]) assert.deepEqual([show(now - away), show(now + away)], [past, future]);
  // Two calendar days away, though less than 48 hours.
  assert.equal(show(new Date(2026, 5, 8, 20, 0)), '2 days ago');
});

test('farther moments are short, with the year only when it is another', () => {
  assert.equal(show(new Date(2026, 5, 2, 16, 19)), 'Jun 2, 4:19 PM');
  assert.equal(show(new Date(2026, 5, 18, 0, 0)), 'Jun 18, 12:00 AM');
  assert.equal(show(new Date(2025, 11, 3, 16, 19)), 'Dec 3, 2025, 4:19 PM');
  const newYear = new Date(2027, 0, 1, 0, 30);
  assert.equal(show(new Date(2026, 11, 31, 23, 45), newYear), '45 minutes ago');
  assert.equal(show('2026-12-31', newYear), 'yesterday');
  assert.equal(show('2026-12-20', newYear), 'Dec 20, 2026');
  assert.equal(show('2027-01-20', newYear), 'Jan 20');
});

test('a day without a time is the same day in every time zone', () => {
  for (const zone of ['Pacific/Kiritimati', 'America/Sao_Paulo', 'Pacific/Pago_Pago', 'UTC'])
    inZone(zone, () => {
      for (const at of [new Date(2026, 11, 3, 0, 0), new Date(2026, 11, 3, 23, 59)])
        assert.deepEqual(
          ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-08', '2026-12-10', '2026-12-11', '2026-11-25'].map((day) => show(day, at)),
          ['yesterday', 'today', 'tomorrow', 'in 5 days', 'in 7 days', 'Dec 11', 'Nov 25'],
        );
      assert.equal(formatFullDate('2026-12-03'), 'Thursday, December 3, 2026');
      assert.equal(machineDate('2026-12-03'), '2026-12-03');
    });
});

test('daylight saving does not move a date to another day', () =>
  inZone('America/New_York', () => {
    // Clocks go forward on March 8 and back on November 1, 2026.
    assert.equal(show('2026-03-09', new Date(2026, 2, 7, 23, 30)), 'in 2 days');
    assert.equal(show(new Date(2026, 2, 9, 9, 0), new Date(2026, 2, 7, 9, 0)), 'in 2 days');
    assert.equal(show('2026-11-08', new Date(2026, 10, 1, 0, 30)), 'in 7 days');
    assert.equal(show('2026-10-31', new Date(2026, 10, 1, 23, 30)), 'yesterday');
    // November 1 has 25 hours.
    assert.equal(show(new Date(2026, 10, 1, 0, 5), new Date(2026, 10, 1, 23, 50)), '24 hours ago');
  }));

test('dates follow the language chosen in the hub', () => {
  speak('pt-BR');
  assert.deepEqual([show(now - 2 * HOUR), show(now + 3 * DAY), show('2026-06-10'), show('2026-06-11')], ['há 2 horas', 'em 3 dias', 'hoje', 'amanhã']);
  assert.match(show(new Date(2025, 11, 3, 16, 19)), /^3 de dez\. de 2025, 16:19$/);
  assert.match(formatFullDate(new Date(2026, 11, 3, 16, 19)), /^quinta-feira, 3 de dezembro de 2026.*16:19$/);
});

test('anything that is not a date shows a dash', () => {
  for (const value of [null, undefined, '', 'soon', NaN, Infinity, new Date(NaN), '2026-02-30', '2026-13-01'])
    assert.deepEqual([formatDate(value, now), formatFullDate(value), machineDate(value)], ['—', '—', null], String(value));
  assert.equal(renderDate({ value: null }), '<span>—</span>');
});

test('the component is a time element, a Tab stop only when asked', () => {
  const value = now - 2 * HOUR;
  assert.equal(renderDate({ value, now }), `<time dateTime="${new Date(value).toISOString()}">2 hours ago</time>`);
  assert.match(renderDate({ value: '2026-06-11', now, focusable: true, className: 'due' }), /^<time dateTime="2026-06-11" class="due" tabindex="0">tomorrow<\/time>$/i);
});
