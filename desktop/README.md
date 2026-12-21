# Custody Scale: desktop app

The desktop app for the Exam Script Chain-of-Custody Scale. It runs on your own computer and is not hosted anywhere.

- **Stack:** Electron + React + Tailwind CSS, built with Vite.
- **Look:** the same frosted-glass dashboard as the web prototype, with a muted palette.
- **Sensor:** Velxio runs inside the app. The simulated ESP32 in Velxio (HX711 load cell, keypad, LCD, LEDs) sends each weighing to the app.

> **Simulated.** Every reading comes from Velxio or the app's built-in simulator. No real hardware is involved.

## How the sensor reaches the app

```
Velxio (inside the app)                     public MQTT broker            this app
ESP32 + HX711 + keypad + LCD  --MQTT 1883-->  broker.hivemq.com  --wss 8884-->  dashboard
sketch: firmware/velxio/ecs_scale_esp32      topic <prefix>/v1/scale/VELXIO-ESP32/record
```

Velxio's ESP32 runs on Velxio's servers, so the only way its readings can leave is over the network. Each installation gets its own random topic prefix (`ecs-demo-…`). The app writes that prefix into the sketch when it loads the project into Velxio.

Every record is signed with HMAC-SHA256. The app checks four things before it accepts a record, the same checks the proposed server would run:

- the record format
- that it is not a replay (an old record sent again)
- the HMAC signature
- the link to the previous record in the hash chain

The key in the sketch is a public demo key and protects nothing.

## Run it

```powershell
cd desktop
npm install
npm run dev        # Vite on 127.0.0.1:5174 and the Electron window
```

Other scripts:

- `npm start` builds the app and opens it without the dev server.
- `npm run dist` builds a portable Windows `.exe` into `desktop/release/`.

If `npm install` leaves Electron without its binary (npm 11 can skip install scripts), run `node node_modules/electron/install.js`.

## Use the Velxio sensor

1. Open **Sensor** in the left rail. Velxio's editor loads in the panel.
2. Press **Load scale into Velxio**. The app imports `ecs-scale-esp32.vlx`, which contains:
   - the circuit: ESP32 DevKit, HX711, 4×4 keypad, 16×2 I2C LCD, three LEDs and a buzzer
   - the sketch
   - the libraries: PubSubClient, Keypad and LiquidCrystal I2C

   The app closes the "start a new project" box Velxio opens after an import. On a slow connection, wait until Velxio has fully opened before pressing Load.
3. Press **Run** in Velxio and wait until the LCD shows the stage.
4. Click the HX711 and set its weight in grams. One booklet is 40 g, so 30 booklets is 1,200 g.
5. On the keypad, type the expected count, then press `#`. The verdict shows on the LCD and LEDs, and the same record appears in the app.

Keypad keys:

| Key | Action |
|---|---|
| `#` | weigh and send |
| `*` | tare |
| `A` | next stage |
| `B` | new bundle |
| `C` | clear the typed count |
| `D` | show status |

**Save .vlx** writes the same project to a file instead. In Velxio, open it with File → Import project.

## Views

| View | What it shows |
|---|---|
| Overview | scale gauge with LCD and LEDs, handover chain, built-in simulator (weight, settings, scenarios), MQTT state, weight-per-handover chart, chain integrity, alerts |
| Sensor | Velxio panel, connection steps, latest readings from the ESP32 |
| Timeline | the four handovers of a bundle, with the drop marked, and CSV export |
| Alerts | open, acknowledged and escalated alerts |
| Chain | what-if tamper check (edit a copy, watch the links fail) and the records rejected at ingest |

## Files

- `electron/main.cjs`: the window, the locked-down Velxio `<webview>`, and loading the project into Velxio
- `electron/preload.cjs`: the few native functions the dashboard can call
- `src/lib/`:
  - `core.js` imports the shared rules, schema, SHA-256 and hash chain from `web/dashboard/js` (the same code the Node tests check)
  - `store.js` holds the records, alerts and ingest
  - `transport.js` is the MQTT connection
  - `sim.js` is the built-in simulator
- `src/views/`: the screens; `src/components/ui.jsx`: the backdrop, tiles and status colours
