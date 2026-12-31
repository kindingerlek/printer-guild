const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const https = require('node:https');
const zlib = require('node:zlib');
const { pipeline } = require('node:stream');
const { FlashForgeDriver } = require('./drivers/flashforge');
const { AnycubicDriver } = require('./drivers/anycubic');
const { MockDriver } = require('./drivers/mock');
const { MoonrakerDriver } = require('./drivers/moonraker');
const { OctoPrintDriver } = require('./drivers/octoprint');
const { PrusaLinkDriver } = require('./drivers/prusalink');
const { HubSettings, pushPromptFromEnv } = require('./lib/hub-settings');
const { savePerf } = require('./lib/perf-log');
const { PrinterStore } = require('./lib/printers');
const { Timelapses } = require('./lib/timelapse');
const { FailureWatch } = require('./lib/failure-watch');
const { storageReport } = require('./lib/storage');
const { readUploadForm } = require('./lib/upload-form');
const { JobLog, planFilamentUse } = require('./lib/jobs');
const { Library, folderPath, homeOf, projectFilaments } = require('./lib/library');
const { checkFile } = require('./lib/compat');
const { SpoolStore } = require('./lib/spools');
const { Spoolman, describePurchase } = require('./lib/spoolman');
const { SlicerBridge } = require('./lib/slicer-bridge');
const { SlicerSettings } = require('./lib/slicer-settings');
const { SpoolmanSync } = require('./lib/spoolman-sync');
const { AuthStore, allowed } = require('./lib/auth');
const { ExpenseStore } = require('./lib/expenses');
const { spoolOutline } = require('./lib/spool-accounts');
const { makeNames, sortEntries } = require('./lib/statement-text');
const { PrintRequests } = require('./lib/print-requests');
const { RequestCosts } = require('./lib/request-costs');
const { Attempts } = require('./lib/attempts');
const { Closings } = require('./lib/closings');
const { Dispatch } = require('./lib/dispatch');
const { Comments } = require('./lib/comments');
const { FilamentAssessment } = require('./lib/filament-assessment');
const { validatePrint, validateBalance } = require('./lib/print-validation');
const { FilamentTelemetry } = require('./lib/filament-telemetry');
const { SpoolDebits } = require('./lib/spool-debits');
const { AutoUsage } = require('./lib/auto-usage');
const { readUsage, stoppedUsage } = require('./lib/gcode-usage');
const { LayerPreviews, atlasFile, readAtlasPlan } = require('./lib/layer-preview');
const { PermissionAudit } = require('./lib/permission-audit');
const { LibraryRecords } = require('./lib/library-records');
const { Maintenance, MAX_FILE_BYTES } = require('./lib/maintenance');
const recurrence = require('./lib/recurrence');
const { Notifications } = require('./lib/notifications');
const { Push } = require('./lib/push');
const { describeNotification } = require('./lib/notification-text');
const { byType, defaultsFor } = require('./lib/notification-catalog');
const { Notifier, lowDisk } = require('./lib/notifier');
const { can, canAny, allPrinters, canPrinter, covers, same, CONTROL_ACTIONS } = require('./lib/permissions');
const { HomeAssistant } = require('./lib/homeassistant-settings');
const { HomeActions } = require('./lib/home-actions');
const { MjpegRelay, cameraTokenFromEnv, tokenMatches, redactToken, needsTranscode } = require('./lib/camera');
const { version: HUB_VERSION, released: HUB_RELEASED } = require('./package.json');

// Printer types offered in Settings → Printers, in that order.
const DRIVERS = {
  moonraker: MoonrakerDriver,
  octoprint: OctoPrintDriver,
  prusalink: PrusaLinkDriver,
  flashforge: FlashForgeDriver,
  anycubic: AnycubicDriver,
  mock: MockDriver,
};

// ---- Config ------------------------------------------------------------------

const argIdx = process.argv.indexOf('--config');
const configPath = path.resolve(
  __dirname,
  argIdx > -1 ? process.argv[argIdx + 1] : process.env.CONFIG_PATH || 'config.json'
);
if (!fs.existsSync(configPath)) {
  fs.copyFileSync(path.join(__dirname, 'config.example.json'), configPath);
  console.log(`Created ${path.basename(configPath)} from the example.`);
}
// "${NAME}" in config values is replaced by the NAME environment variable
// (empty when unset), so values can come from the environment (e.g. Docker).
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'), (_key, value) => {
  if (typeof value !== 'string') return value;
  return value.replace(/\$\{(\w+)\}/g, (_m, name) => {
    return process.env[name] ?? '';
  });
});
const port = Number(process.env.PORT) || config.port || 3000;

// Job log lives next to the config, e.g. data/ for config.json, data-demo/ for the demo.
const dataDir =
  process.env.DATA_DIR || config.dataDir
    ? path.resolve(__dirname, process.env.DATA_DIR || config.dataDir)
    : path.join(
        __dirname,
        path.basename(configPath) === 'config.json'
          ? 'data'
          : `data-${path.basename(configPath, '.json').replace(/^config\.?/, '') || 'alt'}`
      );
const jobs = new JobLog(dataDir);
const hubSettings = new HubSettings(dataDir);
const library = new Library(dataDir);
library.keepDays = () => hubSettings.get('versionDays');
library.maxMb = () => hubSettings.get('uploadMb');
library.startPictures();
const spools = new SpoolStore(dataDir, jobs);
function resolveBuyer(body) {
  if (body.buyerIds !== undefined && (body.buyerId !== undefined || !Array.isArray(body.buyerIds) || body.buyerIds.length !== 1)) return null;
  const id = body.buyerId ?? body.buyerIds?.[0];
  return auth.listUsers().find(user=>user.id===id && user.role!=='viewer');
}

const spoolman = new Spoolman(process.env.SPOOLMAN_URL || config.spoolmanUrl);
const auth = new AuthStore(dataDir);
auth.sessionDays = () => hubSettings.get('sessionDays');
const expenses = new ExpenseStore(dataDir);
const permissionAudit = new PermissionAudit(expenses.db);
const libraryRecords = new LibraryRecords(expenses.db, library);
const comments = new Comments(expenses.db, dataDir);
auth.audit = (entry, save) => permissionAudit.record(entry, save);
if (auth.users.some((u) => u.partner === undefined)) {
  for (const u of auth.users) u.partner ??= u.role !== 'viewer' && expenses.shared.hasAssets(u.id);
  auth.save();
}
library.quota = (id) => {
  const mb = auth.getUser(id)?.quotaMb;
  return mb == null ? null : mb * 1024 * 1024;
};
const isPartner = (id) => auth.getUser(id)?.partner === true && auth.getUser(id).role !== 'viewer';
const hasDebts = (id) => expenses.debts().transfers.some((t) => t.from === id || t.to === id);
const partners = () =>
  auth
    .listUsers()
    .filter((u) => u.partner)
    .map(({ id, username }) => ({ id, username }));
const memberName = (id) => auth.getUser(id)?.username || 'Former member';
const seesAllCosts = (user) => can(user, 'costs:view', 'all');
// Printers someone may record costs for: the ones they can see or partly own.
const expensePrinters = (user) =>
  [...printers.values()]
    .map(({ state }) => ({ id: state.id, name: state.name }))
    .filter(
      ({ id }) =>
        seesAllCosts(user) || canPrinter(user, id) || expenses.assets.current(id).owners.some((o) => o.id === user.id)
    );
const filamentAssessment = new FilamentAssessment(expenses.db);
const filamentTelemetry = new FilamentTelemetry(expenses.db);
const spoolDebits = new SpoolDebits(expenses.db, spoolman);
const printRequests = new PrintRequests(expenses.db, (id) => auth.getUser(id)?.username, {
  dispatching: (id) => !!dispatch.activeForRequest(id),
  room: (owner, bytes) =>
    library.assertRoom(owner, bytes, 'This file doesn’t fit in the space you have left. Files of print requests count while the request is open, and for 30 days after they’re sent.'),
});
library.alsoUsed = (owner) => printRequests.usage(owner);
// Whether another account could do what `claim` allows in someone's place.
const othersCan = (userId, ...claims) => auth.users.some((u) => u.id !== userId && claims.every((claim) => can(u, claim)));
const ownCharge = (consumer, actor) => consumer === actor && othersCan(actor, 'costs:spools');
expenses.spools.ownCharge = ownCharge;
const requestCosts = new RequestCosts(expenses.db, printRequests, spoolman);
const dispatch = new Dispatch(expenses.db, printRequests, {
  dequeued: (row) => {
    tell(() => notifier.queueChanged(row.actorId));
    queueNews();
  },
});
const attempts = new Attempts(expenses.db, {
  requests: printRequests, assessment: filamentAssessment, telemetry: filamentTelemetry, debits: spoolDebits,
  name: (id) => auth.getUser(id)?.username,
  reviewed: (id) => othersCan(id, 'history:manage'),
});
expenses.spools.assertNotOwn = (job, actor) => attempts.assertNotOwn(job, actor);
const closings = new Closings(expenses, {
  attempts, costs: requestCosts, debits: spoolDebits, name: (id) => auth.getUser(id)?.username, ownCharge,
});
const followJobs = (work) => {
  try {
    work();
  } catch (err) {
    console.error('Could not keep the record of a print:', err.message);
  }
};
followJobs(() => attempts.follow(jobs.jobs));
jobs.startedAnew = (printerId, file, since) => (dispatch.waiting(printerId, file, Date.now())?.sentAt || 0) > since;
const printerStore = new PrinterStore(dataDir, DRIVERS, config.printers || []);
const timelapses = new Timelapses(dataDir);
const printers = new Map(); // id -> running driver
// Failure detection by camera. The detector is a container of its own, which
// fetches each picture from the hub: by its container's name, unless told otherwise.
const besideHub = /^https?:\/\/(localhost|127\.0\.0\.1)\b/i.test(process.env.DETECTOR_URL || '');
const failureWatch = new FailureWatch(expenses.db, dataDir, {
  url: process.env.DETECTOR_URL,
  hubUrl: process.env.DETECTOR_HUB_URL || `http://${besideHub ? '127.0.0.1' : require('node:os').hostname()}:${port}`,
  intervalMs: config.detectorIntervalMs,
  frame: (driver) => timelapses.frame(driver),
  driver: (id) => printers.get(id),
  openJob: (id) => jobs.openJob(id),
});
// The library's copy of the file a job prints, in the version it started with.
function jobFile(job) {
  const ref = job.libraryFile;
  if (ref === null) return null; // a request's own file, not the library's with the same name
  const item = ref ? library.at(library.get(ref.id), ref.version) : library.findByName(job.file);
  return item && item.kind !== 'model' ? item : null;
}
// The STL a job's file was sliced from, for the simulator's camera. Files sliced
// elsewhere are matched to their owner's model of the same name.
const MAX_CAMERA_MODEL = 20 * 1024 * 1024;
function jobModel(job) {
  try {
    const print = jobFile(job), whole = print && library.get(print.id);
    if (!print || whole.plate || whole.copies > 1) return null;
    const stem = print.name.toLowerCase();
    const model = whole.modelId
      ? library.at(library.get(whole.modelId), whole.modelVersion ?? library.get(whole.modelId).version)
      : library.items.find((i) => i.kind === 'model' && i.ownerId === whole.ownerId && /\.stl$/i.test(i.name) && stem.startsWith(`${i.name.slice(0, -4).toLowerCase()}_`));
    if (!model || !/\.stl$/i.test(model.name)) return null;
    const file = library.filePath(model);
    return fs.statSync(file).size <= MAX_CAMERA_MODEL ? { key: `${model.id}-${model.version}`, item: model.id, file } : null;
  } catch {
    return null; // deleted since
  }
}
const layerPreviews = new LayerPreviews(dataDir, {
  libraryFile(job) {
    try {
      const item = jobFile(job);
      const file = item && library.filePath(item);
      return file && fs.existsSync(file) ? { file, name: item.name, atlas: library.atlasDir(item) } : null;
    } catch {
      return null; // deleted since
    }
  },
});
const maintenance = new Maintenance(expenses, dataDir, (id) =>
  jobs.jobs.reduce((sum, j) => (j.printerId === id && !j.manual ? sum + (j.printSeconds || 0) : sum), 0)
);
const push = new Push(expenses.db, {
  sessionAlive: (id, userId) => auth.sessions.some((s) => s.id === id && s.userId === userId && s.expiresAt > Date.now()),
});
const notifications = new Notifications(expenses.db, {
  keepDays: () => hubSettings.get('notificationDays'),
  changed: (users) => broadcast('notifications', users),
  push: sendPush,
  defaults: (user, type) => defaultsFor(auth.getUser(user)?.role, type),
});

// ---- Live updates (Server-Sent Events) ---------------------------------------

const clients = new Map(); // live event stream -> session and user
const mediaStreams = new Map(); // open camera response -> session and user
// Finished jobs cleared from the hub (Clear): printer id -> file. The printer
// shows as ready until it reports something else (a new job, or idle itself).
const cleared = new Map();
const view = (state) => homeActions.decorate(withWatch(withoutCleared(state)));
// What failure detection makes of the running print, for the camera and the alert.
function withWatch(state) {
  const driver = printers.get(state.id), watch = driver && failureWatch.view(driver);
  return watch ? { ...state, watch } : state;
}
function withoutCleared(state) {
  const file = cleared.get(state.id);
  if (file === undefined) return state;
  if (state.status !== 'completed' || (state.job?.file || '') !== file) {
    cleared.delete(state.id);
    return state;
  }
  return { ...state, status: 'idle', job: null };
}
const snapshot = () => [...printers.values()].map((p) => view(p.state));

// ---- What each user may see ----------------------------------------------------

const printersFor = (user, list = snapshot()) =>
  can(user, 'printers:view') ? list.filter((p) => canPrinter(user, p.id)).map((p) => withOwnJob(user, p)) : [];
// The print running on a printer, when it's confirmed as made for this user.
function ownJob(user, printerId) {
  const open = jobs.openJob(printerId);
  return open && attempts.owner(open.id) === user.id ? open.id : null;
}
// Tells those who can only stop their own prints whether this is one of them.
function withOwnJob(user, state) {
  if (!can(user, 'print:cancel') || can(user, 'print:cancel', 'all')) return state;
  const id = ownJob(user, state.id);
  return id ? { ...state, ownJob: id } : state;
}
// Who a print is for decides who may stop it, so their page has to know.
const ownerNews = (job) => {
  const printer = job && jobs.openJob(job.printerId)?.id === job.id && printers.get(job.printerId);
  if (printer) broadcast('printer', view(printer.state));
};
// Records tied to a printer. Without a printer (or with one since removed) they
// are only for people who can see every printer.
const onVisiblePrinter = (user, record) => allPrinters(user) || (!!record.printerId && canPrinter(user, record.printerId));
function jobsFor(user, list = jobs.list()) {
  if (!can(user, 'history:view')) return [];
  if (can(user, 'history:view', 'all')) return allPrinters(user) ? list : list.filter((j) => onVisiblePrinter(user, j));
  const own = attempts.jobsOf(user.id); // confirmed as theirs
  return list.filter((j) => own.has(j.id) && onVisiblePrinter(user, j));
}
// Library files are private to their owner, who can share them.
const seesItem = (user, item) =>
  can(user, 'library:view', 'all') || (can(user, 'library:view') && !!library.access(item, user.id));
const ownsItem = (user, item) => item.ownerId === user.id;
const managesItem = (user, item) =>
  can(user, 'library:manage', 'all') || (can(user, 'library:manage') && ownsItem(user, item));
// A project's owner also keeps what others added to it in order, but only its
// own owner deletes a file.
const arrangesItem = (user, item) => managesItem(user, item) || (can(user, 'library:manage') && item.hostId === user.id);
const movesItem = (user, item) => arrangesItem(user, item) && (ownsItem(user, item) || item.hostId === user.id);
// Whether they may know who gets to a file, through its folders.
const sharesItem = (user, item) =>
  can(user, 'library:share') && (homeOf(item) === user.id || can(user, 'library:manage', 'all'));
// Older versions and who made them: for those who work on the file.
const seesVersions = (user, item) =>
  can(user, 'library:view', 'all') || (can(user, 'library:view') && ['owner', 'edit'].includes(library.access(item, user.id)));
const isSlice = (item) => !!item.modelId && !item.linked; // made by the hub
const addsVersions = (user, item) =>
  !isSlice(item) &&
  can(user, 'library:upload') &&
  (can(user, 'library:manage', 'all') || ['owner', 'edit'].includes(library.access(item, user.id)));
const userName = (id) => auth.getUser(id)?.username || null;
// Where a file goes, from a folder someone chose: one of their own, or below one
// shared with them (`share`), where they can add files. Always in a project.
function placeFor(user, folder, share) {
  const path = folderPath(folder);
  if (!share) {
    library.checkPlace(user.id, path);
    return { folder: path };
  }
  const found = library.shareById(String(share));
  const full = found && [found.folder, path].filter(Boolean).join('/');
  const level = found && library.folderAccess(found.owner, full, user.id);
  if (!level) throw Object.assign(new Error('Unknown folder'), { status: 404 });
  if (!['owner', 'edit'].includes(level)) throw Object.assign(new Error('Permission denied'), { status: 403 });
  library.checkPlace(found.owner, full);
  return { folder: full, ...(found.owner === user.id ? {} : { hostId: found.owner }) };
}
// A library entry as one user may see it: without their colleagues' folders,
// sharing and history, or the names of printers they can't see.
function itemFor(user, item) {
  const { versions, shares, folder, hostId, message, versionBy, restoredFrom, pinned, unpinnedAt, origin, plate, hiddenAt, unlinked, ...shown } = item;
  const share = sharesItem(user, item);
  const viaFolder = share && library.folderGrants(item);
  const sharedFolder = library.sharedPlace(item, user.id);
  const own = {
    ...shown,
    ownerName: userName(item.ownerId),
    access: library.access(item, user.id) || 'all',
    can: {
      edit: arrangesItem(user, item),
      remove: managesItem(user, item),
      move: movesItem(user, item),
      link: item.kind === 'print' && !isSlice(item) && arrangesItem(user, item),
      share,
      versions: seesVersions(user, item),
      addVersion: addsVersions(user, item),
    },
    ...(homeOf(item) === user.id && folder ? { folder } : {}),
    ...(library.isTest(item) ? { isTest: true } : {}),
    ...(viaFolder ? { viaFolder } : {}),
    ...(sharedFolder ? { sharedFolder } : {}),
    // Models on a shared plate that this user can't open are only named, as in the file name.
    ...(plate
      ? {
          plate: plate.map(({ modelId, ...entry }) => {
            const model = library.items.find((i) => i.id === modelId);
            return model && seesItem(user, model) ? { ...entry, modelId } : entry;
          }),
        }
      : {}),
  };
  if (allPrinters(user)) return own;
  const { slicedFor, ...rest } = own;
  return {
    ...rest,
    ...(slicedFor && canPrinter(user, slicedFor) ? { slicedFor } : {}),
    ...(item.sentTo ? { sentTo: item.sentTo.filter((id) => canPrinter(user, id)) } : {}),
    ...(item.sentAs ? { sentAs: item.sentAs.filter((s) => canPrinter(user, s.printerId)) } : {}),
    ...(item.fits
      ? { fits: Object.fromEntries(Object.entries(item.fits).filter(([id]) => canPrinter(user, id))) }
      : {}),
  };
}
const libraryFor = (user, list = libraryView()) =>
  list.filter((item) => seesItem(user, item) && (!item.hidden || ownsItem(user, item))).map((item) => itemFor(user, item));
// Folders are each person's own.
const foldersFor = (user) => library.folders(user.id);
// What a user's library takes up, against their limit if they have one.
// `requests` is the part of `used` that files of print requests take.
const spaceOf = (id) => {
  const requests = printRequests.usage(id);
  return { used: library.usage(id) + requests, older: library.olderUsage(id), requests, quota: library.quota(id) };
};
// Which of them are shared and with whom, and the folders others share with this user.
function libraryInfo(user) {
  const mine = (library.folderShares[user.id] || []).map(({ folder, everyone, users }) => ({ folder, everyone, users }));
  const ended = library.endedShares[user.id] || [];
  const ids = new Set([...mine, ...ended].map((s) => s.users || {}).flatMap((users) => Object.keys(users)));
  return {
    mine,
    projects: library.projects[user.id] || [],
    ...(ended.length ? { ended } : {}),
    names: Object.fromEntries([...ids].map((id) => [id, userName(id)])),
    shared: library.sharedFolders(user.id).map((s) => ({ ...s, ownerName: userName(s.ownerId) })),
    space: spaceOf(user.id),
  };
}
// ---- Private spools ----
// A spool nobody marked is public. A private one is for its buyer, those with a
// share of it and whoever manages the ownership of spools.
const spoolRecords = expenses.spools.records;
const managesSpools = (user) => can(user, 'costs:spools');
const knowsSpool = (user, id) => !!user && (managesSpools(user) || spoolRecords.belongsTo(user.id, id));
const seesSpool = (user, id) => !spoolRecords.isPrivate(id) || knowsSpool(user, id);
// Someone's request may be printed with their own private spool, whoever starts it.
const mayPrintWith = (user, id, requester) => seesSpool(user, id) || (!!requester && seesSpool(auth.getUser(requester), id));
// A loaded roll as someone may see it: anyone sees what is in a slot, not what it cost.
function rollFor(user, roll, requester) {
  if (!roll?.spoolmanId) return roll;
  const seen = { ...roll, private: spoolRecords.isPrivate(roll.spoolmanId), usable: mayPrintWith(user, roll.spoolmanId, requester) };
  if (!knowsSpool(user, roll.spoolmanId)) {
    for (const key of ['spoolPrice', 'filamentPrice']) delete seen[key];
    if (seen.spoolmanSnapshot) {
      const { spoolPrice, filamentPrice, ...snapshot } = seen.spoolmanSnapshot;
      seen.spoolmanSnapshot = snapshot;
    }
  }
  return seen;
}
// Whether a print used it, also one whose consumption wasn't recorded yet.
const spoolUsed = (id) =>
  spoolRecords.used(id) || jobs.jobs.some((job) => job.filament?.length && filamentAssessment.usesSpool(job, id));
// A spool of the inventory. Its price, place of purchase and notes are for who it belongs to.
function spoolFor(user, spool) {
  const knows = knowsSpool(user, spool.id), full = describePurchase(spool);
  // Older spools only have their buyer in Spoolman.
  const buyer = spoolRecords.get(spool.id)?.buyer;
  const mine = buyer ? buyer === user.id : full.buyers.some((b) => b.id === user.id);
  return {
    ...(knows || mine ? full : { ...spoolOutline(spool), location: spool.location, buyers: full.buyers }),
    private: spoolRecords.isPrivate(spool.id), free: spool.price === 0,
    may: {
      edit: managesSpools(user) && can(user, 'inventory:manage'),
      visibility: managesSpools(user) || mine,
      price: managesSpools(user) || (mine && !spoolUsed(spool.id)),
    },
  };
}
const spoolsFor = (user, list = spools.list()) =>
  can(user, 'spools:view') ? (allPrinters(user) ? list : list.filter((s) => onVisiblePrinter(user, s))).map((s) => rollFor(user, s)) : [];
// Rolls in printer slots this user may see, saying where each one is.
const loadedRolls = (user) =>
  spoolsFor(user).map((s) => ({ ...s, printerName: printers.get(s.printerId)?.state.name || s.printerId }));
// Slicers read slots and send files with a key, as the person who made it.
const slicerBridge = new SlicerBridge(dataDir, {
  version: require('./package.json').version,
  access: (userId, printerId) => {
    const user = auth.getUser(userId);
    const printer = printers.get(printerId);
    if (!user || !printer || !can(user, 'printers:view') || !canPrinter(user, printerId)) return null;
    return { user, state: printer.state, rolls: spoolsFor(user), mayUpload: can(user, 'library:upload') };
  },
  save: (user, name, stream) =>
    library.addFromStream(name, stream, { ownerId: user.id, folder: library.placeByName(user.id, String(name || '')) || undefined }, { newVersion: true, reuse: (existing) => ownsItem(user, existing) }),
});
const timelapsesFor = (user, list = timelapses.list()) =>
  can(user, 'timelapses:view') ? (allPrinters(user) ? list : list.filter((t) => onVisiblePrinter(user, t))) : [];

