# Tinkercad circuit (S, simulated)

Sketch: `exam_scale_tinkercad.ino`. Share link: <https://www.tinkercad.com/things/fdVsVu6Zc2v-exam-script-custody-scale-simulated?sharecode=KhH_RBpyQ3M2ELhfjj1RpmmnhcDp0WwCK36BG_fXUMI>

![Tinkercad circuit](../../simulations/screenshots/tinkercad-circuit.png)

A force sensor (FSR) stands in for the load cell and the Serial Monitor stands in for the network.
The grams are a demo scale, not a measurement.

## Pins

| Part | Connects to |
|---|---|
| Keypad rows 1–4 | D4, D5, D6, D7 |
| Keypad columns 1–4 | D8, D9, D10, D11 |
| LCD 16x2 I2C (type **PCF8574-based**, address **32 / 0x20**) | SDA A4, SCL A5, VCC 5V, GND |
| Green LED | D12 through 220 Ω, cathode to GND |
| Red LED | D13 through 220 Ω, cathode to GND |
| Yellow LED | A0 through 220 Ω, cathode to GND |
| Piezo | + to A1, − to GND |
| Force sensor | one leg to 5V, the other to A2 |
| 10 kΩ resistor | A2 to GND |

## Use

Start with the force at 0 N, because the sketch tares at start-up. Hold each keypad key briefly; a very
quick click can be missed.

1. PIN `1234`, then `#`.
2. Expected count, for example `30`, then `#`.
3. Click the force sensor and drag its slider. Press `#` to weigh.
4. `A` moves to the next handover. `*` tares, or clears what you typed.

## Test results

Run in Tinkercad on 22 Dec 2026, expected count 30. The slider cannot be set to an exact gram value,
so the net weights are the closest it gave.

| Test | Force | Net | Count | LCD | LED | Screenshot |
|---|---|---|---|---|---|---|
| T1 correct | 6.28 N | 1201.4 g | 30 | `Count 30 OK` | green | `simulations/screenshots/tinkercad-t1.png` |
| T2 one missing | 5.82 N | 1146.1 g | 29 | `1 MISSING` | red | `simulations/screenshots/tinkercad-t2.png` |
| T3 empty | 0 N | 0.0 g | 0 | `check bundle` | yellow | `simulations/screenshots/tinkercad-t3.png` |

EXTRA, tare and all four handovers were also run. The beeps were not listened to.

## Limits

- The slider tops out near 44 booklets, so the 5 kg overload check cannot be reached here.
- Tinkercad rejects a sketch that uses its own type in a function signature, with the misleading error
  "invalid header file". That is why results are passed as `int`.
- An earlier version froze once and restarted once after a key press. The cause was not confirmed. The
  current version waits for the key to be released, and gave 20 correct records from 20 weighings.
