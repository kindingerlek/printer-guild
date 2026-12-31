# Development

[← Back to the README](../README.md)

## Run it locally

```bash
git clone https://github.com/kindingerlek/printer-guild.git
cd printer-guild
npm install
npm run demo                  # two simulated printers, no hardware
node test/fake-printers.js    # fake Klipper, OctoPrint and PrusaLink printers to add in Settings
npm test                      # driver and API tests
```

To try the power button, `node test/fake-home-assistant.js ad5m kobrax` runs a
pretend Home Assistant (port 8123) and MQTT broker (port 1883) with a smart plug
for each printer. Its shared webhook `/api/webhook/shared-test-webhook` also accepts the Hub’s
`printer` and `action` fields, so one webhook can control each simulated plug.
Set `SUCCESS_RATE` between `0` and `1` to simulate webhook failures (HTTP 503);
the default is `1`, so automated tests remain deterministic:

1. In **Settings → Home Assistant**, connect to `mqtt://127.0.0.1:1883`.
2. Under **Power and automations**, use the webhook
   `http://127.0.0.1:8123/api/webhook/ad5m-power-simulated` or the topic `plugs/ad5m/set`,
   and `plugs/ad5m/state` as the power state.
3. For the simulator to go offline with its plug, add
   `"plugUrl": "http://127.0.0.1:8123/plugs/ad5m"` to it in `data/printers.json`
   and restart the hub. `"bootSeconds": 30` makes it take that long to start.

`npm start` runs with your own `config.json` (created from
`config.example.json`). Slicing needs the `slicer` container:
`docker compose up -d --build` builds and runs both from source.

The Docker demo (`compose.demo.yaml`) has this simulator built in, as
`simulated-home-assistant`. The sample data below connects the Adventurer 5M to it:
turning the printer off there takes it offline, and it takes 10 seconds to start again.
Its **Workshop lights** and **Desk** buttons switch lights that both simulated cameras show.
Other names with "light" or "desk" do the same, and the rest are only logged.
`docker compose -f compose.demo.yaml logs simulated-home-assistant` shows what the
buttons did.

### Try failure detection

The Docker demo has a pretend detector, `simulated-detector`, that sees what you tell it to. It
takes a picture every 2 seconds instead of 10, so the first alert can come after a minute. Turn
failure detection on for a simulated printer with a print running, wait a minute, then choose
`suspect`, `failure` or `none`:

```bash
docker compose -f compose.demo.yaml exec simulated-detector wget -qO- http://127.0.0.1:3333/level/failure
```

Without Docker, run `node test/fake-detector.js` and start the hub with
`DETECTOR_URL=http://127.0.0.1:3333`. `detectorIntervalMs` in the config file sets the pace. Leave it
out for real printers: the limits in `lib/failure-watch.js` are for a picture every 10 seconds.

### Fill the Docker demo with sample data

```bash
npm ci
npm run seed -- --yes --project printer-guild
```

This **deletes everything** in that demo, including its Spoolman, and tells the
same story in it again. `--project` is the demo's name in `docker compose ls`.
Worktrees that share its Spoolman lose that data too. For a separate demo, use a
new name and free ports:

```bash
HUB_DEMO_PORT=3004 SPOOLMAN_DEMO_PORT=7913 npm run seed -- --yes --project my-demo
```

Every run gives the same people, events, values and times of day; only the dates
move, so that the story ends the day before it runs. [What happens in the
demo](demo-story.md) lists each event in order.

#### Demo accounts

| Username | Name | Role | Shares costs | Password |
| --- | --- | --- | --- | --- |
| `admin` | Workshop Admin | Admin | Yes | `123456` |
| `alice.carter` | Alice Carter | Operator | Yes | `123456` |
| `ben.walker` | Ben Walker | Operator | Yes | `123456` |
| `chloe.morgan` | Chloe Morgan | Member | Yes | `123456` |
| `daniel.reed` | Daniel Reed | Member, Kobra X only | No | `123456` |
| `emma.stone` | Emma Stone | Viewer | No | `123456` |

