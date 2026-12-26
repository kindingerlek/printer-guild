// The last scenario: checks what the story left behind and writes it down.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Then } = require('@cucumber/cucumber');
const { need, story, sessions, LAST_DAY, dayStart, now, rows, spoolman, post, writeStory } = require('../hub');
const { snapshot } = require('../snapshot');

Then('the story ended before today', async () => assert.ok((await now()) < dayStart(LAST_DAY)));
// Spoolman stamps with real time: put its dates where the story has them.
Then('Spoolman gets the dates of the story', async () => {
  for (const u of await rows("SELECT spool_id id, MIN(updated_at) first, MAX(updated_at) last FROM spool_debits WHERE status = 'applied' GROUP BY spool_id"))
    await spoolman('PATCH', `/spool/${u.id}`, { first_used: new Date(u.first).toISOString(), last_used: new Date(u.last).toISOString() });
  // No API sets when something was registered, so reset.sh does it with this file.
  fs.writeFileSync(need('SPOOLMAN_DATES'), JSON.stringify({ catalog: dayStart(2) + 9 * 36e5, spools: story.rolls.map(({ id, bought }) => [id, bought]) }));
});
Then('all the data is in English, and its fingerprint and the written story are saved', async () => {
  const { text, hash } = await snapshot();
  fs.writeFileSync(need('SNAPSHOT_FILE'), text);
  assert.doesNotMatch(text, /Impress(ão|ora)|Manuten|Peça|Energia|Ferramenta/);
  const events = writeStory(process.env.STORY_FILE || path.join(__dirname, '../../../docs/demo-story.md'));
  console.log(`\n${events} events. Data fingerprint: ${hash}`);
});
Then('everyone signs out', async () => {
  for (const who of Object.keys(sessions)) await post(who, '/api/auth/logout');
});
