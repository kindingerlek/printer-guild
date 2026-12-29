// What every step of the story shares: requests to the hub as each person, the
// clock, the sentences that become docs/demo-story.md and what exists so far.
const fs = require('node:fs');
const { plainText } = require('../../lib/markdown');

const need = (name) => process.env[name] || (() => { throw new Error(`${name} is missing. Run scripts/demo-seed/reset.sh instead.`); })();
const PASSWORD = '123456'; // every account of the demo
const DAY = 864e5;
const LAST_DAY = 56; // the day the seed runs; the story ends the day before

const NAMES = { admin: 'Admin', 'alice.carter': 'Alice', 'ben.walker': 'Ben', 'chloe.morgan': 'Chloe', 'daniel.reed': 'Daniel', 'emma.stone': 'Emma', 'frank.hughes': 'Frank' };
const PRINTERS = { ad5m: 'Adventurer 5M', kobrax: 'Kobra X' };
const keyOf = (names, value) => Object.keys(names).find((key) => names[key] === value) || (() => { throw new Error(`The story has no “${value}”`); })();
const personOf = (text) => keyOf(NAMES, text);
const printerOf = (text) => keyOf(PRINTERS, text);

// What the story made so far, by the name it uses for each. `print` is the last one started.
const story = { ids: {}, filaments: {}, rolls: [], files: {}, requests: {}, plans: {}, repairs: [], print: null, comment: null, expense: null, sale: null };
const { ids } = story;
// Of rolls of the same filament, the story means the last one bought that isn't archived.
const roll = (filament) => story.rolls.findLast((r) => r.filament === filament && !r.archived) || (() => { throw new Error(`Nobody bought ${filament} yet`); })();

// ---- Words -----------------------------------------------------------------------

const name = (who) => NAMES[who];
const money = (cents) => `$${(cents / 100).toFixed(2)}`;
const centsOf = (text) => Math.round(Number(text.replace('$', '')) * 100);
const list = (parts) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);
// A quote that ends the sentence, without a second full stop.
const quote = (text) => `“${text}”${/[.!?]$/.test(text) ? '' : '.'}`;
// Long texts are markdown, with "\n" for a new line. The written story has only their words.
const rich = (text = '') => text.replaceAll('\\n', '\n');
const words = (text) => quote(plainText(rich(text)));
const duration = (min) => [Math.floor(min / 60) && `${Math.floor(min / 60)} h`, min % 60 && `${min % 60} min`].filter(Boolean).join(' ');
const minutesOf = (text) => Number(/(\d+) h/.exec(text)?.[1] || 0) * 60 + Number(/(\d+) min/.exec(text)?.[1] || 0);

let keys = 0;
const key = () => `demo-request-${String(++keys).padStart(6, '0')}`; // the API asks for a unique one per entry

// ---- Requests --------------------------------------------------------------------

