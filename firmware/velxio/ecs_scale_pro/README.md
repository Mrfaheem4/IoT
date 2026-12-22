# ECS Scale Pro (simulated in Velxio)

The deliberately overengineered version of the exam script scale. It keeps the shared counting rule
(`firmware/shared/counting_rule.md`) and adds parts that each close one real weakness of a plain scale.
The extra checks can only turn a verdict into `CHECK`. They never turn a doubt into `OK`.

> **S, simulated in Velxio.** The sketch runs on an emulated ESP32. No hardware was built, no real paper was
> weighed, and every record is fake data sent through a public MQTT broker.

## Run it

In the desktop app: **Sensor**, **Advanced**, **Load the scale**, then go to step 3. Without the app:

1. `node make-vlx.js ecs-demo-<10 hex> > ecs-scale-pro.vlx`, with the prefix the desktop app shows.
2. In Velxio: File > Import project, close the "Start a new project" box, press Run.
3. Knobs: `mass` (1 g steps), `gauge` (thickness, 0.1 mm steps), `posx`/`posy` (where the bundle lies), `label`
   (which QR label is held up) and the blue scan button. 30 answer booklets are 1200 g and 27.0 mm.
4. Scan a label or type the count, then `#`.

Libraries: PubSubClient, Keypad, DHT sensor library, Adafruit Unified Sensor, Adafruit GFX, BusIO, ILI9341.

| Key | Does | Key | Does |
|---|---|---|---|
| `#` | weigh and send | `D` 1 | paper type |
| `*` | tare | `D` 2 | learn the unit weight from a counted sample |
| `A` / `B` | next stage / new bundle | `D` 3 | corner calibration with a 1 kg weight |
| `C` | cancel | `D` 4, 5, 6 | self-test, clear tamper (code 2026), restart |

## Parts, and the weakness each one closes

| Part | ESP32 pins | Why it is there |
|---|---|---|
| 4 x 3 kg load cell, 4 x HX711, shared clock | DT 36, 39, 35, 17; SCK 12 | Shows where the bundle lies, so one hanging off the tray is caught. The two diagonals must balance, which exposes a dead cell. Corner calibration removes the differences between cells. |
| Thickness gauge (100 mm linear sensor on a plate) | 34 | A second count that does not use weight. Catches the wrong paper type, and booklets swapped for something heavy. |
| DHT22 humidity | 19 | Paper takes up water. At 75 instead of 50 %RH a bundle of 99 gains up to two booklets' weight (assumed 0.08 % per %RH). A stack takes water up slowly, so the scale corrects for half and allows for none to all. |
| MPU6050 (0x69) | SDA 21, SCL 22 | Notices a tray that is tilted or was carried since the last tare. |
| Case switch | 15 | Opening the case latches a flag in flash. Only the supervisor code clears it. |
| QR label scanner (serial) | 16 | Fills in bundle, paper type and count. A checksum refuses a damaged label. |
| DS3231 clock (0x68) | SDA 21, SCL 22 | Offline records still carry the right time, also after a restart. The scale refuses to weigh until the network has set the clock once. |
| ILI9341 colour display | SCK 18, MOSI 23, D/C 5, CS to GND, RST to 3V3 | Verdict in words, plus a picture of where the bundle lies. |
| 4x4 keypad, buzzer | rows 13 14 27 26, columns 25 33 32 4; 2 | As on the basic scale. |

Four things are done in software:

- **Bundle memory.** After a good weighing at the hall, the scale remembers that bundle's own average unit weight.
  Later handovers are compared with it, so paper lot differences cancel. For loose sheets this trusts the count issued at the hall.
- **Outbox.** A record stays in flash (20 places) until the broker has handed it back to the scale. When the outbox is
  full, the scale refuses to weigh instead of dropping a record.
- **Keypad in its own task,** so keys are not lost while the main loop waits for the broker.
- **"Between two counts".** A booklet count is given only when the reading is clearly nearer to one whole number than the next.

## Effect on counting error

Calculated, not measured: `test/monte_carlo.cpp`, 40 000 simulated bundles per row, 0 to 2 booklets lost after the hall.

