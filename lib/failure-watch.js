// Watches the camera during a print for signs of a failure ("spaghetti", a part
// that came loose), and tells people or pauses the print. The pictures are read
// by Obico's detector, a container of its own (docs/installation.md); this decides
// what its answers mean.
//
// One picture proves nothing, so it goes by the trend, less what this camera
// scores when all is well. The numbers are the ones Obico documents for a picture
// every 10 seconds: https://github.com/TheSpaghettiDetective/obico-server/tree/release/ml_api
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

const INTERVAL_MS = 10 * 1000;
const TIMEOUT_MS = 30 * 1000;
const BLIND_MS = 30 * 1000; // pictures have to be missing this long before it's said
const PAUSE_MS = 60 * 1000; // a printer still printing this long after a pause didn't take it
const QUIET_FRAMES = 30; // the start of a print is easy to misread
const TREND_WEIGHT = 2 / 13; // an average over 12 pictures
const RECENT_FRAMES = 310;
const NORMAL_FRAMES = 7200;
const LOW = 0.38;
const HIGH = 0.78;
const OVER_RECENT = 3.8;
const FAILURE_FACTOR = 1.75;
// On a new camera one terrible picture would do by the numbers alone, so signs have
// to show in this many of the latest ones too.
const LATEST = 5;
const SIGNS = 3;
const SENSITIVITY = { low: 0.8, medium: 1, high: 1.2 };
const ACTIONS = ['notify', 'pause'];
const RANK = { none: 0, suspect: 1, failure: 2 };
const EXT = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png' };
const TYPE = { jpg: 'image/jpeg', png: 'image/png' };

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

const migration = `
BEGIN IMMEDIATE;
CREATE TABLE failure_watch(printer TEXT PRIMARY KEY, state TEXT NOT NULL);
CREATE TABLE failure_alerts(
  id INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT NOT NULL, printer_id TEXT NOT NULL, at INTEGER NOT NULL, level TEXT NOT NULL,
  boxes TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, ext TEXT NOT NULL,
  pause TEXT, answer TEXT, answered_by TEXT, answered_at INTEGER
);
CREATE INDEX failure_alerts_job ON failure_alerts(job_id);
COMMIT;`;

// { action, sensitivity } as saved with a printer, or null: not watched.
function watchOf(value) {
  if (!value) return null;
  const { action = 'notify', sensitivity = 'medium' } = value;
  if (!ACTIONS.includes(action) || !Object.hasOwn(SENSITIVITY, sensitivity)) throw new Error('Invalid failure detection settings');
  return { action, sensitivity };
}

// Width and height of a JPEG or PNG, from its header.
function imageSize(data) {
  if (data.length > 24 && data.readUInt32BE(0) === 0x89504e47) return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  if (data.length > 4 && data.readUInt16BE(0) === 0xffd8)
    for (let at = 2; at + 9 < data.length && data[at] === 0xff;) {
      const marker = data[at + 1];
      if (marker === 0xff) { at += 1; continue; } // padding
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { width: data.readUInt16BE(at + 7), height: data.readUInt16BE(at + 5) };
      at += 2 + data.readUInt16BE(at + 2);
    }
  throw new Error('The camera sent something that isn’t a JPEG or PNG picture');
}

// The boxes that count: `[label, confidence, [center x, center y, width, height]]`
// in, those centered in the part of the picture people see out.
function boxesIn(detections, { width, height }, crop) {
  const inside = (v, from, size) => v >= from && v <= from + size;
  return detections
    .map(([, confidence, [x, y, w, h]]) => ({ confidence, x, y, w, h }))
    .filter((b) => [b.confidence, b.x, b.y, b.w, b.h].every(Number.isFinite))
    .filter((b) => !crop || (inside(b.x / width, crop.x, crop.w) && inside(b.y / height, crop.y, crop.h)));
}

const average = (mean, value, count, most) => mean + (value - mean) / Math.min(count, most);
const newRound = () => ({ frames: 0, trend: 0, recent: 0, latest: [] });

// Adds one picture's score. `normal` is the camera's own and outlives the print.
function addScore(round, normal, score) {
  round.frames += 1;
  round.latest = [...round.latest, score].slice(-LATEST);
  normal.frames += 1;
  round.trend += (score - round.trend) * TREND_WEIGHT;
  round.recent = average(round.recent, score, round.frames, RECENT_FRAMES);
  normal.mean = average(normal.mean, score, normal.frames, NORMAL_FRAMES);
}