// What each live event looks like for one user; undefined sends nothing. An
// event missing here reaches nobody.
const EVENTS = {
  printer: (user, state) => printersFor(user, [state])[0],
  printers: (user, list) => (can(user, 'printers:view') ? printersFor(user, list) : undefined),
  job: (user, job) => jobsFor(user, [job])[0],
  jobs: (user, list) => (can(user, 'history:view') ? jobsFor(user, list) : undefined),
  library: (user, list) => (can(user, 'library:view') ? libraryFor(user, list) : undefined),
  folders: (user) => (can(user, 'library:view') ? foldersFor(user) : undefined),
  'library-info': (user) => (can(user, 'library:view') ? libraryInfo(user) : undefined),
  spools: (user, list) => (can(user, 'spools:view') ? spoolsFor(user, list) : undefined),
  timelapses: (user, list) => (can(user, 'timelapses:view') ? timelapsesFor(user, list) : undefined),
  'spoolman-change': (user, data) =>
    canAny(user, ['spools:view', 'spools:register', 'inventory:manage', 'print:start', 'costs:view']) ? data : undefined,
  // Only says that something changed; the page asks for what it may see.
  maintenance: (user) => (can(user, 'maintenance:view') ? {} : undefined),
  queue: (user) => (can(user, 'queue:view') ? {} : undefined),
  slicer: (user) => (can(user, 'library:view') ? {} : undefined),
  status: () => ({}),
  notifications: (user, users) => (users.includes(user.id) ? {} : undefined),
  'display-settings': (_user, data) => data,
  'hub-settings': (_user, data) => data,
};
// Camera links for Home Assistant, off unless HA_CAMERA_TOKEN is set (lib/camera.js).
const CAMERA_TOKEN = cameraTokenFromEnv();
const cameraRelay = new MjpegRelay();
// Absolute camera URLs for a printer, when camera links are on and the hub's address is known.
function cameraLinks(id) {
  const hubUrl = CAMERA_TOKEN && homeAssistant.config()?.hubUrl;
  if (!hubUrl) return null;
  const base = `${hubUrl}/api/ha/camera/${encodeURIComponent(id)}`;
  const t = `token=${encodeURIComponent(CAMERA_TOKEN)}`;
  return { stream_url: `${base}/stream?${t}`, snapshot_url: `${base}/snapshot?${t}` };
}
// Printers as Home Assistant devices (Settings → Home Assistant). Off until set up.
const homeAssistant = new HomeAssistant(dataDir, {
  printers: snapshot,
  // Only reached with the buttons turned on; the same commands as the dashboard's.
  command: (id, action) => {
    const p = printers.get(id);
    if (!p) throw new Error('Printer not found');
    return ACTIONS[action](p, {});
  },
  topics: () => homeActions.topics(),
  received: (topic, text) => homeActions.message(topic, text),
  // Camera URLs for Home Assistant: the hub's token links when HA_CAMERA_TOKEN is
  // set, else the printer's own snapshot URL when it needs no password.
  extras: (id) => {
    const p = printers.get(id);
    const links = p?.state.camera && cameraLinks(id);
    if (links) return links;
    let src = null;
    try {
      src = printers.get(id)?.snapshotSource();
    } catch {
      /* no camera */
    }
    return { snapshot_url: src?.url && !src.headers ? src.url : null };
  },
});
// Power and automation buttons that call Home Assistant.
const homeActions = new HomeActions(dataDir, {
  printer: (id) => printers.get(id)?.state,
  openFile: (id) => jobs.openJob(id)?.file,
  publish: (topic, payload) => homeAssistant.send(topic, payload),
  mayPowerOff: (userId, id) => {
    const user = auth.publicUser(auth.getUser(userId));
    return !!user && can(user, 'printers:power-off') && canPrinter(user, id);
  },
  powered: (id, on) => printers.get(id)?.powered(on),
  changed: (id) => {
    const p = printers.get(id);
    if (p) broadcast('printer', view(p.state));
  },
});
const broadcast = (event, data) => {
  // Home Assistant gets the same printer updates, also while no browser is open.
  if (event === 'printer') homeAssistant.update(data);
  else if (event === 'printers') homeAssistant.sync(data);
  if (!clients.size) return;
  const messages = new Map(); // most people get the same data: write it out once
  for (const [res, client] of clients) {
    // Looked up every time, so a change of permissions counts from the next event.
    const user = auth.publicUser(auth.getUser(client.userId));
    const visible = user && EVENTS[event]?.(user, data);
    if (visible === undefined || visible === null) continue;
    if (!messages.has(visible)) messages.set(visible, `event: ${event}\ndata: ${JSON.stringify(visible)}\n\n`);
    res.write(messages.get(visible));
  }
};
function endStreams(matches) {
  for (const [res, client] of clients)
    if (matches(client)) {
      res.end();
      clients.delete(res);
    }
  for (const [res, client] of mediaStreams)
    if (matches(client)) {
      res.destroy();
      mediaStreams.delete(res);
    }
}
// Signing out (or being removed) ends that session's live streams right away.
auth.on('revoked', (ids) => {
  endStreams((client) => ids.includes(client.sessionId));
  push.endSessions(ids);
});
// After a change of access the browser reconnects and gets only what's allowed now.
auth.on('change', (userId) => endStreams((client) => client.userId === userId));
// Keys for desktop slicers end along with the other sessions.
auth.on('signed-out', (userId) => slicerBridge.forgetUser(userId));

// ---- Notifications --------------------------------------------------------------

// Checked when a notification is listed and sent, as access can change.
// A library file, also by the id it had before it became a version of another.
const fileOrHeir = (id) => library.items.find((i) => i.id === id) ||
  library.items.find((i) => [i, ...(i.versions || [])].some((v) => v.origin?.from?.id === id));
const seesNotification = (user, { type, printer, params }) => {
  const access = byType.get(type)?.access;
  if (access && !can(user, access)) return false;
  if (printer && !canPrinter(user, printer)) return false;
  // A folder or file that was deleted, or is no longer shared with them.
  if (params.folderId) return library.opensShare(params.folderId, user.id);
  if (!params.libraryId) return true;
  const item = fileOrHeir(params.libraryId);
  return !!item && seesItem(user, item);
};
const everyone = () => auth.users.map((u) => auth.publicUser(u));
const idsWhere = (test) => everyone().filter(test).map((u) => u.id);

function translator(locale) {
  const words = require(locale === 'pt-BR' ? './locales/pt-BR.json' : './locales/en.json');
  return (key, values = {}) => (words[key] || key).replace(/{{(\w+)}}/g, (_m, name) => values[name] ?? '');
}

function sendPush(n) {
  const user = auth.publicUser(auth.getUser(n.user));
  if (!user || !seesNotification(user, n) || !notifications.wants(user.id, n.type).push) return;
  const t = translator(user.locale);
  const { title, body } = describeNotification(n, { t, locale: user.locale, today: recurrence.localDay() });
  void push.notify(user.id, { id: n.id, type: n.type, title, body, link: n.link });
}

// The owners unless the plan names people; whoever manages it if nobody is left.
function notifyMaintenance({ plan, stage }) {
  const sees = (u) => can(u, 'maintenance:view') && canPrinter(u, plan.printer);
  const chosen = plan.recipients || expenses.assets.current(plan.printer).owners.map((o) => o.id);
  let users = idsWhere((u) => chosen.includes(u.id) && sees(u));
  if (!users.length) users = idsWhere((u) => can(u, 'maintenance:manage') && sees(u));
  const { title, dueDate, dueHours, printer, printerName } = plan;
  notifications.raise(
    { key: `maintenance:${plan.id}`, type: 'maintenance.due', stage, printer, action: true,
      params: { title, printer: printerName, dueDate, dueHours }, link: `#maintenance/plan/${plan.id}` },
    users
  );
}
function checkMaintenance() {
  try {
    for (const reminder of maintenance.takeReminders((id) => printers.has(id))) notifyMaintenance(reminder);
  } catch (err) {
    console.error('Could not check maintenance:', err.message);
  }
}
const notifier = new Notifier({
  notifications,
  users: everyone,
  printers: () => [...printers.values()].map((p) => p.state),
  rolls: () => spools.list(),
  jobs,
  requests: printRequests,
  library,
  expenses,
  pausedByHub: (job) => failureWatch.pausedPrint(job),
});
// Telling people about something must never get in the way of doing it.
const tell = (work) => {
  try {
    work();
  } catch (err) {
    console.error('Could not make a notification:', err.message);
  }
};
let queueRevision = printRequests.queueRevision();
const queueNews = () => {
  const revision = printRequests.queueRevision();
  if (revision !== queueRevision) broadcast('queue', {});
  queueRevision = revision;
};
const noted = (item, actor) => {
  tell(() => notifier.requestChanged(item, actor));
  queueNews();
  broadcast('status', {});
  return item;
};
// Someone said who a print was for: its request may leave the queue.
// Someone may say that a finished print of their own request wasn't one, but then
// the request can only be printed again after someone else reviews it again.
function reviewAgain(jobId, user, change) {
  const before = attempts.ofJob(jobId);
  const result = change();
  if (before?.requestId && before.certainty === 'confirmed' && ['printing', 'completed'].includes(before.outcome)) {
    const message = translator(user.locale)('Same file. Its author changed the record of the print, so it has to be approved again.');
    const item = printRequests.askAgain(before.requestId, before.version, user.id, message);
    if (item) noted(item, user.id);
  }
  return result;
}
function attemptLinked(job, user, link) {
  const { left, previous } = link();
  if (left) tell(() => notifier.queueChanged(user.id));
  queueNews();
  ownerNews(job);
  tell(() => notifier.requestAssigned(job, previous));
}
async function diskSpace() {
  try {
    const { bavail, blocks, bsize } = await fs.promises.statfs(dataDir);
    return { free: bavail * bsize, size: blocks * bsize };
  } catch {
    return null; // not available on this system
  }
}
async function checkDisk() {
  const disk = await diskSpace();
  if (disk) tell(() => notifier.checkDisk(disk));
}

// For the status bar: what waits for someone or needs attention.
const slicing = new Map();
let spoolmanOffline = false;
async function hubStatus(user) {
  const status = { slicing: [...slicing.values()].filter((s) => s.userId === user.id).map(({ id, name, printer }) => ({ id, name, printer })) };
  if (can(user, 'queue:view')) {
    const { items } = printRequests.queue(user);
    status.queue = { count: items.length, next: items[0]?.title || null };
  }
  if (can(user, 'print:review')) status.reviews = printRequests.pendingCount(user.id);
  if (can(user, 'maintenance:view'))
    status.overdue = maintenance
      .active()
      .filter((p) => p.status === 'overdue' && canPrinter(user, p.printer))
      .map((p) => `${printers.get(p.printer)?.state.name || p.printer}: ${p.title}`);
  if (can(user, 'storage:view')) {
    const disk = await diskSpace();
    if (disk && lowDisk(disk)) status.diskFree = disk.free;
  }
  if (canAny(user, ['spools:view', 'inventory:manage', 'print:start'])) status.spoolmanOffline = spoolmanOffline;
  return status;
}
async function checkSpoolman() {
  let offline = false;
  try {
    await spoolman.get('/health');
  } catch (err) {
    offline = !err.status || err.status >= 500; // any other answer is still an answer
  }
  if (offline === spoolmanOffline) return;
  spoolmanOffline = offline;
  broadcast('status', {});
}

// "1h 23m 4s" / "1d 2h 3m" (slicer headers) -> seconds.
function parseDuration(text) {
  const units = { d: 86400, h: 3600, m: 60, s: 1 };
  let total = 0;
  for (const [, n, u] of String(text || '').matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/gi))
    total += Number(n) * units[u.toLowerCase()];
  return total || null;
}

function stepWatch(driver) {
  try {
    failureWatch.step(driver);
  } catch (err) {
    console.error('Could not follow a print for failures:', err.message);
  }
}
failureWatch.on('change', (id) => {
  const driver = printers.get(id);
  if (driver) broadcast('printer', view(driver.state));
});
failureWatch.on('alert', (job, alert) => tell(() => notifier.failureFound(job, alert)));
failureWatch.on('over', (job) => tell(() => notifier.failureOver(job)));

function onPrinterUpdate(state) {
  // Before the printer reports a remaining time (e.g. while preparing), use
  // the slicer's estimate from the library copy of the file.
  if (state.job?.file && !state.job.remaining && state.job.estimate === undefined) {
    state.job.estimate = parseDuration(library.findByName(state.job.file)?.estimate);
  }
  // Printers that don't serve a preview themselves can use the library's copy.
  if (state.job?.file && !state.job.thumb) state.job.thumb = !!library.findByName(state.job.file)?.thumb;
  const previousJob = jobs.openJob(state.id);
  jobs.observe(state);
  const observedJob = jobs.openJob(state.id) || previousJob;
  try {
    dispatch.observe(state, jobs.openJob(state.id));
  } catch (err) {
    console.error('Could not follow the start of a print:', err.message);
  }
  if (state.online && observedJob && state.job?.file === observedJob.file && state.job.filamentTelemetry) {
    try {
      filamentTelemetry.observe(observedJob, state.job.filamentTelemetry, spools.list());
    } catch (err) {
      console.error('Could not record filament telemetry:', err.message);
    }
  }
  const driver = printers.get(state.id);
  if (driver) {
    try {
      layerPreviews.observe(driver, jobs.openJob(state.id));
    } catch (err) {
      console.error('Could not follow the layers:', err.message);
    }
    timelapses.observe(driver, state);
    stepWatch(driver); // before the notifier, which asks who paused
    tell(() => notifier.observe(state));
    tell(() => homeActions.observe(state));
  }
  broadcast('printer', view(state));
}

// Drivers start once the server is listening; printers added later start at once.
let started = false;
function attach(cfg) {
  const Driver = DRIVERS[cfg.type];
  if (!Driver) {
    console.warn(`Skipping ${cfg.id}: unknown type "${cfg.type}"`);
    return;
  }
  let driver;
  try {
    driver = new Driver(cfg, { pollIntervalMs: config.pollIntervalMs });
  } catch (err) {
    console.warn(`Skipping ${cfg.id}: ${err.message}`);
    return;
  }
  driver.state.cameraCrop = cfg.cameraCrop || null; // applied by the browser
  driver.on('update', onPrinterUpdate);
  printers.set(cfg.id, driver);
  if (started) driver.start();
}
async function detach(id) {
  const driver = printers.get(id);
  if (!driver) return;
  printers.delete(id);
  driver.removeAllListeners('update');
  await driver.stop().catch(() => {});
}
// Connects with a config from the setup form (saved or not) for up to 10 s
// and reports what the printer said.
async function testPrinter(cfg) {
  let driver;
  try {
    driver = new DRIVERS[cfg.type]({ ...cfg, id: cfg.id || 'setup-test' }, { pollIntervalMs: 2000 });
    const state = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(driver.state), 10000);
      driver.on('update', (s) => {
        if (s.online || s.error) {
          clearTimeout(timer);
          resolve(s);
        }
      });
      Promise.resolve(driver.start()).catch((err) => {
        clearTimeout(timer);
        resolve({ online: false, error: err.message });
      });
    });
    return {
      ok: !!state.online,
      status: state.status || null,
      model: state.model || null,
      firmware: state.firmware || null,
      error: state.online ? null : state.error || 'No answer from the printer within 10 seconds',
    };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    driver?.removeAllListeners('update');
    await driver?.stop().catch(() => {});
  }
}

layerPreviews.tidy(jobs.jobs.filter((j) => j.outcome === 'printing').map((j) => j.id));
for (const cfg of printerStore.all()) attach(cfg);
// True when two printer configs differ only in hub-side settings (camera crop,
// timelapses, failure detection) that don't need the printer reconnected.
const onlyCropChanged = (a, b) => {
  const strip = ({ cameraCrop, timelapse, timelapseEvery, timelapseLength, failureWatch: _watch, ...rest }) => JSON.stringify(rest);
  return !!a && !!b && strip(a) === strip(b);
};

printerStore.on('change', async ({ added, updated, removed, previous }) => {
  // A new crop doesn't need a reconnect: update the running printer in place.
  const running = updated && printers.get(updated.id);
  if (running && onlyCropChanged(updated, previous)) {
    running.cfg = updated;
    running.state.cameraCrop = updated.cameraCrop || null;
    broadcast('printer', view(running.state));
    return;
  }
  if (removed) homeActions.forget(removed);
  if (removed) slicerBridge.forgetPrinter(removed);
  if (removed) dispatch.printerRemoved(removed);
  if (removed) layerPreviews.drop(removed);
  if (removed) failureWatch.forget(removed);
  if (removed || updated) await detach(removed || updated.id);
  if (added || updated) attach(added || updated);
  broadcast('printers', snapshot());
});
timelapses.on('change', (list) => broadcast('timelapses', list));
timelapses.on('done', (item) => tell(() => notifier.timelapseDone(item)));
jobs.on('opened', (job) => {
  // The version being printed, as the file may be replaced later.
  let sent = null;
  try {
    sent = dispatch.opened(job);
  } catch (err) {
    console.error('Could not tie a print to its start:', err.message);
  }
  const item = sent?.requestId
    ? library.items.find((i) => i.kind === 'print' && i.sha256 === sent.fileSha256 && !i.fileRemovedAt)
    : library.findByName(job.file);
  // Chosen in the print dialog, or else as the file is marked.
  const start = printers.get(job.printerId)?.hubStart;
  const chosen = start?.file === job.file && Date.now() - start.at < 30 * 60 * 1000 ? start.test : undefined;
  if (chosen ?? library.isTest(item)) job.test = true;
  if (item) job.libraryFile = { id: item.id, version: item.version };
  else if (sent?.requestId) job.libraryFile = null;
  try {
    printers.get(job.printerId)?.useModel?.(jobModel(job));
  } catch (err) {
    console.error(`Could not read the 3D model of ${job.file}:`, err.message);
  }
  try {
    filamentAssessment.observe(job, spools.list());
  } catch (err) {
    console.error('Could not record filament snapshot:', err.message);
  }
  // The library only knows the content if it sent that file to this printer.
  const sha256 = sent ? sent.fileSha256 : library.sentHash(item, job.printerId, job.file);
  followJobs(() => attempts.opened(job, { dispatch: sent, sha256, name: job.file }));
  ownerNews(job);
  tell(() => notifier.jobOpened(job));
});
// SPOOLMAN_AUTO_RECORD=false leaves every print to be recorded by hand.
const autoUsage =
  spoolman.url && process.env.SPOOLMAN_AUTO_RECORD !== 'false'
    ? new AutoUsage({
        debits: spoolDebits,
        usage: (job) => filamentAssessment.usage(job),
        recorded: () => {
          spools.refreshExternal(spoolman).catch(() => {});
          broadcast('spoolman-change', {});
        },
      })
    : null;
jobs.on('job', (job) => {
  followJobs(() => attempts.sync(job));
  broadcast('job', job);
  tell(() => notifier.jobChanged(job, () => idsWhere((u) => jobsFor(u, [job]).length > 0)));
  if (job.endedAt) checkMaintenance();
  tell(() => notifier.checkRolls());
  void autoUsage?.finished(job).then(() => tell(() => notifier.checkUsage()));
  void measureStop(job);
  // Plan when a job opens; try once more when it ends if no weight was known yet.
  if (!job.filamentPlan && !job.manual) planFilament(job, job.outcome === 'printing' ? 'start' : 'end');
  if (job.filament) broadcast('spools', spools.list()); // a finished job changes roll estimates
});
jobs.on('reset', () => {
  followJobs(() => attempts.follow(jobs.jobs));
  followJobs(() => failureWatch.follow(jobs.jobs));
  broadcast('jobs', jobs.list());
  broadcast('spools', spools.list());
});
spools.on('change', () => {
  broadcast('spools', spools.list());
  tell(() => notifier.checkRolls());
});
const spoolmanSync = new SpoolmanSync({
  client: spoolman,
  refresh: () => Promise.all([spools.refreshExternal(spoolman), checkSpoolman()]),
  notify: () => {
    broadcast('spoolman-change', {});
    void autoUsage?.retry();
  },
});
spoolmanSync.start();

// Printers may report 0 g per color; a file the hub sliced knows the real figures.
function withLibraryGrams(file, colors, item = library.findByName(file)) {
  const known = item?.colors;
  if (!known || !colors) return colors;
  return colors.map((c) => ({ ...c, grams: c.grams || known.find((k) => k.index === c.index)?.grams || 0 }));
}

// Works out how many grams a new job will take from each slot, best source first:
// 1. what the hub knew when it started the print (file colors + chosen slots),
// 2. the file's per-color weights as the printer reports them (slots guessed),
// 3. the file's total weight (library or printer estimate), when it reports no per-color weights.
// What a failed or cancelled print used, from its file and the layer it reached.
// Without either, the job keeps the plan scaled by progress.
const measuring = new Map();
function measureStop(job) {
  if (!['failed', 'cancelled'].includes(job.outcome) || !job.filamentPlan || job.stopUsage || job.progress >= 100) return null;
  const key = `${job.id}:${job.endedAt}`;
  if (!measuring.has(key)) {
    measuring.set(
      key,
      (async () => {
        try {
          // Stopped while heating up: nothing printed yet.
          if (job.step === 'heating' && !job.layer && (job.progress || 0) < 1)
            return jobs.setStopUsage(job.id, job.filamentPlan.map(({ slot }) => ({ slot, grams: 0 })));
          if (!job.layer) return;
          const item = jobFile(job);
          if (!item) return;
          const usage = await readUsage(library.filePath(item), job.layer, job.totalLayers);
          if (usage) jobs.setStopUsage(job.id, stoppedUsage(job.filamentPlan, usage));
        } catch (err) {
          console.error(`Could not measure the filament of ${job.file}:`, err.message);
        }
      })()
    );
  }
  return measuring.get(key);
}

// The running print by layer, for the camera in fullscreen.
// While a printer checks a file and levels, before its job opens, the library's
// atlas of that file is all there is to show.
function nextAtlas({ state: { status, job } }) {
  const item = status === 'preparing' && job?.file ? library.findByName(job.file) : null;
  const dir = library.atlasDir(item), plan = dir && readAtlasPlan(dir);
  if (!plan || (job.totalLayers > 0 && Math.abs(plan.layers - job.totalLayers) > 1)) return null;
  return { key: `${item.id}-${item.version}`, dir, plan };
}
function layersOf(printer) {
  const { id, job: now } = printer.state;
  const job = jobs.openJob(id);
  if (!job) {
    const next = nextAtlas(printer);
    return next ? { job: next.key, status: 'making', plan: next.plan, atlas: true, frames: 0, done: 0, times: [] } : { job: null };
  }
  return {
    ...(layerPreviews.view(id, now?.totalLayers) || { job: job.id, status: 'none', plan: null, atlas: false, frames: 0, done: 0, times: [] }),
    startedAt: job.startedAt,
    grams: library.findByName(job.file)?.grams ?? now?.grams ?? null,
    filament: job.filamentPlan || [],
  };
}

const planning = new Set();
async function planFilament(job, phase) {
  const key = `${job.id}:${phase}`;
  if (planning.has(key)) return;
  planning.add(key);
  const p = printers.get(job.printerId);
  if (!p) return;
  const multi = !!p.state.slots?.length;
  let colors = null;
  let slotsKnown = !multi;
  const ls = p.hubStart;
  if (ls && ls.file === job.file && Date.now() - ls.at < 30 * 60 * 1000 && ls.perSlot?.length) {
    colors = ls.perSlot;
    slotsKnown = true;
  }
  if (!colors && multi) {
    try {
      colors = withLibraryGrams(job.file, (await p.printOptions(job.file, { printing: true })).colors);
    } catch {
      /* file details unavailable */
    }
  }
  const plan = planFilamentUse(colors, library.findByName(job.file)?.grams ?? p.state.job?.grams, multi);
  if (plan) jobs.setFilamentPlan(job.id, plan, slotsKnown);
}
jobs.on('progress', () => {
  broadcast('spools', spools.list());
  tell(() => notifier.checkRolls());
});
library.on('change', () => {
  broadcast('library', libraryView());
  broadcast('folders', null);
  broadcast('library-info', null);
});

// Refuses print files sliced for a different printer.
function assertFits(item, printer) {
  const fit = checkFile(item, printer.cfg, printer.state.name);
  if (!fit.ok) throw new Error(`${item.name} ${fit.reason}. Slice it for this printer instead.`);
}

// Library entries as sent to the browser, with per-printer compatibility.
const libraryView = () =>
  library.list().filter((i) => !i.fileRemovedAt).map((i) =>
    i.kind === 'model'
      ? i
      : {
          ...i,
          expiresAt: library.printExpiresAt(i),
          fits: Object.fromEntries(
            [...printers.values()].map((p) => {
              const f = checkFile(i, p.cfg, p.state.name);
              return [p.state.id, { ok: f.ok, unknown: !!f.unknown, reason: f.reason || null }];
            })
          ),
        }
  );

// Files being sent or sliced can't be joined or split meanwhile.
const filesInUse = new Map(); // id -> how many times
async function using(ids, work) {
  for (const id of ids) filesInUse.set(id, (filesInUse.get(id) || 0) + 1);
  try {
    return await work();
  } finally {
    for (const id of ids) {
      if (filesInUse.get(id) > 1) filesInUse.set(id, filesInUse.get(id) - 1);
      else filesInUse.delete(id);
    }
  }
}
function assertIdle(items) {
  const printing = jobs.jobs.filter((job) => job.outcome === 'printing').map((job) => (job.libraryFile === undefined ? library.findByName(job.file)?.id : job.libraryFile?.id));
  for (const item of items) {
    if (printing.includes(item.id)) throw Object.assign(new Error(`${item.name} is printing. Try again when it ends.`), { status: 409 });
    if (filesInUse.has(item.id)) throw Object.assign(new Error(`${item.name} is being sent or sliced. Try again in a moment.`), { status: 409 });
  }
}
// Prints from before the hub kept which file they used go by its name. Said now,
// they stay with that version whatever the files are called next.
function pinJobs(items) {
  let changed = false;
  for (const job of jobs.jobs) {
    if (job.libraryFile !== undefined || !job.file) continue;
    const item = library.findByName(job.file);
    if (!item || !items.includes(item)) continue;
    const entry = library.versions(item).find((v) => v.name === job.file || v.origin?.name === job.file);
    job.libraryFile = { id: item.id, version: (entry || item).version };
    changed = true;
  }
  if (changed) jobs.save();
}

// Sends a library file to a printer's own storage.
// `folder` is one on the printer. Returns the file's path there.
async function sendToPrinter(item, printer, user, folder = '') {
  if (item.kind === 'model') throw new Error(`${item.name} is a model; slice it first`);
  const data = library.read(item.id);
  assertFits(item, printer);
  await using([item.id], () => dispatch.uploading(printer.state.id, () => printer.upload(item.name, data, folder)));
  const file = folder ? `${folder}/${item.name}` : item.name;
  if (folder) library.markSentAs(item.id, printer.state.id, file);
  else library.markSent(item.id, printer.state.id);
  libraryRecords.file('sent', item, user.id, { detail: { printerId: printer.state.id, printer: printer.state.name } });
  return file;
}

