// Simulated printer for trying the dashboard without hardware (npm run demo).
const fs = require('node:fs');
const { PrinterDriver } = require('./base');
const { readPlan } = require('../lib/layer-preview');
const { part, partFor, stl, parked, moved, homed } = require('../lib/virtual-printer');
const { readPlate } = require('../slicer/imports');
const { drawFrame } = require('../lib/virtual-frame');
const { FILES, sampleGcode } = require('./sample-gcode');

const LAYERS = 240;
const SECONDS_PER_PERCENT = 54;
const MAX_BYTES = 512 * 1024 * 1024;

// Read once for all simulators: it takes a moment.
const samplePlans = new Map();
function samplePlan(file) {
  if (!samplePlans.has(file)) {
    const lines = sampleGcode(file).split('\n');
    samplePlans.set(file, readPlan(() => lines).plan);
  }
  return samplePlans.get(file);
}

const SLOTS = [
  { index: 0, color: [241, 240, 237], type: 'PLA High Speed', ready: true, percent: 100 },
  { index: 1, color: [239, 96, 163], type: 'PLA Matte', ready: true, percent: 72 },
  { index: 2, color: [255, 194, 244], type: 'PLA Matte', ready: false, percent: null },
  { index: 3, color: [158, 166, 180], type: 'PLA+', ready: true, percent: 35 },
];

class MockDriver extends PrinterDriver {
  static meta = {
    label: 'Simulator',
    help: 'A pretend printer for trying the hub without hardware.',
    fields: [
      { key: 'multiColor', label: 'Multi-color unit (4 slots)', type: 'checkbox' },
      { key: 'startPrinting', label: 'Start with a print running', type: 'checkbox' },
    ],
  };

  constructor(cfg, opts) {
    super(cfg, opts);
    this.limits = { nozzle: 300, bed: 110, jog: 100 };
    this.state.capabilities = {
      pause: true, resume: true, cancel: true, light: true, files: true, folders: !cfg.multiColor,
      control: { jog: true, home: true, motorsOff: true, temps: ['nozzle', 'bed'], fans: ['part'], speed: cfg.multiColor ? 'mode' : 'percent', limits: this.limits },
    };
    this.manual = { nozzle: 0, bed: 0, fan: 0, speed: cfg.multiColor ? 2 : 100 };
    this.head = null; // where it was moved by hand, over the plate; null while parked
    this.files = [...FILES];
    this.plans = new Map(); // uploaded file -> its layers and their times
    this.sim = { status: 'idle', progress: 0, file: null, light: true, nozzle: 24, bed: 23 };
    if (cfg.startPrinting) Object.assign(this.sim, { status: 'printing', progress: 37, file: FILES[0], nozzle: 220, bed: 60 });
  }

  async start() {
    this.timer = setInterval(() => this.tick(), this.pollIntervalMs);
    this.tick();
  }

  async stop() { clearInterval(this.timer); }

  // With `plugUrl` in the config, the printer is on a pretend smart plug
  // (test/fake-home-assistant.js): without power it goes offline and loses its print.
  // `bootSeconds` is how long it takes to answer again, like a real one starting.
  async checkPlug() {
    if (this.checkingPlug) return;
    this.checkingPlug = true;
    try {
      const res = await fetch(this.cfg.plugUrl, { signal: AbortSignal.timeout(2000) });
      const { state, room } = await res.json();
      if (!res.ok) return;
      if (this.unplugged && state === 'on') this.bootedAt = Date.now() + (this.cfg.bootSeconds || 0) * 1000;
      this.unplugged = state === 'off';
      if (room && JSON.stringify(room) !== JSON.stringify(this.room)) {
        this.room = room;
        if (this.state.online) this.update({ scene: this.scene() }); // without waiting for the next tick
      }
    } catch { /* no answer: keep the last known state */ } finally { this.checkingPlug = false; }
  }

