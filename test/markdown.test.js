// The markdown of comments and notes: what is shown, and what the editor saves.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const esbuild = require('esbuild');
const { plainText } = require('../lib/markdown');
const { describeNotification } = require('../lib/notification-text');

const built = esbuild.buildSync({
  entryPoints: [path.join(__dirname, '../frontend/test-entry.tsx')], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
}).outputFiles[0].text;
const mod = { exports: {} };
new Function('module', 'exports', 'require', built)(mod, mod.exports, require);
const { renderMarkdown, reopen, typed } = mod.exports;
const shown = (text) => renderMarkdown(text).replace(/^<div class="markdown">|<\/div>$/g, '');

test('markdown is shown formatted, one line break included', () => {
  assert.equal(shown('**Dry** it *first*\nthen ~~wait~~ `print`'), '<p><strong>Dry</strong> it <em>first</em><br/>then <s>wait</s> <code>print</code></p>');
  assert.equal(shown('- a\n- b'), '<ul><li>a</li><li>b</li></ul>');
  assert.equal(shown('3. a\n4. b'), '<ol start="3"><li>a</li><li>b</li></ol>');
  assert.equal(shown('# Big'), '<h4>Big</h4>');
  assert.match(shown('> q\n\n```\n<x>\n```'), /<blockquote><p>q<\/p><\/blockquote><pre><code>&lt;x&gt;\n<\/code><\/pre>/);
});

test('nothing typed can run, load or lead out of the web', () => {
  assert.equal(shown('<img src=x onerror=alert(1)>'), '<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', '/api/users']) assert.doesNotMatch(shown(`[a](${url})`), /<a/, url);
  assert.match(shown('[shop](https://shop.example/a)'), /<a href="https:\/\/shop\.example\/a" target="_blank" rel="noopener noreferrer">shop<\/a>/);
  assert.match(shown('see https://shop.example/a.'), /<a href="https:\/\/shop\.example\/a"/);
  assert.doesNotMatch(shown('![x](https://spy.example/p.png)'), /<img/);
  assert.doesNotMatch(shown('part.md and shop.example'), /<a/);
});

test('text written before keeps its lines, even with symbols in it', () => {
  assert.equal(shown('one\n    two\n===\n&lt;'), '<p>one<br/>two<br/>===<br/>&amp;lt;</p>');
  assert.equal(shown('    indented'), '<p>indented</p>');
});

test('opening a text and saving it changes nothing', () => {
  for (const text of ['**Dry** it *first*', 'a\nb', 'a\n\nb', '- a\n- b\n\n1. c\n2. d', '> q', '### T\n\nx', '```\ncode *x*\n```', '~~a~~ `b`', '[shop](https://shop.example/a)', '**a *b* c**'])
    assert.equal(reopen(text), text);
});

test('symbols typed as text stay text', () => {
  for (const paragraphs of [['2*3*4 _x_ ~~y~~ `z` [a](b)'], ['# not a title', '- not a list', '1. one', '1) one', '> no', '+ no', '---'], ['a\n- b\n1) c\n# d\n> e'], ['<b>&amp;</b>'], ['nema17_mount_v2.gcode \\ x']]) {
    const saved = typed(paragraphs);
    const text = shown(saved);
    assert.doesNotMatch(text, /<(?!\/?p>|br\/>)/, saved);
    const back = text.replace(/^<p>|<\/p>$/g, '').split('</p><p>').map((p) => p.replaceAll('<br/>', '\n').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
    assert.deepEqual(back, paragraphs, saved);
  }
});

test('notifications leave the formatting out', () => {
  assert.equal(plainText('**Too thin**:\n\n- use *4 walls*\n- see [this](https://a.example)\n\n`ok`'), 'Too thin: use 4 walls, see this. ok');
  assert.equal(plainText('### Tips\n\n- slowly\n- dry'), 'Tips: slowly, dry.');
  assert.equal(plainText('one\n\ntwo:'), 'one two:');
  assert.equal(plainText(null), '');
  const { body } = describeNotification({ type: 'request.decided', params: { decision: 'rejected', title: 'Part', reason: '**Too** thin' } }, { t: (s) => s, today: '2027-01-01', locale: 'en' });
  assert.equal(body, 'Part · Too thin');
});
