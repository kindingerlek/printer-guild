#!/bin/sh
# Printer Guild installer / updater.
#
#   curl -fsSL https://raw.githubusercontent.com/kindingerlek/printer-guild/main/install.sh | sh
#
# Puts docker-compose.yml in ~/printer-guild (or $PRINTER_GUILD_DIR), starts the
# containers, waits until the hub is up, and prints its address and the
# first-run setup code. Run it again any time to update. Settings you change
# go in ~/printer-guild/.env, which is kept.
set -eu

# The PRINTER_HUB_* names from before the fork was renamed still work.
RAW=${PRINTER_GUILD_RAW:-${PRINTER_HUB_RAW:-https://raw.githubusercontent.com/kindingerlek/printer-guild/main}}
DIR=${PRINTER_GUILD_DIR:-${PRINTER_HUB_DIR:-$HOME/printer-guild}}

say() { printf '%s\n' "$*"; }
step() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\n\033[31mError:\033[0m %s\n' "$*" >&2; exit 1; }

fetch() {
  if command -v curl >/dev/null 2>&1; then curl -fsSL "$1" -o "$2"
  elif command -v wget >/dev/null 2>&1; then wget -qO "$2" "$1"
  else die "Needs curl or wget to download files."
  fi
}

# All in a function, so the shell reads the whole script before running any of it. Piped into
# sh, a command could otherwise take the rest as its input, or a cut download run in part.
main() {
step "Checking Docker"
command -v docker >/dev/null 2>&1 \
  || die "Docker isn't installed. Install it (https://docs.docker.com/engine/install/), then run this again."
docker compose version >/dev/null 2>&1 \
  || die "'docker compose' isn't available. Install the Docker Compose plugin (https://docs.docker.com/compose/install/), then run this again."
docker info >/dev/null 2>&1 \
  || die "Can't reach Docker. Is it running? If it is, give your user access with
  sudo usermod -aG docker \$USER
then log out and back in (or run this installer with sudo)."
say "Docker $(docker version --format '{{.Server.Version}}' 2>/dev/null || echo '?') with $(docker compose version --short 2>/dev/null || echo 'compose')"

# Both would want the same port and printers, and this one would start empty.
if docker container inspect printer-hub >/dev/null 2>&1; then
  die "Printer Hub is installed on this machine (container printer-hub).
Printer Guild replaces it and can keep its data, but not by itself. Follow
  https://github.com/kindingerlek/printer-guild/blob/main/docs/installation.md#moving-from-printer-hub
Nothing was changed."
fi

step "Getting Printer Guild into $DIR"
mkdir -p "$DIR"
cd "$DIR"
fetch "$RAW/deploy/docker-compose.yml" docker-compose.yml
if [ ! -f .env ]; then
  tz=$(cat /etc/timezone 2>/dev/null || readlink /etc/localtime 2>/dev/null | sed 's#.*/zoneinfo/##' || true)
  printf 'HUB_PORT=%s\nTZ=%s\n' "${HUB_PORT:-3000}" "${tz:-UTC}" > .env
  say "Wrote .env (port ${HUB_PORT:-3000}, time zone ${tz:-UTC})"
fi
# Saved, or the next update would start on another, empty volume.
if [ -n "${HUB_VOLUME:-}" ] && ! grep -q '^HUB_VOLUME=' .env; then printf 'HUB_VOLUME=%s\n' "$HUB_VOLUME" >> .env; fi
port=$(sed -n 's/^HUB_PORT=//p' .env | tail -n 1)
port=${port:-3000}

# OrcaSlicer only has x86-64 Linux builds; elsewhere run the hub without it.
case "$(uname -m)" in
  x86_64 | amd64) rm -f docker-compose.override.yml ;;
  *)
    say "This is a $(uname -m) machine: slicing needs x86-64, so the slicer is left out."
    say "Everything else works. To slice here, add PancakeSlicer: docker compose --profile pancake up -d"
    cat > docker-compose.override.yml <<'EOF'
# Written by install.sh: no slicer on this (non-x86) machine.
services:
  slicer:
    profiles: ["no-slicer"]
  printer-guild:
    environment:
      SLICER_DEFAULT_URL: ""
EOF
    ;;
esac

step "Downloading images (the first time takes a few minutes)"
docker compose pull
step "Starting"
docker compose up -d --remove-orphans

printf 'Waiting for the hub'
i=0
until [ "$(docker inspect --format '{{.State.Health.Status}}' printer-guild 2>/dev/null)" = healthy ]; do
  i=$((i + 1))
  [ "$i" -gt 90 ] && die "The hub didn't come up within 3 minutes. See: cd $DIR && docker compose logs printer-guild"
  printf '.'
  sleep 2
done
say ' ready.'

ip=$(hostname -I 2>/dev/null | awk '{print $1}')
[ -n "$ip" ] || ip=$(ipconfig getifaddr en0 2>/dev/null || true)
[ -n "$ip" ] || ip=localhost
code=
# Only while no admin exists yet (an old code may still be in the log).
if docker compose exec -T printer-guild wget -qO- http://127.0.0.1:3000/api/auth/me 2>/dev/null | grep -q '"setup":true'; then
  code=$(docker compose logs printer-guild 2>/dev/null | sed -n 's/.*setup code \([0-9A-Z]\{5\}-[0-9A-Z]\{5\}\).*/\1/p' | tail -n 1)
fi

step "Printer Guild is running"
say "  Open:        http://$ip:$port"
if [ -n "$code" ]; then
  say "  Setup code:  $code   (enter it on the first page to create your admin account)"
else
  say "  Sign in with your existing account."
fi
say ""
say "  Then add your printers under Settings -> Printers."
say "  Update later by running this installer again. Files are in $DIR."
}

main "$@"
