# The counting rule (shared truth)

Implemented in `web/dashboard/js/rules.js`, tested against `tests/vectors/counting.json`.
The Tinkercad sketch must use the same arithmetic.

## Booklet mode (headline, exact)

Inputs: `net` (grams, after tare), `apw` (average booklet weight, default 40.0 g),
`expected` (keyed on the keypad, 1–99), `capacity` (5000 g).

```
if expected < 1 or expected > 99                  -> BAD COUNT (ask again)
if apw <= 0                                       -> CHECK (not calibrated)
if net < 0                                        -> CHECK (negative, re-tare)
if net > capacity                                 -> CHECK (overload)
if net < 0.5 * apw                                -> CHECK (empty)
count = round(net / apw)
if count == expected                              -> OK                      (green LED, one beep)
if count <  expected                              -> (expected-count) MISSING (red LED, long beep)
if count >  expected                              -> (count-expected) EXTRA   (yellow LED, two beeps)
```

Core tests (APW 40 g, expected 30): T1 1200 g → `OK`; T2 1160 g → `1 MISSING`; T3 0 g → `CHECK BUNDLE`.

## Sheet mode (extended, estimate ± uncertainty)

Calibrate with a hand-counted sample of `n ≥ 10` sheets from the same ream: `apw = sample_g / n`.

```
est     = net / apw
sigma_r = sqrt( c^2 * (1/n - 1/N) + (s/(n*w))^2 + (s/(N*w))^2 )   with N = est, w = apw
u95     = 1.96 * est * sigma_r            (c = 0.015, s = 0.3 g)
shown as "EST round(est) ±ceil(u95)"
if |est - expected| <= u95 -> within tolerance, cannot confirm
if est < expected - u95    -> MISSING ~k
if est > expected + u95    -> EXTRA ~k
```

Never display a bare "500" for a ream. A single missing sheet in a full ream cannot be detected.
