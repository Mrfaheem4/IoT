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

`start` also changes one file inside the container, `/app/app/services/esp32_worker.py` (see Limits). Pressing Run needs the
Arduino libraries PubSubClient 2.8, Keypad 3.1.1 and LiquidCrystal I2C 1.1.2. `start` installs them, and those of the
advanced scale, when they are missing.

## Use the scale

1. In Velxio choose **File → Import project** and open a project file (see the next section), or press **Load the scale** in the desktop app.
2. Press **Run**. The first compile took 6 minutes, later ones 5 to 13 seconds. The board needs another 20 to 80 seconds to reach the broker.
3. Set the weight with the round **load** knob, 0 to 6000 g in 10 g steps. Clicking the HX711 part does nothing.
4. Work the keypad. Hold each key until the serial log shows `[KEY]`: a quick tap while the LCD redraws can be lost.

| Keys | Meaning |
|---|---|
| `1` to `6`, then `D` | paper: 1 answer booklet, 2 answer sheet, 3 question paper, 4 MCQ sheet, 5 graph paper, 6 supplementary sheet |
| `B`, number, `#` | new bundle with that many expected, then weigh and send |
| `#` | weigh and send the same bundle at the next stage |

Example: `2D100#` with the knob at 490 g sends "98 answer sheets of 100, MISSING". The unit weights are assumptions, not
measurements. Loose sheets (types 2, 4, 5 and 6) are an estimate with a `u95` uncertainty, never an exact count.

## Build the project through MCP

`mcp-server.sh` runs Velxio's own MCP server over stdio. Velxio compiles ESP32 code with an `arduino-cli` on the host, which is
not installed here, so `mcp_server_local.py` sends ESP32 builds to the container instead. Nothing else is changed.

Set it up once, from the folder that should hold the `velxio` source:

```bash
git clone https://github.com/davidmonterocrespo24/velxio && git -C velxio checkout d6be332
```
```bash
python3 -m venv velxio/backend/.venv-mcp && velxio/backend/.venv-mcp/bin/pip install -r velxio/backend/requirements.txt
```

`VELXIO_SRC` is the path of that clone. Its default in `mcp-server.sh` is the path on the machine this was built on.
Register the server with Claude Code for this project, then start a new session to get its tools:

```bash
claude mcp add velxio --scope local -- "$PWD/simulations/velxio/mcp-server.sh"
```

`build_sensor.py` is a small MCP client. It creates the circuit, compiles the sketch, and exports
`simulations/velxio/out/ecs-scale-mcp.vlx`:

```bash
"${VELXIO_SRC:-../velxio}/backend/.venv-mcp/bin/python" simulations/velxio/build_sensor.py
```

`node firmware/velxio/make-vlx.js` makes the same project without MCP. The desktop app uses that one.

## Test the whole path

Path under test: simulated ESP32 → public MQTT broker → desktop app window. Playwright presses Run, turns the knob and works the
keypad in the Velxio page, then reads the result in the app. A second MQTT subscriber checks each record's schema and HMAC.
It needs a display, system Chrome, `npm i -g @playwright/cli`, `npm ci` in `desktop/`, and the project built above.

```bash
node simulations/velxio/e2e.js --runs 2
```
```bash
node simulations/velxio/e2e-in-app.js
```
```bash
node simulations/velxio/e2e-floating.js
```

The first command runs four groups, two at a time, in about 3 minutes per run. Use `--group booklet|handover|paper|security` for one
and `--desktop <dir>` for another copy of the app. The second needs the redesigned app (`web/desktop-teacher-ui`). It presses that app's
own **Load the scale** button and works in its Velxio panel. The third does the same for the basic and then the advanced scale, and weighs
while the sensor is in the floating window on the Dashboard. Run them one after the other when they share a `node_modules`.

### Results, 22 December 2026

| Checks | Redesigned app (`b0b7eaf`) | First app (`23d4a52`) |
|---|---|---|
| Booklets: OK, missing, extra, empty tray, overload | 2 of 2 runs passed | passed |
| Four-stage handover, 2 booklets lost before Faculty | 2 of 2 runs passed | loss placed correctly, **chain check failed** |
| Paper types: question paper, answer sheet, MCQ sheet | 2 of 2 runs passed | passed |
| Replay, edited record and made-up HMAC all rejected | 2 of 2 runs passed | passed |
| Load, Run and weigh inside the app's own panel | 3 of 3 runs passed (latest branch commit in the last 2) | not possible |
| Basic and advanced scale in the floating window: weigh, drag, close, weigh, reopen, no reload | 1 of 1 run passed, merged branch | not possible |

The first app reports "bad HMAC" for all four genuine handover records. The redesign fixes that.
These runs used the patched container. Before the patch, runs failed at random because the board froze.
Records, serial logs and screenshots are in [`evidence/`](evidence/).

Not tested: graph paper and supplementary sheets end to end, velxio.dev, the packaged Windows app, real hardware, and long runs (each
board ran for about two minutes). In the app's panel the knob and keys were driven by scripted events, not a real mouse.

## Limits of this setup

- **New-project dialog.** A moment after a project loads, Velxio covers it with "Start a new project". Press **Cancel**: any other choice
  replaces the scale.
- **Velxio freeze, patched here.** In the pinned image a key press can deadlock the ESP32 worker: it takes its own lock and then
  QEMU's, while QEMU's thread takes them the other way round. Boards froze after 1, 1, 1 and 21 keys. `patch_keypad_deadlock.py` fixes
  that file in the container and refuses any version it does not know. After it, 190 keys on three boards caused no freeze.
  velxio.dev and other copies of Velxio do not have the patch, and it has not been reported to the project.
- **No HX711 on ESP32.** Velxio refuses its own HX711 part on this board, so the scale uses a custom chip,
  `firmware/velxio/ecs_scale_esp32/hx711_load_cell.chip.c`, at 420 counts per gram. It is ideal: no noise, drift or creep.
- The HMAC key is public. A rejected forgery shows that the check works, not that a real device would be secure.
