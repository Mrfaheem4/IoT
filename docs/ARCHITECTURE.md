# Architecture: the 7-layer table

*Copied from the group's research notes (Seven_Layer_Table.md, section 2). The website renders the same content from `web/assets/data/layers.js`; keep both in step.*

**How to read it.** Layers run from the physical world (top) to the people who use the results (bottom). **S** = simulated in Tinkercad with an Arduino Uno and a force sensor (FSR) standing in for the load cell. **P** = proposed only, not built or simulated. **Headline use case:** an exact count check for a bundle of exam answer booklets. Counting loose sheets or reams is an **extended feature that reports a count ± uncertainty** and is **not** part of the Tinkercad tests.

| # | Layer | Purpose | In our project | Data handled | Decisions / actions | S / P |
|---|---|---|---|---|---|---|
| 1 | **Perception** (required) | Measure the physical condition: the weight of a bundle on the platform, and take the human inputs | Load cell (5 kg bar) + HX711 amplifier; 4x4 keypad for expected count and PIN; tamper switch | Raw weight signal; expected count; PIN | None. Only senses. | Load cell + HX711: **P** (FSR stands in: **S**). Keypad: **S**. Tamper switch: **P** |
| 2 | **Transport** (required) | Carry each record from the scale to the server | Wi-Fi from an ESP32, MQTT over TLS (port 8883) to a broker. HTTPS as fallback. In Tinkercad, **the Serial Monitor stands in for the network.** | One JSON record per weighing: `v`, `scale_id`, `seq`, `ts`, `bundle_id`, `stage`, `expected`, `net_g`, `count`, `result`, `missing`, `prev_hash`, `hash`, `hmac` (+ `mode`, `u95` in sheet mode) | Retry and queue if the link is down (QoS 1) | Wi-Fi/MQTT: **P**. Serial Monitor output: **S** |
| 3 | **Edge** (required) | Decide locally, with no network needed | Arduino Uno (simulated) / ESP32 (proposed): tare, convert to grams, `count = round((weight − tare) / per-booklet weight)`, compare with expected | Net weight, count, expected count | **OK** (green LED, one beep), **"N MISSING"** (red LED, long beep), **"check bundle"** (yellow LED, two beeps) on the 16x2 LCD. Offline buffer of results. | Logic, LCD, LEDs, buzzer: **S**. ESP32 and buffer: **P** |
| 4 | **Processing** (required) | Store, clean and analyse the records | MQTT broker (Mosquitto or HiveMQ Cloud) → Node-RED → MySQL. Server checks HMAC, `seq` and hash chain; removes duplicates; links the handovers of each bundle | Stored custody records; per-bundle history; alerts | Flag a count drop between handovers; reject replayed or tampered records | **P** |
| 5 | **Application** (required) | What users view and control | Web dashboard: bundle list, custody timeline (hall → office → faculty → office), alert panel, device health; roles for invigilator, exam office, faculty, auditor | Records from layer 4 | Acknowledge or escalate an alert; record a hand recount; export an audit report | **P** |
| 6 | **Business** *(optional)* | Value and process | Fewer re-exams from lost scripts; low cost per scale (about Rs 5,400–5,850); fits the existing handover steps | Cost, incident counts | Not required for this report | **P** |
| 7 | **Security** *(optional, shown as a band across the block diagram)* | Protect every layer | Tamper switch; PIN (RFID later); TLS; per-device HMAC and `seq` against replay; hash-chained log; role-based access | Keys, hashes, user IDs | Reject bad or replayed records; lock out after 3 wrong PINs | PIN/keypad check: **S**. The rest: **P** |

**One-line justification for the report:** "No single IoT architecture is standard. We use the course's seven layers, which map onto the Cisco/IoT World Forum model as in section 1.1, and we show security as a band across all layers."

**Extended feature note (add under the table):** "For loose sheets or reams the scale reports an estimated count with a stated uncertainty (for example 100 ± 1 sheets, or about 500 ± 5 for a full ream). This is proposed only, not simulated, and exact counting of a full ream by weight alone is not achievable (see dossier section 12)."


Course layers map onto the Cisco / IoT World Forum model: 1 Perception → Physical devices; 2 Transport → Connectivity; 3 Edge → Edge computing; 4 Processing → Data accumulation + abstraction; 5 Application → Application; 6 Business → Collaboration and processes; 7 Security → cross-cutting.

**Website note.** Layer 5 is proposed. The dashboard in `web/dashboard/` is a *prototype driven by simulated records*; it is not connected to the Tinkercad circuit. In it, the browser also plays the layer-4 role of checking HMAC, `seq` and the hash chain.