function levelOf(round, normal, sensitivity = 'medium') {
  if (round.frames <= QUIET_FRAMES || round.latest.filter((score) => score - normal.mean > LOW).length < SIGNS) return 'none';
  const result = (round.trend - normal.mean) * SENSITIVITY[sensitivity];
  const bad = (value) => value > HIGH || (value >= LOW && value > (round.recent - normal.mean) * OVER_RECENT);
  return bad(result / FAILURE_FACTOR) ? 'failure' : bad(result) ? 'suspect' : 'none';
}

// Events: `change` (printer id) when what people see changed, `alert` (job, alert)
// for news, `over` (job id) once there is nothing left to answer.
class FailureWatch extends EventEmitter {
  // `url` is the detector's address and `hubUrl` the hub's, as the detector reaches
  // it. `frame(driver)` takes a picture, `driver(printer id)` is a running driver and
  // `openJob(printer id)` its running print.
  constructor(db, dataDir, { url, hubUrl, frame, driver, openJob, intervalMs = INTERVAL_MS, log = console }) {
    super();
    Object.assign(this, { db, frame, driver, openJob, intervalMs, log });
    this.url = String(url || '').trim().replace(/\/+$/, '');
    this.hubUrl = String(hubUrl || '').replace(/\/+$/, '');
    this.dir = path.join(dataDir, 'failures');
    this.pictures = new Map(); // secret -> the picture the detector may fetch now
    this.live = new Map(); // printer id -> what needn't outlive a restart
    this.states = new Map();
    for (const row of db.prepare('SELECT printer, state FROM failure_watch').all()) this.states.set(row.printer, JSON.parse(row.state));
  }

  state(id) {
    if (!this.states.has(id)) this.states.set(id, { print: null, normal: null });
    return this.states.get(id);
  }
  save(id) {
    this.db.prepare('INSERT OR REPLACE INTO failure_watch VALUES (?, ?)').run(id, JSON.stringify(this.state(id)));
  }
  now(id) {
    if (!this.live.has(id)) this.live.set(id, { busy: false, lastAt: 0, failingSince: null, reason: null, shown: 'null' });
    return this.live.get(id);
  }

  // Every printer update, and every second.
  step(driver, now = Date.now()) {
    const { id, status, online } = driver.state;
    const settings = driver.cfg.failureWatch;
    const job = this.openJob(id);
    const state = this.states.get(id);
    if (!settings && !state?.print) return;
    if (state?.print && (!settings || state.print.job !== job?.id)) this.finish(id);
    if (settings && job && online) {
      const { print } = this.state(id);
      if (print) this.followPause(driver, job, print, now);
      if (status === 'printing') this.watch(driver, job, now);
    }
    this.show(id);
  }

  finish(id) {
    const state = this.state(id);
    const { job } = state.print;
    state.print = null;
    this.live.delete(id);
    this.save(id);
    this.emit('over', job);
    this.emit('change', id);
  }

  // What the hub asked for has to happen, and a print resumed anywhere, also on the
  // printer itself, is watched again from the start.
  followPause(driver, job, print, now) {
    const { id, status } = driver.state;
    const alert = this.pending(print);
    if (!alert) return;
    if (status === 'paused') {
      if (print.paused) return;
      print.paused = true;
      if (alert.pause === 'sent') this.setPause(alert.id, 'done');
      this.save(id);
    } else if (status === 'printing' && print.paused) {
      this.settle(id, alert.id, 'watch', null);
    } else if (status === 'printing' && alert.pause === 'sent' && now - print.pauseAt >= PAUSE_MS) {
      this.setPause(alert.id, 'failed');
      this.emit('alert', job, this.alert(alert.id));
    }
  }
  setPause(alert, pause) { this.db.prepare('UPDATE failure_alerts SET pause = ? WHERE id = ?').run(pause, alert); }

  watch(driver, job, now) {
    const { id } = driver.state;
    const state = this.state(id);
    if (!state.print) {
      state.print = { job: job.id, round: newRound(), level: 'none', told: 'none', silenced: false, alert: null };
      this.save(id);
    }
    // Another camera, or another part of its picture, has a normal of its own.
    const view = JSON.stringify([driver.cfg.host, driver.cfg.cameraUrl, driver.cfg.cameraCrop]);
    if (state.normal?.view !== view) state.normal = { view, frames: 0, mean: 0 };
    const live = this.now(id);
    if (state.print.silenced || !this.url || live.busy || now - live.lastAt < this.intervalMs) return;
    live.lastAt = now;
    live.busy = true;
    this.look(driver, state.print, live)
      .catch((err) => this.log.error(`Failure detection on ${driver.state.name}: ${err.message}`))
      .finally(() => { live.busy = false; });
  }

