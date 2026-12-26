// The hub writes why a print ended in English; the job log shows it in the person's language.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { bundle } = require('./frontend-bundle');
const { endReason, i18n } = bundle(`
  export { endReason } from './frontend/jobs/model';
  export { default as i18n } from './frontend/i18n';
`);

test('why a print ended is translated, and a printer’s own message is kept', async () => {
  const idle = 'Printer went back to idle without reporting a finish (at 36%, layer 62 of 240)';
  await i18n.changeLanguage('en');
  assert.equal(endReason(idle), idle);
  await i18n.changeLanguage('pt-BR');
  assert.equal(endReason(idle), 'A impressora voltou a ficar parada sem informar o término (em 36%, camada 62 de 240)');
  assert.equal(endReason('Printer moved on to a & b (1).gcode (at 5%)'), 'A impressora passou para a & b (1).gcode (em 5%)');
  assert.equal(endReason('Nozzle clog (at 40%, layer 3)'), 'Nozzle clog (em 40%, camada 3)');
  assert.equal(endReason('Typed by hand'), 'Typed by hand');
});

test('every reason the hub writes has a translation', () => {
  const source = fs.readFileSync(path.join(__dirname, '../lib/jobs.js'), 'utf8');
  const written = [...source.matchAll(/this\.close\(open, '\w+', (?:state\.error \|\| )?'([^']+)'\)/g)].map((match) => match[1]);
  assert.equal(written.length, 3);
  const portuguese = require('../locales/pt-BR.json');
  for (const reason of written) assert.ok(portuguese[reason], reason);
});
