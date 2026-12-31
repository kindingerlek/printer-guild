// Opens the pages in a real browser at phone and tablet widths: none may be wider than the screen.
// Needs Chrome or Chromium (or CHROME_PATH) and `npm run build:frontend`; skipped without them, except on CI.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chrome, startBrowser } = require('./browser');
const { startHub } = require('./start-hub');

const built = fs.existsSync(path.join(__dirname, '../public/build/fork.js'));
const missing = !chrome ? 'Chrome not found' : !built ? 'frontend not built' : false;

const WIDTHS = [360, 390, 768];
const PAGES = [
  'printers', 'control/sim', 'library', 'my-requests', 'request-new', 'queue', 'requests', 'jobs', 'jobs/items', 'timelapses', 'spools',
  'maintenance', 'statement', 'statement/general', 'statement/assets', 'statement/transfers', 'settings/general', 'settings/printers',
  'settings/users', 'settings/storage', 'settings/profiles', 'settings/slicer-bridge', 'settings/home-assistant', 'account',
];

// Runs in the page once it has settled: the document's width and what sticks out of it.
const measure = `(async () => {
  const shown = () => document.querySelector('.view:not([hidden])')?.innerText.trim();
  for (let i = 0; i < 100 && !(shown() && document.querySelector('.me')?.innerText.trim()); i++) await new Promise((r) => setTimeout(r, 50));
  let before;
  for (let i = 0; i < 20 && before !== (before = document.body.innerText.length); i++) await new Promise((r) => setTimeout(r, 100));
  const width = screen.width;
  return {
    ready: !!shown(),
    width: document.documentElement.scrollWidth,
    alone: document.querySelector('#fork-printers > .card:only-child')?.offsetWidth,
    wide: [...document.querySelectorAll('body *')]
      .filter((e) => e.checkVisibility() && e.getBoundingClientRect().right > width + 1)
      .slice(0, 4).map((e) => e.tagName.toLowerCase() + '.' + e.getAttribute('class')),
  };
})()`;

test('no page is wider than a phone or a tablet', { skip: process.env.CI ? false : missing, timeout: 120000 }, async () => {
  assert.equal(missing, false);
  const hub = await startHub();
  let browser;
  try {
    const cookie = hub.admin;
    const locale = await hub.call('/api/auth/locale', { cookie, method: 'PATCH', body: { locale: 'pt-BR' } }); // the longer language
    assert.equal(locale.status, 200);
    const long = 'suporte_monitor_articulado_versao_final_revisada_PLA_0.2mm.gcode';
    const gcode = '; filament_type = PLA\n; filament used [g] = 10\n; estimated printing time = 1h\nG1 X1';
    const upload = await fetch(`${hub.base}/api/library?name=${long}${await hub.into(cookie)}`, { method: 'POST', headers: { Origin: hub.base, Cookie: cookie }, body: gcode });
    assert.equal(upload.status, 200);
    const request = await hub.call('/api/print-requests', {
      cookie,
      body: { title: 'Suporte de parede para fone de ouvido com passagem de cabo', fileName: long, file: Buffer.from(gcode) },
    });
    assert.equal(request.status, 201);
    assert.equal((await hub.call('/api/jobs', { cookie, body: { file: long, printerId: 'sim', hours: 3 } })).status, 200);

    browser = await startBrowser();
    const [name, value] = cookie.split(/=(.*)/s);
    const problems = [];
    await Promise.all(
      WIDTHS.map(async (width) => {
        // Separate contexts: Chrome shares six connections per host, and every open page keeps some.
        const { browserContextId } = await browser.send('Target.createBrowserContext');
        await browser.send('Storage.setCookies', { browserContextId, cookies: [{ name, value, url: hub.base }] });
        for (const hash of [...PAGES, `request/${request.data.id}`]) {
          // A tab per page: closing it also closes its event stream and camera.
          const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId });
          const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
          const page = (method, params) => browser.send(method, params, sessionId);
          await page('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: true, screenWidth: width, screenHeight: 800 });
          await page('Emulation.setTouchEmulationEnabled', { enabled: true });
          await page('Page.navigate', { url: `${hub.base}/#${hash}` });
          const { result, exceptionDetails } = await page('Runtime.evaluate', { expression: measure, awaitPromise: true, returnByValue: true });
          if (exceptionDetails) problems.push(`${hash} at ${width}px: ${exceptionDetails.exception?.description || exceptionDetails.text}`);
          else if (!result.value.ready) problems.push(`${hash} at ${width}px: nothing shown`);
          else if (result.value.width > width) problems.push(`${hash} at ${width}px: ${result.value.width}px wide (${result.value.wide.join(', ')})`);
          // One printer alone is as wide as a column beside another.
          if (hash === 'printers' && !(width < 768 ? result.value?.alone > width / 2 : result.value?.alone < width / 2))
            problems.push(`${hash} at ${width}px: the only card is ${result.value?.alone}px wide`);
          await browser.send('Target.closeTarget', { targetId });
        }
      })
    );
    assert.deepEqual(problems, []);
  } finally {
    await browser?.stop();
    await hub.stop();
  }
});
