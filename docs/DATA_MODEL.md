# Data model and MQTT topics

## Record

One JSON object per weighing. Fields follow layer 2 of the 7-layer table.

```json
{
  "v": 1,
  "scale_id": "DEMO-SCALE-01",
  "seq": 42,
  "ts": "2026-12-28T09:15:30Z",
  "bundle_id": "DEMO-0007",
  "stage": "hall",
  "expected": 40,
  "net_g": 1560,
  "count": 39,
  "result": "MISSING",
  "missing": 1,
  "mode": "booklet",
  "u95": null,
  "prev_hash": "<64 hex>",
  "hash": "<64 hex>",
  "hmac": "<64 hex>"
}
```

| Field | Type | Notes |
|---|---|---|
| `v` | int | Schema version, 1 |
| `scale_id` | string | Fake ID, never a real asset tag |
| `seq` | int | Per-device counter. Replay check: reject `seq <= last_seq` for that scale |
| `ts` | ISO-8601 UTC | Device clock. Tinkercad has no clock, so the simulator stamps it |
| `bundle_id` | string | `DEMO-xxxx` |
| `stage` | enum | `hall`, `office_in`, `faculty`, `office_out` |
| `expected` | int | Keyed on the keypad |
| `net_g` | number | Net weight in grams after tare |
| `count` | int | `round(net_g / apw_g)` (booklet mode) or the rounded estimate (sheet mode) |
| `result` | enum | `OK`, `MISSING`, `EXTRA`, `CHECK` (booklets); `WITHIN` (estimate within ±u95, cannot confirm exactly), `MISSING`, `EXTRA`, `CHECK` (ream label), `RECAL` (sheets) |
| `missing` | int | `expected - count` when `result = MISSING`, else 0 |
| `mode` | enum | `booklet` (headline, exact) or `sheet` (extended, estimated) |
| `u95` | number or null | 95 % half-width in sheets, sheet mode only ("EST 500 ±5") |
| `prev_hash`, `hash` | hex | `hash = SHA-256(canonical(record without hash, hmac) + prev_hash)`. First record of each bundle uses 64 zeros |
| `hmac` | hex | HMAC-SHA256 of the same canonical string with the **demo** key. Demo only, not secure |

**Canonical JSON** = keys sorted, no whitespace, UTF-8. Implemented once in `web/dashboard/js/hashchain.js`
and used by the dashboard and the tests.

**Honest mapping.** In the proposed design the Processing layer (server) checks HMAC, `seq` and the chain.
In this prototype the dashboard plays that role. A device may publish with `hash: null`; the dashboard's ingest
step then computes and links the chain.

## Topics

`<p>` is a random prefix generated per browser session, e.g. `ecs-demo-3f9a1c7b2e`, shown on the dashboard.

| Topic | Direction | Payload |
|---|---|---|
| `<p>/v1/scale/<scale_id>/record` | device → dashboard | Record JSON, QoS 0, **not retained** |
| `<p>/v1/scale/<scale_id>/status` | device → dashboard | `{"online":true,"fw":"sim-0.1"}` |
| `<p>/v1/alert` | dashboard → anyone | Alert acknowledgements |
| `<p>/v1/ctl/<scale_id>` | dashboard → simulator | `{"cmd":"set_weight","g":1190}` |

## Web Crypto check

`crypto.subtle` exists only in secure contexts (`https://`, `http://localhost`, and usually `file://`).
`hashchain.js` feature-detects it and otherwise uses the pure-JS SHA-256 in `sha256.js`.
The tests check that both paths, and Node's `crypto`, give identical hashes.
The dashboard footer shows which path is in use.
