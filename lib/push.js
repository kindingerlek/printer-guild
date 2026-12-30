// Web Push: sends notifications to browsers that asked for them, also while the
// hub isn't open. Each browser belongs to the session that turned it on.
const webpush = require('web-push');

// Where browsers really have their push services. Anything else is refused, so
// a made-up address can't turn the hub into a way of reaching other machines.
const SERVICES = [/^fcm\.googleapis\.com$/, /^jmt17\.google\.com$/, /\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.notify\.windows\.com$/];
const CONTACT = 'https://github.com/kindingerlek/printer-guild'; // required by the standard; the same for every hub
const MAX_PER_USER = 20;
// The service may call a new subscription gone for some seconds, until it knows it.
const NEW_MS = 5 * 60 * 1000;
const RETRY_MS = 5000;
const fail = (message) => Object.assign(new Error(message), { status: 400 });

function checkEndpoint(endpoint) {
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw fail('Invalid push subscription');
  }
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || url.protocol !== 'https:' || url.port || url.username || url.password || !SERVICES.some((s) => s.test(url.hostname)))
    throw fail('Unsupported push service');
}

class Push {
  constructor(db, { sessionAlive, send = webpush.sendNotification, log = console.warn, retryMs = RETRY_MS }) {
    Object.assign(this, { db, sessionAlive, send, log, retryMs });
    let keys = db.prepare('SELECT public,private FROM push_keys WHERE id=1').get();
    if (!keys) {
      const made = webpush.generateVAPIDKeys();
      keys = { public: made.publicKey, private: made.privateKey };
      db.prepare('INSERT INTO push_keys VALUES (1,?,?)').run(keys.public, keys.private);
    }
    this.keys = keys;
  }
  get publicKey() {
    return this.keys.public;
  }
  subscribe(user, session, subscription) {
    const { endpoint, keys } = subscription || {};
    checkEndpoint(endpoint);
    const key = (value, bytes) => typeof value === 'string' && /^[\w-]+=*$/.test(value) && Buffer.from(value, 'base64url').length === bytes;
    if (!key(keys?.p256dh, 65) || !key(keys?.auth, 16)) throw fail('Invalid push subscription');
    const { n } = this.db.prepare('SELECT COUNT(*) n FROM push_subscriptions WHERE user=? AND endpoint!=?').get(user, endpoint);
    if (n >= MAX_PER_USER) throw fail('Too many browsers get push notifications');
    this.db.prepare('INSERT OR REPLACE INTO push_subscriptions VALUES (?,?,?,?,?,?)').run(endpoint, user, session, keys.p256dh, keys.auth, Date.now());
  }
  unsubscribe(user, endpoint) {
    this.db.prepare('DELETE FROM push_subscriptions WHERE user=? AND endpoint=?').run(user, String(endpoint));
  }
  endSessions(ids) {
    const remove = this.db.prepare('DELETE FROM push_subscriptions WHERE session=?');
    for (const id of ids) remove.run(id);
  }
  async notify(user, payload) {
    const rows = this.db.prepare('SELECT * FROM push_subscriptions WHERE user=?').all(user);
    await Promise.all(
      rows.map(async (row) => {
        if (!this.sessionAlive(row.session, user)) return this.endSessions([row.session]);
        const isNew = Date.now() - row.created_at < NEW_MS;
        const isGone = (err) => [404, 410].includes(err.statusCode);
        const send = () =>
          this.send({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, JSON.stringify(payload), {
            vapidDetails: { subject: CONTACT, publicKey: this.keys.public, privateKey: this.keys.private },
            TTL: 24 * 3600,
            timeout: 10000,
          });
        try {
          await send().catch(async (err) => {
            if (!isNew || !isGone(err)) throw err;
            await new Promise((done) => setTimeout(done, this.retryMs));
            // Unless it was signed out or turned off meanwhile.
            if (this.db.prepare('SELECT 1 FROM push_subscriptions WHERE endpoint=? AND session=?').get(row.endpoint, row.session)) await send();
          });
        } catch (err) {
          // The browser dropped it, or its site data was cleared.
          if (isGone(err) && !isNew) this.unsubscribe(user, row.endpoint);
          else this.log(`Could not send a push notification: ${err.statusCode || err.code || err.message}`);
        }
      })
    );
  }
}

module.exports = { Push };
