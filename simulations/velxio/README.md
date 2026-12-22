# Local Velxio: the simulated scale on your own computer

Velxio is an open-source (AGPL-3.0) circuit simulator with an MCP server. It runs here in Docker, bound to this
computer only, and simulates the ESP32 scale from `firmware/velxio/ecs_scale_esp32/`.

> **Simulated.** Every weight is a slider value and every record is fake. The records cross a public MQTT broker,
> and the HMAC key is a public demo key.

| What | Value |
|---|---|
| Editor | <http://127.0.0.1:3080/editor/> |
| Container | `ecs-velxio`, named volumes `ecs-velxio-*` |
| Image | `ghcr.io/davidmonterocrespo24/velxio`, pinned by digest in `velxio.sh` (the project has only a moving `master` tag) |
| Source used for the MCP server | `../velxio` next to this repo, commit `d6be332` |
| News feed | off (`VELXIO_NEWS=off`) |

## Start and stop

```bash
sudo systemctl start docker               # only if Docker is not running
simulations/velxio/velxio.sh start        # prints the address when it answers
simulations/velxio/velxio.sh status
simulations/velxio/velxio.sh stop
```

`velxio.sh remove` deletes the container but keeps the volumes. The container does not restart by itself after a reboot.
The first start downloads the 1.6 GB image, and Velxio then fetches its Arduino AVR and Pico cores.