// A folder the printer listed, as its paths have it.
function printerFolder(printer, value) {
  const folder = String(value || '');
  if (!folder) return '';
  if (!printer.state.capabilities?.folders) throw new Error('This printer has no folders');
  if (folder.length > 500 || /[\x00-\x1f\\]/.test(folder) || folder.split('/').some((part) => ['', '.', '..'].includes(part)))
    throw new Error('Invalid folder name');
  return folder;
}

// New jobs default their item count to the number of copies the hub sliced.
jobs.quantityHint = (file) => library.findByName(file)?.copies ?? null;

// The slicer's container runs as another user of the same group, so it can't read
// the hub's private files: only these two folders are writable for it.
for (const name of ['slices', 'slicer-profiles']) shareWithGroup(path.join(dataDir, name));
function shareWithGroup(dir) {
  const open = (file, mode) => {
    // Never through a link, which could lead to one of the private files.
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      // What the slicer made is its own, and already open to the group.
      if (fs.fstatSync(fd).uid === process.getuid?.()) fs.fchmodSync(fd, mode);
    } finally {
      fs.closeSync(fd);
    }
  };
  try {
    fs.mkdirSync(dir, { recursive: true });
    open(dir, 0o775);
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) shareWithGroup(file);
      else if (entry.isFile()) open(file, 0o664);
    }
  } catch (err) {
    if (process.platform !== 'win32') console.warn(`Slicer: can't share ${dir}: ${err.message}`);
  }
}

// ---- Slicer: OrcaSlicer in its own container, or PancakeSlicer -----------------

const slicer = new SlicerSettings(dataDir, { defaultUrl: config.slicerUrl });
// The Orca machine preset a printer slices with: its own choice in Settings,
// else its type's default (FlashForge and Anycubic have one).
const slicerProfileFor = (p) => p.cfg.slicer || DRIVERS[p.cfg.type]?.meta?.slicer || null;

const tag = (s) =>
  String(s)
    .replace(/[^A-Za-z0-9.+-]+/g, '_')
    .replace(/^_+|_+$/g, '');

const clampCopies = (n) => Math.max(1, Math.min(64, Math.round(Number(n) || 1)));

// The models on the plate: the one being sliced, then any others from the
// library added to the same plate (body.extras: [{ id, copies }]). Names and
// versions are taken now, as a model may change while this runs.
function plateItems(item, body, user) {
  const extras = Array.isArray(body.extras) ? body.extras : [];
  if (extras.length > 15) throw new Error('At most 16 different models fit in one slice.');
  const entry = (model, copies) => ({ item: model, name: model.name, version: model.version, copies: clampCopies(copies) });
  const plate = [entry(item, body.copies)];
  for (const e of extras) {
    const other = library.get(String(e?.id || ''));
    // Same answer as for a file that doesn't exist.
    if (!seesItem(user, other)) throw new Error('Unknown library file');
    if (other.fileRemovedAt) throw new Error('This file was removed');
    if (other.kind !== 'model') throw new Error('Only models can be sliced');
    const same = plate.find((p) => p.item.id === other.id);
    if (same) same.copies += clampCopies(e.copies);
    else plate.push(entry(other, e.copies));
  }
  const total = plate.reduce((n, p) => n + p.copies, 0);
  if (total > 64) throw new Error('At most 64 objects fit on one plate.');
  if (plate.length > 1) {
    if (body.options?.vase) throw new Error('Vase mode prints one model at a time. Slice the other models separately.');
    // A one-color project is just a model here; several colors need the plate as saved.
    if (plate.some((p) => /\.3mf$/i.test(p.name) && projectFilaments(library.filePath(p.item)).length > 1))
      throw new Error("A multi-color project can't share a plate. Slice it on its own.");
  }
  return { plate, total };
}

// "benchy+cube+clip", or "benchy+cube+3more" for longer plates.
function plateName(plate) {
  const names = plate.map((p) => tag(p.name.replace(/\.[^.]+$/, '')));
  return names.length <= 3 ? names.join('+') : `${names.slice(0, 2).join('+')}+${names.length - 2}more`;
}
const plateKey = (plate) => JSON.stringify((plate || []).map((p) => [p.modelId, p.modelVersion, p.copies]));

// The slicer says where it left the G-code. It's another service, maybe not the
// hub's own, so only a file in that slice's own folder is taken.
function slicedFile({ id, output }) {
  const refuse = () => {
    throw new Error('The slicer’s answer has no valid file');
  };
  if (!/^[0-9a-f-]{36}$/.test(String(id)) || typeof output !== 'string') refuse();
  try {
    const folder = path.join(fs.realpathSync(path.join(dataDir, 'slices')), id);
    const file = fs.realpathSync(output);
    if (fs.realpathSync(folder) === folder && path.dirname(file) === folder && /\.gcode$/i.test(file) && fs.statSync(file).isFile()) return file;
  } catch {
    /* missing: refused below */
  }
  return refuse();
}

// Where the print file of a slice goes: with the model, for who works on its
// project, or else in a project of their own.
function slicePlace(item, folder, user) {
  if (ownsItem(user, item) || library.access(item, user.id) === 'edit') {
    const home = homeOf(item);
    return { ...(item.folder ? { folder: item.folder } : {}), ...(home === user.id ? {} : { hostId: home }) };
  }
  return placeFor(user, folder);
}

const sliceModel = (item, printer, body, user) =>
  using([...new Set(plateItems(item, body, user).plate.map((part) => part.item.id))], () => slicePlate(item, printer, body, user));
async function slicePlate(item, printer, body, user) {
  const place = slicePlace(item, body.folder, user);
  const { version: modelVersion } = item; // it may get a new version while this runs
  const profile = slicerProfileFor(printer);
  if (!profile) throw new Error(`No slicer profile for ${printer.state.name}`);
  const { plate, total: copies } = plateItems(item, body, user);
  const shared =
    plate.length > 1
      ? plate.map((p) => ({ modelId: p.item.id, modelVersion: p.version, name: p.name, copies: p.copies }))
      : undefined;
  const service = slicer.current; // it may be changed while this runs
  const result = await service.slice({
      inputs: plate.map((p) => ({ input: library.filePath(p.item), copies: p.copies })),
      vendor: profile.vendor,
      machine: profile.machine,
      process: body.process,
      filament: body.filament,
      orient: !!body.orient,
      bedType: body.bedType,
      options: body.options || {},
      // A shared plate uses the filament picked; a project alone keeps its own.
      projectFilaments: !shared && /\.3mf$/i.test(item.name) ? projectFilaments(library.filePath(item)) : [],
      paintInfo: printer.cfg.type === 'anycubic',
  });
  try {
    const output = slicedFile(result);
    // Stock presets start with their layer height; imported ones may not.
    const layer =
      (/^(\d+\.\d+mm)/.exec(body.process || '') || [])[1] ||
      (result.stats.layerHeight ? `${result.stats.layerHeight.toFixed(2)}mm` : 'custom');
    const material = tag((result.stats.material || 'PLA').split(';')[0]);
    const base = plateName(plate);
    const name = `${base}_${tag(printer.state.id)}_${layer}_${material}${copies > 1 ? `_x${copies}` : ''}.gcode`;
    return await library.addFromStream(
      name,
      fs.createReadStream(output),
      {
        modelId: item.id,
        modelVersion,
        ...(shared ? { plate: shared } : {}),
        ownerId: user.id,
        ...place,
        ...(item.tags ? { tags: item.tags } : {}),
        copies,
        slicedFor: printer.state.id,
        sliceSettings: {
          process: body.process,
          filament: body.filament,
          bedType: result.stats.bedType,
          options: body.options || {},
        },
        grams: result.stats.grams,
        colors: result.stats.colors,
        estimate: result.stats.time,
        bedType: result.stats.bedType,
        bedTemp: result.stats.bedTemp,
        nozzleTemp: result.stats.nozzleTemp,
      },
      {
        newVersion: true,
        expected: fs.statSync(output).size,
        reuse: (i) => ownsItem(user, i) && !i.linked && i.modelId === item.id && i.modelVersion === modelVersion && plateKey(i.plate) === plateKey(shared),
      }
    );
  } finally {
    service.cleanup(result.id).catch(() => {});
  }
}

// ---- HTTP helpers ------------------------------------------------------------

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  // Only the hub's own scripts run, so text or a file that slips through as HTML can't.
  'Content-Security-Policy': [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src 'self' blob:",
    "worker-src 'self' blob:", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '),
};
// What a printer or camera sends is never a page of the hub.
const DEVICE_HEADERS = { ...SECURITY_HEADERS, 'Content-Security-Policy': "default-src 'none'; sandbox" };
const DEVICE_TYPES = /^(image\/(?!svg)[\w.+-]+|video\/[\w.+-]+|multipart\/x-mixed-replace|application\/octet-stream)\s*(;|$)/i;

function json(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...headers,
  });
  res.end(JSON.stringify(body));
}

// ---- Sign-in -------------------------------------------------------------------

// Browsers share cookies across ports. Give local development instances their
// own cookie so signing in to one checkout does not sign out another.
function cookieName(req) {
  if (process.env.NODE_ENV !== 'development' && !process.env.HUB_WORKTREE) return 'hub_session';
  const match = (req.headers.host || '').match(/:(\d+)$/);
  return `hub_session_${match ? match[1] : isHttps(req) ? '443' : '80'}`;
}
const cookies = (req) =>
  Object.fromEntries(
    (req.headers.cookie || '').split(';').map((c) => {
      const i = c.indexOf('=');
      if (i < 0) return [c.trim(), ''];
      const raw = c.slice(i + 1).trim();
      try {
        return [c.slice(0, i).trim(), decodeURIComponent(raw)];
      } catch {
        return [c.slice(0, i).trim(), raw];
      }
    })
  );
// Behind an HTTPS reverse proxy the cookie gets the Secure flag.
const isHttps = (req) =>
  req.socket.encrypted ||
  String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim() === 'https';
function sessionCookie(req, token, maxAge) {
  const attrs = [`${cookieName(req)}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (maxAge != null) attrs.push(`Max-Age=${maxAge}`);
  if (isHttps(req)) attrs.push('Secure');
  return attrs.join('; ');
}
const clearCookie = (req) => sessionCookie(req, '', 0);
// Behind a reverse proxy, count failed sign-ins per real client (X-Forwarded-For).
// Each proxy adds the address it saw at the end; anything before that was sent by
// the client itself. A number says how many proxies there are.
const PROXIES = proxyCount(process.env.TRUST_PROXY || config.trustProxy);
function proxyCount(value) {
  if (value === true || value === 'true') return 1;
  return /^[1-9]$/.test(String(value)) ? Number(value) : 0;
}
const clientIp = (req) => {
  const seen = PROXIES ? String(req.headers['x-forwarded-for'] || '').split(',') : [];
  return seen[Math.max(0, seen.length - PROXIES)]?.trim() || req.socket.remoteAddress || '';
};

// Changes must come from the hub's own pages: browsers send Origin on
// cross-site POSTs, so a page elsewhere can't drive the printers with your cookie.
function sameOrigin(req) {
  const src = req.headers.origin || req.headers.referer;
  if (!src) return true; // non-browser clients (curl, scripts)
  try {
    return new URL(src).host === req.headers.host;
  } catch {
    return false;
  }
}

// What was printed, for whoever says who a usage was for.
function printSummary({ job: id, request }) {
  const job = jobs.jobs.find((j) => j.id === id);
  if (!job) return null;
  const file = job.libraryFile || library.findByName(job.file);
  const asked = request && printRequests.get(request);
  return {
    item: job.item,
    file: job.file,
    printer: job.printerName,
    startedAt: job.startedAt,
    endedAt: job.endedAt,
    seconds: job.printSeconds,
    outcome: job.outcome,
    library: file && { id: file.id, version: file.version || 1 },
    request: asked && { id: asked.id, title: asked.title, version: asked.version, fileName: asked.fileName },
  };
}

// Names the prints behind the charges someone sees. Whoever only lent the
// filament isn't told what others printed with it.
function nameCharges(usage, user, all) {
  const byId = new Map(jobs.jobs.map((j) => [j.id, j]));
  const listed = new Set(jobsFor(user).map((j) => j.id));
  const titles = new Map();
  const free = new Set(expenses.db.prepare('SELECT job_id FROM attempt_closings WHERE charged = 0').all().map((c) => c.job_id));
  for (const r of usage) {
    const own = r.consumer === user.id;
    if (!r.cents && free.has(r.job)) r.free = true;
    if (!all && !own) continue;
    r.partner = isPartner(r.consumer);
    if (r.request && !titles.has(r.request)) titles.set(r.request, printRequests.get(r.request)?.title);
    const job = byId.get(r.job);
    r.print = { title: titles.get(r.request) || job?.item, file: job?.file, printer: job?.printerName, own, listed: listed.has(r.job) };
  }
}

// The spools someone may see. A private one behind their own costs comes only to be
// named there, as `hidden`: their charges stay, but it isn't on their list.
async function seenRolls(user, costViewer) {
  const charged = expenses.spools.spoolIds(costViewer);
  return (await spoolman.list()).flatMap((s) =>
    seesSpool(user, s.id) ? [spoolFor(user, s)] : charged.has(s.id) ? [{ ...spoolOutline(s), hidden: true }] : []);
}

// The same names of prints and rolls that the statement page gets for its entries.
async function statementNames(entries, user, costViewer, t) {
  const filament = entries.some((row) => row.kind === 'filament');
  const usage = filament ? expenses.spools.report(costViewer, memberName).usage : undefined;
  if (usage) nameCharges(usage, user, !costViewer);
  const rolls = filament || entries.some((row) => row.detail?.movement?.kind === 'spool');
  // Without Spoolman the page shows their numbers too.
  const spools = rolls && spoolman.url ? await seenRolls(user, costViewer).catch(() => []) : [];
  return makeNames(usage, spools, t);
}

// The requests that asked for what a print made.
function requestsLike(id) {
  const job = jobs.jobs.find((j) => j.id === id);
  if (!job) return [];
  const printed = library.items.find((i) => i.id === job.libraryFile?.id) || library.findByName(job.file);
  const model = printed?.modelId && library.items.find((i) => i.id === printed.modelId);
  return attempts.matching(id, [{ name: job.file }, printed, model].filter(Boolean));
}

const PUSH_PROMPT = pushPromptFromEnv();
// /api/auth/* and /api/users/*. Returns true when it handled the request.
async function authRoutes(req, res, url, parts, ctx) {
  const ip = clientIp(req);
  if (url.pathname === '/api/auth/me' && req.method === 'GET') {
    return (
      json(res, 200, {
        user: ctx?.user || null,
        setup: auth.needsSetup(),
        sessionDays: hubSettings.get('sessionDays'), // the sign-in page says it
        ...(ctx ? { hub: { version: HUB_VERSION, released: HUB_RELEASED, settings: hubSettings.values(), pushPrompt: PUSH_PROMPT, ...(development && { development }) } } : {}),
      }),
      true
    );
  }
  if (url.pathname === '/api/auth/setup' && req.method === 'POST') {
    const body = await readBody(req);
    const user = await auth.setup(body, ip);
    console.log(`First admin "${user.username}" created from ${ip}`);
    adoptLibrary();
    const { token, maxAge } = auth.createSession(auth.getUser(user.id), {
      remember: true,
      ip,
      userAgent: req.headers['user-agent'],
    });
    return (json(res, 200, { user }, { 'Set-Cookie': sessionCookie(req, token, maxAge) }), true);
  }
  if (url.pathname === '/api/auth/login' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const { token, maxAge, session, first } = await auth.login(body, { ip, userAgent: req.headers['user-agent'] });
      const known = auth.sessions.some(
        (s) => s !== session && s.userId === session.userId && s.ip === session.ip && s.userAgent === session.userAgent
      );
      if (!first && !known) tell(() => notifier.signedIn(session.userId, session));
      return (
        json(
          res,
          200,
          { user: auth.publicUser(auth.getUser(session.userId)) },
          { 'Set-Cookie': sessionCookie(req, token, maxAge) }
        ),
        true
      );
    } catch (err) {
      // On one line: a name with line breaks could pass for other messages.
      const name = String(body.username || '').slice(0, 40).replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '?');
      console.warn(`Failed sign-in for "${name}" from ${ip}`);
      return (json(res, err.status || 400, { error: err.message }), true);
    }
  }
  if (parts[1] !== 'auth' && parts[1] !== 'users') return false;
  if (!ctx) return (json(res, 401, { error: 'Sign in required' }), true);

  if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
    auth.logout(ctx);
    return (json(res, 200, { ok: true }, { 'Set-Cookie': clearCookie(req) }), true);
  }
  if (url.pathname === '/api/auth/password' && req.method === 'POST') {
    const body = await readBody(req);
    await auth.changeOwnPassword(ctx, body.current, body.password);
    tell(() => notifier.accountChanged(ctx.user, ctx.user, ctx.user.id, { password: true }));
    return (json(res, 200, { ok: true }), true);
  }
  if (url.pathname === '/api/auth/profile' && req.method === 'PATCH') {
    const body = await readBody(req);
    const updated = await auth.updateUser(ctx.user.id, { name: body.name, username: body.username }, ctx);
    library.emit('change');
    return (json(res, 200, { user: updated }), true);
  }
  if (url.pathname === '/api/auth/avatar' && req.method === 'PATCH') {
    const body = await readBody(req);
    return (json(res, 200, { user: auth.setAvatar(ctx.user.id, body.photo) }), true);
  }
  if (parts[1] === 'auth' && parts[2] === 'avatar' && parts.length === 4 && req.method === 'GET') {
    const photo = auth.getUser(parts[3])?.avatar;
    // Some records carry only the account ID. Leave their initials visible when no photo exists.
    if (!photo && url.searchParams.has('optional')) {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, no-cache', ...SECURITY_HEADERS });
      res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
      return true;
    }
    if (!photo) return (json(res, 404, { error: 'Not found' }), true);
    res.writeHead(200, { 'Content-Type': 'image/jpeg', ...SECURITY_HEADERS, 'Cache-Control': 'private, no-store' });
    res.end(Buffer.from(photo, 'base64'));
    return true;
  }
  if (url.pathname === '/api/auth/locale' && req.method === 'PATCH') {
    const body = await readBody(req);
    return (json(res, 200, { user: auth.setLocale(ctx.user.id, body.locale) }), true);
  }
  if (parts[1] === 'auth' && parts[2] === 'sessions') {
    if (req.method === 'GET' && !parts[3]) return (json(res, 200, auth.listSessions(ctx.user.id, ctx.sessionId)), true);
    if (req.method === 'DELETE' && !parts[3]) {
      auth.revokeOthers(ctx);
      return (json(res, 200, { ok: true }), true);
    }
    if (req.method === 'DELETE') {
      auth.revoke(ctx.user.id, parts[3]);
      return (json(res, 200, { ok: true }), true);
    }
  }
  if (parts[1] === 'users') {
    const deny = (error = 'Permission denied') => (json(res, 403, { error }), true);
    const manages = can(ctx.user, 'users:manage'),
      grants = can(ctx.user, 'permissions:manage');
    if (!manages && !grants) return deny();
    if (parts.length > 3) {
      // Someone's signed-in devices: /api/users/:id/sessions[/:session]
      const user = ['sessions', 'library'].includes(parts[3]) && parts.length < 6 && auth.getUser(parts[2]);
      if (!user) return (json(res, 404, { error: 'Not found' }), true);
      if (!manages) return deny();
      if (!grants && !covers(ctx.user, user)) return deny('This account has more access than yours');
      if (parts[3] === 'library') {
        if (req.method !== 'GET' || parts[4]) return (json(res, 404, { error: 'Not found' }), true);
        const files = library.owned(user.id);
        return (json(res, 200, { count: files.length, bytes: files.reduce((sum, i) => sum + (i.size || 0), 0), ...spaceOf(user.id) }), true);
      }
      if (req.method === 'GET' && !parts[4])
        return (json(res, 200, auth.listSessions(user.id, ctx.sessionId)), true);
      if (req.method !== 'DELETE') return (json(res, 404, { error: 'Not found' }), true);
      if (parts[4]) auth.revoke(user.id, parts[4]);
      else auth.revokeOthers({ user, sessionId: ctx.sessionId });
      return (json(res, 200, { ok: true }), true);
    }
    if (!parts[2] && req.method === 'GET') return (json(res, 200, auth.listUsers()), true);
    if (!parts[2] && req.method === 'POST') {
      if (!manages) return deny();
      const body = await readBody(req);
      // A role is a set of permissions, so choosing one is granting access.
      if (!grants && (body.role != null || body.permissions != null)) return deny();
      const access = grants ? {} : { role: 'member', permissions: { claims: {}, printers: [] } };
      return (json(res, 200, await auth.createUser({ ...body, ...access }, ctx)), true);
    }
    const target = parts[2] && auth.getUser(parts[2]);
    if (target && ['PATCH', 'DELETE'].includes(req.method)) {
      const body = await readBody(req); // before any check, so that nothing changes in between
      const patch = req.method === 'PATCH' ? body : null;
      if (patch && !grants && (patch.role !== undefined || patch.permissions !== undefined)) return deny();
      const account = ['username', 'name', 'locale', 'password', 'partner', 'quotaMb'];
      if (!manages && (!patch || account.some((key) => patch[key] !== undefined))) return deny();
      // Otherwise resetting an admin's password would be a way to become one.
      if (!grants && !covers(ctx.user, target)) return deny('This account has more access than yours');
      if (
        (!patch || patch.partner === false || patch.role === 'viewer') &&
        isPartner(target.id) &&
        expenses.shared.hasAssets(target.id)
      )
        return (json(res, 409, { error: 'Transfer ownership before removing partner status' }), true);
      // Afterwards nobody could record the payment that settles them.
      if ((!patch || ((patch.partner === false || patch.role === 'viewer') && isPartner(target.id))) && hasDebts(target.id))
        return (json(res, 409, { error: 'Settle what this person owes and is owed first' }), true);
      // Only partners can be charged, so it has to be done while they are one.
      if ((!patch || patch.partner === false || patch.role === 'viewer') && isPartner(target.id) && attempts.hasOpenCosts(target.id))
        return (json(res, 409, { error: 'Close the cost of this person’s prints in the job log first' }), true);
      if (!patch && printRequests.openOf(target.id).some(({ id }) => dispatch.activeForRequest(id)))
        return (json(res, 409, { error: 'A request of this person is being sent to a printer. Try again in a moment.' }), true);
      if (patch) {
        const before = auth.publicUser(target);
        const updated = await auth.updateUser(target.id, patch, ctx);
        tell(() => notifier.accountChanged(before, updated, ctx.user.id, { password: patch.password != null }));
        if (patch.username !== undefined) library.emit('change'); // shown as the owner
        return (json(res, 200, updated), true);
      }
      // Their library is handed on or deleted, as chosen: never silently.
      const { library: choice, to } = body;
      const heir = choice === 'transfer' ? auth.getUser(to) : null;
      if (library.owned(target.id).length) {
        if (choice !== 'delete' && choice !== 'transfer')
          return (json(res, 409, { error: 'Choose what happens to this user’s library' }), true);
        if (choice === 'transfer' && (!heir || heir.id === target.id))
          return (json(res, 400, { error: 'Unknown user' }), true);
      }
      if (heir) library.assertRoom(heir.id, library.usage(target.id), 'This library doesn’t fit in the space left for the new owner');
      auth.deleteUser(target.id, ctx);
      library.leave(target.id, heir?.id);
      if (!heir) libraryRecords.forget(target.id);
      notifications.forget(target.id);
      if (printRequests.cancelAll(target.id, ctx.user.id).length) {
        tell(() => notifier.queueChanged(ctx.user.id));
        queueNews();
        broadcast('status', {});
      }
      for (const id of expenses.transfers.forget(target.id)) notifications.resolve(`proposal:${id}`);
      for (const id of expenses.spools.proposals.forget(target.id)) notifications.resolve(`contribution:${id}`);
      return (json(res, 200, { ok: true }), true);
    }
  }
  return (json(res, 404, { error: 'Not found' }), true);
}

// A file with Range support (videos must be seekable).
function sendFile(req, res, file, type, extra = {}) {
  let size;
  try {
    size = fs.statSync(file).size;
  } catch {
    return json(res, 404, { error: 'Not found' });
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let start = 0,
    end = size - 1,
    status = 200;
  if (m && (m[1] || m[2])) {
    start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    status = 206;
  }
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': end - start + 1,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=3600',
    ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
    ...SECURITY_HEADERS,
    ...extra,
  });
  fs.createReadStream(file, { start, end })
    .on('error', () => res.destroy())
    .pipe(res);
}

// A preview image from the library (they never change, so browsers may cache them).
function sendThumb(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) return json(res, 404, { error: 'No preview' });
    const type = buf.toString('latin1', 0, 4) === 'RIFF' ? 'image/webp' : 'image/png';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400', ...SECURITY_HEADERS });
    res.end(buf);
  });
}

// Writes an upload to disk, stopping at `limit` bytes.
function saveUpload(req, file, limit) {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(file);
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size <= limit) return;
      req.unpipe(out);
      req.resume();
      out.destroy();
      reject(tooLarge('That file is too big to be a preset'));
    });
    req.on('error', (err) => {
      out.destroy();
      reject(err);
    });
    out.on('error', reject);
    out.on('finish', () => {
      try {
        req.stillAllowed?.();
        resolve();
      } catch (err) {
        reject(err);
      }
    });
    req.pipe(out);
  });
}

const MAX_JSON_BYTES = 256 * 1024;
async function readBody(req) {
  const text = (await readUpTo(req, MAX_JSON_BYTES, 'That’s too much to send at once')).toString('utf8');
  // An empty body means no options. A broken one isn't the same: it would clear settings.
  let body = null;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    /* refused below */
  }
  if (!body || typeof body !== 'object') throw Object.assign(new Error('Invalid JSON'), { status: 400 });
  return body;
}

const tooLarge = (message) => Object.assign(new Error(message), { status: 413 });

// Holds at most `limit` bytes of the body. The rest of a larger one is discarded as
// it arrives: closing the connection instead could lose the answer on its way.
function readUpTo(req, limit, message) {
  return new Promise((resolve, reject) => {
    // Without a data listener here, Node discards the body once the answer is sent.
    if (Number(req.headers['content-length']) > limit) return reject(tooLarge(message));
    let chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= limit) return chunks.push(chunk);
      chunks = [];
      reject(tooLarge(message));
    });
    req.on('end', () => {
      try {
        req.stillAllowed?.();
        resolve(Buffer.concat(chunks));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

// What a request is made or changed with: a form with its file, or JSON that names one
// of the person's own requests or a library version they can open. The request keeps
// its own copy, so later versions don't change it. `save` gets the fields and the file.
const requestTooLarge = () => tooLarge('This file is larger than the hub accepts for review');
async function withRequestFile(req, user, save) {
  const maxBytes = hubSettings.get('requestMb') * 1024 * 1024;
  let file = null;
  const take = async (stream) => (file = await printRequests.files.add(stream, maxBytes, requestTooLarge));
  try {
    if (/^multipart\/form-data\b/i.test(req.headers['content-type'] || '')) {
      if (Number(req.headers['content-length']) > maxBytes + 1024 * 1024) throw requestTooLarge();
      const form = await readUploadForm(req, async (fileName, stream) => ({ fileName, file: await take(stream) }));
      req.stillAllowed?.();
      const { version, photos, ...fields } = form.fields;
      return save({
        ...fields,
        ...(version === undefined ? {} : { version: Number(version) }),
        ...(photos === undefined ? {} : { photos: JSON.parse(photos) }),
        ...form.file,
      });
    }
    const body = await readBody(req);
    if (body.requestId !== undefined)
      return save({ ...body, ...printRequests.copy(String(body.requestId), user, body.requestVersion) });
    if (body.libraryId === undefined) throw new Error('Choose a file');
    const item = library.items.find((i) => i.id === body.libraryId);
    if (!item || !seesItem(user, item)) throw Object.assign(new Error('Unknown library file'), { status: 404 });
    const version = body.libraryVersion ?? item.version;
    if (version !== item.version && !seesVersions(user, item))
      throw Object.assign(new Error('Unknown version'), { status: 404 });
    const chosen = library.at(item, version);
    if (chosen.removedAt || chosen.fileRemovedAt)
      throw Object.assign(new Error('This file was removed'), { status: 410 });
    if (chosen.size > maxBytes) throw requestTooLarge();
    await take(fs.createReadStream(library.filePath(chosen)));
    return save({ ...body, fileName: chosen.name, file, source: { id: item.id, version } });
  } finally {
    if (file) printRequests.releaseFile(file.sha256);
  }
}

// Disk usage. How much each person's library takes is for those who manage it.
async function storageFor(user) {
  const { users, ...totals } = await storageReport(dataDir, library, timelapses, maintenance, comments, printRequests, failureWatch);
  const report = can(user, 'library:view') ? { ...totals, library: spaceOf(user.id) } : totals;
  if (!can(user, 'storage:view')) return report;
  // Also who has a limit but no files yet.
  for (const u of auth.users) if (u.quotaMb != null) users[u.id] ||= { count: 0, bytes: 0 };
  const list = Object.entries(users).map(([id, use]) => ({ id, username: userName(id), ...use, ...spaceOf(id) }));
  return { ...report, users: list.sort((a, b) => b.bytes - a.bytes) };
}

// /api/library/:id/versions[/:n[/download|/thumb|/restore|/pin|/split]]
async function versionRoutes(req, res, url, parts, user, item) {
  const get = req.method === 'GET';
  const action = parts[5];
  if (!seesVersions(user, item)) return json(res, 403, { error: 'Permission denied' });
  if (!parts[4] && get) {
    const prints = library.items.filter((i) => i.modelId === item.id && seesItem(user, i));
    return json(
      res,
      200,
      library.versions(item).map((v) => ({
        version: v.version,
        current: !!v.current,
        name: v.name,
        originalName: v.origin && v.origin.name !== v.name ? v.origin.name : null,
        size: v.size,
        sha256: v.sha256,
        thumb: !!v.thumb,
        message: v.message || '',
        byId: v.versionBy,
        by: userName(v.versionBy),
        at: v.versionAt,
        restoredFrom: v.restoredFrom || null,
        pinned: !!v.pinned,
        expiresAt: library.expiresAt(v),
        removedAt: v.removedAt || null,
        prints: prints
          .filter((p) => p.modelVersion === v.version)
          .map((p) => ({ id: p.id, name: p.name, ownerName: userName(p.ownerId), removedAt: p.fileRemovedAt || null })),
      }))
    );
  }
  if (!parts[4] && req.method === 'POST') {
    if (!addsVersions(user, item)) return json(res, 403, { error: 'Permission denied' });
    const added = await library.addVersion(item.id, url.searchParams.get('name'), req, {
      by: user.id,
      message: url.searchParams.get('message') || '',
      base: Number(url.searchParams.get('base')),
    });
    tell(() => notifier.versionAdded(added, user.id));
    return json(res, 200, itemFor(user, added));
  }
  const version = library.at(item, Number(parts[4]));
  if (action === 'thumb' && get) {
    const file = library.thumbPath(version);
    return file ? sendThumb(res, file) : json(res, 404, { error: 'No preview' });
  }
  if (action === 'download' && get) {
    if (version.removedAt) return json(res, 410, { error: 'This file was removed' });
    return sendDownload(req, res, version, url);
  }
  if (action === 'restore' && req.method === 'POST') {
    if (!addsVersions(user, item)) return json(res, 403, { error: 'Permission denied' });
    const { base } = await readBody(req);
    const restored = await library.restore(item.id, version.version, { by: user.id, base });
    tell(() => notifier.versionAdded(restored, user.id));
    return json(res, 200, itemFor(user, restored));
  }
  if (action === 'split' && req.method === 'POST') {
    if (!managesItem(user, item)) return json(res, 403, { error: 'Permission denied' });
    assertIdle([item]);
    pinJobs([item]);
    const file = library.split(item.id, version.version);
    libraryRecords.file('split', item, user.id, { detail: { to: file.name, version: version.version } });
    return json(res, 200, itemFor(user, file));
  }
  if (action === 'pin' && req.method === 'PUT') {
    if (!managesItem(user, item)) return json(res, 403, { error: 'Permission denied' });
    const { pinned } = await readBody(req);
    return json(res, 200, itemFor(user, library.pin(item.id, version.version, pinned === true)));
  }
  return json(res, 404, { error: 'Not found' });
}

// What happened to a file, newest first: recorded events, with its versions,
// slices and prints from their own records. Each only as far as the user may see it.
const ACTIVITY_LIMIT = 100;
const latest = (list) => list.sort((a, b) => b.at - a.at).slice(0, ACTIVITY_LIMIT);
function fileHistory(user, item, allJobs) {
  const by = (id) => userName(id);
  const versions = library.versions(item).map((v) => ({
    at: v.versionAt,
    by: by(v.versionBy),
    ...(v.version > 1
      ? { action: v.restoredFrom ? 'restored' : 'version', version: v.version, from: v.restoredFrom || undefined, message: v.message || undefined }
      : { action: isSlice(item) ? 'sliced' : 'added' }),
    name: v.name,
  }));
  const prints = library.items.filter((i) => i.modelId === item.id && !i.linked && !i.fileRemovedAt && seesItem(user, i));
  const slices = prints.map((i) => ({ at: i.addedAt, by: by(i.ownerId), action: 'sliced-to', name: item.name, to: i.name }));
  const files = new Set([item.id, ...prints.map((i) => i.id)]);
  const printed = allJobs
    .filter((job) => job.libraryFile && files.has(job.libraryFile.id))
    .map((job) => ({ at: job.startedAt, action: 'printed', name: job.file, printer: job.printerName || job.printerId, outcome: job.outcome }));
  return [...versions, ...slices, ...printed];
}
function shownEvent(user, event) {
  const { at, action, name, folder, fromFolder, detail } = event;
  const shown = { at, by: userName(event.actor), action, name: name ?? undefined };
  if (action === 'sent') return canPrinter(user, detail.printerId) ? { ...shown, printer: detail.printer } : null;
  if (action === 'moved') return { ...shown, from: fromFolder, to: folder };
  if (action === 'joined') return { ...shown, count: detail.count };
  if (action === 'split') return { ...shown, version: detail.version, to: detail.to };
  if (action === 'taken-over') return { ...shown, from: userName(detail.from) ?? undefined };
  if (['renamed', 'folder-renamed'].includes(action)) return { ...shown, from: detail.from, to: detail.to };
  if (action === 'tagged') return { ...shown, tags: detail.tags };
  return action.startsWith('folder-') ? { ...shown, folder } : shown;
}
function fileActivity(user, item) {
  // A colleague's folders and sharing stay theirs, as in itemFor.
  const events = libraryRecords.ofFile(item.id).filter(({ action, owner }) =>
    action === 'moved' ? owner === user.id : action === 'shared' ? sharesItem(user, item) : true
  );
  return latest([...events.map((e) => shownEvent(user, e)).filter(Boolean), ...fileHistory(user, item, jobsFor(user))]);
}
// The same for one of the user's own folders, or '' for their whole library.
function folderActivity(user, folder) {
  if (folder && !library.folders(user.id).includes(folder)) throw new Error('Unknown folder');
  const within = (path = '') => !folder || path === folder || path.startsWith(`${folder}/`);
  const files = library.items.filter((i) => homeOf(i) === user.id && !i.fileRemovedAt && !i.hidden && within(i.folder));
  const all = jobsFor(user).filter((job) => job.libraryFile);
  const events = libraryRecords.ofFolder(user.id, folder).map((e) => shownEvent(user, e)).filter(Boolean);
  const created = libraryRecords.created(user.id, folder).map(({ path, at }) => ({ at, by: user.username, action: 'folder-created', folder: path }));
  // Prints and slices are listed with the print file, not again with its model.
  const ids = new Set(files.map((i) => i.id));
  const history = files.flatMap((i) => fileHistory(user, i, all.filter((job) => job.libraryFile.id === i.id)).filter((e) => e.action !== 'sliced-to'));
  const elsewhere = library.items
    .filter((i) => i.modelId && !i.linked && ids.has(i.modelId) && !ids.has(i.id) && !i.fileRemovedAt && seesItem(user, i))
    .map((i) => ({ at: i.addedAt, by: userName(i.ownerId), action: 'sliced-to', name: library.get(i.modelId).name, to: i.name }));
  return latest([...events, ...created, ...history, ...elsewhere]);
}

// Streams a library file to the browser. The G-code preview asks for it with
// ?compress=1, says which copy it has kept, and asks for the end on its own.
function sendDownload(req, res, item, url) {
  const headers = {
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(item.name)}`,
    ...(item.sha256 ? { ETag: `"${item.sha256}"`, 'Cache-Control': 'private, no-cache' } : {}),
  };
  if (item.sha256 && req.headers['if-none-match'] === headers.ETag) {
    res.writeHead(304, { ...headers, ...SECURITY_HEADERS });
    return res.end();
  }
  if (req.headers.range) return sendFile(req, res, library.filePath(item), 'application/octet-stream', headers);
  const compress =
    url.searchParams.get('compress') === '1' &&
    /\.(gcode|gx)$/i.test(item.name) &&
    /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  const file = fs.createReadStream(library.filePath(item));
  file.on('error', () =>
    res.headersSent ? res.destroy() : json(res, 404, { error: `${item.name} is missing from the library's storage` })
  );
  file.on('open', () => {
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'X-File-Size': item.size,
      ...(compress ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : { 'Content-Length': item.size }),
      ...headers,
    });
    if (!compress) return file.pipe(res);
    // The quickest level: G-code shrinks to a third with it.
    pipeline(file, zlib.createGzip({ level: 1 }), res, () => {});
  });
}

