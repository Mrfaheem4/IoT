# 3-minute viva demo script

Open the dashboard served locally or on Vercel. If the venue network is doubtful, add `?mode=sim`.

1. **Say the honesty line (10 s).** "This dashboard is a prototype driven by simulated records. It is not connected to the Tinkercad circuit. The Tinkercad circuit shows the edge logic; this shows the proposed application layer."
2. **Correct count (20 s).** Simulator tab → scenario **Correct count** → *Run*. Live view shows `OK`, green LED.
3. **One missing (30 s).** Scenario **1 missing** → *Play handover chain*. Timeline view: the drop is highlighted at the handover where the count fell. Alerts view: a new open alert.
4. **Tamper (40 s).** Hash-chain view → edit `net_g` of a middle record. Every later link turns red. Press *Restore*.
5. **Replay / spoof (30 s).** Simulator tab → *Send replay* and *Send spoof*. Hash-chain view → rejected list shows "old seq" and "bad HMAC".
6. **Role (20 s).** Switch role to **Auditor**: read-only chain and export; switch to **Invigilator**: only the scale controls.
7. **Sheets (20 s, extended).** Live view → sheet mode: "EST 500 ±5". "A full ream is an estimate; a single missing sheet cannot be detected."

Fallback: if anything breaks, reload with `?mode=sim&seed=42&scenario=1-missing`.
