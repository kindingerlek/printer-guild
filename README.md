<p align="center">
  <img src="docs/logo.svg" alt="" width="88">
</p>

<h1 align="center">Printer Guild</h1>

<p align="center">
  <strong>Self-hosted 3D printing for groups that share printers, filament and costs.</strong><br>
  On your own network, no vendor cloud.
</p>

<p align="center">
  <em>A <a href="#about-this-fork">fork</a> of <a href="https://github.com/Shawman511/printer-hub">Printer Hub</a> by Shawman511.</em>
</p>

<p align="center">
  <a href="https://github.com/kindingerlek/printer-guild/actions/workflows/ci.yml"><img src="https://github.com/kindingerlek/printer-guild/actions/workflows/ci.yml/badge.svg" alt="Tests"></a>
  <a href="https://github.com/kindingerlek/printer-guild/releases"><img src="https://img.shields.io/github/v/release/kindingerlek/printer-guild?label=release" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#about-this-fork">About this fork</a> ·
  <a href="#install-in-one-minute">Install</a> ·
  <a href="#supported-printers">Printers</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#documentation">Docs</a>
</p>

![Printer Guild dashboard with one printer printing and one ready to print](docs/screenshots/dashboard.png)

Printer Guild connects straight to your **Klipper**, **OctoPrint**, **Prusa**,
**FlashForge** and **Anycubic** printers over your own network. A family, a club or
a few friends can share them: everyone asks for prints, the filament has an owner,
and the hub works out who owes what.

## About this fork