// Pipes an upstream camera/image URL through to the browser, so the page never
// needs direct access to printer ports (and works from outside the LAN via this host).
// `idleMs` ends a response that goes quiet; without it a slow or paused reader can take its time.
function proxy(req, res, source, { timeoutMs = 8000, idleMs = 0 } = {}) {
  if (!source) return json(res, 404, { error: 'Not available' });
  const lib = source.url.startsWith('https') ? https : http;
  // Range is passed through so videos can be seeked.
  const range = req.headers.range ? { Range: req.headers.range } : {};
  const upstream = lib.get(
    source.url,
    { headers: { ...(source.headers || {}), ...range }, rejectUnauthorized: false },
    (up) => {
      const headers = { 'Cache-Control': 'no-store', ...DEVICE_HEADERS };
      for (const [from, to] of [
        ['content-type', 'Content-Type'],
        ['content-length', 'Content-Length'],
        ['content-range', 'Content-Range'],
        ['accept-ranges', 'Accept-Ranges'],
      ]) {
        if (up.headers[from]) headers[to] = up.headers[from];
      }
      if (!DEVICE_TYPES.test(headers['Content-Type'] || '')) headers['Content-Type'] = 'application/octet-stream';
      try {
        res.writeHead(up.statusCode || 502, headers);
      } catch (err) {
        // Out of reach of the handler's own catch by now.
        return upstream.destroy(err);
      }
      // A connection that breaks halfway has to break here too, or the browser waits forever.
      up.on('error', () => res.destroy());
      up.on('close', () => {
        if (!up.complete) res.destroy();
      });
      up.pipe(res);
      upstream.setTimeout(idleMs);
    }
  );
  upstream.setTimeout(timeoutMs, () => upstream.destroy(new Error('Upstream timeout')));
  upstream.on('error', (err) => {
    if (!res.headersSent) json(res, 502, { error: err.message });
    else res.destroy();
  });
  res.on('close', () => upstream.destroy());
}

// Which checkout this hub runs from: in development, or where HUB_BRANCH says so.
function developmentInfo() {
  if (process.env.NODE_ENV !== 'development' && !process.env.HUB_BRANCH) return null;
  let branch = process.env.HUB_BRANCH;
  if (!branch) {
    const git = require('node:child_process').spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: __dirname, encoding: 'utf8' });
    branch = git.stdout?.trim() || 'unknown branch';
  }
  return { branch, worktree: process.env.HUB_WORKTREE || __dirname };
}
const development = developmentInfo();

// The page itself shows it in its status bar; the sign-in page has none.
function developmentFooter() {
  if (!development) return '';
  const label = `DEV · ${development.branch} · v${HUB_VERSION} · ${development.worktree}`;
  const escaped = label.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  return `<aside class="development-footer" title="${escaped}">${escaped}</aside>`;
}
const footer = developmentFooter();
const STATIC = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/app.js': ['public/app.js', 'text/javascript; charset=utf-8'],
  '/camera.js': ['public/camera.js', 'text/javascript; charset=utf-8'],
  '/files.js': ['public/files.js', 'text/javascript; charset=utf-8'],
  '/control.js': ['public/control.js', 'text/javascript; charset=utf-8'],
  '/account.js': ['public/account.js', 'text/javascript; charset=utf-8'],
  '/theme.js': ['public/theme.js', 'text/javascript; charset=utf-8'],
  '/timelapses.js': ['public/timelapses.js', 'text/javascript; charset=utf-8'],
  '/expense-split.js': ['lib/expense-split.js', 'text/javascript; charset=utf-8'],
  '/build/fork.js': ['public/build/fork.js', 'text/javascript; charset=utf-8'],
  '/build/gcode-worker.js': ['public/build/gcode-worker.js', 'text/javascript; charset=utf-8'],
  '/build/editor.js': ['public/build/editor.js', 'text/javascript; charset=utf-8'],
  '/build/icons.js': ['public/build/icons.js', 'text/javascript; charset=utf-8'],
  '/build/licenses.txt': ['public/build/licenses.txt', 'text/plain; charset=utf-8'],
  '/sw.js': ['public/sw.js', 'text/javascript; charset=utf-8'],
  '/manifest.webmanifest': ['public/manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
  '/icons/icon-192.png': ['public/icons/icon-192.png', 'image/png'],
  '/icons/icon-512.png': ['public/icons/icon-512.png', 'image/png'],
  '/icons/icon-maskable-512.png': ['public/icons/icon-maskable-512.png', 'image/png'],
  '/icons/badge-96.png': ['public/icons/badge-96.png', 'image/png'],
  '/icons/apple-touch-icon.png': ['public/icons/apple-touch-icon.png', 'image/png'],
  '/themes/guild/frame.svg': ['public/themes/guild/frame.svg', 'image/svg+xml'],
  '/themes/guild/ink.svg': ['public/themes/guild/ink.svg', 'image/svg+xml'],
  '/themes/guild/stitch.svg': ['public/themes/guild/stitch.svg', 'image/svg+xml'],
  '/themes/guild/tick.svg': ['public/themes/guild/tick.svg', 'image/svg+xml'],
  '/themes/guild/leather.webp': ['public/themes/guild/leather.webp', 'image/webp'],
  '/themes/guild/parchment.webp': ['public/themes/guild/parchment.webp', 'image/webp'],
  ...Object.fromEntries(['sketches', 'stains'].flatMap((folder) => fs.readdirSync(path.join(__dirname, 'public/themes/guild', folder))
    .filter((name) => name.endsWith('.webp'))
    .map((name) => [`/themes/guild/${folder}/${name}`, [`public/themes/guild/${folder}/${name}`, 'image/webp']]))),
  '/themes/guild/metamorphous.woff2': ['public/themes/guild/metamorphous.woff2', 'font/woff2'],
  '/themes/guild/alegreya-sans-400.woff2': ['public/themes/guild/alegreya-sans-400.woff2', 'font/woff2'],
  '/themes/guild/alegreya-sans-500.woff2': ['public/themes/guild/alegreya-sans-500.woff2', 'font/woff2'],
  '/themes/guild/alegreya-sans-700.woff2': ['public/themes/guild/alegreya-sans-700.woff2', 'font/woff2'],
  '/themes/guild/OFL.txt': ['public/themes/guild/OFL.txt', 'text/plain; charset=utf-8'],
  '/login': ['public/login.html', 'text/html; charset=utf-8'],
  '/styles.css': ['public/styles.css', 'text/css; charset=utf-8'],
  '/vendor/mpegts.js': ['node_modules/mpegts.js/dist/mpegts.js', 'text/javascript; charset=utf-8'],
};

// Combine the file's slicer metadata with the current printer and Hub slots.
async function printOptionsWithRolls(printer, filename, known = library.findByName(filename, printer.state.id), user = null, requester = null) {
  const result = await printer.printOptions(filename);
  let colors = result.colors || [];
  if (!colors.length && known?.colors?.length) {
    colors = known.colors.map((c) => ({
      ...c,
      color:
        typeof c.color === 'string' && /^#[0-9a-f]{6}$/i.test(c.color)
          ? [1, 3, 5].map((i) => parseInt(c.color.slice(i, i + 2), 16))
          : null,
      slot: c.slot ?? (known.colors.length === 1 ? 0 : null),
    }));
  } else if (!colors.length && known?.material && !/[;,]/.test(known.material)) {
    colors = [{ index: 0, material: known.material, color: null, slot: 0 }];
  }
  colors = withLibraryGrams(filename, colors, known);
  const rolls = spools.list().filter((roll) => roll.printerId === printer.state.id);
  // What the printer says is loaded now, or else what it last said, or else the saved rolls.
  const reported = !!result.slots?.length && result.reported !== false;
  const saved = rolls.some((roll) => roll.slot > 0) ? rolls.map((roll) => roll.slot).sort((a, b) => a - b) : [0];
  const sourceSlots = [result.slots, printer.state.slots].find((list) => list?.length)
    || saved.map((index) => ({ index, ready: true, type: '', color: null }));
  // One slot the printer never talks about is a single extruder, not an old report.
  const single = !reported && !printer.state.slots?.length && !result.slots?.length && saved.join() === '0';
  const slots = sourceSlots.map((slot) => ({ ...slot, roll: rollFor(user, rolls.find((roll) => roll.slot === slot.index), requester) || null }));
  // Shown before printing: nothing in the file says it suits this printer.
  const unknownPrinter = !!known && !known.printerModel && !known.slicedFor;
  const finished = view(printer.state).status === 'completed'; // its last print may still be on the bed
  return { ...result, colors, slots, reported, single, unknownPrinter, finished, test: !!known && library.isTest(known), print: fileSummary(known, user), content: library.sentHash(known, printer.state.id, filename) };
}
// What to show of a file before printing it.
function fileSummary(known, user) {
  if (!known) return null;
  const item = known.id ? known : null;
  return {
    estimate: known.estimate || null,
    grams: known.grams || null,
    material: known.material || null,
    thumb: item?.thumb && user && seesItem(user, item) ? `/api/library/${encodeURIComponent(item.id)}/thumb?v=${item.version || 1}` : null,
  };
}

// A queued request's approved file, for someone who may see the request.
function requestToPrint(user, { id, version }) {
  const item = printRequests.get(String(id));
  if (!item || (item.ownerId !== user.id && !can(user, 'requests:view', 'all')))
    throw Object.assign(new Error('Not found'), { status: 404 });
  const asked = dispatch.approved(item.id, version);
  asked.known.estimate = item.estimate;
  // Slices made here also know their printer and colors.
  const own = library.items.find((i) => i.kind === 'print' && i.sha256 === asked.sha256);
  if (own) Object.assign(asked.known, { slicedFor: own.slicedFor, ...(own.colors?.length ? { colors: own.colors } : {}) });
  return { ...asked, ownerId: item.ownerId };
}
async function sendRequestFile(asked, printer, run = (work) => work()) {
  assertFits(asked.known, printer);
  await run(() => {
    library.overwritten(asked.name, printer.state.id, asked.sha256);
    return printer.upload(asked.name, asked.data);
  });
}

function assertReadyToStart(p) {
  if (printers.get(p.state.id) !== p || !p.state.online || !['idle', 'completed'].includes(view(p.state).status))
    throw new Error('Printer is not ready to start');
}

// Checks the file, the slots and the rolls as they are now. Returns the print
// options and which roll each color uses, with its balance when it was read.
async function checkStart(p, file, body, known, user, requester) {
  // Files the library knows are checked here; drivers check what the printer
  // itself reports (e.g. the Kobra X's per-file printer_model).
  if (known && known.kind !== 'model') assertFits(known, p);
  const opts = await printOptionsWithRolls(p, file, known, user, requester);
  validatePrint(opts, body.mapping);
  for (const color of opts.colors) {
    const slot = opts.slots.find((entry) => entry.index === Number(body.mapping[color.index]));
    if (!slot?.roll?.id || body.confirmedRolls?.[color.index] !== slot.roll.id)
      throw new Error('Rolls changed. Review and confirm them again.');
    if (slot.roll.usable === false)
      throw Object.assign(new Error('This spool is private. Only those it belongs to can print with it.'), { status: 403 });
  }
  // Read balances directly at dispatch; a delayed cache must not permit an
  // overdraw or reuse a confirmation for an outdated Spoolman balance.
  const selected = new Set(opts.colors.map((color) => Number(body.mapping[color.index])));
  const readAt = Date.now();
  await Promise.all(
    opts.slots
      .filter((slot) => selected.has(slot.index) && slot.roll?.spoolmanId)
      .map(async (slot) => {
        let latest;
        try {
          latest = await spoolman.spool(slot.roll.spoolmanId);
        } catch {
          throw new Error('Could not verify the current Spoolman roll balance.');
        }
        if (latest.id !== slot.roll.spoolmanId || latest.archived)
          throw new Error('The selected Spoolman roll is no longer available. Choose another roll.');
        slot.balanceAt = Date.now();
        slot.roll = {
          ...slot.roll,
          material: latest.filament?.material || latest.filament?.name || null,
          remainingGrams: Number.isFinite(latest.remaining_weight) ? latest.remaining_weight : null,
        };
      })
  );
  assertReadyToStart(p);
  for (const slot of opts.slots.filter((entry) => selected.has(entry.index))) {
    // It may also have become private while the balances were read.
    if (spools.current(p.state.id, slot.index)?.id !== slot.roll?.id || (slot.roll?.spoolmanId && !mayPrintWith(user, slot.roll.spoolmanId, requester)))
      throw new Error('Rolls changed. Review and confirm them again.');
  }
  validatePrint(opts, body.mapping);
  try {
    validateBalance(opts, body.mapping, body.confirmedShortages);
  } catch (err) {
    spools.refreshExternal(spoolman).catch(() => {});
    throw err;
  }
  const plan = opts.colors.map((c) => {
    const slot = opts.slots.find((entry) => entry.index === Number(body.mapping[c.index]));
    return {
      color: c.index, rgb: c.color || null, slot: slot.index, rollId: slot.roll.id, spoolmanId: slot.roll.spoolmanId || null,
      material: c.material, grams: c.grams || null, balanceGrams: slot.roll.remainingGrams ?? null, balanceAt: slot.balanceAt || readAt,
    };
  });
  return { opts, plan };
}

