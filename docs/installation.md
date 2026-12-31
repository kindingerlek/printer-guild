# Installation

[← Back to the README](../README.md)

Printer Guild runs in Docker on any always-on machine on the same network as
your printers: a home server, a NAS, a mini PC or a Raspberry Pi.

- [Before you start](#before-you-start)
- [Option 1: the installer](#option-1-the-installer-linux-macos-nas-raspberry-pi)
- [Option 2: Docker Compose](#option-2-docker-compose)
- [Option 3: one `docker run`](#option-3-one-docker-run-no-slicer)
- [Option 4: build from source](#option-4-build-from-source)
- [Windows](#windows-docker-desktop)
- [Portainer, Unraid, TrueNAS, Dockhand and other Docker UIs](#portainer-unraid-truenas-dockhand-and-other-docker-uis)
- [Raspberry Pi and other ARM machines](#raspberry-pi-and-other-arm-machines)
- [First sign-in](#first-sign-in)
- [Moving from Printer Hub](#moving-from-printer-hub)
- [Updating](#updating), [backups](#backups) and [uninstalling](#uninstalling)
- [Failure detection](#failure-detection)
- [HTTPS and remote access](#https-and-remote-access)
- [Settings reference](#settings-reference)

Setting up with an AI coding agent? Point it at [AGENTS.md](../AGENTS.md).

## Before you start

- **Docker** with the Compose plugin
  ([install guide](https://docs.docker.com/engine/install/)). Check with
  `docker compose version`.
- About **6 GB** of free disk space (the images take 2.6 GB, the rest is for your
  print files and timelapses).
- **2 GB of RAM.** With 1 GB everything works except [failure
  detection](#failure-detection), which has to be left out. The installer does that by itself.
- The machine must be able to reach your printers' IP addresses. Give each
  printer a fixed address (a DHCP reservation in your router).

## Option 1: the installer (Linux, macOS, NAS, Raspberry Pi)

```bash
curl -fsSL https://raw.githubusercontent.com/kindingerlek/printer-guild/main/install.sh | sh
```

It checks Docker, puts the compose file in `~/printer-guild`, starts the
containers, waits until the hub is up, and prints the address and your
one-time setup code. On ARM machines it leaves the slicer out (see
[below](#raspberry-pi-and-other-arm-machines)), and with less than 2 GB of memory
it leaves [failure detection](#failure-detection) out. Re-run it any time to update.

You can [read the script](../install.sh) first. To choose the folder or port:

```bash
curl -fsSL https://raw.githubusercontent.com/kindingerlek/printer-guild/main/install.sh | PRINTER_GUILD_DIR=/opt/printer-guild HUB_PORT=8080 sh
```

## Option 2: Docker Compose

```bash
mkdir printer-guild && cd printer-guild
curl -fsSLO https://raw.githubusercontent.com/kindingerlek/printer-guild/main/deploy/docker-compose.yml
docker compose up -d
```

The [compose file](../deploy/docker-compose.yml) runs three containers:

| Container | Image | What it does |
| --- | --- | --- |
| `printer-guild` | `ghcr.io/kindingerlek/printer-guild` | The web app, on port 3000 |
| `printer-guild-slicer` | `ghcr.io/kindingerlek/printer-guild-slicer` | OrcaSlicer, for slicing models (only reachable by the hub) |
| `printer-guild-detector` | `ghcr.io/thespaghettidetective/obico-ml-api-cpu` | Looks for failed prints in camera pictures (only reachable by the hub) |

**Less than 2 GB of memory?** Leave the detector out, as [described
below](#failure-detection), or the machine may run out.

The first two keep their data in the `printer-guild-data` volume; the detector keeps nothing. Put settings in a `.env`
file next to the compose file:

```bash
HUB_PORT=3000          # port on this machine
TZ=Europe/London       # your time zone, for the job log
HUB_VERSION=0.24.0     # pin a release instead of "latest" (optional)
```

## Option 3: one `docker run` (no slicer)

Just the hub, without failure detection or slicing (you can still upload G-code sliced on your
computer):

```bash
docker run -d --name printer-guild --restart unless-stopped -p 3000:3000 -v printer-guild-data:/data ghcr.io/kindingerlek/printer-guild:latest
```

## Option 4: build from source

For running unreleased changes, or if you'd rather not use the published images:

```bash
git clone https://github.com/kindingerlek/printer-guild.git
cd printer-guild
docker compose up -d --build
```

This uses the root [`compose.yaml`](../compose.yaml). The first build takes
about 3 minutes on a fast machine, and longer on a small one. It needs about
5 GB of free disk space. To update,
`git pull && docker compose up -d --build`. Settings go in a `.env` file in the
same folder, as in Option 2, except `HUB_VERSION`.

## Windows (Docker Desktop)

Install [Docker Desktop](https://www.docker.com/products/docker-desktop/),
then in PowerShell:

```powershell
mkdir printer-guild; cd printer-guild
curl.exe -fsSLO https://raw.githubusercontent.com/kindingerlek/printer-guild/main/deploy/docker-compose.yml
docker compose up -d
docker logs printer-guild 2>&1 | Select-String "setup code" | Select-Object -Last 1
```

## Portainer, Unraid, TrueNAS, Dockhand and other Docker UIs

Create a **stack** (or "compose project") and paste the contents of
[`deploy/docker-compose.yml`](../deploy/docker-compose.yml). Set `HUB_PORT` and
`TZ` as stack environment variables if you want to change them.

To build from source instead (e.g. to run unreleased changes), point a Git
stack at this repository and its root [`compose.yaml`](../compose.yaml). The
first build takes about 3 minutes on a fast machine. Its volume name starts with the stack's name,
so the backup commands below work on it unchanged, but `docker volume rm` needs
the name from `docker volume ls`.

### Update alerts in Dockhand

Dockhand spots an update by comparing the image a container runs with the one in
its registry, so it needs the published images. A stack that builds from source
runs a local image, and Dockhand can't check that one.

1. Create a Git stack from this repository with the compose file path
   `deploy/docker-compose.yml`, and leave **Build images on deploy** off.
   **Check for updates** on the Compose stacks page then flags a new release.
2. To check on a schedule, turn it on in **Settings → Environments → (edit) →
   Updates**. It can notify you or update by itself.
3. Apply an update by redeploying the stack with **Re-pull images** on, or from
   the update arrow.

Already running a stack that builds from source? Change that stack's compose file
path and turn the build off. **Before you redeploy,** set these stack environment
variables, or the hub starts empty on a new volume:

- `HUB_VOLUME`: the name of your current volume, from `docker volume ls` or
  Dockhand's Volumes page. It's usually `<stack name>_printer-hub-data`.
- `HUB_PORT`: the port you use now, if it isn't 3000.

## Raspberry Pi and other ARM machines

The hub image is built for ARM (64-bit), but OrcaSlicer only publishes x86-64
Linux builds, so that slicer can't run there. The installer handles this for
you. With Compose, delete the `slicer` service and the `SLICER_DEFAULT_URL` line from
the compose file. To slice in the hub, add [PancakeSlicer](#pancakeslicer). Without it,
print files you sliced on your computer can be uploaded, sent and started as usual.

## PancakeSlicer

An optional slicer that also runs on ARM. In the install folder:

```bash
docker compose --profile pancake up -d
```

Then choose it under **Settings → Slicer connection**, with `http://pancakeslicer:6868`
as the address and `http://<this machine>:6868` for browsers. See
[Choosing the slicer](using.md#choosing-the-slicer).

In `.env`: `PANCAKE_TOKEN` makes it ask for a token (without one, anyone on your network
can use it), `PANCAKE_PORT` changes the port, `PANCAKE_HOSTS` lists names it's opened by
besides IP addresses, separated by commas, and `PANCAKE_MEMORY` limits its memory
(8 GB by default). Don't open it to the internet.

## Spoolman

The spools, and the filament costs of a print, come from
[Spoolman](https://github.com/Donkie/Spoolman), which you install separately. Add its
address to `.env` in the install folder, or to your stack's variables:

```bash
SPOOLMAN_URL=http://192.168.1.10:7912
```

Then run `docker compose up -d` there. Use the machine's address even if Spoolman runs on
the same one: inside the container, `localhost` is the hub itself. Leave out `/api/v1`.

Finished prints are subtracted from their spools automatically. If something else, such as
Moonraker, already does that, add `SPOOLMAN_AUTO_RECORD=false`.

With `docker run`, pass each one with `-e`, such as `-e SPOOLMAN_URL=http://192.168.1.10:7912`.

## First sign-in

1. Open `http://<the machine's IP>:3000`.
2. Enter the **setup code** to create the admin account. The installer prints
   it; otherwise run:
   ```bash
   docker logs printer-guild 2>&1 | grep "setup code" | tail -n 1
   ```
   Restarting the hub before you've used the code makes a new one, so use the
   last one the log shows.
3. Click **Add a printer**. Pick the type, enter what it asks for (each type's
   settings are explained on the form and in [Printers](printers.md)), click
   **Test connection**, then **Save**. Repeat for each printer.
4. Choose each printer's options under **Settings → Printers**: timelapse
   recording (on by default when the printer has a camera), the camera crop,
   and which slicer profile it uses.

Add more people under **Settings → Users** (admin, operator or watch-only
viewer); see [Users and security](users-and-security.md).

## Moving from Printer Hub

Printer Guild is a fork of [Printer Hub](https://github.com/Shawman511/printer-hub)
and can go on with its accounts, printers, library and history. Its containers and
volume have other names, so it has to be told where the data is. **Never run both at
the same time:** they would share the port, the data and the printers.

1. Find the volume. It's the name of the one mounted at `/data`:
   ```bash
   docker inspect printer-hub --format '{{range .Mounts}}{{.Name}} {{.Destination}}{{"\n"}}{{end}}'
   ```
2. Back it up. This is the only way back, because the new version may change the data:
   ```bash
   docker stop printer-hub
   docker run --rm --volumes-from printer-hub -v "$PWD":/backup alpine tar czf /backup/printer-hub-backup.tgz -C /data .
   ```
3. Remove the old containers, from their folder. This keeps the volume; don't add `-v`:
   ```bash
   docker compose down
   ```
   Started with `docker run`? Use `docker rm printer-hub`.
4. Install Printer Guild with that volume's name:
   ```bash
   curl -fsSL https://raw.githubusercontent.com/kindingerlek/printer-guild/main/install.sh | HUB_VOLUME=printer-hub-data sh
   ```
   With Compose or a Docker UI, set `HUB_VOLUME` in `.env` or the stack's variables
   instead. **Without it the hub starts empty**, with your data still in the old volume.
5. Copy your other settings from the old `.env`, such as `HUB_PORT`. In override files
   of your own, rename the `printer-hub` service to `printer-guild`.

Home Assistant devices and automations go on working: their names in MQTT are the same.
PancakeSlicer, if you use it, starts with a new volume of its own.

## Updating

- Installer: run it again.
- Compose: `docker compose pull && docker compose up -d`
- `docker run`: `docker pull ghcr.io/kindingerlek/printer-guild:latest`, then
  remove and re-create the container with the same command.

Your accounts, printers, library and job log are kept (they're in the volume).
The version is shown in the app's status bar, with a link to its release; [CHANGELOG.md](../CHANGELOG.md)
lists what changed.

## Backups

Everything is in the `printer-guild-data` volume (`/data` in the containers):
`printers.json`, `auth.json`, `jobs.json`, `spools.json`, the database `kobra-x.sqlite`,
`library/` and `request-files/`. To back it up:

```bash
docker run --rm --volumes-from printer-guild -v "$PWD":/backup alpine tar czf /backup/printer-guild-backup.tgz -C /data .
```

To restore, from the folder with the compose file and the archive:

```bash
docker compose stop
docker run --rm --volumes-from printer-guild -v "$PWD":/backup alpine sh -c 'rm -rf /data/* && tar xzf /backup/printer-guild-backup.tgz -C /data'
docker compose start
```

## Uninstalling

From the folder with the compose file (`~/printer-guild` if you used the installer):

```bash
docker compose down
```

That keeps your data. To delete all of it too, including the downloaded images:

```bash
docker compose down -v --rmi all
```

For Option 3, `docker rm -f printer-guild` and `docker volume rm printer-guild-data`.

## Failure detection

The hub can watch a printer's camera for failed prints
([how to use it](using.md#failure-detection)). The pictures are read by the detector of the
[Obico](https://github.com/TheSpaghettiDetective/obico-server/tree/release/ml_api) project, in a
container of its own. It needs no account or internet connection, and the pictures stay on your
machine. It isn't open to your network either: only the hub reaches it.

It takes a download of about 350 MB, 1 GB of disk, and **about 400 MB of memory all the time**,
even with no printer watched.

**To leave it out**, for example with less than 2 GB of memory:

- **With the installer:** nothing to do. It checks the memory each time it runs, says so if it
  leaves the detector out, and adds it once there is enough.
- **With Docker Compose, Portainer and others:** delete the `detector` service from the compose
  file and set `DETECTOR_URL=` (empty) in `.env` or in the stack's variables. Then run
  `docker compose up -d --remove-orphans`.

**To run it on another machine**, or with a hub started by `docker run`, start the image there
with port 3333 open to the hub only, and set two variables on the hub's container:
`DETECTOR_URL`, such as `http://192.168.1.20:3333`, and `DETECTOR_HUB_URL`, the hub's address as
that machine reaches it, such as `http://192.168.1.10:3000`. The detector fetches each picture from there.

## HTTPS and remote access

Keep the hub on your home network. To use it from outside, use a VPN such as
WireGuard or Tailscale rather than opening a port.

Behind a reverse proxy (Caddy, Nginx Proxy Manager, Traefik), proxy to port
3000, keep Server-Sent Events unbuffered (needed for live updates), and set
`TRUST_PROXY=true` on the hub so failed sign-ins are counted per real client.
The session cookie is marked Secure automatically when the proxy sends
`X-Forwarded-Proto: https`.

The hub limits what it accepts. Set the same limits on the proxy, so larger uploads
stop there: 512 MB for library files, and 100 MB for the file of a print request, unless you
[changed them](#limits-and-retention). A lower limit blocks valid files; Nginx's default is 1 MB.

Caddy:

```
hub.example.com {
	@requests path /api/print-requests /api/print-requests/*
	@others not path /api/print-requests /api/print-requests/*
	request_body @requests {
		max_size 110MiB
	}
	request_body @others {
		max_size 520MiB
	}
	reverse_proxy 127.0.0.1:3000
}
```

Nginx, inside `server`, next to your other proxy settings:

```nginx
client_max_body_size 520m;
location /api/print-requests {
    client_max_body_size 110m;
    proxy_pass http://127.0.0.1:3000;
    # Repeat the proxy_set_header lines of "location /" here if they are set there.
}
```

## Settings reference

Environment variables for the `printer-guild` container:

| Variable | Default | |
| --- | --- | --- |
| `HUB_VOLUME` | `printer-guild-data` | In the compose files, not in the container: the volume with the data |
| `HUB_MEMORY` | `2g` | In the compose files, not in the container: the most memory the hub can use. With `docker run`, use `--memory 2g` |
| `TZ` | `UTC` | Time zone for the job log |
| `PUSH_PROMPT` | `true` | `false` stops the hub from offering push notifications the first time each browser opens it. They can still be turned on under **Account** |
| `SLICER_DEFAULT_URL` | `http://slicer:8080` in the compose file | The hub's OrcaSlicer container, used until another slicer is chosen in the app |
| `SLICER_URL` | | Fixes the OrcaSlicer container's address, so it can't be changed in the app |
| `TRUST_PROXY` | `false` | Read the client address from `X-Forwarded-For`. `true` for one reverse proxy, or how many there are, such as `2` |
| `SLICER_MEMORY` | `8g` | In the compose files, not in the container: the most memory the OrcaSlicer container can use |
| `DETECTOR_URL` | `http://detector:3333` in the compose files | The failure detector's address. Empty for none |
| `DETECTOR_HUB_URL` | `http://printer-guild:3000` in the compose files | The hub's address as the detector reaches it |
| `DETECTOR_MEMORY`, `DETECTOR_VERSION` | `1g`, `2026.12.28` | In the compose files, not in the container: the most memory the detector can use, and its version |
| `HUB_RESET_PASSWORD` | | A username: sets a new random password for it at startup (shown in the log). Remove afterwards |
| `PORT` | `3000` | Port inside the container |
| `DATA_DIR` | `/data` | Where data is stored |
| `HA_MQTT_URL`, `HA_CAMERA_TOKEN` and other `HA_*` | | Home Assistant over MQTT and camera links, off by default. All but the camera token can be set in the app instead. See [Home Assistant](home-assistant.md) |

### Limits and retention

Set these in the app, under **Settings → General**, or with a variable, which fixes the
value so it can't be changed in the app. All are whole numbers:

| Variable | Default | |
| --- | --- | --- |
| `VERSION_RETENTION_DAYS` | `30` | Days a replaced library version keeps its file. `0` keeps it for good |
| `NOTIFICATION_RETENTION_DAYS` | `90` | Days old notifications stay in the history. `0` keeps them for good |
| `SESSION_DAYS` | `30` | Days people stay signed in, from 1 to 400. Counts from the next sign-in |
| `MAX_UPLOAD_MB` | `512` | Largest file in the library, up to 2000 |
| `MAX_REQUEST_MB` | `100` | Largest file in a print request, up to 2000 |

If a number of days isn't valid, nothing is deleted until it's fixed, and the log says so.
Larger files need more memory (`HUB_MEMORY`) and, behind a reverse proxy, a higher limit there.

Printers themselves are set up in the app. For scripted setups, mount a JSON
file and point `CONFIG_PATH` at it. Printers listed there are imported once, on
the very first start (after that, `data/printers.json` and the Settings page
take over):

```json
{
  "pollIntervalMs": 3000,
  "printers": [
    { "id": "voron", "name": "Voron 2.4", "type": "moonraker", "host": "192.168.1.60" },
    { "id": "ender", "name": "Ender 3", "type": "octoprint", "host": "octopi.local", "apiKey": "${OCTOPRINT_KEY}" }
  ]
}
```

`type` is one of `moonraker`, `octoprint`, `prusalink`, `flashforge`,
`anycubic` or `mock`, followed by that type's settings. `"${NAME}"` is replaced
by the environment variable `NAME`. `pollIntervalMs` sets how often printers
are asked for their status.