These passwords are public, so keep the demo on your own machine or network.

The story is `scripts/demo-seed/story.feature`, written in
[Gherkin](https://cucumber.io/docs/gherkin/reference/): each scenario is a chapter
that carries on from the one before. To change what happens, edit it there. A
sentence the story doesn't know yet needs a step in `scripts/demo-seed/steps/`.
Cucumber runs it through the hub's API, without a browser, and writes
`demo-story.md` from it. The seed checks that every step exists before it deletes
anything, and prints a fingerprint of the data: two runs on the same day must give
the same one. Across days it can differ, as monthly installments fall 28 to 31 days
apart.
Only one thing is written straight to a database, as no API can: when Spoolman
registered each roll.

## How it works

- `server.js` polls or subscribes to each printer and pushes changes to the
  browser over Server-Sent Events (`/api/events`).
- Camera and thumbnail traffic goes through the server
  (`/api/printers/:id/camera`), so the browser only ever talks to port 3000.
- Printers are stored in `data/printers.json` and edited in Settings; each
  runs a driver from `drivers/`, one file per printer type.
- **Adding a printer type:** extend `PrinterDriver` (`drivers/base.js`), give
  the class a `static meta` (label, help and the setup form's fields), and add
  it to `DRIVERS` in `server.js`. The Settings form, secret handling and
  connection test then work without other changes. `drivers/moonraker.js` is a
  compact example, and `test/fake-printers.js` shows how to test against a
  fake API.

API (needs a session cookie from `POST /api/auth/login`): `GET /api/printers`, `GET /api/printers/:id/files`,
`POST /api/printers/:id/{pause|resume|cancel}`,
`POST /api/printers/:id/light {"on":true}`, `POST /api/printers/:id/print {"file":"x.gcode"}`.

## Tests and CI

- `npm test` runs the drivers against fake printer APIs (`test/fake-printers.js`)
  and the printer-setup API against a real hub process. It runs on every push
  ([tests](../.github/workflows/ci.yml)).
- Changes to `slicer/` are checked by
  [slicer-build](../.github/workflows/slicer-build.yml): it builds the slicer
  image, runs its self-test, and slices real STEP files for several printers.

## Releases

1. Bump `version` and `released` in `package.json` (the version shows in
   the app's status bar), and move the changes in [CHANGELOG.md](../CHANGELOG.md) from
   **Unreleased** to a heading such as `## 0.11.0 — 2026-10-31`. Without it the release stops.
2. Push a tag such as `v0.11.0`, or `v0.11.0-1`, which uses the notes of 0.11.0 unless
   it has its own.

The [release](../.github/workflows/release.yml) workflow runs the tests,
publishes `ghcr.io/kindingerlek/printer-guild` (amd64 + arm64) and
`printer-guild-slicer` (amd64), then runs `install.sh` on a clean machine
against the new images. If all that works, it creates the GitHub release with that part of
the changelog. To see the text first, run `node scripts/release-notes.js v0.11.0`.

## Record the G-code preview on a phone

Build with `HUB_DEV_TOOLS=1` (`HUB_DEV_TOOLS=1 npm run build:frontend`, or the build
argument of the same name with Docker) and run the hub in development
(`NODE_ENV=development`). Sign in, open the hub with `?perf=1` in the address, as in
`http://192.168.1.20:3000/?perf=1#library`, and preview a file. A recorder shows below
it, and compares a few ways to draw. **Record** does the rest: it turns, moves and
zooms the print, waits for its details, and goes through the layers and along one, the
same in each, so that only the way to draw changes.

Each recording has the times of frames, drawings and touches, the routine's steps, and
how much was drawn.
It has no file names, and has the GPU and browser only if the person ticks that. The
last 40 are in `perf/` in the hub's data folder. Other builds don't have the recorder's
code, and other hubs refuse recordings.