// Every start goes through here: the print dialog, printer files, reprints and
// queued requests, which also name the request and the version approved.
async function startPrint(p, body, user) {
  const asked = body.request ? requestToPrint(user, body.request) : null;
  if (!asked && !body.file) throw new Error('file is required');
  const file = asked ? asked.name : String(body.file);
  const { id } = p.state;
  const known = asked ? asked.known : library.findByName(file, id);
  const content = asked ? null : library.sentHash(known, id, file);
  // Two people can have files with the same name, and the printer only keeps the last one sent.
  if (!asked && body.content === undefined && content && library.items.some((i) => i.name === known.name && i.lastSentAt && !i.fileRemovedAt && i.sha256 !== content))
    throw Object.assign(new Error('More than one file has this name. Open the print dialog to check which one is on the printer.'), { status: 409 });
  const assertSame = () => {
    if (!asked && body.content !== undefined && body.content !== library.sentHash(library.findByName(file, id), id, file))
      throw Object.assign(new Error('Another file with this name was sent to the printer. Send yours again before printing.'), { status: 409 });
  };
  assertSame();
  let lastFile = null; // of the finished print this one replaces
  await dispatch.start(
    {
      printerId: id, actorId: user.id, fileName: file, request: body.request,
      // Only when the copy on the printer is the library's.
      sha256: asked ? asked.sha256 : content,
    },
    {
      prepare: async () => {
        assertReadyToStart(p);
        const finished = view(p.state).status === 'completed';
        if (finished && body.bedClear !== true) throw new Error('The last print may still be on the bed. Confirm that the bed is clear.');
        if (finished && p.state.capabilities?.files === false) throw new Error('This printer can’t start prints from the hub');
        assertSame();
        // Sent again even if the dialog did: another file may have taken its name.
        if (asked) await sendRequestFile(asked, p);
        const { opts, plan } = await checkStart(p, file, body, known, user, asked?.ownerId);
        // Remember grams per slot for this start so the job can charge the right rolls.
        p.hubStart = { file, at: Date.now(), ...(typeof body.test === 'boolean' ? { test: body.test } : {}), perSlot: withLibraryGrams(file, opts.colors, known).map((c) => ({
          index: c.index, slot: Number(body.mapping[c.index]), grams: c.grams || 0,
        })) };
        // Last, so a start turned down above leaves the finished print as it was.
        // The Adventurer 5M refuses a print until its own notice is dismissed.
        if (finished) {
          lastFile = p.state.job?.file || '';
          await p.clear();
        }
        return plan;
      },
      send: () => p.startPrint(file, { mapping: body.mapping, autoLevel: body.autoLevel }),
    }
  );
  // Only now: if the start fails, the card keeps showing Done.
  if (lastFile !== null) {
    cleared.set(id, lastFile);
    broadcast('printer', view(p.state));
  }
}

function assertJobFinishedForDebit(job) {
  const printer = printers.get(job.printerId);
  if (
    !job.endedAt ||
    !printer?.state.online ||
    !['idle', 'completed', 'error'].includes(view(printer.state).status) ||
    jobs.openJob(job.printerId)
  ) {
    throw new Error('Printer must be online and the job must be finished before recording consumption');
  }
}

// ---- Routes ------------------------------------------------------------------

const ACTIONS = {
  pause: (p) => p.pause(),
  resume: (p) => p.resume(),
  cancel: (p) => p.cancel(),
  clear: async (p) => {
    if (view(p.state).status !== 'completed') throw new Error('There’s no finished print to clear');
    await p.clear();
    cleared.set(p.state.id, p.state.job?.file || '');
    broadcast('printer', view(p.state));
  },
  light: (p, body) => p.setLight(!!body.on),
  control: (p, body) => p.control(body),
  slots: (p) => (p.refreshSlots ? p.refreshSlots() : p.state.slots),
  print: startPrint,
};

// ---- Maintenance and notification routes --------------------------------------

// Reads a small file sent as the request body.
const readUpload = (req, limit) => readUpTo(req, limit, 'Attachments can be up to 10 MB');

// ---- Comments and photos ----

const fileExists = (id) => library.items.some((i) => i.id === id);
// Prints, requests, comments and records follow files that were joined or split.
// Before anything forgets those that are gone, so this listens first.
function followVersions(moves) {
  // Only files that are gone take their comments and records along.
  const whole = moves.filter(({ id }) => !fileExists(id));
  for (const follow of [
    () => jobs.followLibrary(moves),
    () => printRequests.followLibrary(moves),
    () => whole.length && comments.follow(whole),
    () => whole.length && libraryRecords.follow(whole),
  ]) {
    try {
      follow();
    } catch (err) {
      console.error('Could not follow joined files:', err.message);
    }
  }
}
library.on('versions-moved', followVersions);
library.on('change', () => {
  try {
    comments.keepFiles(fileExists);
  } catch (err) {
    console.error('Could not remove the comments of deleted files:', err.message);
  }
});
function assertPhotos(user, photos) {
  if (photos !== undefined && !Array.isArray(photos)) throw new Error('Invalid photos');
  if (photos?.length && !can(user, 'photos:upload')) throw Object.assign(new Error('You don’t have permission to send photos'), { status: 403 });
  comments.checkPhotos(photos, user.id);
}
// The library file a request's comments are on, or null until there is one.
function commentFile(request) {
  const from = printRequests.source(request.id, request.version);
  return [from, comments.requestFile(request.id)].find((id) => id && fileExists(id)) || null;
}
// Whether someone made a print of a file, or of one sliced from it: they started
// it, or it was confirmed as theirs.
function printedFile(user, item) {
  const files = new Set(library.items.filter((i) => i === item || i.modelId === item.id).map((i) => i.id));
  return attempts.madeBy(user.id).some(({ jobId, requestId }) => {
    const used = jobs.jobs.find((j) => j.id === jobId)?.libraryFile?.id;
    if (used && files.has(used)) return true;
    const request = requestId && printRequests.get(requestId);
    return !!request && files.has(commentFile(request));
  });
}
const commentsOnFile = (user, item) => comments.isOpen(item.id) || printedFile(user, item);
// Private comments are for their author and the file's owner, admins included.
const seesComment = (user, comment, item) => {
  if (comment.kind === 'filament') return can(user, 'costs:view');
  if (comment.kind === 'spool') return can(user, 'costs:view') && seesSpool(user, comment.target);
  return comment.author === user.id || (!!item && ownsItem(user, item)) || (comment.everyone && !!item && seesItem(user, item));
};
const commentFor = (user) => ({ kind, target, author, ...comment }) => ({
  ...comment,
  authorId: author,
  author: userName(author),
  editable: comments.mayEdit({ author, ...comment }, user.id),
  removable: can(user, 'comments:remove') || comments.mayEdit({ author, ...comment }, user.id),
});
const commentList = (user, kind, target, item) =>
  comments.list(kind, target).filter((c) => seesComment(user, c, item)).map(commentFor(user));

// PATCH /api/spoolman/spools/:id. One kind of change at a time: who can see it, its
// price, its buyer, or anything else about it.
const pricing = new Set(); // spools whose price is being changed
async function editSpool(req, res, id, user) {
  const denied = () => json(res, 403, { error: 'Permission denied' });
  const body = await readBody(req);
  if (!Number.isSafeInteger(id) || id <= 0) return json(res, 400, { error: 'Invalid spool details' });
  if (!seesSpool(user, id)) return json(res, 404, { error: 'Not found' });
  const only = (...keys) => Object.keys(body).every((key) => keys.includes(key));
  const owning = body.private !== undefined || (body.price !== undefined && !body.original);
  if (!owning && !(managesSpools(user) && can(user, 'inventory:manage'))) return denied();
  let changing = false;
  try {
    if (!owning) {
      if (body.buyerId !== undefined || body.buyerIds !== undefined) {
        const buyer = resolveBuyer(body);
        if (!buyer) return json(res, 400, { error: 'Select a buyer' });
        const updated = await spoolman.updateSpoolBuyers(id, [buyer]);
        spoolRecords.set(id, { buyer: buyer.id }, user.id);
        broadcast('spools', spools.list());
        return json(res, 200, spoolFor(user, updated));
      }
      // The price has its own way, as it changes what prints cost.
      return json(res, 200, spoolFor(user, await spoolman.updateSpool(id, { ...body, price: body.original?.price })));
    }
    const spool = await spoolman.spool(id);
    if (spool?.id !== id) throw new Error('Invalid Spoolman response');
    const { may, buyers } = spoolFor(user, spool);
    // Older spools only have their buyer in Spoolman.
    const buyer = spoolRecords.get(id)?.buyer ?? auth.getUser(buyers.length === 1 ? buyers[0].id : null)?.id ?? null;
    if (body.private !== undefined) {
      if (typeof body.private !== 'boolean' || !only('private')) return json(res, 400, { error: 'Invalid spool details' });
      if (!may.visibility) return denied();
      spoolRecords.set(id, { private: body.private, buyer }, user.id);
      broadcast('spools', spools.list());
      broadcast('spoolman-change', {});
      return json(res, 200, spoolFor(user, spool));
    }
    if (!only('price', 'preview', 'expected')) return json(res, 400, { error: 'Invalid spool details' });
    if (!may.price)
      return may.visibility
        ? json(res, 403, { error: 'Prints were already made with this spool. Only people who manage the ownership of spools can change its price.' })
        : denied();
    const price = body.price === '' || body.price == null ? NaN : Number(body.price);
    if (!Number.isFinite(price) || price < 0 || price > 1000000) return json(res, 400, { error: 'Invalid price' });
    const cents = (value) => (value == null ? null : Math.round(value * 100));
    const net = Math.round((spool.initial_weight || spool.filament?.weight || 0) * 1000);
    const plan = () => spoolRecords.plan(id, cents(spool.price), cents(price), net, buyer && isPartner(buyer) ? buyer : null).summary;
    if (body.preview === true) return json(res, 200, { preview: plan() });
    if (JSON.stringify(plan()) !== JSON.stringify(body.expected))
      return json(res, 409, { error: 'The prints of this spool changed. Review the new price again.' });
    if (pricing.has(id)) return json(res, 409, { error: 'The price of this spool is already being changed. Try again.' });
    pricing.add(id);
    changing = true;
    const updated = await spoolman.updateSpoolPrice(id, cents(price) / 100);
    try {
      spoolRecords.reprice(id, cents(spool.price), cents(price), net, buyer && isPartner(buyer) ? buyer : null, user.id, body.expected);
    } catch (err) {
      await spoolman.updateSpoolPrice(id, spool.price ?? null); // both or neither
      throw err;
    }
    spools.refreshExternal(spoolman).catch(() => {});
    broadcast('spoolman-change', {});
    return json(res, 200, spoolFor(user, updated));
  } catch (err) {
    if ([400, 409].includes(err.status) && !/^Spoolman returned/.test(err.message)) return json(res, err.status, { error: err.message });
    if (/^(Invalid (?!Spoolman)|Select a filament|The spool needs)/.test(err.message)) return json(res, 400, { error: err.message });
    return json(res, 502, { error: 'Could not update spool' });
  } finally {
    if (changing) pricing.delete(id);
  }
}

// Where someone is reading or writing comments: a file, a filament, a
// spool or their own
// printed request, whose comments are kept with its file.
async function commentPlace(user, kind, id) {
  const unknown = () => Object.assign(new Error('Not found'), { status: 404 });
  const photos = can(user, 'photos:upload');
  if (kind === 'filament' || kind === 'spool') {
    if (!/^[1-9]\d{0,14}$/.test(id) || !seesComment(user, { kind, target: id })) throw unknown();
    return { kind, target: id, item: null, may: { comment: can(user, 'filament:comment'), photos } };
  }
  if (kind === 'request') {
    const request = printRequests.get(id);
    if (!request || request.ownerId !== user.id || request.printOutcome !== 'completed') throw unknown();
    const file = commentFile(request);
    return { kind: 'file', target: file, request, item: file && library.get(file), may: { comment: true, photos, choose: true } };
  }
  const item = kind === 'file' && library.items.find((i) => i.id === id);
  if (!item || !seesItem(user, item)) throw unknown();
  return {
    kind, target: id, item,
    may: { comment: commentsOnFile(user, item), photos, choose: true, open: ownsItem(user, item) },
  };
}
// /api/comments/:kind/:id[/access] and /api/comments/:id
async function commentRoutes(req, res, parts, user) {
  const { method } = req;
  if (parts.length === 3 && ['PATCH', 'DELETE'].includes(method)) {
    const comment = comments.get(parts[2]);
    const item = comment?.kind === 'file' ? library.items.find((i) => i.id === comment.target) : null;
    if (!comment || !seesComment(user, comment, item)) return json(res, 404, { error: 'Not found' });
    if (method === 'DELETE') {
      comments.remove(comment.id, user.id, { any: can(user, 'comments:remove') });
      return json(res, 200, { ok: true });
    }
    const body = await readBody(req);
    if (Array.isArray(body.photos)) {
      const had = comments.photosOf('comment', comment.id);
      if (body.photos.some((id) => !had.includes(id))) assertPhotos(user, body.photos.filter((id) => !had.includes(id)));
    }
    comments.edit(comment.id, body, user.id);
    return json(res, 200, { ok: true });
  }
  if (parts.length < 4) return json(res, 404, { error: 'Not found' });
  const place = await commentPlace(user, parts[2], parts[3]);
  const answer = (status) =>
    json(res, status, {
      may: place.may,
      ...(place.item ? { open: comments.isOpen(place.item.id) } : {}),
      comments: place.target ? commentList(user, place.kind, place.target, place.item) : [],
    });
  if (parts.length === 4 && method === 'GET') return answer(200);
  if (parts.length === 5 && parts[4] === 'access' && method === 'PUT') {
    if (!place.may.open) return json(res, 403, { error: 'Permission denied' });
    comments.setOpen(place.target, (await readBody(req)).open);
    place.may.comment = commentsOnFile(user, place.item);
    return answer(200);
  }
  if (parts.length !== 4 || method !== 'POST') return json(res, 404, { error: 'Not found' });
  if (!place.may.comment) return json(res, 403, { error: 'Permission denied' });
  const body = await readBody(req);
  assertPhotos(user, body.photos);
  comments.check(body, user.id);
  if (place.kind !== 'file') await assertInSpoolman(place.kind, place.target);
  if (!place.target) {
    // Sent from a computer: kept in their own library from now on, within their limit.
    const { request } = place;
    const { files } = printRequests;
    if (!files.has(request.fileSha256)) throw Object.assign(new Error('This file was removed'), { status: 410 });
    const added = await library.addFromStream(request.fileName, fs.createReadStream(files.path(request.fileSha256)), { ownerId: user.id }, {
      reuse: (existing) => ownsItem(user, existing), expected: files.size(request.fileSha256),
    });
    comments.setRequestFile(request.id, added.id);
    Object.assign(place, { target: added.id, item: added });
  }
  // Comments last, so the copy they're on has to as well.
  if (place.item?.hidden) library.reveal(place.item.id);
  comments.add(place.kind, place.target, body, user.id);
  return answer(201);
}
async function assertInSpoolman(kind, id) {
  try {
    await spoolman.get(`/${kind}/${id}`);
  } catch (err) {
    if (err.status === 404) throw Object.assign(new Error('Not found'), { status: 404 });
    throw Object.assign(new Error('Spoolman is unavailable'), { status: 503 });
  }
}

function seesPhoto(user, photo) {
  if (!photo.parent) return photo.createdBy === user.id;
  if (photo.parentKind === 'comment') {
    const comment = comments.get(photo.parent);
    if (!comment) return false;
    const item = comment.kind === 'file' ? library.items.find((i) => i.id === comment.target) : null;
    return (comment.kind !== 'file' || !!item) && seesComment(user, comment, item);
  }
  const request = printRequests.get(photo.parent.slice(0, photo.parent.lastIndexOf(':')));
  return !!request && can(user, 'requests:view') && (request.ownerId === user.id || can(user, 'requests:view', 'all'));
}
async function photoRoutes(req, res, parts, user) {
  if (parts.length === 2 && req.method === 'POST')
    return json(res, 201, comments.addPhoto(await readUpload(req, MAX_FILE_BYTES), user.id));
  const photo = parts.length === 3 && comments.photo(parts[2]);
  if (!photo || !seesPhoto(user, photo)) return json(res, 404, { error: 'Not found' });
  if (req.method === 'GET') return sendFile(req, res, photo.path, photo.type, { 'Cache-Control': 'private, no-store' });
  if (req.method === 'DELETE') {
    comments.discardPhoto(photo.id, user.id);
    return json(res, 200, { ok: true });
  }
  return json(res, 404, { error: 'Not found' });
}

// The prints made with any roll of a filament, as far as the job log shows them
// to this person. Weights nobody confirmed are marked.
async function filamentPrints(req, res, parts, user) {
  if (parts.length !== 3 || !/^[1-9]\d{0,14}$/.test(parts[2])) return json(res, 404, { error: 'Not found' });
  let rolls;
  try {
    rolls = new Set((await spoolman.spoolsOf(parts[2])).filter((s) => s.filament?.id === Number(parts[2])).map((s) => s.id));
  } catch {
    return json(res, 503, { error: 'Spoolman is unavailable' });
  }
  const using = attempts.usingRolls([...rolls]);
  const prints = jobsFor(user, jobs.list().filter((job) => using.has(job.id))).flatMap((job) => {
    const settled = attempts.reconciled(job.id);
    const { rolls: used, unassigned } = settled ? { rolls: settled.rolls, unassigned: [] } : attempts.estimate(job);
    const mine = [
      ...used.filter((entry) => rolls.has(entry.spoolmanId)),
      ...unassigned.filter((entry) => entry.roll?.startsWith('spool:') && rolls.has(Number(entry.roll.slice(6)))),
    ];
    if (!mine.length) return [];
    const known = mine.every((entry) => Number.isFinite(entry.grams));
    return [{
      id: job.id, item: job.item || job.file, file: job.file, printer: job.printerName || job.printerId || null,
      startedAt: job.startedAt, outcome: job.outcome, person: attempts.person(attempts.owner(job.id)),
      grams: known ? Math.round(mine.reduce((sum, entry) => sum + entry.grams, 0) * 10) / 10 : null, confirmed: !!settled,
    }];
  });
  return json(res, 200, prints.sort((a, b) => b.startedAt - a.startedAt));
}