  tick() {
    const s = this.sim;
    if (this.cfg.plugUrl) void this.checkPlug();
    if (this.unplugged || Date.now() < (this.bootedAt || 0)) {
      Object.assign(s, { status: 'idle', progress: 0, file: null, light: true, nozzle: 24, bed: 23 });
      Object.assign(this.manual, { nozzle: 0, bed: 0, fan: 0 });
      this.head = null;
      this.state.camera = null; // drawn by the browser, which would go on without power
      if (this.state.online) this.setOffline(null);
      return;
    }
    const hot = ['printing', 'paused', 'heating'].includes(s.status);
    const approach = (cur, target) => cur + (target - cur) * 0.15 + (Math.random() - 0.5) * 0.6;
    const nozzleTarget = hot ? 220 : this.manual.nozzle;
    const bedTarget = hot ? 60 : this.manual.bed;
    s.nozzle = approach(s.nozzle, nozzleTarget || 24);
    s.bed = approach(s.bed, bedTarget || 23);
    // Like the Kobra X: a few seconds of file check and leveling before heating.
    if (s.status === 'preparing' && --s.prepTicks <= 0) s.status = 'heating';
    if (s.status === 'heating' && s.nozzle > 210) s.status = 'printing';
    if (s.status === 'printing') {
      s.progress = Math.min(100, s.progress + 0.4 * (this.cfg.speed || 1));
      if (s.progress >= 100) s.status = 'completed';
    }
    const { layer, total } = this.position();
    this.update({
      online: true,
      error: null,
      status: s.status,
      model: 'Simulator',
      firmware: 'mock-1.0',
      light: s.light,
      camera: 'virtual',
      scene: this.scene(),
      temps: {
        nozzle: { cur: s.nozzle, target: nozzleTarget },
        bed: { cur: s.bed, target: bedTarget },
      },
      fans: { part: hot ? Math.max(this.manual.fan, 100) : this.manual.fan },
      speed: ['printing', 'paused'].includes(s.status)
        ? (this.cfg.multiColor
          ? { kind: 'mode', value: this.manual.speed, options: [{ value: 1, label: 'Silent' }, { value: 2, label: 'Standard' }, { value: 3, label: 'Sport' }] }
          : { kind: 'percent', value: this.manual.speed, min: 50, max: 150 })
        : null,
      slots: this.cfg.multiColor ? SLOTS : null,
      job: s.file && s.status !== 'idle' ? {
        file: s.file,
        progress: Math.round(s.progress * 10) / 10,
        layer,
        totalLayers: total,
        elapsed: s.status === 'preparing' ? null : Math.round(s.progress * SECONDS_PER_PERCENT),
        remaining: s.status === 'preparing' ? null : Math.round((100 - s.progress) * SECONDS_PER_PERCENT),
        ...(s.status === 'preparing' ? { stage: s.prepTicks > 4 ? 'Checking file' : 'Auto-leveling', estimate: 100 * SECONDS_PER_PERCENT } : {}),
        ...(this.cfg.multiColor && ['printing', 'paused'].includes(s.status) ? {
          filamentTelemetry: { source: 'mock.supplies_usage', observedAt: Date.now(), lengthMm: Math.round(s.progress * 12),
            slot: Number(this.lastStart?.mapping?.[0] ?? 0), slotObservedAt: Date.now() },
        } : {}),
        grams: 20, // like the AD5M's own job filament estimate
        thumb: false,
      } : null,
    });
  }

  // The layer being printed and how high it is, as the G-code has it.
  position() {
    const { file, progress } = this.sim, share = progress / 100;
    const plan = this.plans.get(file) || (FILES.includes(file) ? samplePlan(file) : null);
    if (!plan) return { layer: Math.round(share * LAYERS), total: LAYERS, cut: share, height: null };
    const total = plan.layers, height = plan.z[total - 1];
    const layer = share && plan.time.findIndex((end, n) => n && end >= share * plan.time[total]);
    return { layer, total, cut: layer ? plan.z[layer - 1] / height : 0, height };
  }