**Printer Guild is a fork of [Printer Hub](https://github.com/Shawman511/printer-hub)
by Shawman511.** The printer drivers, live dashboard, OrcaSlicer integration,
timelapses and job log come from there, and this project wouldn't exist without
them. It's based on Printer Hub 0.26.0, keeps the same MIT license, and is maintained
separately: please report problems with Printer Guild
[here](https://github.com/kindingerlek/printer-guild/issues), not to the original.

Printer Hub is about the printers. Printer Guild adds the people who share them.

| Use | If |
| --- | --- |
| [**Printer Hub**](https://github.com/Shawman511/printer-hub) | You want a dashboard for your own printers. It's the original, and simpler |
| **Printer Guild** | Several people share the printers, and you want requests, a queue, permissions and split costs |

Already on Printer Hub? You can
[move and keep your data](docs/installation.md#moving-from-printer-hub).

## Highlights

What Printer Guild adds:

### Requests and print queue

People send a file and say what they need. Someone reviews it, sees what it should
cost, and approves it into a queue that can be reordered by dragging. Each person
follows their own requests, from review to print.

![Request review](docs/screenshots/requests.png)

### User permissions

Four profiles to start from (admin, operator, member and viewer) and 47 permissions to
adjust for each person, also limited to some of the printers. Whoever can use the library
has one of their own, private until they share a file or folder, with an optional size limit.

![Users with their profile, permissions and whether they are partners](docs/screenshots/users.png)

### Partners and shared costs

Mark who is a partner and what share of each printer they own. Parts, maintenance and
other expenses are split by those shares. Payments are recorded, shares can be
transferred, and the statement works out who should pay whom.

![A printer's owners with their shares, and its costs](docs/screenshots/partners.png)

### Spools

Filament comes from [Spoolman](https://github.com/Donkie/Spoolman)
([how to connect it](docs/installation.md#spoolman)): what's left on each
roll, where it is and who bought it. A roll can belong to several partners. When a print
is closed, whoever it was for is charged for the filament they used of other people's.

![Spools by filament, with what is left on each](docs/screenshots/spools.png)

### And also

- **Maintenance:** plans per printer by date or printing hours, with parts, costs, photos and receipts
- **Failure detection:** watches the camera for spaghetti, then notifies you or pauses the print. It runs on your machine, with [Obico](https://github.com/TheSpaghettiDetective/obico-server/tree/release/ml_api)'s detector
- **Notifications:** a bell in the hub and push on your phone or computer, chosen event by event
- **A library that works like a file explorer:** folders, drag and drop, versions, sharing, search that forgives typos
- **PancakeSlicer:** slice with it instead of OrcaSlicer, also on ARM machines
- **G-code player and camera timeline:** follow a print layer by layer
- **Power and automations:** turn a printer's smart plug on and off through Home Assistant
- **Made for phones too:** its own layout, and it can be added to the home screen
- **Themes, density and language:** Catppuccin light and dark by default, seven more themes, compact or comfortable, in English and Brazilian Portuguese
- **New frontend in React and TypeScript:** the pages were rewritten with shared components and one [design guide](docs/design-patterns.md)

### From Printer Hub

- **Live status and cameras:** progress, layers, time left, temperatures, and what a printer is getting ready to print. Crop each camera to just the build plate
- **Full control:** pause, resume, cancel, jog, home, temperatures, fans, speed and lights
- **Built-in slicer:** drop in an STL, 3MF or STEP file, slice it with OrcaSlicer's profile for your printer, and print
- **Timelapses:** every print recorded from the camera as a short video, cropped to the build plate
- **Job log:** every print recorded automatically, which printer made it, totals per item and CSV export
- **Home Assistant:** each printer shows up as a device over MQTT, with status, progress, temperatures, time left and live cameras. Off until you turn it on

## Install in one minute

You need a computer that's always on and on the same network as your printers
(home server, NAS, mini PC or Raspberry Pi) with
[Docker](https://docs.docker.com/engine/install/) installed. Then run:

```bash
curl -fsSL https://raw.githubusercontent.com/kindingerlek/printer-guild/main/install.sh | sh
```

The installer starts Printer Guild and prints its address and a one-time setup
code. Open the address, enter the code to create your admin account, and click
**Add a printer**. The form asks for what your type of printer needs and tests
the connection before you save. Timelapses and the camera crop are per printer,
under **Settings → Printers**.

<details>
<summary><strong>Prefer Docker Compose?</strong></summary>

```bash
mkdir printer-guild && cd printer-guild
curl -fsSLO https://raw.githubusercontent.com/kindingerlek/printer-guild/main/deploy/docker-compose.yml
docker compose up -d
docker logs printer-guild 2>&1 | grep "setup code" | tail -n 1
```

Then open `http://<this machine's IP>:3000`.
</details>

<details>
<summary><strong>Just one container (no slicer)?</strong></summary>

```bash
docker run -d --name printer-guild --restart unless-stopped -p 3000:3000 -v printer-guild-data:/data ghcr.io/kindingerlek/printer-guild:latest
```
</details>

<details>
<summary><strong>Build from source?</strong></summary>

```bash
git clone https://github.com/kindingerlek/printer-guild.git
cd printer-guild
docker compose up -d --build
docker logs printer-guild 2>&1 | grep "setup code" | tail -n 1
```

The first build takes about 3 minutes on a fast machine, and longer on a small one.
</details>

<details>
<summary><strong>Windows, Portainer, Unraid, TrueNAS, Raspberry Pi…</strong></summary>

See the [installation guide](docs/installation.md): Docker Desktop on Windows,
stacks in Docker UIs, ARM machines (everything but slicing works), updates,
backups, HTTPS and all settings.
</details>

<details>
<summary><strong>Setting it up with an AI coding agent?</strong></summary>

Give Claude Code, or any agent that can run commands on the machine, this prompt:

> Install Printer Guild on this machine by following
> https://github.com/kindingerlek/printer-guild/blob/main/AGENTS.md

[AGENTS.md](AGENTS.md) has the exact commands, how to check each step, and what
the agent has to ask you before doing.
</details>

**Update** by running the installer again (or `docker compose pull && docker compose up -d`).
Your printers, accounts and history are kept.

## Supported printers

| Add it as | Works with | Live status & control | Start prints | Camera |
| --- | --- | :---: | :---: | :---: |
| **Klipper (Moonraker)** | Voron, Creality K1 / Sonic Pad, Elegoo Neptune 4, Sovol, Qidi, RatRig and other Klipper printers | ✓ | ✓ | ✓ |
| **OctoPrint** | Any printer running through OctoPrint / OctoPi: Creality Ender, Prusa MK3, most Marlin printers | ✓ | ✓ | ✓ |
| **Prusa (PrusaLink)** | Prusa MK4/S, MK3.9, XL, MINI+, Core One | ✓ ¹ | ✓ | ² |
| **FlashForge** | Adventurer 5M / 5M Pro (LAN-only mode) | ✓ | ✓ | ✓ |
| **Anycubic** | Kobra X / Kobra 3 / S1 (LAN Mode, incl. ACE multi-color) | ✓ | ✓ | ✓ |

¹ Pause, resume and cancel; PrusaLink has no manual-control API. ² Prusa
printers have no local camera stream, but you can add any MJPEG camera URL.

Slicing covers about **1,000 printer profiles from 64 brands** (everything
OrcaSlicer ships), and generic Klipper/Marlin profiles for anything else.
[What to enter for each printer type →](docs/printers.md)

> **Tested how?** The drivers come from Printer Hub, whose author runs FlashForge
> and Anycubic printers on it. The Klipper, OctoPrint and PrusaLink drivers follow
> those projects' published APIs and are tested against simulated printers, but not
> on every real model. Tried it on yours? Please
> [say how it went](https://github.com/kindingerlek/printer-guild/issues/new/choose).
> Bambu Lab support isn't there yet.

## Requirements

**To run it, you only need Docker.** You don't install any drivers on your
computer: there's no USB or serial connection, and everything talks to the
printers over your network. The Docker images already contain everything else.

| You need | Details |
| --- | --- |
| [Docker Engine](https://docs.docker.com/engine/install/) with the Compose plugin | Docker Desktop on Windows or macOS |
| 2 GB of RAM and about 6 GB of free disk | The images take 2.6 GB; the rest is for print files and timelapses. 1 GB of RAM is enough [without failure detection](docs/installation.md#failure-detection) |
| x86-64 or 64-bit ARM | Slicing needs x86-64. On ARM everything else works |
| A network route to each printer | Same network, with a fixed address for each printer |

**On each printer.** Nothing gets installed on the printer, apart from what its
type already needs:

| Printer type | Set up on the printer | How the hub connects |
| --- | --- | --- |
| Klipper | Moonraker running, which most Klipper setups already have | HTTP, port 7125 |
| OctoPrint | OctoPrint running, and an API key | HTTP, port 80 unless you give another |
| Prusa | PrusaLink on, and its password | HTTP, port 80 unless you give another |
| FlashForge | LAN-only mode on, with the serial number and check code | HTTP on port 8898; TCP on port 8899 with no check code |
| Anycubic | LAN Mode on | HTTP on port 18910, then MQTT over TLS on port 9883 |

A firewall between the hub and a printer has to allow these ports. The drivers
are part of the hub, in [`drivers/`](drivers).

<details>
<summary><strong>What's inside the images</strong></summary>

You don't install any of this unless you run from source.

| Image | Includes |
| --- | --- |
| `printer-guild` | Node.js 22 on Alpine, FFmpeg for timelapses, and npm packages, mainly [React](https://www.npmjs.com/package/react) for the pages, [mqtt](https://www.npmjs.com/package/mqtt) for Anycubic printers and Home Assistant, [mpegts.js](https://www.npmjs.com/package/mpegts.js) for live video and [three](https://www.npmjs.com/package/three) for the 3D preview |
| `printer-guild-slicer` | Ubuntu 24.04, [OrcaSlicer](https://github.com/SoftFever/OrcaSlicer) 2.4.2 and the libraries it needs, and OpenCASCADE for STEP files |
| `obico-ml-api-cpu` | Obico's own image of its failure detector, used as it is |

**Running from source without Docker** needs Node.js 22, `npm install`, and
FFmpeg for timelapses. Slicing needs OrcaSlicer as well. See the
[development guide](docs/development.md).
</details>

## Screenshots

More are under [Highlights](#highlights).

| | |
| --- | --- |
| ![Print queue](docs/screenshots/queue.png) | ![Statement](docs/screenshots/statement.png) |
| **Print queue:** what was approved, in order | **Statement:** who owes whom, and why |
| ![Control panel](docs/screenshots/control.png) | ![Library](docs/screenshots/library.png) |
| **Control panel:** camera, motion, temperatures, fans, filament | **Library:** folders, sharing, sending to printers |
| ![Job log](docs/screenshots/jobs.png) | ![Request review in the light theme](docs/screenshots/light.png) |
| **Job log:** every print, outcome, items and filament | **Light or dark,** following your device |

<p align="center"><img src="docs/screenshots/mobile.png" alt="Printer Guild on a phone" width="280"><br><em>Works on your phone too.</em></p>

## Documentation

| | |
| --- | --- |
| [Installation](docs/installation.md) | All install options, moving from Printer Hub, Raspberry Pi, updating, backups, HTTPS, settings |
| [Printers](docs/printers.md) | What to enter for each printer type, and what each supports |
| [Using Printer Guild](docs/using.md) | Control panel, library, slicing, requests, print queue, costs, job log, maintenance, notifications |
| [Home Assistant](docs/home-assistant.md) | Printers as Home Assistant devices over MQTT, optional pause/resume/cancel buttons |
| [Users and security](docs/users-and-security.md) | Accounts and roles, sessions, password reset |
| [Troubleshooting](docs/troubleshooting.md) | Printers that won't connect, cameras, slicing, Docker |
| [Development](docs/development.md) | Running from source, tests, adding a printer type, releases |

## Contributing

Bug reports, printer reports and pull requests are welcome; see
[Development](docs/development.md) to get started. Adding support for a new
printer type is a single file. Security problems:
[SECURITY.md](SECURITY.md). Changes per version: [CHANGELOG.md](CHANGELOG.md).

## Disclaimer

Printer Guild controls real heaters and motors. Don't leave printers
unattended because the hub says a print is going well, and stay within
your printer's own limits. It talks to the printers' local APIs, some of which
their makers don't document, so a firmware update can change or break things.

This is an independent project. It isn't affiliated with or endorsed by
Klipper, OctoPrint, Prusa Research, FlashForge, Anycubic, Obico or the
OrcaSlicer project. Product names are trademarks of their owners.

## License

[MIT](LICENSE), as is [Printer Hub](https://github.com/Shawman511/printer-hub), which this project is a fork of. The licenses of the libraries in the browser app are at
`/build/licenses.txt` on your hub, and the Guild theme's fonts, Metamorphous and Alegreya Sans, are under the
[SIL Open Font License](public/themes/guild/OFL.txt). The slicer image downloads [OrcaSlicer](https://github.com/SoftFever/OrcaSlicer)
(AGPL-3.0) and installs [Open CASCADE Technology](https://dev.opencascade.org/)
(LGPL-2.1) from Ubuntu at build time; neither is included in this repository.
Failure detection runs [Obico](https://github.com/TheSpaghettiDetective/obico-server)'s detector (AGPL-3.0) unchanged, from its
own image and in a container of its own. None of its code is in this repository.