  async look(driver, print, live) {
    const { id } = driver.state;
    const { round } = print;
    let picture, detections;
    try {
      picture = await this.frame(driver);
      picture.size = imageSize(picture.data);
    } catch (err) {
      return this.missed(driver, live, 'camera', err);
    }
    try {
      detections = await this.detect(picture);
    } catch (err) {
      return this.missed(driver, live, 'detector', err);
    }
    live.failingSince = null;
    live.reason = null;
    // The print may have ended, stopped or been silenced while it was looking.
    const current = () =>
      this.states.get(id)?.print === print && print.round === round && !print.silenced &&
      driver.cfg.failureWatch && driver.state.status === 'printing' && this.openJob(id)?.id === print.job;
    if (!current()) return;
    const { normal } = this.state(id);
    const boxes = boxesIn(detections, picture.size, driver.cfg.cameraCrop);
    addScore(round, normal, boxes.reduce((sum, b) => sum + b.confidence, 0));
    print.level = levelOf(round, normal, driver.cfg.failureWatch.sensitivity);
    if (RANK[print.level] > RANK[print.told]) await this.raise(driver, print, { ...picture, boxes });
    this.save(id);
    this.show(id);
  }

  missed(driver, live, reason, err) {
    const now = Date.now();
    live.failingSince ??= now;
    if (live.reason !== reason && now - live.failingSince >= BLIND_MS) {
      live.reason = reason;
      this.log.warn(`Failure detection isn’t watching ${driver.state.name}: ${err.message}`);
    }
    this.show(driver.state.id);
  }

  // Asks the detector. It only takes an address, so it gets one that opens this
  // picture alone, and only until it has answered.
  async detect({ data, type }) {
    const secret = crypto.randomBytes(32).toString('base64url');
    this.pictures.set(secret, { data, type });
    try {
      const res = await fetch(`${this.url}/p/?${new URLSearchParams({ img: `${this.hubUrl}/api/detector/${secret}` })}`, {
        headers: { 'X-Deadline': String((Date.now() + TIMEOUT_MS) / 1000) },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`the detector answered ${res.status}`);
      const { detections } = await res.json();
      if (!Array.isArray(detections) || !detections.every((d) => Array.isArray(d) && Array.isArray(d[2]))) throw new Error('the detector’s answer isn’t valid');
      return detections;
    } finally {
      this.pictures.delete(secret);
    }
  }
  picture(secret) { return this.pictures.get(secret) || null; }

  // For Settings: whether there is a detector, and whether it answers.
  async health() {
    if (!this.url) return { installed: false, ready: false };
    try {
      const res = await fetch(`${this.url}/hc/`, { signal: AbortSignal.timeout(3000) });
      return { installed: true, ready: res.ok && (await res.text()).trim() === 'ok' };
    } catch {
      return { installed: true, ready: false };
    }
  }

  async raise(driver, print, { data, type, size, boxes }) {
    const { id } = driver.state;
    const { level } = print;
    const ext = EXT[type] || 'jpg';
    const pausing = level === 'failure' && driver.cfg.failureWatch.action === 'pause' && driver.state.capabilities.pause !== false;
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO failure_alerts(job_id, printer_id, at, level, boxes, width, height, ext, pause) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(print.job, id, Date.now(), level, JSON.stringify(boxes), size.width, size.height, ext, pausing ? 'sent' : null);
    const alert = Number(lastInsertRowid);
    print.told = level;
    print.alert = alert;
    print.paused = false;
    print.pauseAt = Date.now();
    this.save(id);
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(this.file({ id: alert, ext }), data);
    } catch (err) {
      this.log.error(`Could not keep the picture of a possible failure: ${err.message}`); // the pause goes on
    }
    if (pausing) {
      this.log.log(`Failure detection: pausing ${driver.state.name}, the print is probably failing`);
      try {
        await driver.pause();
      } catch (err) {
        this.setPause(alert, 'failed');
        this.log.error(`Failure detection couldn’t pause ${driver.state.name}: ${err.message}`);
      }
    }
    const job = this.openJob(id);
    if (job?.id === print.job) this.emit('alert', job, this.alert(alert));
  }

  // ---- Alerts ----------------------------------------------------------------------