  // The hub hands over the 3D model a file was sliced from: { key, item, file }.
  // It is only used if it stands as high as the G-code, so not if it was turned.
  useModel(source) {
    this.models = { print: this.sim.file };
    if (source) this.models.own = this.fitting({ ...source, data: fs.readFileSync(source.file) });
  }

  // The rough one baked from the G-code, for files without a model.
  useBaked(key, data) {
    if (this.models?.print !== this.sim.file) this.models = { print: this.sim.file };
    this.models.baked = this.fitting({ key, data });
  }

  fitting(source) {
    const { height } = this.position(), solid = height && stl(source.data);
    return solid && Math.abs(solid.height - height) <= Math.max(1, height * 0.03) ? { ...source, solid } : null;
  }

  // { own, baked }: what there is for the file on the plate.
  modelSources() { return (this.models?.print === this.sim.file && this.models) || {}; }

  // Only the baked one knows what each filament printed, and that a vase is hollow.
  model() {
    const { own, baked } = this.modelSources();
    return ((this.colors() || baked?.solid.hollow) && baked) || own || baked || null;
  }

  // The filament of each of the G-code's tools, for prints with several.
  colors() {
    const mapping = this.cfg.multiColor && this.lastStart?.mapping, tools = Object.keys(mapping || {}).map(Number);
    if (tools.length < 2) return null;
    return Array.from({ length: Math.max(...tools) + 1 }, (_, tool) => (SLOTS[Number(mapping[tool])] || SLOTS[Number(mapping[tools[0]])]).color);
  }

  // A ready-made part only stands for the simulator's own files.
  readyPart() {
    const { file, status } = this.sim;
    return status !== 'idle' && FILES.includes(file) && !this.plans.has(file) ? partFor(file) : null;
  }

  async pause() { if (this.sim.status === 'printing') this.sim.status = 'paused'; this.tick(); }
  async resume() { if (this.sim.status === 'paused') this.sim.status = 'printing'; this.tick(); }
  async clear() { Object.assign(this.sim, { status: 'idle', file: null, progress: 0 }); this.tick(); }
  async cancel() { Object.assign(this.sim, { status: 'idle', file: null, progress: 0 }); this.tick(); }
  async setLight(on) { this.sim.light = on; this.tick(); }
  async listFiles() { return this.files.map((name) => ({ name })); }
  gcodeSource(file) { return FILES.includes(file) && !this.plans.has(file) ? { data: sampleGcode(file) } : null; }
  async printOptions(file) {
    if (!this.cfg.multiColor) return { colors: [], slots: [], options: [{ key: 'autoLevel', label: 'Auto-level before printing', default: false }] };
    const slots = [
      { index: 0, color: [241, 240, 237], type: 'PLA High Speed', ready: true },
      { index: 1, color: [239, 96, 163], type: 'PLA Matte', ready: true },
      { index: 2, color: [255, 194, 244], type: 'PLA Matte', ready: false },
      { index: 3, color: [158, 166, 180], type: 'PLA+', ready: true },
    ];
    const colors = /benchy/.test(file)
      ? [{ index: 0, color: [230, 90, 160], material: 'PLA', grams: 12, slot: 1 }, { index: 1, color: [250, 250, 250], material: 'PLA', grams: 3, slot: 0 }]
      : [{ index: 0, color: [254, 209, 65], material: 'PLA', grams: 8, slot: 0 }];
    return { colors, slots, options: [{ key: 'autoLevel', label: 'Auto-level before printing', default: true }] };
  }
  async startPrint(file, opts = {}) {
    this.lastStart = { file, ...opts };
    Object.assign(this.sim, { status: 'preparing', prepTicks: 10, file, progress: 0 });
    this.head = null;
    this.tick();
  }
  async control(raw) {
    const cmd = this.validateControl(raw);
    const m = this.manual;
    if (cmd.action === 'jog') {
      const from = this.headSpot(), to = moved(from, cmd.axis, cmd.distance);
      if (['x', 'z', 'h'].every((key) => to[key] === from[key])) throw new Error(`The ${cmd.axis.toUpperCase()} axis can’t go any further that way`);
      this.head = to;
    }
    if (cmd.action === 'home') this.head = homed(this.headSpot(), cmd.axes);
    if (cmd.action === 'temp') m[cmd.heater] = cmd.target;
    if (cmd.action === 'fan') m.fan = cmd.pct;
    if (cmd.action === 'speed') m.speed = Number(cmd.value);
    this.lastControl = cmd;
    this.tick();
  }

