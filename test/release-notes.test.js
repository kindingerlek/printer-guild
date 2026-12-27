const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { releaseNotes } = require('../scripts/release-notes');

const changelog = `# Changelog

## Unreleased

### Added
- Not out yet.

## 1.10.0 — 2026-01-02

See the
[guide](docs/a.md#b) and [site](https://example.com).

### Added
- **One.** Starts here
  and ends here.
- Two.

## 1.1.0 — 2026-01-01

First.
`;

test('a release has only its own section, unwrapped, with links to the tag', () => {
  assert.equal(
    releaseNotes(changelog, 'v1.10.0'),
    `See the [guide](https://github.com/kindingerlek/printer-guild/blob/v1.10.0/docs/a.md#b) and [site](https://example.com).

### Added
- **One.** Starts here and ends here.
- Two.
`
  );
  assert.equal(releaseNotes(changelog, 'v1.1.0'), 'First.\n');
});

test('a numbered build uses the notes of its version', () => {
  assert.equal(releaseNotes(changelog, 'v1.1.0-2'), 'First.\n');
});

test('a tag with no section, or that is not a version, is refused', () => {
  assert.throws(() => releaseNotes(changelog, 'v1.2.0'), /nothing under/);
  assert.throws(() => releaseNotes(changelog, 'v1.1'), /version tag/);
  assert.throws(() => releaseNotes(changelog, 'v1.1.0-beta'), /version tag/);
});

test("the current version's notes fit in a GitHub release", () => {
  const root = path.join(__dirname, '..');
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(releaseNotes(fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), `v${version}`).length < 125000);
});