async function maintenanceRoutes(req, res, url, parts, user) {
  const [, , area, id, action, fileId] = parts;
  const get = req.method === 'GET', post = req.method === 'POST';
  const missing = (message = 'Not found') => json(res, 404, { error: message });
  const manages = can(user, 'maintenance:manage');
  const sees = (printer) => canPrinter(user, printer);
  const edits = can(user, 'maintenance:edit');
  const seesCosts = (printer) =>
    manages || edits || seesAllCosts(user) || expenses.assets.current(printer).owners.some((o) => o.id === user.id);
  const changed = (status, body) => {
    if (shared) tell(() => notifier.expenseShared(shared, user.id));
    broadcast('maintenance', {});
    checkMaintenance();
    return json(res, status, body);
  };
  const named = (ids) => ids?.map((uid) => ({ id: uid, username: memberName(uid) }));
  const planFor = (p) => ({
    ...p,
    recipientIds: p.recipients || expenses.assets.current(p.printer).owners.map((o) => o.id),
    createdById: p.createdBy,
    createdBy: memberName(p.createdBy),
    recipientNames: named(p.recipients || expenses.assets.current(p.printer).owners.map((o) => o.id)).map((r) => r.username),
  });
  const canChange = (r) => (manages || edits) && maintenance.canChange(r, user.id, edits);
  const refuseChange = (r) => {
    if (r.voidedAt) throw Object.assign(new Error('This record was undone, so it can’t be changed'), { status: 409 });
    if (!canChange(r)) throw Object.assign(new Error('Only its author can change this record, up to 2 hours after recording it'), { status: 403 });
  };
  const recordFor = ({ parts: used, extraCents, totalCents, shared, reversed, files, ...r }) => ({
    ...r,
    canChange: canChange(r),
    actorId: r.actor,
    voidedById: r.voidedBy,
    actor: memberName(r.actor),
    voidedBy: r.voidedBy && memberName(r.voidedBy),
    ...(seesCosts(r.printer) ? { parts: used, extraCents, totalCents, shared, reversed, files } : {}),
  });
  // A cost shared through the ledger, split by the printer's current shares.
  // People are told once the whole record is saved.
  let shared = null;
  const sharing = (cost) => {
    if (cost == null) return null;
    if (!can(user, 'costs:expenses')) throw Object.assign(new Error('Permission denied'), { status: 403 });
    return ({ id: record, title, total, printer }) => {
      const { revision, owners } = expenses.assets.current(printer);
      if (!owners.length) throw new Error('Set the printer shares before sharing this cost');
      const { expense, created } = expenses.shared.create(
        { requestId: `maintenance-${record}`, kind: 'printer', asset: printer, revision, members: owners,
          categoryId: cost.categoryId, paidBy: cost.paidBy, description: title, totalCents: total },
        user.id,
        partners(),
        expensePrinters(user)
      );
      if (created) shared = expense;
      return expense.id;
    };
  };
  const printerOf = (pid) => {
    const p = typeof pid === 'string' && sees(pid) && printers.get(pid);
    if (!p) throw Object.assign(new Error('Unknown printer'), { status: 404 });
    return { id: pid, name: p.state.name };
  };

  if (!area && get)
    return json(res, 200, {
      today: recurrence.localDay(),
      plans: maintenance.active().filter((p) => sees(p.printer)).map(planFor),
      printers: [...printers.values()]
        .filter((p) => sees(p.state.id))
        .map((p) => ({ id: p.state.id, name: p.state.name, hours: maintenance.meter(p.state.id), shared: expenses.assets.current(p.state.id).owners.length > 0,
          ...(manages ? { owners: expenses.assets.current(p.state.id).owners.map((o) => o.id) } : {}) })),
      ...(manages
        ? {
            people: auth.users.map(({ id: uid, username }) => ({ id: uid, username })),
            ...(can(user, 'costs:expenses')
              ? { partners: partners(), categories: expenses.shared.categories().filter((c) => !c.scopes.length || c.scopes.includes('printer')) }
              : {}),
          }
        : {}),
    });
  if (area === 'preview' && post && !id) {
    const body = await readBody(req);
    if (!recurrence.isDay(body.date)) throw new Error('Choose the first date');
    return json(res, 200, { dates: recurrence.preview(body.rrule, body.mode, body.date) });
  }
  if (area === 'plans') {
    if (post && !id) {
      const body = await readBody(req);
      return changed(201, planFor(maintenance.create(body, printerOf(body.printer), user.id, (uid) => !!auth.getUser(uid))));
    }
    const plan = id && maintenance.get(id);
    if (!plan || !sees(plan.printer)) return missing('Unknown maintenance');
    if (get && !action) return json(res, 200, planFor(plan));
    if (req.method === 'PATCH' && !action) {
      const result = maintenance.edit(id, await readBody(req), user.id, (uid) => !!auth.getUser(uid));
      if (result.moved) notifications.resolve(`maintenance:${id}`);
      return changed(200, planFor(result.plan));
    }
    if (post && action === 'archive') {
      const ended = maintenance.archive(id, (await readBody(req)).revision, user.id);
      notifications.resolve(`maintenance:${id}`);
      return changed(200, planFor(ended));
    }
    if (post && ['complete', 'skip'].includes(action)) {
      const body = await readBody(req);
      const done = action === 'complete';
      const result = maintenance.record(body, { plan: id, status: done ? 'done' : 'skipped', actor: user.id, share: done ? sharing(body.share) : null });
      if (result.created) notifications.resolve(`maintenance:${id}`);
      return changed(result.created ? 201 : 200, recordFor(result.record));
    }
  }
  if (area === 'records') {
    if (get && !id) {
      const offset = url.searchParams.get('offset') ?? '0';
      if (!/^\d{1,9}$/.test(offset)) throw new Error('Invalid pagination');
      const only = url.searchParams.get('printer');
      if (only && !sees(only)) return json(res, 200, { records: [], more: false });
      const allowed = only ? [only] : allPrinters(user) ? null : [...printers.keys()].filter(sees);
      const rows = maintenance.records({ printers: allowed, plan: url.searchParams.get('plan'), offset: Number(offset), limit: 51 });
      return json(res, 200, { records: rows.slice(0, 50).map(recordFor), more: rows.length > 50 });
    }
    if (post && !id) {
      const body = await readBody(req);
      const result = maintenance.record(body, { printer: printerOf(body.printer), actor: user.id, share: sharing(body.share) });
      return changed(result.created ? 201 : 200, recordFor(result.record));
    }
    const record = id && maintenance.getRecord(id);
    if (!record || !sees(record.printer)) return missing('Unknown maintenance');
    if (get && !action) return json(res, 200, recordFor(record));
    refuseChange(record);
    if (req.method === 'PATCH' && !action) {
      const result = maintenance.editRecord(id, await readBody(req), user.id);
      if (result.moved) notifications.resolve(`maintenance:${record.plan}`);
      return changed(200, recordFor(result.record));
    }
    if (post && action === 'void') return changed(200, recordFor(maintenance.void(id, (await readBody(req)).reason, user.id)));
    if (post && action === 'files' && !fileId)
      return changed(201, recordFor(maintenance.addFile(id, url.searchParams.get('name'), await readUpload(req, MAX_FILE_BYTES), user.id)));
  }
  if (area === 'files' && id && !action) {
    const file = maintenance.file(id);
    const record = file && maintenance.getRecord(file.record);
    if (!record || !sees(record.printer) || !seesCosts(record.printer)) return missing();
    if (get)
      return sendFile(req, res, file.path, file.type, {
        'Cache-Control': 'private, no-store',
        'Content-Disposition': `${file.type.startsWith('image/') ? 'inline' : 'attachment'}; filename="download"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      });
    if (req.method === 'DELETE') {
      refuseChange(record);
      maintenance.removeFile(id, user.id);
      return changed(200, { ok: true });
    }
  }
  if (area === 'meter' && id && !action) {
    const { id: printer } = printerOf(id);
    if (post) maintenance.adjustMeter(printer, await readBody(req), user.id);
    const body = { hours: maintenance.meter(printer), entries: maintenance.meterLog(printer).map((e) => ({ ...e, actorId: e.actor, actor: memberName(e.actor) })) };
    if (get) return json(res, 200, body);
    if (post) return changed(200, body);
  }
  return missing();
}

async function notificationRoutes(req, res, url, parts, ctx) {
  const { user, sessionId } = ctx;
  const [, , id] = parts;
  const post = req.method === 'POST';
  if (parts.length > 3) return json(res, 404, { error: 'Not found' });
  if (!id && req.method === 'GET')
    return json(res, 200, {
      today: recurrence.localDay(),
      ...notifications.list(user.id, url.searchParams.get('filter') || 'inbox', (n) => seesNotification(user, n)),
    });
  if (id === 'settings') {
    const types = (list) => list.filter(({ type }) => !byType.get(type).access || can(user, byType.get(type).access));
    if (req.method === 'GET') return json(res, 200, { publicKey: push.publicKey, types: types(notifications.prefs(user.id)) });
    if (req.method === 'PUT') return json(res, 200, { types: types(notifications.setPrefs(user.id, (await readBody(req)).types)) });
  }
  if (post && id === 'subscribe') {
    push.subscribe(user.id, sessionId, await readBody(req));
    return json(res, 200, { ok: true });
  }
  if (post && id === 'unsubscribe') {
    push.unsubscribe(user.id, (await readBody(req)).endpoint);
    return json(res, 200, { ok: true });
  }
  if (post && id === 'seen') {
    notifications.seen(user.id, (await readBody(req)).items);
    return json(res, 200, { ok: true });
  }
  if (post && /^\d{1,15}$/.test(id || '')) {
    notifications.act(user.id, Number(id), await readBody(req));
    return json(res, 200, { ok: true });
  }
  return json(res, 404, { error: 'Not found' });
}

// The possible failures of a print, for its record in the job log.
const failuresOf = (job) =>
  failureWatch.ofJob(job).map(({ id, at, level, pause, answer, answeredBy, boxes, width, height }) => ({
    id, at, level, pause, answer, answeredBy: userName(answeredBy), boxes, width, height,
  }));
function sendFailure(req, res, job, id) {
  const photo = job && /^\d+$/.test(id || '') && failureWatch.photo(job, Number(id));
  return photo && fs.existsSync(photo.file) ? sendFile(req, res, photo.file, photo.type) : json(res, 404, { error: 'Not found' });
}

// GET /api/ha/camera/<id>/stream|snapshot?token=…
async function haCamera(req, res, url, parts) {
  if (!CAMERA_TOKEN) return json(res, 404, { error: 'Not found' });
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Only GET' });
  if (!tokenMatches(url.searchParams.get('token'), CAMERA_TOKEN)) return json(res, 401, { error: 'Camera token required' });
  const printer = printers.get(parts[3] || '');
  const resource = parts[4];
  if (!printer || parts.length !== 5 || !['stream', 'snapshot'].includes(resource)) return json(res, 404, { error: 'Not found' });
  if (!printer.state.online) return json(res, 503, { error: 'Printer is offline' });
  if (resource === 'stream') {
    const source = printer.cameraSource();
    if (needsTranscode(source, printer.state)) return cameraRelay.serve(printer.state.id, () => printer.cameraSource(), req, res);
    if (printer.serveCamera) return printer.serveCamera(req, res);
    return proxy(req, res, source, { timeoutMs: 15000 });
  }
  // A still: the running stream's newest frame, else one from the printer.
  const recent = cameraRelay.latest(printer.state.id);
  try {
    const { data, type } = recent ? { data: recent, type: 'image/jpeg' } : await timelapses.frame(printer);
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length, 'Cache-Control': 'no-store' });
    return res.end(data);
  } catch (err) {
    return json(res, 502, { error: err.message });
  }
}

async function handle(req, res) {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    return json(res, 400, { error: 'Bad request' });
  }
  const parts = url.pathname.split('/').filter(Boolean);

  if (req.method === 'GET' && STATIC[url.pathname]) {
    const [file, type] = STATIC[url.pathname];
    return fs.readFile(path.join(__dirname, file), (err, buf) => {
      if (err) return json(res, 404, { error: 'Not found' });
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
      if (footer && url.pathname === '/login') {
        return res.end(buf.toString().replace('</body>', () => footer + '</body>'));
      }
      res.end(buf);
    });
  }

  // Signs in with its own key instead of a session.
  if (slicerBridge.handles(url.pathname)) return slicerBridge.handle(req, res, url);
  if (parts[0] !== 'api') return json(res, 404, { error: 'Not found' });
  if (url.pathname === '/api/health') return json(res, 200, { ok: true });
  // Camera links for Home Assistant: the camera token instead of a session,
  // for these two read-only routes only.
  if (parts[1] === 'ha' && parts[2] === 'camera') return haCamera(req, res, url, parts);

  // The picture failure detection is asking its detector about. The secret in the
  // address is the sign-in, and it's gone once the detector has answered.
  if (parts[1] === 'detector') {
    const picture = req.method === 'GET' && parts.length === 3 && failureWatch.picture(parts[2]);
    if (!picture) return json(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': picture.type, 'Content-Length': picture.data.length, 'Cache-Control': 'no-store' });
    return res.end(picture.data);
  }

  // Home Assistant says whether a printer's plug is on. The secret in the address is the sign-in.
  if (parts[1] === 'hooks' && parts[2] === 'power' && parts.length === 4) {
    if (req.method !== 'POST') return json(res, 405, { error: 'Use POST' });
    try {
      homeActions.hook(parts[3], await readBody(req));
      return json(res, 200, { ok: true });
    } catch (err) {
      return json(res, err.status || 400, { error: err.message });
    }
  }

  // Everything else under /api needs a signed-in user with a permission that allows it.
  const ctx = auth.resolve(cookies(req)[cookieName(req)]);
  if (!['GET', 'HEAD'].includes(req.method) && !sameOrigin(req))
    return json(res, 403, { error: 'Cross-site request refused' });
  // A body can take minutes to arrive, on purpose too. Whatever was allowed when it
  // started has to be so still once it's here: everything that reads one asks this.
  if (ctx)
    req.stillAllowed = () => {
      const now = auth.resolve(cookies(req)[cookieName(req)]);
      if (!now) throw Object.assign(new Error('Sign in required'), { status: 401 });
      if (now.user.role !== ctx.user.role || !same(now.user.permissions, ctx.user.permissions))
        throw Object.assign(new Error('Your permissions changed. Refresh the page and try again.'), { status: 403 });
    };
  try {
    if (await authRoutes(req, res, url, parts, ctx)) return;
  } catch (err) {
    return json(res, err.status || 400, { error: err.message });
  }
  if (!ctx) return json(res, 401, { error: 'Sign in required' }, { 'Set-Cookie': clearCookie(req) });
  if (development && url.pathname === '/api/dev/perf' && req.method === 'POST') {
    try {
      savePerf(dataDir, await readBody(req));
      return json(res, 200, { ok: true });
    } catch (err) {
      return json(res, err.status || 400, { error: err.message });
    }
  }
  if (!allowed(ctx.user, req.method, `/${parts.join('/')}`)) return json(res, 403, { error: 'Permission denied' });
  const { user } = ctx;
  const allCosts = seesAllCosts(user);
  const costViewer = allCosts ? null : user.id;

  if (['maintenance', 'notifications', 'comments', 'photos', 'filament-prints'].includes(parts[1])) {
    try {
      if (parts[1] === 'comments') return await commentRoutes(req, res, parts, user);
      if (parts[1] === 'photos') return await photoRoutes(req, res, parts, user);
      if (parts[1] === 'filament-prints') return await filamentPrints(req, res, parts, user);
      if (parts[1] === 'maintenance') return await maintenanceRoutes(req, res, url, parts, user);
      return await notificationRoutes(req, res, url, parts, ctx);
    } catch (err) {
      return json(res, err.status || 400, { error: err.message });
    }
  }
  if (parts[1] === 'status' && parts.length === 2 && req.method === 'GET') return json(res, 200, await hubStatus(user));
  // For Users → Permissions: every printer, and the latest changes.
  if (parts[1] === 'permissions' && parts.length === 2 && req.method === 'GET') {
    return json(res, 200, {
      printers: [...printers.values()].map(({ state }) => ({ id: state.id, name: state.name })),
      audit: permissionAudit.list(url.searchParams.get('user')).map((row) => ({ ...row, actorName: userName(row.actor) || row.actorName, targetName: userName(row.target) || row.targetName })),
    });
  }
  // Names for the finance forms, without the rest of the account details.
  if (parts[1] === 'members' && parts.length === 2 && req.method === 'GET') {
    if (!allCosts) return json(res, 403, { error: 'Permission denied' });
    return json(
      res,
      200,
      auth.listUsers().map(({ id, username, partner, role }) => ({ id, username, partner, role }))
    );
  }
  if (parts[1] === 'print-requests') {
    try {
      const actor = ctx.user;
      if (parts.length === 2 && req.method === 'GET') return json(res, 200, printRequests.list(actor, { mine: url.searchParams.get('mine') === '1' }));
      if (parts.length === 3 && parts[2] === 'queue' && req.method === 'GET')
        return json(res, 200, printRequests.queue(actor));
      if (parts.length === 3 && parts[2] === 'queue' && req.method === 'PUT') {
        const queue = printRequests.reorder(actor, await readBody(req));
        tell(() => notifier.queueChanged(actor.id));
        queueNews();
        return json(res, 200, queue);
      }
      if (parts.length === 2 && req.method === 'POST') {
        const created = await withRequestFile(req, actor, (body) => printRequests.create(actor, body));
        return json(res, 201, noted(created, actor.id));
      }
      const item = parts[2] && printRequests.get(parts[2]);
      const canRead = item && (item.ownerId === actor.id || can(actor, 'requests:view', 'all'));
      if (!canRead) return json(res, 404, { error: 'Not found' });
      if (parts.length === 3 && req.method === 'GET') return json(res, 200, item);
      if (parts.length === 4 && parts[3] === 'decision' && req.method === 'POST') {
        const body = await readBody(req);
        assertPhotos(actor, body.photos);
        const saveCost = await requestCosts.prepare(item.id, body, loadedRolls(actor), (id) => mayPrintWith(actor, id, item.ownerId));
        const save = (...args) => {
          saveCost(...args);
          comments.attach(body.photos, 'decision', `${item.id}:${body.version}`, actor.id);
        };
        return json(res, 200, noted(printRequests.decide(item.id, actor, body, save), actor.id));
      }
      if (parts.length === 4 && parts[3] === 'cost' && req.method === 'GET') {
        if (!requestCosts.visible(actor, item)) return json(res, 403, { error: 'Permission denied' });
        return json(res, 200, { forecast: requestCosts.approved(item.id, item.version), final: closings.ofRequest(item.id) });
      }
      if (parts.length === 4 && parts[3] === 'cost-options' && req.method === 'GET') {
        if (!can(actor, 'print:review')) return json(res, 403, { error: 'Permission denied' });
        return json(res, 200, await requestCosts.options(item, loadedRolls(actor), (id) => mayPrintWith(actor, id, item.ownerId)));
      }
      if (parts.length === 4 && parts[3] === 'enqueue' && req.method === 'POST')
        return json(res, 200, noted(printRequests.enqueue(item.id, actor, await readBody(req)), actor.id));
      if (parts.length === 4 && parts[3] === 'withdraw' && req.method === 'POST') {
        const withdrawn = printRequests.withdraw(item.id, actor, await readBody(req));
        tell(() => notifier.queueChanged(actor.id));
        queueNews();
        return json(res, 200, withdrawn);
      }
      if (parts.length === 4 && parts[3] === 'reopen' && req.method === 'POST')
        return json(res, 200, noted(printRequests.reopen(item.id, actor, (await readBody(req)).version), actor.id));
      if (parts.length === 4 && parts[3] === 'cancel' && req.method === 'POST') {
        if (item.ownerId !== actor.id) return json(res, 403, { error: 'Only the owner can cancel this request' });
        return json(res, 200, noted(printRequests.cancel(item.id, actor, (await readBody(req)).version), actor.id));
      }
      if (parts.length === 4 && parts[3] === 'timeline' && req.method === 'GET')
        return json(res, 200, printRequests.timeline(item, dispatch, attempts, (kind, version) => comments.photosOf(kind, `${item.id}:${version}`)));
      if (parts.length === 4 && parts[3] === 'history' && req.method === 'GET')
        return json(res, 200, printRequests.history(item.id));
      if (parts.length === 4 && parts[3] === 'file' && req.method === 'PUT') {
        if (item.ownerId !== actor.id) return json(res, 403, { error: 'Only the owner can replace the file' });
        const replaced = await withRequestFile(req, actor, (body) => {
          assertPhotos(actor, body.photos);
          return printRequests.replace(item.id, actor, body, (version) =>
            comments.attach(body.photos, 'version', `${item.id}:${version}`, actor.id)
          );
        });
        return json(res, 200, noted(replaced, actor.id));
      }
      if (parts.length === 4 && parts[3] === 'thumbnail' && req.method === 'GET') {
        if (url.searchParams.get('version') !== String(item.version))
          return json(res, 409, { error: 'Request version changed' });
        const png = printRequests.thumbnail(item.id);
        if (!png) return json(res, 404, { error: 'No preview' });
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': png.length,
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        });
        return res.end(png);
      }
      if (parts.length === 4 && parts[3] === 'file' && req.method === 'GET') {
        const requestedVersion = url.searchParams.get('version');
        if (requestedVersion !== null && requestedVersion !== String(item.version))
          return json(res, 409, { error: 'Request version changed' });
        return sendFile(req, res, printRequests.files.path(item.fileSha256), 'application/octet-stream', {
          'Content-Disposition': `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(item.fileName)}`,
          'Cache-Control': 'no-store',
        });
      }
      return json(res, 404, { error: 'Not found' });
    } catch (err) {
      return json(res, err.status || 400, { error: err.message });
    }
  }
  if (parts[1] === 'home-assistant') {
    try {
      if (parts.length === 2 && req.method === 'GET') return json(res, 200, homeAssistant.view());
      if (parts.length === 3 && parts[2] === 'actions' && ['GET', 'PUT'].includes(req.method)) {
        if (!allPrinters(user)) return json(res, 403, { error: 'This needs access to every printer' });
        if (req.method === 'GET') return json(res, 200, homeActions.view());
        const saved = homeActions.configure(await readBody(req));
        homeAssistant.listen();
        broadcast('printers', snapshot());
        return json(res, 200, saved);
      }
      const testing = parts.length === 3 && parts[2] === 'test' && req.method === 'POST';
      if (!testing && !(parts.length === 2 && req.method === 'PUT')) return json(res, 404, { error: 'Not found' });
      // Every printer is published, so a user limited to some can't change it.
      if (!allPrinters(user)) return json(res, 403, { error: 'This needs access to every printer' });
      const body = await readBody(req);
      if (testing) return json(res, 200, await homeAssistant.test(body));
      const mayControl = can(user, 'print:control') && can(user, 'print:cancel', 'all');
      return json(res, 200, await homeAssistant.save(body, { mayControl }));
    } catch (err) {
      return json(res, err.status || 400, { error: err.message });
    }
  }
  // /api/slicer-settings[/test|/presets]: which slicer the hub uses, and where.
  if (parts[1] === 'slicer-settings') {
    try {
      const action = parts.length === 2 ? '' : parts.length === 3 ? parts[2] : null;
      if (action === '' && req.method === 'GET') return json(res, 200, await slicer.view());
      if (action === '' && req.method === 'PUT') {
        const view = await slicer.save(await readBody(req));
        broadcast('slicer', {});
        if (view.managed || view.settings.engine !== 'pancake') return json(res, 200, view);
        // Saved either way: presets can be sent again.
        const presets = await slicer.sendPresets().catch((err) => ({ error: err.message }));
        return json(res, 200, { ...view, presets });
      }
      if (action === 'test' && req.method === 'POST') return json(res, 200, await slicer.test(await readBody(req)));
      if (action === 'presets' && req.method === 'POST')
        return json(res, 200, await slicer.sendPresets({ replace: (await readBody(req)).replace === true }));
      return json(res, 404, { error: 'Not found' });
    } catch (err) {
      return json(res, err.status || 400, { error: err.message });
    }
  }
  if (parts[1] === 'cost-settings' && parts.length === 2) {
    try {
      if (req.method === 'GET') return json(res, 200, requestCosts.settings());
      if (req.method === 'PATCH') return json(res, 200, requestCosts.configure(user, await readBody(req)));
      return json(res, 404, { error: 'Not found' });
    } catch (err) {
      return json(res, err.status || 400, { error: err.message });
    }
  }
  if (parts[1] === 'hub-settings' && parts.length === 2) {
    try {
      if (req.method === 'GET') return json(res, 200, hubSettings.view());
      if (req.method !== 'PATCH') return json(res, 404, { error: 'Not found' });
      const view = hubSettings.save(await readBody(req));
      broadcast('hub-settings', hubSettings.values());
      library.emit('change'); // when each version's file goes
      return json(res, 200, view);
    } catch (err) {
      return json(res, err.status || 400, { error: err.message });
    }
  }
  if (parts[1] === 'display-settings' && parts.length === 2) {
    if (req.method === 'GET')
      return json(res, 200, expenses.db.prepare('SELECT currency FROM display_settings WHERE id = 1').get());
    if (req.method === 'PATCH') {
      const body = await readBody(req);
      if (!['BRL', 'USD', 'EUR', 'GBP'].includes(body.currency)) return json(res, 400, { error: 'Invalid currency' });
      expenses.db.prepare('UPDATE display_settings SET currency = ? WHERE id = 1').run(body.currency);
      broadcast('display-settings', { currency: body.currency });
      return json(res, 200, { currency: body.currency });
    }
    return json(res, 404, { error: 'Not found' });
  }

  if (parts[1] === 'asset-transfers' && parts.length === 2) {
    if (req.method === 'GET') return json(res, 200, { ...expenses.transfers.report(costViewer, memberName), contributions: expenses.spools.proposals.list(costViewer, memberName) });
    if (req.method === 'POST') {
      try {
        const body = await readBody(req);
        // A paid sale moves the asset and records its payment.
        const transferring = ({ kind, mode }) => [kind === 'printer' ? 'costs:printers' : 'costs:spools', ...(mode === 'paid' ? ['costs:payments'] : [])];
        // Answering a proposal is up to those it's between, whatever else they may do.
        const answering = ['accept', 'refuse', 'withdraw'].includes(body.action);
        const needed = answering ? [] : body.action === 'pay' ? ['costs:payments'] : transferring(body);
        if (!needed.every((claim) => can(user, claim))) return json(res, 403, { error: 'Permission denied' });
        if (answering && expenses.spools.proposals.get(body.id)) {
          expenses.spools.proposals.answer(body.action, body.id, user.id, isPartner, (id) => can(auth.getUser(id), 'costs:spools'));
          tell(() => notifier.contributionProposed(body.id));
          return json(res, 200, { ok: true });
        }
        expenses.transfers.save(body, ctx.user.id, isPartner, (id) => printers.get(id)?.state.name, (id, input) =>
          transferring(input).every((claim) => can(auth.getUser(id), claim)));
        if (answering) notifications.resolve(`proposal:${body.id}`);
        tell(() => {
          if (body.action === 'transfer') notifier.transferProposed(body.id);
          if (body.action === 'refuse') notifier.transferProposed(body.id, { refused: true });
          if (['transfer', 'accept'].includes(body.action)) notifier.ownershipMoved(body.id, user.id);
          else if (body.action === 'pay') notifier.entryRecorded(expenses.transfers.payment(body.id, body.number), user.id);
          notifier.checkInstallments();
        });
        return json(res, 200, { ok: true });
      } catch (err) {
        return json(res, err.status || 400, { error: err.message });
      }
    }
  }
  if (parts[1] === 'printer-assets' && parts.length === 2) {
    if (req.method === 'GET') {
      const list = [...printers.values()].map(({ state }) => ({ id: state.id, name: state.name }));
      const result = expenses.assets.report(list, costViewer, memberName);
      // Recording an expense needs the shares of printers owned by others too.
      if (!allCosts && can(user, 'costs:expenses')) {
        result.assets = expensePrinters(user).map((p) => {
          const current = expenses.assets.current(p.id);
          return {
            ...p,
            revision: current.revision,
            owners: current.owners.map((o) => ({ ...o, username: memberName(o.id) })),
          };
        });
      }
      return json(res, 200, result);
    }
    if (req.method === 'POST') {
      try {
        const body = await readBody(req);
        const needed = body.action === 'cost' ? 'costs:expenses' : 'costs:printers';
        if (!can(user, needed)) return json(res, 403, { error: 'Permission denied' });
        if (!expensePrinters(user).some((p) => p.id === body.printer)) return json(res, 404, { error: 'Unknown printer' });
        const exists = isPartner;
        if (body.action === 'ownership') {
          expenses.assets.editOwners(body, ctx.user.id, exists);
          return json(res, 200, { ok: true });
        }
        if (body.action === 'cost') {
          const members = expenses.assets.current(body.printer).owners;
          const result = expenses.shared.create(
            { ...body, kind: 'printer', asset: body.printer, categoryId: body.category, members },
            ctx.user.id,
            partners(),
            expensePrinters(user)
          );
          if (result.created) tell(() => notifier.expenseShared(result.expense, user.id));
          return json(res, result.created ? 201 : 200, result.expense);
        }
        return json(res, 400, { error: 'Invalid printer action' });
      } catch (err) {
        return json(res, err.status || 400, { error: err.message });
      }
    }
  }
  // The rolls behind what someone may see of the costs, without the rest of the inventory.
  if (parts[1] === 'spool-accounts' && parts[2] === 'spools' && parts.length === 3 && req.method === 'GET') {
    if (!spoolman.url) return json(res, 200, { configured: false, spools: [] });
    try {
      return json(res, 200, { configured: true, spools: await seenRolls(user, costViewer) });
    } catch {
      return json(res, 503, { error: 'Spoolman is unavailable' });
    }
  }
  if (parts[1] === 'spool-accounts' && parts.length === 2) {
    if (req.method === 'GET') {
      const result = expenses.spools.report(costViewer, memberName);
      nameCharges(result.usage, user, allCosts);
      // Free spools have no shares, so what was printed with them comes on its own.
      const rolls = spoolman.url ? await spoolman.list().catch(() => []) : [];
      const free = new Set(rolls.filter((s) => s.price === 0 && seesSpool(user, s.id)).map((s) => s.id));
      result.consumed = expenses.spools.consumed(free, costViewer, memberName);
      nameCharges(result.consumed, user, allCosts);
      // Pending usage and request titles are only for the person assigning them.
      if (!managesSpools(user)) {
        const shown = (row) => seesSpool(user, row.spool);
        result.reserves = result.reserves.filter(shown);
        if (result.contributions) result.contributions = result.contributions.filter(shown);
      }
      if (managesSpools(user)) {
        result.requests = result.requests.filter((r) => isPartner(r.owner_id));
        for (const p of result.pending) p.print = printSummary(p);
        for (const p of result.pending) if (!p.consumer) p.matches = requestsLike(p.job);
        result.requests = result.requests.filter((r) => result.pending.some((p) => p.matches?.includes(r.id)));
        result.expenses = expenses.db
          .prepare(
            `SELECT CAST(c.asset AS INTEGER) spool, s.user_id member, SUM(s.cents) cents
             FROM expense_context c JOIN expense_shares s ON s.expense_id=c.expense
             WHERE c.kind='spool' AND NOT EXISTS (
               SELECT 1 FROM financial_entries f WHERE f.kind='reversal'
               AND f.original_id='expense:'||s.expense_id||':'||s.user_id
             ) GROUP BY c.asset,s.user_id`
          )
          .all()
          .map((row) => ({ ...row, memberName: auth.getUser(row.member)?.username || 'Former member' }));
      } else Object.assign(result, { pending: [], requests: [] });
      return json(res, 200, result);
    }
    if (req.method === 'POST') {
      try {
        const body = await readBody(req);
        if (['register', 'contribute'].includes(body.action) && spoolman.url && Number.isSafeInteger(body.spool)) {
          const { price } = await spoolman.spool(body.spool).catch(() => { throw Object.assign(new Error('Spoolman is unavailable'), { status: 503 }); });
          if (price === 0) throw new Error('A spool that is free to use has no shares. Change its price first.');
        }
        const result = expenses.spools.save(body, ctx.user.id, isPartner);
        if (result?.proposed) tell(() => notifier.contributionProposed(result.proposed));
        if (body.action === 'close')
          attemptLinked(jobs.jobs.find((j) => j.id === body.job), ctx.user, () => ({ left: attempts.assigned(body.job, ctx.user.id) }));
        broadcast('jobs', jobs.list()); // an assigned print enters that person's own history
        return json(res, 200, result ?? { ok: true });
      } catch (err) {
        return json(res, err.status || 400, { error: err.message });
      }
    }
  }
  if (parts[1] === 'expense-history' && parts.length === 2 && req.method === 'GET') {
    return json(res, 200, expenses.shared.history(costViewer, memberName));
  }
  if (parts.length === 2 && ['expenses', 'expense-options', 'expense-categories'].includes(parts[1])) {
    const expenseOptions = () => {
      const options = expenses.shared.options(partners(), expensePrinters(user));
      return { ...options, assets: options.assets.filter((asset) => asset.kind !== 'spool' || seesSpool(user, asset.id)) };
    };
    if (parts[1] === 'expense-options' && req.method === 'GET')
      return json(res, 200, expenseOptions());
    if (req.method === 'POST') {
      try {
        const body = await readBody(req);
        if (parts[1] === 'expense-categories') {
          const created = expenses.shared.category(body);
          return json(res, 200, { created, categories: expenses.shared.categories() });
        }
        if (parts[1] === 'expenses') {
          if (body.kind === 'spool' && !seesSpool(user, body.asset)) return json(res, 404, { error: 'Not found' });
          const result = expenses.shared.create(body, ctx.user.id, partners(), expensePrinters(user));
          if (result.created) tell(() => notifier.expenseShared(result.expense, user.id));
          return json(res, result.created ? 201 : 200, result.expense);
        }
      } catch (err) {
        return json(res, err.status || 400, { error: err.message });
      }
    }
  }
  if (parts[1] === 'statement-page' && parts.length === 2 && req.method === 'GET') {
    const general = url.searchParams.get('scope') === 'general';
    if ((general || url.searchParams.has('partner')) && !allCosts) return json(res, 403, { error: 'Permission denied' });
    const offset = url.searchParams.get('offset') ?? '0';
    if (!/^\d{1,9}$/.test(offset)) return json(res, 400, { error: 'Invalid pagination' });
    const sort = url.searchParams.get('sort') || 'createdAt';
    const direction = url.searchParams.get('direction') || 'desc';
    if (!['createdAt', 'partner', 'kind', 'description', 'cents'].includes(sort) || !['asc', 'desc'].includes(direction))
      return json(res, 400, { error: 'Invalid sort' });
    const language = [url.searchParams.get('language'), user.locale].find((l) => ['en', 'pt-BR'].includes(l)) || 'en';
    const filters = {
      kind: url.searchParams.getAll('kind'),
      description: url.searchParams.getAll('description'),
    };
    if (filters.kind.some((v) => v.length > 80) || filters.description.some((v) => v.length > 180))
      return json(res, 400, { error: 'Invalid filter' });
    const ids = general ? [...new Set(url.searchParams.getAll('partner'))] : [ctx.user.id];
    const name = memberName;
    const pageRows = 11; // one more than it shows, to know if there is another page
    const query = { includeAdvances: !general, aggregateExpenses: general, filters };
    const withPeople = (row) => {
      if (!row.partnerIds) return { ...row, username: name(row.userId), partnerNames: [name(row.userId)] };
      const people = row.partnerIds
        .split(',')
        .map((id) => ({ id, name: name(id) }))
        .sort((a, b) => a.name.localeCompare(b.name, language, { sensitivity: 'base', numeric: true }));
      return { ...row, partnerIds: people.map((p) => p.id).join(','), partnerNames: people.map((p) => p.name) };
    };
    const detailed = (rows) => expenses.statementDetails(rows, costViewer, name);
    let entries;
    if (['createdAt', 'cents'].includes(sort))
      entries = detailed(expenses.ledger(ids, { ...query, offset: Number(offset), limit: pageRows, sort, direction }).map(withPeople));
    else {
      // By the texts on screen, which the database doesn't have: it takes the whole list.
      const byDescription = sort === 'description';
      let all = expenses.ledger(ids, { ...query, limit: -1 }).map(withPeople);
      if (byDescription) all = detailed(all);
      const t = translator(language);
      const names = byDescription ? await statementNames(all, user, costViewer, t) : undefined;
      entries = sortEntries(all, { by: sort, desc: direction === 'desc' }, { t, language, names })
        .slice(Number(offset), Number(offset) + pageRows);
      if (!byDescription) entries = detailed(entries);
    }
    const balances = general
      ? expenses.ledger(ids, { totals: true }).map((row) => ({ ...row, username: name(row.userId) }))
      : undefined;
    const optionRows =
      url.searchParams.get('options') === '1'
        ? expenses.ledger(ids, { sourcesOnly: true, includeAdvances: !general })
        : [];
    return json(res, 200, {
      entries,
      options: {
        kind: optionRows.map((r) => r.kind),
      },
      balances,
      stats: general ? undefined : expenses.printStats(ctx.user.id, jobs.jobs),
    });
  }
  if (parts[1] === 'statement' && parts.length === 2 && req.method === 'GET') {
    const rawOffset = url.searchParams.get('offset') ?? '0';
    const rawLimit = url.searchParams.get('limit') ?? '100';
    if (!/^\d{1,9}$/.test(rawOffset) || !/^\d{1,3}$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 100)
      return json(res, 400, { error: 'Invalid pagination' });
    return json(res, 200, expenses.statement(ctx.user.id, Number(rawOffset), Number(rawLimit)));
  }
  if (parts[1] === 'balance' && parts.length === 2 && req.method === 'GET') {
    return json(res, 200, { cents: expenses.balance(ctx.user.id) });
  }
  if (parts[1] === 'debts' && parts.length === 2 && req.method === 'GET') {
    const result = expenses.debts();
    const transfers = result.transfers
      .filter((entry) => allCosts || entry.from === ctx.user.id || entry.to === ctx.user.id)
      .map((entry) => ({
        ...entry,
        fromName: auth.getUser(entry.from)?.username || 'Former member',
        toName: auth.getUser(entry.to)?.username || 'Former member',
      }));
    return json(res, 200, {
      transfers,
      missingExpenses: result.missingExpenses,
      missingPayments: result.missingPayments,
    });
  }
  if (parts[1] === 'debt-parties' && parts.length === 2) {
    if (req.method === 'GET') return json(res, 200, expenses.missingParties());
    if (req.method === 'POST') {
      try {
        expenses.assignParty(await readBody(req), ctx.user.id, isPartner);
        return json(res, 200, { ok: true });
      } catch (err) {
        return json(res, err.status || 400, { error: err.message });
      }
    }
  }
  if (parts[1] === 'member-statement' && parts.length === 3 && req.method === 'GET') {
    if (!allCosts) return json(res, 403, { error: 'Permission denied' });
    if (!auth.getUser(parts[2])) return json(res, 404, { error: 'Unknown member' });
    const rawOffset = url.searchParams.get('offset') ?? '0';
    const rawLimit = url.searchParams.get('limit') ?? '100';
    if (!/^\d{1,9}$/.test(rawOffset) || !/^\d{1,3}$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 100)
      return json(res, 400, { error: 'Invalid pagination' });
    return json(res, 200, {
      balance: expenses.balance(parts[2]),
      entries: expenses.statement(parts[2], Number(rawOffset), Number(rawLimit)),
    });
  }
  if (parts[1] === 'financial-entries' && parts.length === 2 && req.method === 'POST') {
    try {
      const entry = await readBody(req);
      const result = expenses.record(
        entry,
        ctx.user.id,
        // Debts of people who left before this was checked can still be settled.
        entry.kind === 'reversal' ? (id) => !!auth.getUser(id) || !!expenses.statement(id, 0, 1).length : (id) => isPartner(id) || hasDebts(id)
      );
      tell(() => {
        if (result.created) notifier.entryRecorded(result.id, user.id);
        notifier.checkInstallments(); // reversing a payment makes its installment due again
      });
      return json(res, result.created ? 201 : 200, { id: result.id });
    } catch (err) {
      return json(res, err.status || 400, { error: err.message });
    }
  }

  if (url.pathname === '/api/printers' && req.method === 'GET') return json(res, 200, printersFor(user));

  if (url.pathname === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    send('snapshot', printersFor(user));
    if (can(user, 'history:view')) send('jobs', jobsFor(user));
    if (can(user, 'library:view')) {
      send('library', libraryFor(user));
      send('folders', foldersFor(user));
      send('library-info', libraryInfo(user));
    }
    if (can(user, 'spools:view')) send('spools', spoolsFor(user));
    clients.set(res, { sessionId: ctx.sessionId, userId: user.id });
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => {
      clients.delete(res);
      clearInterval(ping);
    });
    return;
  }

  // /api/jobs, /api/jobs/:id, /api/jobs.csv
  if (url.pathname === '/api/jobs.csv' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="print-jobs.csv"',
      ...SECURITY_HEADERS,
    });
    return res.end(jobs.csv(jobsFor(user)));
  }
  // Estimated usage of completed prints that nobody has recorded in Spoolman yet.
  if (parts[1] === 'spool-usage' && parts.length === 2) {
    if (req.method === 'GET') {
      if (!spoolman.url) return json(res, 200, []);
      const waiting = jobsFor(user)
        .map((job) => ({
          jobId: job.id,
          spools: spoolDebits.pending(job.id, filamentAssessment.usage(job)),
          review: spoolDebits.list(job.id).some((debit) => debit.status === 'uncertain'),
        }))
        .filter((entry) => entry.spools.length || entry.review);
      return json(res, 200, waiting);
    }
    if (req.method === 'POST') {
      try {
        const body = await readBody(req);
        const [job] = jobsFor(user, jobs.jobs.filter((entry) => entry.id === body.jobId));
        if (!job) return json(res, 404, { error: 'Unknown job' });
        assertJobFinishedForDebit(job);
        const result = await spoolDebits.confirm(job, filamentAssessment.usage(job), body, ctx.user.id);
        tell(() => notifier.checkUsage());
        spools.refreshExternal(spoolman).catch(() => {});
        return json(res, 200, result);
      } catch (err) {
        return json(res, err.status || 400, { error: err.message });
      }
    }
  }
  if (parts[1] === 'closings' && parts.length === 3) {
    try {
      const job = jobs.jobs.find((entry) => entry.id === parts[2]);
      if (!job || !jobsFor(user, [job]).length) return json(res, 404, { error: 'Unknown job' });
      if (req.method === 'POST') {
        const { created } = closings.close(job.id, await readBody(req), user.id, isPartner);
        if (created) broadcast('jobs', jobs.list());
      } else if (req.method !== 'GET') return json(res, 404, { error: 'Not found' });
      return json(res, 200, { ...closings.preview(job.id, user.id), people: partners() });
    } catch (err) {
      return json(res, err.status || 400, { error: err.message });
    }
  }
  if (parts[1] === 'attempts' && parts.length === 2 && req.method === 'GET')
    return json(res, 200, jobsFor(user).map((job) => attempts.summary(job.id, user)).filter(Boolean));
  if (parts[1] === 'jobs') {
    try {
      if (!parts[2] && req.method === 'GET') return json(res, 200, jobsFor(user));
      if (parts[2]) {
        const target = jobs.jobs.find((entry) => entry.id === parts[2]);
        if (!target || !jobsFor(user, [target]).length) return json(res, 404, { error: 'Unknown job' });
      }
      if (parts[2] && ['filament-telemetry', 'spool-debits'].includes(parts[3])) {
        const job = jobs.jobs.find((entry) => entry.id === parts[2]);
        if (!job) return json(res, 404, { error: 'Unknown job' });
        if (parts.length === 4 && parts[3] === 'filament-telemetry' && req.method === 'GET')
          return json(res, 200, filamentTelemetry.get(job.id));
        if (parts.length === 4 && parts[3] === 'spool-debits' && req.method === 'GET')
          return json(res, 200, spoolDebits.list(job.id));
        if (parts.length === 4 && parts[3] === 'spool-debits' && req.method === 'POST') {
          assertJobFinishedForDebit(job);
          return json(res, 201, spoolDebits.prepare(job, await readBody(req), ctx.user.id));
        }
        if (parts.length === 6 && parts[3] === 'spool-debits' && req.method === 'POST' && /^\d+$/.test(parts[4])) {
          if (parts[5] === 'send') {
            assertJobFinishedForDebit(job);
            const result = await spoolDebits.send(job, parts[4], ctx.user.id);
            tell(() => notifier.checkUsage());
            spools.refreshExternal(spoolman).catch(() => {});
            return json(res, 200, result);
          }
          if (parts[5] === 'resolve') {
            const result = spoolDebits.resolve(job.id, parts[4], await readBody(req), ctx.user.id);
            tell(() => notifier.checkUsage());
            return json(res, 200, result);
          }
        }
        return json(res, 404, { error: 'Not found' });
      }
      if (parts[2] && parts[3] === 'attempt') {
        const job = jobs.jobs.find((entry) => entry.id === parts[2]);
        const people = () => (can(user, 'history:manage') ? auth.listUsers().map(({ id, username }) => ({ id, username })) : []);
        const answer = () => json(res, 200, { ...attempts.detail(job, user, people()), alerts: failuresOf(job.id) });
        await measureStop(job);
        if (parts.length === 4 && req.method === 'GET') return answer();
        if (parts.length !== 5 || req.method !== 'POST' || !['link', 'reconcile'].includes(parts[4]))
          return json(res, 404, { error: 'Not found' });
        const body = await readBody(req);
        if (parts[4] === 'reconcile') attempts.reconcile(job, body, user.id);
        else {
          if (body.to === 'request' && !can(user, 'requests:view', 'all')) return json(res, 403, { error: 'Permission denied' });
          reviewAgain(job.id, user, () => attemptLinked(job, user, () => attempts.link(job, body, user.id, (id) => !!auth.getUser(id))));
        }
        broadcast('jobs', jobs.list()); // it may enter or leave someone's own history
        return answer();
      }
      if (parts.length === 5 && parts[3] === 'failures' && req.method === 'GET') return sendFailure(req, res, parts[2], parts[4]);
      if (parts.length === 4 && parts[3] === 'filament-assessment' && req.method === 'GET') {
        const job = jobs.jobs.find((entry) => entry.id === parts[2]);
        if (!job) return json(res, 404, { error: 'Unknown job' });
        await measureStop(job);
        return json(res, 200, filamentAssessment.get(job));
      }
      if (!parts[2] && req.method === 'POST') {
        const body = await readBody(req);
        if (!onVisiblePrinter(user, body)) throw new Error('Unknown printer');
        const p = body.printerId && printers.get(body.printerId);
        jobs.addManual({ ...body, printerName: p ? p.state.name : undefined });
        return json(res, 200, { ok: true });
      }
      if (parts[2] && req.method === 'PATCH') {
        const body = await readBody(req);
        if (body.outcome != null && spoolDebits.list(parts[2]).length)
          throw new Error('Cannot change the outcome after preparing a spool debit');
        if (body.outcome != null && closings.get(parts[2])) throw new Error('This print is already closed');
        return json(res, 200, reviewAgain(parts[2], user, () => attempts.by(user.id, () => jobs.edit(parts[2], body))));
      }
      if (parts[2] && req.method === 'DELETE') {
        if (spoolDebits.list(parts[2]).length) throw new Error('Cannot delete a job with spool debits');
        if (closings.get(parts[2])) throw new Error('This print is already closed');
        attempts.assertNotOwn(parts[2], user.id);
        const gone = jobs.jobs.find((j) => j.id === parts[2]);
        if (gone) maintenance.keepHours(gone, user.id);
        reviewAgain(parts[2], user, () => attempts.by(user.id, () => jobs.remove(parts[2])));
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'Not found' });
    } catch (err) {
      return json(res, err.status || 400, { error: err.message });
    }
  }

  if (url.pathname === '/api/storage' && req.method === 'GET')
    return json(res, 200, await storageFor(user));

  // /api/timelapses[/:id[/video|/poster]], /api/timelapses/printers — recorded here, and the printers' own
  if (parts[1] === 'timelapses') {
    try {
      if (!parts[2] && req.method === 'GET') return json(res, 200, timelapsesFor(user));
      if (parts[2] === 'printers' && req.method === 'GET') {
        // Timelapses stored on Klipper (moonraker-timelapse) and OctoPrint printers.
        const out = await Promise.all(
          [...printers.values()]
            .filter((p) => p.listTimelapses && p.state.online && canPrinter(user, p.state.id))
            .map(async (p) => ({
              printerId: p.state.id,
              printerName: p.state.name,
              items: await Promise.race([p.listTimelapses(), new Promise((r) => setTimeout(() => r([]), 6000))]).catch(
                () => []
              ),
            }))
        );
        return json(
          res,
          200,
          out.filter((p) => p.items.length)
        );
      }
      const item = timelapses.get(parts[2]);
      if (!onVisiblePrinter(user, item)) throw new Error('Unknown timelapse');
      if (parts[3] === 'video' && req.method === 'GET') {
        if (item.status !== 'ready') return json(res, 404, { error: 'Not ready' });
        const name = `${(item.file || 'timelapse').replace(/\.[^.]+$/, '')}_timelapse.mp4`;
        return sendFile(
          req,
          res,
          timelapses.videoPath(item),
          'video/mp4',
          url.searchParams.has('download')
            ? { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}` }
            : {}
        );
      }
      if (parts[3] === 'poster' && req.method === 'GET')
        return sendFile(req, res, timelapses.posterPath(item), 'image/jpeg');
      if (!parts[3] && req.method === 'DELETE') {
        timelapses.remove(item.id);
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'Not found' });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  if (parts[1] === 'failure-detector' && parts.length === 2) return json(res, 200, await failureWatch.health());

  // /api/printer-setup[/:id], /types, /test — Settings → Printers
  if (parts[1] === 'printer-setup') {
    try {
      if (parts[2] === 'types' && req.method === 'GET') {
        return json(
          res,
          200,
          Object.entries(DRIVERS).map(([type, D]) => ({ type, ...D.meta }))
        );
      }
      if (parts[2] === 'machines' && req.method === 'GET') {
        // OrcaSlicer's printer presets by vendor, for the "Slice with" picker.
        return json(res, 200, await slicer.machines());
      }
      if (parts[2] === 'test' && req.method === 'POST') {
        const body = await readBody(req);
        const prev = body.id && canPrinter(user, body.id) ? printerStore.get(body.id) : null;
        return json(
          res,
          200,
          await testPrinter(printerStore.clean(body, prev && prev.type === body.type ? prev : null))
        );
      }
      if (!parts[2] && req.method === 'GET') return json(
          res,
          200,
          printerStore.list().filter((p) => canPrinter(user, p.id))
        );
      // A new printer is outside any list of selected printers.
      if (!parts[2] && req.method === 'POST' && !allPrinters(user))
        return json(res, 403, { error: 'Adding a printer needs access to all printers' });
      if (parts[2] && !canPrinter(user, parts[2])) throw new Error('Printer not found');
      if (!parts[2] && req.method === 'POST') {
        const added = printerStore.view(printerStore.add(await readBody(req)));
        tell(() => notifier.printerChanged(added, 'added', user.id));
        return json(res, 200, added);
      }
      if (parts[2] && req.method === 'PATCH') {
        const updated = printerStore.view(printerStore.update(parts[2], await readBody(req)));
        tell(() => notifier.printerChanged(updated, 'updated', user.id));
        return json(res, 200, updated);
      }
      if (parts[2] && req.method === 'DELETE') {
        const gone = { id: parts[2], name: printerStore.get(parts[2])?.name };
        printerStore.remove(parts[2]);
        tell(() => notifier.printerChanged(gone, 'removed', user.id));
        auth.forgetPrinter(parts[2], ctx);
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'Not found' });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  if (parts[1] === 'spoolman' && parts.length === 2 && req.method === 'GET') {
    try {
      return json(res, 200, { configured: !!spoolman.url, spools: spoolman.url ? (await spoolman.list()).filter((s) => seesSpool(user, s.id)).map((s) => spoolFor(user, s)) : [] });
    } catch {
      return json(res, 503, { error: 'Spoolman is unavailable' });
    }
  }

  if (parts[1] === 'spoolman' && parts[2] === 'vendors' && parts.length === 3 && req.method === 'GET') {
    if (!managesSpools(user)) return json(res, 403, { error: 'Permission denied' });
    try {
      return json(res, 200, await spoolman.listResource('vendor'));
    } catch {
      return json(res, 503, { error: 'Spoolman is unavailable' });
    }
  }
  if (parts[1] === 'spoolman' && parts[2] === 'filaments' && parts.length === 4 && req.method === 'PATCH') {
    if (!managesSpools(user)) return json(res, 403, { error: 'Permission denied' });
    const body = await readBody(req);
    try {
      const id = Number(parts[3]);
      const filament = await spoolman.updateFilament(id, body);
      return json(res, 200, filament);
    } catch (err) {
      if (['Invalid filament color', 'Invalid filament measurement', 'Invalid filament details'].includes(err.message)) return json(res, 400, { error: err.message });
      return json(res, 502, { error: 'Could not update filament' });
    }
  }
  if (parts[1] === 'spoolman' && parts[2] === 'filaments' && parts.length === 3 && req.method === 'GET') {
    try {
      return json(res, 200, await spoolman.filaments());
    } catch {
      return json(res, 503, { error: 'Spoolman is unavailable' });
    }
  }
  if (parts[1] === 'spoolman' && parts[2] === 'buyers' && parts.length === 3 && req.method === 'GET') {
    return json(
      res,
      200,
      auth.listUsers().filter(user=>user.role!=='viewer').map(({ id, username }) => ({ id, username }))
    );
  }
  if (parts[1] === 'spoolman' && parts[2] === 'catalog' && parts.length === 3 && req.method === 'GET') {
    const query = (url.searchParams.get('query') || '').trim();
    const offset = Number(url.searchParams.get('offset') || 0);
    if (query.length > 100 || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
      return json(res, 400, { error: 'Invalid search' });
    try {
      return json(res, 200, await spoolman.searchCatalog(query, offset));
    } catch {
      return json(res, 503, { error: 'SpoolmanDB is unavailable' });
    }
  }
  if (parts[1] === 'spoolman' && parts[2] === 'custom-filament' && parts.length === 3 && req.method === 'POST') {
    try {
      return json(res, 201, await spoolman.createCustomFilament(await readBody(req)));
    } catch (err) {
      if (err.message === 'Invalid custom filament') return json(res, 400, { error: err.message });
      return json(res, 502, { error: 'Could not confirm filament creation. Check Spoolman before trying again.' });
    }
  }
  if (parts[1] === 'spoolman' && parts[2] === 'import-filament' && parts.length === 3 && req.method === 'POST') {
    try {
      return json(res, 200, await spoolman.importFilament((await readBody(req)).id));
    } catch {
      return json(res, 502, { error: 'Could not import filament. Check the Spoolman catalog before trying again.' });
    }
  }
  if (parts[1] === 'spoolman' && parts[2] === 'spools' && parts.length === 4 && req.method === 'PATCH')
    return editSpool(req, res, Number(parts[3]), user);
  if (parts[1] === 'spoolman' && parts[2] === 'spools' && parts.length === 3 && req.method === 'POST') {
    const body = await readBody(req);
    const buyer = resolveBuyer(body);
    if (!buyer) return json(res, 400, { error: 'Select a buyer' });
    if (typeof body.private !== 'boolean') return json(res, 400, { error: 'Choose who can see this spool' });
    if (body.price == null || body.price === '') return json(res, 400, { error: 'Enter the price, or 0 if it is free to use' });
    try {
      const created = await spoolman.createSpool(body, [buyer]);
      spoolRecords.set(created.id, { private: body.private, buyer: buyer.id }, user.id);
      broadcast('spoolman-change', {}); // Spoolman may have told the others before it was private
      return json(res, 201, created);
    } catch (err) {
      if (
        /^(Select a filament|Invalid initial weight|Invalid remaining weight|Invalid price|Invalid location|Invalid spool details)$/.test(
          err.message
        )
      )
        return json(res, 400, { error: err.message });
      return json(res, 502, { error: 'Could not confirm spool creation. Check Spoolman before trying again.' });
    }
  }

  if (parts[1] === 'spools' && parts[2] === 'assignments' && parts.length === 3 && req.method === 'POST') {
    try {
      const body = await readBody(req);
      const targetPrinter = canPrinter(user, body.printerId) && printers.get(body.printerId);
      if (!targetPrinter) throw new Error('Unknown printer');
      if (!Array.isArray(body.assignments) || !body.assignments.length || body.assignments.length > 16)
        throw new Error('Invalid roll assignments');
      const slots = targetPrinter.state.slots?.length ? targetPrinter.state.slots.map((slot) => slot.index) : [0];
      if (body.assignments.some((entry) => !slots.includes(entry.slot))) throw new Error('Unknown printer slot');
      const assignments = await Promise.all(
        body.assignments.map(async (entry) => {
          if (
            !Number.isInteger(entry.slot) ||
            (entry.expectedRollId !== null && typeof entry.expectedRollId !== 'string')
          )
            throw new Error('Invalid roll assignments');
          const spool = await spoolman.spool(entry.spoolmanId);
          if (spool.id !== Number(entry.spoolmanId)) throw new Error('Invalid Spoolman response');
          if (!seesSpool(user, spool.id)) throw new Error('Unknown roll');
          return { slot: entry.slot, expectedRollId: entry.expectedRollId, spool };
        })
      );
      return json(res, 200, spoolsFor(user, spools.replaceBindings(body.printerId, assignments)));
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  // /api/spools, /api/spools/:id — filament rolls per printer slot
  if (parts[1] === 'spools') {
    try {
      if (!parts[2] && req.method === 'GET') return json(res, 200, spoolsFor(user));
      if (!parts[2] && req.method === 'POST') {
        const body = await readBody(req);
        if (!printers.has(body.printerId) || !canPrinter(user, body.printerId)) throw new Error('Unknown printer');
        if (body.spoolmanId != null) {
          const external = await spoolman.spool(body.spoolmanId);
          if (external.id !== Number(body.spoolmanId)) throw new Error('Invalid Spoolman response');
          if (!seesSpool(user, external.id)) throw new Error('Unknown roll');
          if (external.archived) throw new Error('Spoolman spool is archived');
          return json(res, 200, spools.bind(body.printerId, body.slot, external));
        }
        return json(res, 200, spools.install(body));
      }
      if (parts[2] && !spoolsFor(user).some((roll) => roll.id === parts[2]))
        return json(res, 404, { error: 'Unknown roll' });
      if (parts[2] && req.method === 'PATCH')
        return json(res, 200, spools.adjust(parts[2], (await readBody(req)).remainingGrams));
      if (parts[2] && req.method === 'DELETE') {
        spools.remove(parts[2]);
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'Not found' });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  // /api/slicer-bridge[/keys/:printerId|/presets]: Settings → Slicer connection.
  if (parts[1] === 'slicer-bridge') {
    try {
      const visible = [...printers.values()].filter((p) => can(user, 'printers:view') && canPrinter(user, p.state.id));
      if (parts.length === 2 && req.method === 'GET')
        return json(res, 200, { printers: visible.map((p) => slicerBridge.describe(p.state, spoolsFor(user), user.id)) });
      if (parts[2] === 'keys' && parts.length === 4) {
        const printer = visible.find((p) => p.state.id === parts[3]);
        if (!printer) return json(res, 404, { error: 'Unknown printer' });
        if (req.method === 'POST') return json(res, 201, { key: slicerBridge.issueKey(user.id, printer.state.id) });
        if (req.method === 'DELETE') {
          slicerBridge.revokeKey(user.id, printer.state.id);
          return json(res, 200, { ok: true });
        }
      }
      if (parts[2] === 'presets' && parts.length === 3 && req.method === 'GET') {
        const printer = visible.find((p) => p.state.id === url.searchParams.get('printerId'));
        const profile = printer && slicerProfileFor(printer);
        if (!profile || !(await slicer.health()).available) return json(res, 200, []);
        return json(res, 200, await slicer.current.filamentIds(profile));
      }
      if (parts[2] === 'presets' && parts.length === 3 && req.method === 'PUT') {
        slicerBridge.setPreset(await readBody(req));
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'Not found' });
    } catch (err) {
      return json(res, err.status || 400, { error: err.message });
    }
  }

  // /api/slicer, /api/slicer/profiles?printerId=
  if (parts[1] === 'slicer') {
    try {
      if (!parts[2]) {
        const h = await slicer.health();
        const supported = [...printers.values()]
          .filter((p) => slicerProfileFor(p) && canPrinter(user, p.state.id))
          .map((p) => p.state.id);
        return json(res, 200, {
          available: h.available,
          engine: slicer.current.engine,
          version: h.version || null,
          step: !!h.step,
          error: h.error || null,
          printers: supported,
        });
      }
      if (parts[2] === 'profiles') {
        const p = printers.get(url.searchParams.get('printerId'));
        if (!p || !canPrinter(user, p.state.id)) throw new Error('Unknown printer');
        const profile = slicerProfileFor(p);
        if (!profile) throw new Error(`No slicer profile for ${p.state.name}`);
        return json(
          res,
          200,
          await slicer.current.profiles(profile)
        );
      }
      // Settings → Slicer profiles: presets imported for a printer (changes need slicer:manage).
      if (parts[2] === 'imported' || parts[2] === 'import' || parts[2] === 'preset') {
        const p = printers.get(url.searchParams.get('printerId'));
        if (!p || !canPrinter(user, p.state.id)) throw new Error('Unknown printer');
        const profile = slicerProfileFor(p);
        if (!profile) throw new Error(`No slicer profile for ${p.state.name}`);
        const service = slicer.current;
        if (parts[2] === 'imported' && req.method === 'GET') return json(res, 200, await service.presets(profile));
        // One of them as a file, to import in a desktop slicer.
        if (parts[2] === 'preset' && req.method === 'GET') {
          const [kind, name] = [url.searchParams.get('kind'), url.searchParams.get('name')];
          const preset = await service.exportPreset(profile, { kind, name });
          return json(res, 200, preset, {
            'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${name}.json`)}`,
          });
        }
        if (parts[2] === 'imported' && req.method === 'DELETE') {
          const body = await readBody(req);
          return json(
            res,
            200,
            await service.removePreset(profile, { kind: body.kind, name: body.name })
          );
        }
        if (parts[2] === 'import' && req.method === 'POST') {
          const name = path.basename(String(url.searchParams.get('name') || 'preset.json'));
          if (!/\.(json|3mf|zip|orca_printer|orca_filament)$/i.test(name))
            throw new Error(
              'Choose a preset .json, an Orca preset bundle (.orca_printer, .orca_filament, .zip) or a .3mf project'
            );
          const tmpDir = path.join(dataDir, 'imports');
          fs.mkdirSync(tmpDir, { recursive: true });
          const file = path.join(tmpDir, `${crypto.randomUUID()}${path.extname(name)}`);
          try {
            await saveUpload(req, file, 64 * 1024 * 1024);
            return json(
              res,
              200,
              await service.importFile(profile, file, name, { replace: url.searchParams.get('replace') === '1' })
            );
          } finally {
            fs.rmSync(file, { force: true });
          }
        }
      }
      return json(res, 404, { error: 'Not found' });
    } catch (err) {
      return json(res, err.status || 400, { error: err.message });
    }
  }

  // /api/library, /api/library/:id[/download|/send|/slice]
  if (parts[1] === 'library') {
    try {
      if (!parts[2] && req.method === 'GET') return json(res, 200, libraryFor(user));
      if (!parts[2] && req.method === 'POST') {
        let place;
        try {
          place = placeFor(user, url.searchParams.get('folder'), url.searchParams.get('share'));
        } catch (err) {
          req.resume(); // or the answer wouldn't get through
          throw err;
        }
        // The same file in another project, or another folder of it, is a copy of its own.
        const added = await library.addFromStream(url.searchParams.get('name'), req, { ownerId: user.id, ...place }, {
          reuse: (existing) => ownsItem(user, existing) && existing.folder === place.folder && existing.hostId === place.hostId,
        });
        return json(res, 200, itemFor(user, added));
      }
      if (parts[2] === 'info' && parts.length === 3 && req.method === 'GET') return json(res, 200, libraryInfo(user));
      if (parts[2] === 'folders' && parts[3] === 'shares' && parts.length === 4 && req.method === 'PUT') {
        const { folder, ownerId = user.id, ...shares } = await readBody(req);
        // As for files: the owner, or someone who manages everyone's.
        if (!can(user, 'library:share') || (ownerId !== user.id && !can(user, 'library:manage', 'all')))
          return json(res, 403, { error: 'Permission denied' });
        const had = new Set(idsWhere((u) => !!library.folderAccess(ownerId, folderPath(folder), u.id)));
        const shared = library.setFolderShares(ownerId, folder, shares, (id) => !!auth.getUser(id));
        tell(() => notifier.folderShared(ownerId, shared, (id) => had.has(id), user.id));
        libraryRecords.record('folder-shared', { actor: user.id, owner: ownerId, folder: shared.folder });
        return json(res, 200, { folder: shared.folder });
      }
      if (parts[2] === 'folders') {
        if (parts[3] === 'activity' && !parts[4] && req.method === 'GET')
          return json(res, 200, folderActivity(user, folderPath(url.searchParams.get('folder'))));
        if (parts[3]) return json(res, 404, { error: 'Not found' });
        if (req.method === 'GET') return json(res, 200, foldersFor(user));
        const body = await readBody(req);
        if (req.method === 'POST') {
          if (body.project !== true && !can(user, 'library:manage')) return json(res, 403, { error: 'Permission denied' });
          return json(res, 200, { folder: library.addFolder(body.folder, user.id, { project: body.project === true }) });
        }
        if (req.method === 'PATCH') {
          const from = folderPath(body.from);
          const folder = library.renameFolder(from, body.to, user.id);
          if (folder !== from) libraryRecords.record('folder-renamed', { actor: user.id, owner: user.id, folder, detail: { from, to: folder } });
          return json(res, 200, { folder });
        }
        if (req.method === 'DELETE') {
          const folder = folderPath(body.folder);
          if (library.projects[user.id]?.includes(folder)) {
            const { own } = library.removeProject(folder, user.id, { to: body.to, deleteFiles: body.files === 'delete' });
            if (body.to == null) for (const item of own) libraryRecords.record('deleted', { actor: user.id, owner: user.id, item: item.id, name: item.name });
          } else library.removeFolder(folder, user.id);
          libraryRecords.record('folder-removed', {
            actor: user.id, owner: user.id, name: folder, folder: folder.split('/').slice(0, -1).join('/'),
          });
          return json(res, 200, { ok: true });
        }
        return json(res, 404, { error: 'Not found' });
      }
      // The files that stopped being shared: their owner has seen the list.
      if (parts[2] === 'ended-shares' && parts.length === 3 && req.method === 'DELETE') {
        library.forgetEnded(user.id);
        return json(res, 200, { ok: true });
      }
      // Who a folder can be shared with. Only names, and whether they can open the library.
      if (parts[2] === 'people' && parts.length === 3 && req.method === 'GET') {
        const people = auth.listUsers().filter((u) => u.id !== user.id);
        return json(
          res,
          200,
          people.map((u) => ({ id: u.id, username: u.username, library: can(u, 'library:view') }))
        );
      }
      // Files that are versions of the same thing become one.
      if (parts[2] === 'join' && parts.length === 3 && req.method === 'POST') {
        const { order, name } = await readBody(req);
        const files = [...new Set((Array.isArray(order) ? order : []).map((entry) => entry?.id))].map((id) => {
          const found = library.items.find((i) => i.id === id);
          if (!found || !seesItem(user, found)) throw new Error('Unknown library file');
          return found;
        });
        if (!files.every((found) => managesItem(user, found))) return json(res, 403, { error: 'Permission denied' });
        assertIdle(files);
        pinJobs(files);
        const whole = library.join(order, name);
        libraryRecords.file('joined', whole, user.id, { detail: { count: files.length } });
        return json(res, 200, itemFor(user, whole));
      }
      const item = library.get(parts[2]);
      // Same answer as for a file that doesn't exist.
      if (!seesItem(user, item)) throw new Error('Unknown library file');
      if (parts[3] === 'versions') return await versionRoutes(req, res, url, parts, user, item);
      if (parts[3] === 'activity' && !parts[4] && req.method === 'GET') {
        if (!seesVersions(user, item)) return json(res, 403, { error: 'Permission denied' });
        return json(res, 200, fileActivity(user, item));
      }
      if (item.fileRemovedAt) return json(res, 410, { error: 'This file was removed' });
      const edits = !['slice', 'send', 'open-slicer'].includes(parts[3]) && !['GET', 'HEAD'].includes(req.method);
      if (edits && !(!parts[3] && req.method === 'PATCH' ? arrangesItem : managesItem)(user, item)) return json(res, 403, { error: 'Permission denied' });
      if (parts[3] === 'project' && req.method === 'GET') {
        return json(res, 200, /\.3mf$/i.test(item.name) ? projectFilaments(library.filePath(item)) : []);
      }
      if (parts[3] === 'thumb' && req.method === 'POST') {
        const picture = await readUpTo(req, 4 * 1024 * 1024, 'Preview is too large');
        // Drawn from a version that has been replaced since.
        if (Number(url.searchParams.get('version') || item.version) !== item.version)
          return json(res, 409, { error: 'This file has a newer version. Refresh and try again.' });
        library.setThumb(item.id, picture);
        return json(res, 200, { ok: true });
      }
      if (parts[3] === 'thumb' && req.method === 'GET') {
        const p = library.thumbPath(item);
        return p ? sendThumb(res, p) : json(res, 404, { error: 'No preview' });
      }
      if (parts[3] === 'download' && req.method === 'GET') {
        return sendDownload(req, res, item, url);
      }
      // Opens a model in PancakeSlicer, where the person signs in on their own.
      if (parts[3] === 'open-slicer' && parts.length === 4 && req.method === 'POST') {
        if (item.kind !== 'model') throw new Error('Only models can be opened in PancakeSlicer');
        const own = [...printers.values()].find((p) => slicerProfileFor(p) && canPrinter(user, p.state.id));
        return json(
          res,
          200,
          await slicer.openModel({
            file: library.filePath(item),
            name: item.name,
            machine: own ? slicerProfileFor(own).machine : null,
            // The same person gets the same project back until the model changes.
            key: `${user.id}\n${item.id}\n${item.version}`,
          })
        );
      }
      if (parts[3] === 'slice' && req.method === 'POST') {
        const body = await readBody(req);
        const p = canPrinter(user, body.printerId) && printers.get(body.printerId);
        if (!p) throw new Error('Unknown printer');
        if (item.kind !== 'model') throw new Error('Only models can be sliced');
        const on = { id: p.state.id, name: p.state.name };
        const id = crypto.randomUUID();
        slicing.set(id, { id, userId: user.id, name: item.name, printer: on.name });
        broadcast('status', {});
        try {
          const print = await sliceModel(item, p, body, user);
          tell(() => notifier.sliced(item, on, user.id, { name: print.name }));
          return json(res, 200, itemFor(user, print));
        } catch (err) {
          tell(() => notifier.sliced(item, on, user.id, { error: err.message }));
          throw err;
        } finally {
          slicing.delete(id);
          broadcast('status', {});
        }
      }
      if (parts[3] === 'send' && req.method === 'POST') {
        const body = await readBody(req);
        const p = canPrinter(user, body.printerId) && printers.get(body.printerId);
        if (!p) throw new Error('Unknown printer');
        await sendToPrinter(item, p, user);
        return json(res, 200, { ok: true, file: item.name, content: item.sha256 });
      }
      if (!parts[3] && req.method === 'PATCH') {
        const oldName = item.name;
        const body = await readBody(req);
        const { name, tags, test, model } = body, edit = { name, tags, test, model };
        if (body.folder != null) {
          if (!movesItem(user, item)) throw new Error('Only the owner can move this file to a folder');
          if (body.folder === '' && !body.share) edit.folder = '';
          else {
            const place = placeFor(user, body.folder, body.share), home = place.hostId || user.id;
            // What someone else added stays in the project, or goes back to them.
            if (!ownsItem(user, item) && (home !== homeOf(item) || library.projectAt(home, place.folder) !== library.projectAt(home, item.folder)))
              throw new Error('Someone else added this file. You can move it within the project, or take it out.');
            Object.assign(edit, { folder: place.folder, home });
          }
        }
        // Print files kept beside a model move along with it.
        const before = library.items
          .filter((i) => i === item || i.modelId === item.id)
          .map((i) => ({ item: i, folder: i.folder || '', home: homeOf(i) }));
        const oldTags = (item.tags || []).join(',');
        const updated = library.update(item.id, edit);
        if (updated.name !== oldName) libraryRecords.file('renamed', updated, user.id, { detail: { from: oldName, to: updated.name } });
        // Folders of someone else's stay out of it.
        for (const { item: i, folder, home } of before)
          if ((i.folder || '') !== folder || homeOf(i) !== home) libraryRecords.file('moved', i, user.id, { fromFolder: homeOf(i) === home ? folder : null });
        if ((updated.tags || []).join(',') !== oldTags) libraryRecords.file('tagged', updated, user.id, { detail: { tags: updated.tags || [] } });
        // The job log goes by file name, so a rename reaches other people's entries.
        if (updated.name !== oldName && can(user, 'library:manage', 'all')) jobs.renamedFile(oldName, updated.name);
        return json(res, 200, itemFor(user, updated));
      }
      if (!parts[3] && req.method === 'DELETE') {
        library.remove(item.id);
        libraryRecords.file('deleted', item, user.id);
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'Not found' });
    } catch (err) {
      return json(res, err.status || 400, { error: err.message });
    }
  }

  // /api/printers/:id/:resource
  const printer = parts[1] === 'printers' && canPrinter(user, parts[2]) && printers.get(parts[2]);
  if (!printer) return json(res, 404, { error: 'Unknown printer' });
  const resource = parts[3];

  try {
    if (req.method === 'GET') {
      if (resource === 'camera') {
        // Kept so that losing access also ends a picture that is already playing.
        mediaStreams.set(res, { sessionId: ctx.sessionId, userId: user.id });
        res.on('close', () => mediaStreams.delete(res));
        if (printer.serveCamera) return printer.serveCamera(req, res);
        const source = printer.cameraSource();
        if (!source) printer.webcamCheckAt = 0; // look for one again now
        return proxy(req, res, source, { idleMs: 30000 });
      }
      if (resource === 'snapshot') return proxy(req, res, printer.snapshotSource());
      if (resource === 'timelapse') {
        const name = url.searchParams.get('name') || '';
        if (!printer.timelapseSource || !name || name.includes('..')) return json(res, 404, { error: 'Not found' });
        return proxy(req, res, printer.timelapseSource(name), { timeoutMs: 30000 });
      }
      if (resource === 'thumb') {
        const source = printer.thumbSource();
        if (source) return proxy(req, res, source);
        const own = library.thumbPath(printer.state.job && library.findByName(printer.state.job.file));
        if (own) return sendThumb(res, own);
        return json(res, 404, { error: 'No preview' });
      }
      // The picture of an alert about the running print. Later it's in the job log.
      if (resource === 'watch') return sendFailure(req, res, jobs.openJob(printer.state.id)?.id, parts[4]);
      if (resource === 'layers' && parts[4]) {
        const { id } = printer.state, job = url.searchParams.get('job');
        const next = parts[4] === 'atlas' && !jobs.openJob(id) ? nextAtlas(printer) : null;
        const file = next?.key === job ? atlasFile(next.dir)
          : parts[4] === 'atlas' ? layerPreviews.atlasPath(id, job) : layerPreviews.framePath(id, job, parts[4]);
        return file ? sendThumb(res, file) : json(res, 404, { error: 'No preview' });
      }
      if (resource === 'layers') return json(res, 200, layersOf(printer));
      // Seeing the camera isn't enough to get someone's model; the rough one shows
      // no more than the pictures of the layers.
      if (resource === 'model') {
        const { own, baked } = printer.modelSources?.() || {};
        const item = own && library.items.find((i) => i.id === own.item);
        const shown = printer.model?.();
        const source = shown === own && item && seesItem(user, item) ? own : baked;
        if (!shown || !source || shown.key !== url.searchParams.get('key')) return json(res, 404, { error: 'No model' });
        res.writeHead(200, { 'Content-Type': 'model/stl', 'Cache-Control': 'private, no-store', ...SECURITY_HEADERS });
        return void res.end(source.data);
      }
      if (resource === 'files') return json(res, 200, await printer.listFiles());
      if (resource === 'print-options') {
        const request = url.searchParams.get('request');
        const { name, known, ownerId } = request
          ? requestToPrint(user, { id: request, version: Number(url.searchParams.get('version')) })
          : { name: String(url.searchParams.get('file') || '') };
        return json(res, 200, await printOptionsWithRolls(printer, name, known, user, ownerId));
      }
      // The last start, while it's unclear whether it went through.
      if (resource === 'dispatch') {
        const row = dispatch.active(printer.state.id);
        return json(res, 200, row?.state === 'uncertain'
          ? { id: row.id, state: row.state, fileName: row.fileName, by: userName(row.actorId), at: row.sentAt ?? row.createdAt }
          : null);
      }
    }
    // Upload from the browser, for this printer only. The hub keeps a hidden copy
    // for 30 days, for its preview, its weights and to send it again.
    if (req.method === 'POST' && resource === 'upload') {
      if (!can(user, 'library:upload')) return json(res, 403, { error: 'Permission denied' });
      const folder = printerFolder(printer, url.searchParams.get('folder'));
      const item = await library.addFromStream(
        url.searchParams.get('name'),
        req,
        { ownerId: user.id, hidden: true },
        { reuse: (existing) => ownsItem(user, existing) }
      );
      // A model has to be sliced first, so it does go in the library. The page
      // asks for its project.
      if (item.kind === 'model') library.reveal(item.id);
      if (item.kind === 'model') return json(res, 200, { ok: true, model: true, file: item.name, libraryId: item.id });
      let file;
      try {
        file = await sendToPrinter(item, printer, user, folder);
      } catch (err) {
        if (item.hidden && !item.sentTo?.length && !item.sentAs?.length) library.remove(item.id);
        throw new Error(`The printer didn’t take the file: ${err.message}`);
      }
      return json(res, 200, { ok: true, file, libraryId: item.id, content: item.sha256 });
    }
    // Puts a queued request's file on the printer, for the print dialog to read.
    if (req.method === 'POST' && resource === 'request-file') {
      const asked = requestToPrint(user, await readBody(req));
      await sendRequestFile(asked, printer, (work) => dispatch.uploading(printer.state.id, work));
      return json(res, 200, { ok: true, file: asked.name });
    }
    if (req.method === 'POST' && resource === 'dispatch') {
      const { id, started: running } = await readBody(req);
      dispatch.resolve(String(id), printer.state.id, user.id, running);
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && resource === 'automation') {
      await homeActions.automation(printer.state.id, String((await readBody(req)).id), user.username);
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && resource === 'power') {
      const { action, confirm } = await readBody(req);
      const { id } = printer.state;
      const denied = () => json(res, 403, { error: 'Permission denied' });
      if (!['on', 'off', 'after-print', 'keep-on'].includes(action)) throw new Error('Unknown power action');
      if (!can(user, action === 'on' ? 'printers:power-on' : 'printers:power-off')) return denied();
      if (action === 'on') await homeActions.switch(id, true, user.username);
      else if (action === 'after-print') homeActions.schedule(id, user.id);
      else if (action === 'keep-on') homeActions.unschedule(id);
      else {
        if (homeActions.active(printer.state) && !can(user, 'printers:power-off-active')) return denied();
        await homeActions.off(id, { confirm, by: user.username });
      }
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && resource === 'watch') {
      await failureWatch.answer(printer, await readBody(req), user.id, async () => {
        notifier.acted(printer.state.id, 'resume', user.id);
        await printer.resume();
      });
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && ACTIONS[resource]) {
      const body = await readBody(req);
      if (resource === 'control') {
        const needed = Object.hasOwn(CONTROL_ACTIONS, String(body.action)) && CONTROL_ACTIONS[body.action];
        if (!needed || !can(user, needed)) return json(res, 403, { error: 'Permission denied' });
      }
      // Without a request there's no approval to check. Those may still print the queue.
      if (resource === 'print' && !body.request && !can(user, 'print:direct'))
        return json(res, 403, { error: 'You can only print approved requests from the queue. Make a request for this file first.' });
      // Checked after the last wait, against what is on the printer right now.
      if (resource === 'cancel' && !can(user, 'print:cancel', 'all')) {
        const own = ownJob(user, printer.state.id);
        if (!own) return json(res, 403, { error: 'You can only stop your own prints' });
        if (body.job !== own) return json(res, 409, { error: 'Another print is running now. Check it and try again.' });
      }
      if (['print', 'pause', 'resume'].includes(resource)) notifier.acted(printer.state.id, resource, user.id);
      await ACTIONS[resource](printer, body, user);
      return json(res, 200, { ok: true });
    }
    json(res, 404, { error: 'Not found' });
  } catch (err) {
    json(res, err.status || 400, { error: err.message });
  }
}

// A request that throws gets an error reply; it must never stop the hub.
const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    if (err.status && !res.headersSent) return json(res, err.status, { error: err.message });
    if (req.destroyed && !req.complete) return; // whoever sent it left halfway
    console.error(`${req.method} ${redactToken(req.url)} failed: ${err.stack || err}`);
    if (!res.headersSent) json(res, 500, { error: 'Something went wrong in the hub' });
    else res.destroy();
  });
});

