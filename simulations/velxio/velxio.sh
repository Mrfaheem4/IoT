#!/usr/bin/env bash
# Start and stop the local Velxio simulator (AGPL-3.0) used by the simulated scale.
#   ./velxio.sh start | stop | status | logs | remove
# Loopback only. Data and build caches live in named volumes, so "remove" keeps them.
set -euo pipefail

# The project publishes one moving tag (master), so the image is pinned by the
# digest tested on 2026-12-22.
IMAGE="ghcr.io/davidmonterocrespo24/velxio@sha256:3515fea5e05b27fa223bc305873421e83597f7783bb64ab87bc269e01ee39e29"
NAME="ecs-velxio"
HERE="$(dirname "$(readlink -f "$0")")"
PORT="${VELXIO_PORT:-3080}"
URL="http://127.0.0.1:${PORT}"

# The Arduino libraries of both scales. A new Velxio has none, and Run fails without them.
LIBS=("PubSubClient@2.8.0" "Keypad@3.1.1" "LiquidCrystal I2C@1.1.2" "DHT sensor library@1.4.7" "Adafruit Unified Sensor@1.2.0"
  "Adafruit BusIO@1.17.4" "Adafruit GFX Library@2.0.1" "Adafruit ILI9341@1.7.1")

install_libs() {
  local lib dir
  for lib in "${LIBS[@]}"; do
    dir="${lib%@*}"; dir="/root/Arduino/libraries/${dir// /_}"
    docker exec "$NAME" test -d "$dir" && continue
    echo "Installing the Arduino library $lib"
    docker exec "$NAME" arduino-cli lib install "$lib" >/dev/null || { echo "Could not install $lib. Check the internet connection and start again" >&2; return 1; }
  done
}

start() {
  if docker container inspect "$NAME" >/dev/null 2>&1; then
    docker start "$NAME" >/dev/null
  else
    if (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then
      echo "Port $PORT is already in use, maybe by another copy of Velxio. Find it with: docker ps   and stop it with: docker stop <name>" >&2; exit 1
    fi
    docker run -d --name "$NAME" \
      -p "127.0.0.1:${PORT}:80" \
      -e VELXIO_NEWS=off \
      -v ecs-velxio-data:/app/data \
      -v ecs-velxio-arduino-libs:/root/.arduino15 \
      -v ecs-velxio-arduino-user-libs:/root/Arduino \
      -v ecs-velxio-ccache:/var/cache/ccache \
      -v ecs-velxio-build:/var/lib/velxio-build \
      "$IMAGE" >/dev/null
  fi
  # The first start also fetches the Arduino AVR and Pico cores: minutes, not seconds.
  echo "Waiting for Velxio. The first start can take 10 minutes or more"
  for _ in $(seq 1 900); do
    if curl -fs -m 3 "$URL/health" >/dev/null 2>&1; then
      docker exec -i "$NAME" python3 - < "$HERE/patch_keypad_deadlock.py"
      install_libs || exit 1
      echo "Velxio is up: $URL/editor/"; return
    fi
    if [ "$(docker inspect -f '{{.State.Running}}' "$NAME")" != true ]; then echo "Velxio stopped, see: $0 logs" >&2; exit 1; fi
    sleep 2
  done
  echo "Velxio did not answer in 30 minutes, see: $0 logs" >&2; exit 1
}

case "${1:-}" in
  start)  start ;;
  stop)   docker stop "$NAME" ;;
  status) docker ps -a --filter "name=^${NAME}$" --format '{{.Status}}  {{.Ports}}'; curl -fs -m 3 "$URL/health" && echo ;;
  logs)   docker logs --tail 80 "$NAME" ;;
  remove) docker rm -f "$NAME" ;;
  *) echo "usage: $0 start|stop|status|logs|remove" >&2; exit 2 ;;
esac
