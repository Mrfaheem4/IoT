# Firmware

| Folder | What | Status |
|---|---|---|
| `tinkercad/` | The submitted Tinkercad sketch (`exam_scale_tinkercad.ino`), single file, plus `CIRCUIT.md` with the pin table and share link | **S**, to be added at gate G1 |
| `esp32/` | Proposed ESP32 sketch that publishes the record JSON over MQTT. Real `secrets.h` is git-ignored; only `secrets.example.h` is committed | **P**, stretch |
| `shared/` | `counting_rule.md`: the one counting rule in words, matching `web/dashboard/js/rules.js` and `tests/vectors/counting.json` | |

The Tinkercad build uses an FSR as a stand-in for the load cell, so its thresholds are analog readings,
not grams. The arithmetic block must still match the rule in `firmware/shared/counting_rule.md`.