// HUB_RESET_PASSWORD=<username> sets a new random password for that user at
// startup and prints it to the log (for a forgotten admin password). Remove the
// variable again afterwards.
async function resetFromEnv() {
  const name = process.env.HUB_RESET_PASSWORD;
  if (!name) return;
  const user = auth.users.find((u) => u.username === name.trim().toLowerCase());
  if (!user) return console.warn(`HUB_RESET_PASSWORD: no user "${name}"`);
  const pw = require('node:crypto').randomBytes(9).toString('base64url');
  await auth.updateUser(user.id, { password: pw });
  console.log(`
*** Password for "${user.username}" reset to: ${pw}
*** Sign in, change it under Account, and remove HUB_RESET_PASSWORD.
`);
}

// Everything in the library has an owner. Files from before that go to the
// first person who can manage permissions.
function adoptLibrary() {
  const admins = auth.users.filter((u) => can(u, 'permissions:manage')).sort((a, b) => a.createdAt - b.createdAt);
  if (admins.length) library.adopt(admins[0].id, (id) => !!auth.getUser(id));
  if (library.toProjects()) console.log('Library: files are in projects from now on');
}
// Replaced versions lose their file after some days, unless they're kept for good.
function purgeLibrary() {
  try {
    const removed = library.purge(printRequests.libraryInUse(), Date.now(), (id) => jobs.jobs.some((j) => j.outcome === 'printing' && j.libraryFile?.id === id));
    if (removed) console.log(`Library: removed ${removed} file(s) of versions replaced over ${hubSettings.get('versionDays')} days ago`);
  } catch (err) {
    console.error('Library cleanup failed:', err.message);
  }
}
// In case the hub stopped right after files were joined.
followVersions(library.movedVersions());
adoptLibrary();
libraryRecords.start();
purgeLibrary();
printRequests.tidyFiles();
setInterval(purgeLibrary, 6 * 3600 * 1000).unref();

