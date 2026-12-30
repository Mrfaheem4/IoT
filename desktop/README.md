# Custody Scale: desktop app

The desktop app for the Exam Script Chain-of-Custody Scale. Teachers and exam staff use it to weigh bundles of exam paper, follow them through each handover and keep a record of every paper type. It runs on your own computer and is not hosted anywhere.

- **Stack:** Electron, React and Tailwind CSS, built with Vite.
- **Sensor:** Velxio runs inside the app. Its simulated ESP32 (HX711 load cell, keypad, LCD, LEDs) sends each weighing to the app. A built-in scale works without Velxio.
- **Look:** deep navy, neutral grey and a little peach. The colours are in `src/tokens.css` as plain CSS custom properties.

> **Simulated.** Every reading comes from Velxio or the app's built-in simulator. No real hardware is involved. The public MQTT broker carries fake data only.

## Run it

`./run` (Windows: `.\run.cmd`) in the repo root starts the app together with the Velxio sensor. To start only the app:

```bash
cd desktop
npm install
npm start          # builds the app and opens it
```

| Script | What it does |
|---|---|
| `npm start` | builds the app and opens it |
| `npm run dev` | Vite on 127.0.0.1:5174 with live reload, and the Electron window |
| `npm run test:e2e` | builds the app, then drives the real window through the main flows |
| `npm run dist` | builds a portable Windows `.exe` into `desktop/release/` |

If `npm install` leaves Electron without its binary (npm 11 can skip install scripts), run `node node_modules/electron/install.js`.

The end-to-end checks need a display. They use a temporary data folder and a stand-in Velxio page, so they never touch your records. On a Linux machine that blocks Electron's sandbox, run them with `NO_SANDBOX=1`. That is for test machines only. Set `SHOTS=<folder>` to save screenshots.

## Use the Velxio sensor

1. Start Velxio on this computer. The app looks for it at `http://127.0.0.1:3080/editor/`.
2. Open **Sensor**, choose **Basic** or **Advanced**, and press **Load the scale**. Loading one replaces the other. The app imports the circuit, the sketch and its libraries, and writes this installation's topic into the sketch. It also closes Velxio's "Start a new project" box. If that box ever shows again, press **Cancel**. Any other choice replaces the scale.
3. Press **Run** in Velxio. The first compile can take a minute or two. Wait until the display shows the handover.
4. Turn the load knob to set the weight, from 0 to 6,000 g. One booklet is 40 g, so 30 booklets is 1,200 g.
5. Type the expected count on the keypad, then press `#`. Hold each key until the display changes, because Velxio can miss a quick press on a busy computer. The result shows on the LCD and LEDs, and the same record appears in the app.

The steps and keys here are for the basic scale. The advanced one has separate mass and thickness knobs and a label scanner: see [its README](../firmware/velxio/ecs_scale_pro/README.md).

| Key | Action |
|---|---|
| `#` | weigh and send |
| `*` | tare |
| `A` | next handover |
| `B` | new bundle |
| `C` | clear the typed count |
| `D` | show status |

If the sketch in `firmware/velxio` can set the paper type, `1` to `6` followed by `D` chooses it. The Sensor page shows that step only when the sketch supports it.

> The knob needs the project from `firmware/velxio` that includes the custom "HX711 load cell" chip. The older project uses Velxio's own HX711 part, which its ESP32 emulator refuses, so the board always reads 0 g. The Sensor page describes the version it finds.

**Save .vlx** writes the same project to a file. In Velxio, open it with File → Import project.

### Change the Velxio address

Open **Settings → Velxio**. You can use this computer, another machine on your private network, or velxio.dev. Plain `http` is accepted only for this computer and private network addresses. Anything else must use `https`.

If Velxio does not answer, the Sensor page says so and offers to try again or switch to the built-in scale. It opens the panel by itself once Velxio is running.

