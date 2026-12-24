// The G-code viewer's buttons and lists are the hub's own, not the browser's.
const test = require('node:test');
const assert = require('node:assert/strict');
const esbuild = require('esbuild');

const code = esbuild.buildSync({
  stdin: {
    contents: `
      import { renderToStaticMarkup } from 'react-dom/server';
      import { LinePanel } from './frontend/gcode/LinePanel';
      import { PlayBar } from './frontend/gcode/PlayBar';
      export const bar = (playback) => renderToStaticMarkup(<PlayBar playback={playback} />);
      export const panel = (props) => renderToStaticMarkup(<LinePanel {...props} />);`,
    loader: 'tsx',
    resolveDir: `${__dirname}/..`,
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  logLevel: 'error',
}).outputFiles[0].text;
const viewer = { exports: {} };
new Function('module', 'exports', 'require', code)(viewer, viewer.exports, require);
const { bar, panel } = viewer.exports;

test('the play bar picks its speed from the shared select', () => {
  const html = bar({ step: null, steps: 9, last: 3, layers: 5, playing: false, speed: 60, setSpeed() {}, toggle() {}, go() {} });
  assert.doesNotMatch(html, /<select| title=/);
  assert.match(html, /data-select[^>]*aria-label="Speed|aria-label="Speed[^>]*data-select/);
  assert.match(html, />60×</);
  // At the end of the layer, that button keeps the focus and says it does nothing.
  assert.match(html, /aria-label="End of the layer"[^>]*aria-disabled="true"/);
  assert.doesNotMatch(html, /aria-label="Start of the layer"[^>]*aria-disabled/);
});

test('line types and moves are shown and hidden without native tooltips', () => {
  const html = panel({
    title: 'Line type', at: 0, segments: 2, colored: true, hidden: [2], onToggle() {},
    types: [{ id: 1, label: 'Outer wall', color: '#f00' }, { id: 2, label: 'Infill', color: '#0f0' }],
    moves: [{ id: 'wipe', label: 'Wipe', colors: ['#00f'], shown: true, toggle() {} }],
  });
  assert.doesNotMatch(html, / title=/);
  assert.match(html, /aria-pressed="true">.*Outer wall.*aria-pressed="false">.*Infill/);
  assert.match(html, /class="hub-check"><input type="checkbox" checked="".*Wipe/);
});