// Requests from before the bell, or for reviewers added since.
for (const { id } of expenses.db.prepare("SELECT id FROM print_requests WHERE status='pending'").all())
  noted(printRequests.get(id), null);
tell(() => notifier.sweep());
checkMaintenance();
notifications.tidy();
notifications.purge();
setInterval(() => {
  notifications.wake();
  notifications.tidy();
  checkMaintenance();
  tell(() => notifier.sweep());
}, 30 * 1000).unref();
setInterval(() => {
  for (const driver of printers.values()) stepWatch(driver);
}, 1000).unref();
setTimeout(checkDisk, 60 * 1000).unref();
setInterval(checkDisk, 10 * 60 * 1000).unref();
setInterval(() => notifications.purge(), 6 * 3600 * 1000).unref();

server.listen(port, async () => {
  console.log(`Printer Guild running at http://localhost:${port}`);
  await resetFromEnv().catch((err) => console.error('Password reset failed:', err.message));
  if (auth.needsSetup())
    console.log(`
*** First run: open the hub and create the admin account with setup code ${auth.issueSetupCode()}
`);
  started = true;
  homeAssistant.start();
  if (CAMERA_TOKEN && homeAssistant.config() && !homeAssistant.config().hubUrl)
    console.warn('HA_CAMERA_TOKEN is set but the hub’s address isn’t: camera links can’t be sent to Home Assistant without it');
  if (!printers.size) console.log('No printers yet: add them in the hub under Settings → Printers.');
  for (const p of printers.values()) {
    console.log(`  - ${p.state.name} (${p.cfg.type}${p.cfg.host ? ' @ ' + p.cfg.host : ''})`);
    p.start();
  }
});

process.on('SIGINT', async () => {
  await homeAssistant.stop().catch(() => {});
  cameraRelay.stopAll();
  await Promise.all([...printers.values()].map((p) => p.stop()));
  process.exit(0);
});