The panel can open pages from the configured address only. Links to other sites, pop-ups and other embedded pages are blocked.

### The floating sensor window

Leave the Sensor page while the sensor is running and it stays on screen as a small window. It is the same running sensor, not a copy, so the simulation does not restart.

- Drag it by its title bar, or focus the title bar and use the arrow keys. It stays inside the app, and its place is remembered.
- Close it and the sensor keeps running. Open it again with the window button in the top bar.
- Press Velxio's **Circuit** button first to see only the board in the small window.

Reloading Velxio, changing its address or closing the app stops the simulation.

## Paper records

**Papers** holds a record for each stack of paper: paper type, weight of one, expected count, weighed total, result and note.

| Type | Counted as | Weight of one |
|---|---|---|
| Answer booklet | exact count | 40 g |
| Question paper | exact count | 10 g |
| Loose answer sheet | estimate | 4.99 g |
| MCQ sheet | estimate | 6.2 g |
| Graph paper | estimate | 5 g |
| Supplementary sheet | estimate | 4.99 g |

You can add your own types. Loose sheets always show an estimate with its uncertainty, such as `EST 500 ±5`, never an exact count. The rule is in [`firmware/shared/counting_rule.md`](../firmware/shared/counting_rule.md).

Create a record from the latest reading or by hand, search and filter the list, and export what you see as CSV. Do not enter student names or roll numbers. The form refuses long digit strings and email addresses, but it cannot recognise a name.

## Views

| View | What it shows |
|---|---|
| Dashboard | the latest result, the handovers of the current bundle, and recent weighings |
| Sensor | the Velxio panel or the built-in scale, and the latest readings from it |
| Papers | paper records and paper types |
| Timeline | every weighing of a bundle with the drop marked, CSV and PDF export |
| Alerts | open, acknowledged and escalated alerts |
| Integrity | hash chain check, a tamper test on a copy, and records rejected on arrival |
| Calibration | zero and span check of the simulated scale |
| Map | where each handover takes place |
| Settings | Velxio address, message broker, sound and the data folder |

The role menu (invigilator, exam office, faculty, auditor) shows the views and actions for each role. It is a view setting for the prototype, not a sign-in, and protects nothing.

## Where the data is kept

Records, paper types, weighings and alerts are JSON files in the app's data folder on this computer. **Settings → Saved data** shows the path. Copy the folder to back it up.

## How the sensor reaches the app

```
Velxio (inside the app)                      public MQTT broker            this app
ESP32 + HX711 + keypad + LCD  --MQTT 1883-->  broker.hivemq.com  --WSS-->  dashboard
sketch: firmware/velxio/ecs_scale_esp32       topic <prefix>/v1/scale/VELXIO-ESP32/record
```

Each installation gets its own random topic prefix (`ecs-demo-…`). Every record is signed with HMAC-SHA256. Before the app accepts one it checks:

- the record format, including the optional `paper_type` and `unit_g`
- that it is not a replay (an old record sent again)
- the HMAC signature
- the link to the previous record in the hash chain

The key in the sketch is a public demo key and protects nothing.

## Files

- `electron/main.cjs`: the window, the locked-down Velxio `<webview>`, file saving, and loading the project into Velxio
- `electron/storage.cjs`: the data files
- `electron/velxio-url.cjs`: which Velxio addresses are allowed
- `electron/preload.cjs`: the few native functions the app can call
- `src/tokens.css`: the design tokens
- `src/components/SensorHost.jsx`: the one sensor, shown on its page or as the floating window
- `src/lib/`: `store.js` (state and saving), `transport.js` (MQTT), `sim.js` (built-in scale), `velxio.js` (the panel), `float.js` (window placement), `roles.js`, and `core.js`, which imports the shared rules from `web/dashboard/js`
- `src/views/`: one file per screen, with Timeline, Alerts and Integrity together in `Custody.jsx`
- `e2e/app.e2e.mjs`: the end-to-end checks