| Booklets in the bundle | Basic scale, fixed 40 g: wrong | Basic scale, sampled unit weight: wrong | Pro at the hall: wrong / asks for a check | Pro at a later handover: wrong / asks for a check |
|---|---|---|---|---|
| 10 | 0.2 % | 0.0 % | 0.00 / 0.3 % | 0.00 / 0.2 % |
| 30 | 30.8 % | 3.2 % | 0.00 / 1.7 % | 0.00 / 4.0 % |
| 50 | 54.0 % | 18.5 % | 0.00 / 16.3 % | 0.00 / 21.2 % |
| 99 | 76.3 % | 46.9 % | 0.00 / 52.6 % | 0.00 / 53.5 % |

"Wrong" means a wrong count shown with no warning. Taking one part away shows what it is worth: without the humidity sensor
2.4 % of later weighings of 30 booklets are wrong, and 32 % of 99. Without corner calibration it is 1.2 % of 99.
All rows: `test/monte_carlo.txt`.

Assumptions: lots differ by 1.5 % (1 sd), sheets by 1.5 %, paper mass changes 0.08 % per %RH, humidity 35 to 75 %RH.
None of them was measured on our paper. The better scale mostly buys honesty: instead of a wrong number it asks for a hand
count, often for large bundles. **Keep bundles near 30.** Loose sheets stay an estimate with an uncertainty.

## Tested

Every group ran in Velxio on 22 December 2026 and passed. Full output: `test/results.txt`.

| Group | What was shown |
|---|---|
| `count` | Label scan, 30 booklets OK, one booklet gone, damaged label refused, 120 loose sheets as an estimate, three sheets gone. All four records were accepted and verified by the desktop app. |
| `faults` | `CHECK` for: off-centre bundle, four booklets swapped for metal, wrong paper type, cut load cell cable, opened case. The tamper flag stays until the right code is entered. |
| `network` | Two weighings with the network cut, both delivered afterwards, in order and signed. |
| `calibrate` | Worst error at 1000 g fell from 5.9 g to 0.1 g. The unit weight was learnt from 30 booklets. |
| `humidity` | At 75 %RH, 49 fully damp booklets weigh as much as 50 dry ones: `CHECK`, not OK. Half damp, they are counted as 49. |
| `restart` | A tilted scale gives `CHECK`. A record waiting offline survives a restart and keeps its time. |

![Display: OK, estimate, check, missing while offline](display.png)

The first runs stopped after a few keys because Velxio itself froze. The container needs
`simulations/velxio/patch_keypad_deadlock.py` (branch `firmware/velxio-local-sensor`), which `velxio.sh start` applies.
On a busy computer the simulated ESP32 runs slowly: hold a key until the scale answers.

```bash
g++ -std=c++17 -Wall -Wextra -o /tmp/t test/test_math.cpp && /tmp/t
```
```bash
node test/run-in-velxio.mjs count
```

The other groups are `faults`, `network`, `calibrate`, `humidity` and `restart`. They need `npm install` in `desktop/`, Playwright, and Velxio on
`localhost:3080`. `test/compile.mjs` only compiles.

## Records

Topic `<prefix>/v1/scale/VELXIO-PRO/record`, signed as before, with the optional `paper_type` and `unit_g` (after the humidity
correction). The reason for a `CHECK`, both counts, position, tilt and humidity go to `<prefix>/v1/scale/VELXIO-PRO/diag`.

## What the simulator does not show

- **Load cells and HX711.** Velxio's own HX711 part does not work on its ESP32 boards, so `chips/quad_load_cell.chip.c` plays
  four of them, with noise and cell differences we chose. Creep, temperature drift and tray flexing are not modelled. A real
  tray flexes, so the diagonal limit must be set on the real thing.
- **QR scanner.** `chips/label_scanner.chip.c` sends the label text. No camera or QR decoding is simulated.
- **Knobs are the world.** The mass, position, thickness and label knobs, and the cable switch, stand for a bundle and a
  broken wire. They are not parts of the device.
- **One or two booklets swapped for metal** are too small a change for the thickness gauge to see.

**P, proposed only:** the metal tray and gauge mechanism, an SHT31 instead of the DHT22, a battery, a separate converter chip for the gauge
(the ESP32's own is not linear), a per-device key in a secure element, MQTT over TLS, and sharing the bundle memory between scales.