const sessions = {};
async function answer(response, what) {
  const text = await response.text();
  if (!response.ok) throw new Error(`${what}: ${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
const json = (method, data) => ({ method, body: data && JSON.stringify(data), headers: { 'Content-Type': 'application/json' } });
const control = async (what, data) => answer(await fetch(`${need('CONTROL_URL')}/${what}`, json('POST', data)), what);
const spoolman = async (method, url, data) => answer(await fetch(`${need('SPOOLMAN_SEED_URL')}/api/v1${url}`, json(method, data)), `Spoolman ${method} ${url}`);

const DESK = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
const PHONE = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';
// A browser of someone's: an address, a user agent and the cookie of its session.
function device(ip, userAgent) {
  let cookie = '';
  return async (method, url, data, type = 'application/json') => {
    const headers = { 'User-Agent': userAgent, 'X-Forwarded-For': ip, ...(cookie && { Cookie: cookie }), ...(data !== undefined && !(data instanceof FormData) && { 'Content-Type': type }) };
    const response = await fetch(need('HUB_URL') + url, { method, headers, body: data === undefined || Buffer.isBuffer(data) || data instanceof FormData ? data : JSON.stringify(data) });
    for (const set of response.headers.getSetCookie()) cookie = set.split(';')[0];
    return response;
  };
}
async function signIn(who, { ip = `192.168.1.${20 + Object.keys(NAMES).indexOf(who)}`, userAgent = DESK } = {}) {
  const browser = device(ip, userAgent);
  await answer(await browser('POST', '/api/auth/login', { username: who, password: PASSWORD }), `${who} signs in`);
  return browser;
}
async function signUp(code) {
  const browser = device('192.168.1.20', DESK);
  ids.admin = (await answer(await browser('POST', '/api/auth/setup', { code, username: 'admin', password: PASSWORD, name: 'Workshop Admin' }), 'setup')).user.id;
  sessions.admin = browser;
}
async function call(who, method, url, data, type) {
  const send = async () => (await (sessions[who] ||= await signIn(who)))(method, url, data, type);
  let response = await send();
  if (response.status === 401) { delete sessions[who]; response = await send(); } // away for over 30 days
  return answer(response, `${who} ${method} ${url}`);
}
const get = (who, url) => call(who, 'GET', url);
const post = (who, url, data = {}) => call(who, 'POST', url, data);
const patch = (who, url, data) => call(who, 'PATCH', url, data);
const put = (who, url, data) => call(who, 'PUT', url, data);
const upload = (who, url, data, type = 'application/octet-stream') => call(who, 'POST', url, data, type);

// Reads the hub's database, for what no API tells.
const rows = async (query, ...params) => (await control('sql', { sql: query, params })).rows;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Generous, as a busy machine can take minutes over a print.
async function until(what, test, seconds = 600) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(20)) {
    const found = await test();
    if (found) return found;
  }
  throw new Error(`Timed out waiting until ${what}`);
}
const printerState = async (id) => (await get('admin', '/api/printers')).find((p) => p.id === id);

// ---- Time and the written story ----------------------------------------------------

const today = Math.floor(Date.now() / DAY) * DAY;
const dayStart = (day) => today - (LAST_DAY - day) * DAY;
const date = (day) => new Date(dayStart(day)).toISOString().slice(0, 10);
const dayOf = (time) => LAST_DAY - Math.round((today - Math.floor(time / DAY) * DAY) / DAY);
const now = async () => (await control('clock', {})).now;
const at = (day, time) => {
  const [hour, minute] = time.split(':').map(Number);
  return control('clock', { to: dayStart(day) + (hour * 60 + minute) * 6e4 });
};
const wait = async (minutes) => control('clock', { to: (await now()) + minutes * 6e4 });

const chapters = [];
const chapter = (title) => chapters.push({ title, events: [] });
// Records what happened as a sentence, with the time it started, and does it.
async function event(sentence, work) {
  chapters.at(-1).events.push({ time: await now(), sentence });
  return work();
}
function writeStory(file) {
  const out = [
    '# The demo’s story', '',
    '<!-- Written by scripts/demo-seed/reset.sh from the story it runs. Change scripts/demo-seed/story.feature instead. -->', '',
    `What happens in the demo, in order. Each line comes from a step of \`scripts/demo-seed/story.feature\`, done through the hub’s API. Day ${LAST_DAY} is the day the seed runs and times are in UTC.`, '',
    `Everyone’s password is \`${PASSWORD}\`: ${list(Object.keys(NAMES).filter((who) => who !== 'frank.hughes').map((who) => `\`${who}\``))}.`,
  ];
  let count = 0;
  for (const { title, events } of chapters.filter((c) => c.events.length)) {
    out.push('', `## ${title}`);
    let last = null;
    for (const { time, sentence } of events) {
      const day = dayOf(time);
      if (day !== last) out.push('', `### Day ${day}`, '');
      last = day;
      out.push(`${++count}. \`${new Date(time).toISOString().slice(11, 16)}\` ${sentence}`);
    }
  }
  fs.writeFileSync(file, out.join('\n') + '\n');
  return count;
}

module.exports = {
  need, PASSWORD, LAST_DAY, NAMES, PRINTERS, PHONE, personOf, printerOf, story, ids, roll,
  name, money, centsOf, list, quote, rich, words, duration, minutesOf, key,
  sessions, answer, control, spoolman, signIn, signUp, call, get, post, patch, put, upload, rows, until, printerState,
  dayStart, date, dayOf, now, at, wait, chapter, event, writeStory,
};
