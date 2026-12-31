// Limits and how long things are kept. A variable in the environment wins and can't
// be changed in the hub; the rest is set in Settings → General and kept in
// data/hub-settings.json. Only what differs from the default is saved.
const fs = require('node:fs');
const path = require('node:path');
const { writePrivate } = require('./private-file');

// `kept`: days before something is deleted, where 0 keeps it for good.
const SETTINGS = {
  versionDays: { env: 'VERSION_RETENTION_DAYS', fallback: 30, min: 0, max: 3650, kept: true },
  notificationDays: { env: 'NOTIFICATION_RETENTION_DAYS', fallback: 90, min: 0, max: 3650, kept: true },
  sessionDays: { env: 'SESSION_DAYS', fallback: 30, min: 1, max: 400 }, // browsers drop cookies after 400
  uploadMb: { env: 'MAX_UPLOAD_MB', fallback: 512, min: 1, max: 2000 }, // Node reads files of up to 2 GB
  requestMb: { env: 'MAX_REQUEST_MB', fallback: 100, min: 1, max: 2000 },
};
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const valid = ({ min, max }, value) => Number.isInteger(value) && value >= min && value <= max;

class HubSettings {
  constructor(dataDir, { env = process.env, log = console } = {}) {
    this.file = path.join(dataDir, 'hub-settings.json');
    this.managed = {};
    this.saved = {};
    let unreadable = false;
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const [key, rule] of Object.entries(SETTINGS)) if (valid(rule, saved?.[key])) this.saved[key] = saved[key];
    } catch (err) {
      if (err.code !== 'ENOENT') {
        unreadable = true;
        log.warn(`Settings: can't read ${path.basename(this.file)}: ${err.message}. Nothing is cleaned up until it's saved again.`);
      }
    }
    for (const [key, rule] of Object.entries(SETTINGS)) {
      // Whoever chose to keep things must not lose them to a damaged file or a typo.
      if (unreadable && rule.kept) this.saved[key] = 0;
      const text = String(env[rule.env] ?? '').trim(); // Compose passes unset ones as empty
      if (!text) continue;
      if (/^\d+$/.test(text) && valid(rule, Number(text))) this.managed[key] = Number(text);
      else {
        if (rule.kept) this.managed[key] = 0;
        log.warn(`${rule.env} must be a whole number from ${rule.min} to ${rule.max}: ${rule.kept ? 'nothing is deleted until it’s fixed' : 'ignored'}`);
      }
    }
  }

  get(key) { return this.managed[key] ?? this.saved[key] ?? SETTINGS[key].fallback; }
  values() { return Object.fromEntries(Object.keys(SETTINGS).map((key) => [key, this.get(key)])); }

  // For Settings → General.
  view() {
    return Object.fromEntries(Object.entries(SETTINGS).map(([key, { env, fallback, min, max }]) =>
      [key, { value: this.get(key), fallback, min, max, env, managed: key in this.managed }]));
  }

  save(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail('Invalid settings');
    const next = { ...this.saved };
    for (const [key, value] of Object.entries(input)) {
      if (!Object.hasOwn(SETTINGS, key)) throw fail('Invalid settings');
      if (key in this.managed) throw fail('This setting is fixed by a variable on the hub container', 409);
      if (!valid(SETTINGS[key], value)) throw fail('Enter a valid value');
      next[key] = value;
    }
    for (const key of Object.keys(next)) if (next[key] === SETTINGS[key].fallback) delete next[key];
    writePrivate(this.file, JSON.stringify(next, null, 2));
    this.saved = next;
    return this.view();
  }
}

// PUSH_PROMPT=false: don't ask about push notifications on the first visit.
const pushPromptFromEnv = (env = process.env) => !/^(false|0|no|off)$/i.test(String(env.PUSH_PROMPT ?? '').trim());

module.exports = { HubSettings, SETTINGS, pushPromptFromEnv };