  file({ id, ext }) { return path.join(this.dir, `${id}.${ext}`); }
  read(row) {
    if (!row) return null;
    return {
      id: row.id, jobId: row.job_id, at: row.at, level: row.level, boxes: JSON.parse(row.boxes), width: row.width, height: row.height,
      ext: row.ext, pause: row.pause, answer: row.answer, answeredBy: row.answered_by, answeredAt: row.answered_at,
    };
  }
  alert(id) { return this.read(this.db.prepare('SELECT * FROM failure_alerts WHERE id = ?').get(id)); }
  ofJob(job) { return this.db.prepare('SELECT * FROM failure_alerts WHERE job_id = ? ORDER BY id').all(job).map((row) => this.read(row)); }
  // The one waiting for an answer.
  pending(print) {
    const alert = print?.alert ? this.alert(print.alert) : null;
    return alert && !alert.answer ? alert : null;
  }
  photo(job, id) {
    const alert = this.alert(id);
    return alert?.jobId === job ? { file: this.file(alert), type: TYPE[alert.ext] } : null;
  }
  // Whether the hub, not a person, paused this print. Printers take a moment to
  // say that they resumed after the answer.
  pausedPrint(job, now = Date.now()) {
    return this.db
      .prepare("SELECT 1 FROM failure_alerts WHERE job_id = ? AND pause IN ('sent', 'done') AND (answer IS NULL OR answered_at > ?)")
      .get(job, now - PAUSE_MS) !== undefined;
  }

  // Someone looked: keep watching it, or leave this print alone. After a pause by
  // the hub it resumes too, which the person has to have been told (`resume`).
  async answer(driver, { alert: id, action, resume = false }, user, resumePrint) {
    if (!['watch', 'silence'].includes(action)) throw fail('Invalid answer');
    const printer = driver.state.id;
    const print = this.states.get(printer)?.print;
    const alert = this.pending(print);
    if (!alert || alert.id !== id) throw fail('This alert is no longer current. Check the printer and try again.', 409);
    if (this.resumes(driver, alert) !== resume) throw fail('The printer’s status changed. Check it and try again.', 409);
    if (resume) {
      if (driver.state.status !== 'paused') throw fail('The printer is still pausing. Try again in a moment.', 409);
      await resumePrint();
    }
    // It may have ended meanwhile, and the next print has nothing to do with this.
    if (this.states.get(printer)?.print === print) this.settle(printer, id, action, user);
  }
  resumes(driver, alert) {
    return ['sent', 'done'].includes(alert.pause) && ['paused', 'pausing'].includes(driver.state.status);
  }
  settle(printer, alert, answer, user) {
    const { print } = this.state(printer);
    this.db.prepare('UPDATE failure_alerts SET answer = ?, answered_by = ?, answered_at = ? WHERE id = ?').run(answer, user, Date.now(), alert);
    Object.assign(print, { round: newRound(), level: 'none', told: 'none', alert: null, paused: false, silenced: answer === 'silence' });
    this.save(printer);
    this.emit('over', print.job);
    this.show(printer);
  }

  // ---- For the browser -------------------------------------------------------------

  // `state`: watching | suspect | blind, with the `reason` for the last.
  view(driver) {
    const print = driver.cfg.failureWatch && this.states.get(driver.state.id)?.print;
    if (!print || !driver.state.online) return null;
    const alert = this.pending(print);
    if (driver.state.status !== 'printing' && !alert) return null;
    const { reason } = this.now(driver.state.id);
    const blind = print.silenced ? 'silenced' : !this.url ? 'missing' : reason;
    return {
      ...(alert || print.level !== 'none' ? { state: 'suspect' } : blind ? { state: 'blind', reason: blind } : { state: 'watching' }),
      ...(alert && {
        alert: {
          id: alert.id, level: alert.level, at: alert.at, pause: alert.pause, resumes: this.resumes(driver, alert),
          boxes: alert.boxes, width: alert.width, height: alert.height,
        },
      }),
    };
  }
  // Tells the browsers once what they see is different.
  show(id) {
    const driver = this.driver(id), live = this.now(id);
    const text = JSON.stringify(driver ? this.view(driver) : null);
    if (live.shown === text) return;
    live.shown = text;
    this.emit('change', id);
  }

  // ---- Upkeep ----------------------------------------------------------------------

  // Pictures go with the record of their print.
  follow(jobs) {
    const known = new Set(jobs.map((job) => job.id));
    for (const row of this.db.prepare('SELECT * FROM failure_alerts').all()) {
      if (known.has(row.job_id)) continue;
      fs.rmSync(this.file(row), { force: true });
      this.db.prepare('DELETE FROM failure_alerts WHERE id = ?').run(row.id);
    }
  }
  forget(id) {
    if (this.states.get(id)?.print) this.finish(id);
    this.states.delete(id);
    this.live.delete(id);
    this.db.prepare('DELETE FROM failure_watch WHERE printer = ?').run(id);
  }
  count() { return this.db.prepare('SELECT COUNT(*) AS n FROM failure_alerts').get().n; }
}

module.exports = { FailureWatch, watchOf, imageSize, boxesIn, addScore, levelOf, newRound, migration, QUIET_FRAMES };