  async upload(fileName, data, folder = '') {
    const name = folder ? `${folder}/${fileName}` : fileName;
    if (!data.length) throw new Error('Empty file');
    if (!this.files.includes(name)) this.files.unshift(name);
    this.plans.delete(name);
    let text = /\.gcode$/i.test(name) ? data : null;
    if (/\.3mf$/i.test(name)) try { text = readPlate(data, MAX_BYTES); } catch { /* not a sliced project */ }
    const lines = text && text.toString('latin1').split('\n');
    const plan = lines && readPlan(() => lines)?.plan;
    if (plan) this.plans.set(name, plan);
  }

  kind() { return this.cfg.multiColor ? 'open' : 'enclosed'; }

  // Where the head is while nothing prints: where it was moved to, or parked.
  headSpot() {
    if (this.head) return this.head;
    const scene = this.scene(), model = this.model()?.solid || (scene.part && part(scene.part));
    return parked(scene.kind, model ? scene.cut * model.height : 0, this.sim.status === 'completed');
  }

  // What the virtual camera shows: the printer, the model on its plate (`model` from the
  // hub or else a ready-made `part`), where it is cut (0-1), its color (`colors` by tool
  // if it has several), and where the head was moved by hand, if it was.
  scene() {
    const { file } = this.sim, colors = this.colors(), slot = this.cfg.multiColor ? SLOTS[Number(this.lastStart?.mapping?.[0] ?? 0)] : null;
    return {
      kind: this.kind(), part: this.readyPart(), model: this.model()?.key || null,
      cut: file ? this.position().cut : 0, color: slot?.color || [224, 136, 58], head: this.head,
      ...(colors && { colors }),
      ...(this.room && { room: this.room }), // its lights, if there is a pretend Home Assistant
    };
  }

  // The browser draws the live picture itself (frontend/camera/virtual-camera.js).
  // This draws the same scene for timelapses, with the head parked, as printers do.
  captureFrame({ still = true } = {}) {
    const { status, light, nozzle, bed } = this.sim, scene = this.scene();
    const data = drawFrame({
      scene, model: this.model()?.solid || (scene.part && part(scene.part)), light, finished: status === 'completed', still: still || status !== 'printing',
      temps: { nozzle: { cur: nozzle }, bed: { cur: bed } },
    });
    return { data, type: 'image/png' };
  }

  // For browsers without WebGL: a picture every few seconds, as multipart/x-mixed-replace.
  serveCamera(req, res) {
    const boundary = 'mockframe';
    res.writeHead(200, { 'Content-Type': `multipart/x-mixed-replace; boundary=${boundary}`, 'Cache-Control': 'no-store' });
    const frame = () => {
      if (res.writableNeedDrain) return;
      const { data, type } = this.captureFrame({ still: false });
      res.write(`--${boundary}\r\nContent-Type: ${type}\r\nContent-Length: ${data.length}\r\n\r\n`);
      res.write(data);
      res.write('\r\n');
    };
    frame();
    const t = setInterval(frame, 2000);
    req.on('close', () => clearInterval(t));
  }
}

module.exports = { MockDriver };
