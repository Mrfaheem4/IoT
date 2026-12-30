# Exam Script Chain-of-Custody Scale

A load-cell scale that checks the number of exam answer booklets in a bundle at every handover
(exam hall → exam office → faculty → exam office), and a dashboard that shows where in that
chain a booklet went missing.

> **Student coursework project (CS235 Internet of Things, mini project). Not an official NUST system.
> All data on the website is simulated. The dashboard is not connected to the Tinkercad circuit or to any hardware.**

## Status

| Part | Status | Badge |
|---|---|---|
| Tinkercad circuit (Arduino Uno, FSR standing in for the load cell, keypad, LCD, LEDs, buzzer) | Simulated | **S** |
| ESP32, load cell + HX711, Wi-Fi, MQTT over TLS, server (Node-RED + MySQL) | Proposed, not built | **P** |
| Website dashboard (this repo, `web/dashboard/`) | Prototype driven by **simulated records** | prototype |
| Report PDF (`report/main.pdf`) | IEEE conference format, 10 pages | |

## Quick links

| Link | Where |
|---|---|
| Live site | *Placeholder: the Vercel URL, after the first deploy (see "Deploy on Vercel")* |
| Landing page | `web/index.html` |
| Dashboard | `web/dashboard/index.html` |
| Build manual (prints to PDF) | `web/manual/index.html` |
| Tinkercad share link | <https://www.tinkercad.com/things/fdVsVu6Zc2v-exam-script-custody-scale-simulated?sharecode=KhH_RBpyQ3M2ELhfjj1RpmmnhcDp0WwCK36BG_fXUMI> |
| Report PDF | `report/main.pdf` |
| Demo video | *Placeholder* |

## The idea in five lines

1. Exam bundles change hands several times before marking, and a lost script is noticed late.
2. At each handover the bundle goes on a scale and the invigilator keys in the expected count.
3. The scale computes `count = round(net weight / per-booklet weight)` and shows **OK**, **N MISSING** or **CHECK BUNDLE**.
4. The proposed ESP32 version sends one JSON record per weighing over MQTT; the server links the records into a hash chain.
5. The dashboard shows each bundle's custody timeline and highlights the handover where the count dropped.

Loose sheets and reams are an **extended feature**: the scale reports an estimate with an uncertainty,
for example `EST 500 ±5`. Exact counting of a full ream by weight is not achievable.

## The 7 layers (condensed)

| # | Layer | In this project | S / P |
|---|---|---|---|
| 1 | Perception | Load cell + HX711 (FSR in Tinkercad), 4x4 keypad, tamper switch | FSR, keypad: S. Load cell, HX711, tamper: P |
| 2 | Transport | ESP32 Wi-Fi, MQTT over TLS. Serial Monitor stands in for the network in Tinkercad | Serial: S. Wi-Fi/MQTT: P |
| 3 | Edge | Tare, count, compare; LCD, LEDs, buzzer verdict | Logic and outputs: S. ESP32, offline buffer: P |
| 4 | Processing | Broker → Node-RED → MySQL; HMAC, `seq` and hash-chain checks | P |
| 5 | Application | Dashboard: custody timeline, alerts, roles, audit export | P (website prototype uses simulated data) |
| 6 | Business *(optional)* | About Rs 5,400–5,850 per scale; fewer lost scripts | P |
| 7 | Security *(optional, a band across all layers)* | Tamper switch, PIN, TLS, HMAC + `seq`, hash chain, roles | PIN: S. Rest: P |

## Simulated vs proposed legend

Used on every page and diagram:

- **S, simulated** — deep teal `#0A5C54`, **solid** border, **filled** badge. Built in Tinkercad.
- **P, proposed** — soft blue `#4A90E2`, **dashed** border, **outlined** badge. Not built.
- **Security** — amber `#B45309`, shown as a full-width band with a shield icon.

Colour is never the only signal: line style and badge shape carry the same meaning.

## Run it locally

### Desktop app and simulated sensor

One command starts Docker, Velxio and the desktop app, then loads the scale into Velxio and presses **Run**:

Linux:

```bash
./run
```

Windows, in PowerShell or Command Prompt (needs Docker Desktop):

```powershell
.\run.cmd
```

Both need Node.js and Docker. The first start on a computer downloads a lot and can take 20 minutes or more.
If the app shows only the built-in scale, start it this way: it switches back to Velxio at its default address.
On Linux it asks for your password if Docker is not running, and once more to set up Electron's sandbox
on systems that block it. Wait until the scale's display shows the handover before you use it. Closing the app also stops
Velxio, if this command started it. `--no-sensor` opens only the app, with its built-in scale.

### Website

The site is plain HTML, CSS and classic `<script>` files. There is no build step and no `npm install`.

**Option 1: double-click.** Open `web/index.html` in Chrome, Edge or Firefox. The dashboard works offline with its
in-page simulator. (Live MQTT and Web Crypto are more reliable when the site is served, see option 2.)

**Option 2: a local server** (recommended, matches the hosted site):

```powershell
python -m http.server 8080 -d web
```

then open <http://localhost:8080/>. Or, with Node:

```powershell
npx serve web
```

**Run the tests** (Node 22 or later, no dependencies; Node 18 and 20 also work in bash, but not in PowerShell):

```powershell
node --test tests/*.test.js
```

Useful dashboard URLs (reproducible screenshots):

- `dashboard/?mode=sim` — skip MQTT and start the offline simulator
- `dashboard/?seed=42&scenario=1-missing#/timeline` — deterministic data with a one-booklet drop
- `dashboard/?role=auditor#/chain` — open the hash-chain view as the auditor role
- `dashboard/?mode=sim&seed=42&theme=light` — white theme for report screenshots (the dashboard's default look is a dark glass style; printing always uses the white theme)
- `manual/` — build manual; use **Print / Save as PDF** to get the PDF (A4 print styles included)

## Deploy on Vercel

**Choice made:** the repo root has a `vercel.json` that tells Vercel there is no framework, no install step,
no build step, and that the site is the `web/` folder (`"outputDirectory": "web"`). You do **not** need to change
the Root Directory setting; leave it as the repo root (`./`).

Vercel's Hobby (free) plan can deploy a **private** repository that is owned by a **personal** GitHub account
(this one is). It cannot deploy private repos owned by a GitHub *organisation*, and on Hobby only the Vercel
account owner's commits trigger deploys (see "Notes" below).
Sources: <https://vercel.com/docs/git>, <https://vercel.com/docs/plans/hobby>.

Steps (one time, about five minutes):

1. Go to <https://vercel.com/signup> and choose **Continue with GitHub**. Sign in as `Mrfaheem4`. Pick the **Hobby** plan.
2. On the dashboard click **Add New… → Project**.
3. Under **Import Git Repository**, click **Adjust GitHub App Permissions** (or **Install**) if `IoT` is not listed.
   On GitHub choose **Only select repositories → Mrfaheem4/IoT** and **Save**. The repo stays private.
4. Back in Vercel, click **Import** next to `Mrfaheem4/IoT`.
5. On **Configure Project**:
   - **Project Name:** anything, e.g. `exam-custody-scale` (this becomes `exam-custody-scale.vercel.app`).
     Avoid putting "NUST" or names in it.
   - **Framework Preset:** `Other` (already implied by `vercel.json`).
   - **Root Directory:** leave as `./`.
   - **Build and Output Settings:** leave alone. `vercel.json` sets no install, no build, output `web`.
   - **Environment Variables:** none. The site has no secrets.
6. Click **Deploy**. After about 30 seconds you get a URL like `https://exam-custody-scale.vercel.app`.
7. Open it and check: landing page loads, `/dashboard/` shows the **Simulated records** banner, the badge turns to
   `LIVE (public broker)` or `OFFLINE SIMULATOR`, and `/manual/` prints.
8. Put the URL in the "Live site" row above and on the landing page.

From then on every push to `main` deploys automatically, and every other branch gets its own preview URL.

**Notes**

- **Commit author.** On Hobby, a deploy is blocked if the commit author is not the Vercel account owner.
  Commits must use an email that is linked to the `Mrfaheem4` GitHub account. Team-mates' commits will not deploy
  until the owner pushes a commit after them, or until the team moves to Pro.
- **Deployment Protection.** Vercel may protect preview URLs with a login by default. Production
  (`*.vercel.app` main URL) is public. Change it in **Project → Settings → Deployment Protection** if needed.
- **Fair use.** Hobby is for personal, non-commercial use, which a coursework project is.
- **Security headers.** `vercel.json` also sends a Content-Security-Policy that only allows scripts from the
  site itself and WebSocket connections to the two public MQTT brokers.
- **No CLI needed.** You do not need `vercel login` or `vercel deploy`; Git import does everything.

## Repo map

| Folder | What |
|---|---|
| `web/` | Everything that is deployed: landing page, `dashboard/`, `manual/`, `assets/` |
| `web/dashboard/js/` | Dashboard code: counting rule, SHA-256, hash chain, simulator, MQTT wrapper, views |
| `web/assets/vendor/` | MQTT.js and Chart.js, vendored with their licence files |
| `tests/` | `node --test` tests for the counting rule and the hash chain, plus test vectors |
| `docs/` | Architecture, data model, simulated-vs-proposed rule, privacy policy, demo script, contributing |
| `firmware/` | Tinkercad sketch with its circuit notes, and the proposed ESP32 sketch |
| `simulations/` | Simulator exports and screenshots (to be added) |
| `report/` | IEEE-format report: `main.tex`, `sections/`, `figures/` and the built `main.pdf` |
| `diagrams/` | Editable diagram sources (to be added) |

## Data and privacy

- **No real data.** Bundle IDs look like `DEMO-0007`. No names, roll numbers, course codes or exam dates.
- **Public MQTT broker caveat.** In live mode the dashboard uses the free public HiveMQ broker
  (`wss://broker.hivemq.com:8884/mqtt`, falling back to `wss://broker.emqx.io:8084/mqtt`). Anyone can read a public broker,
  so the dashboard uses a random topic prefix, sends fake data only, and never sets the retained flag.
  The proposed system uses a private broker with TLS and per-device keys.
- **Demo key.** The HMAC key in `web/dashboard/js/config.js` is a labelled demo value and protects nothing.
- **No NUST logo** or official branding. "NUST" appears only as plain text.

See `docs/PRIVACY_AND_DATA_POLICY.md`.

## Team

Group number: *placeholder*. Member names are in the report.

## Credits and licences

| Item | Licence | Where |
|---|---|---|
| Project code | MIT | `LICENSE` |
| Docs, diagrams, report and manual text | CC BY 4.0 | `LICENSE-docs.md` |
| MQTT.js | MIT | `web/assets/vendor/mqtt/` |
| Chart.js | MIT | `web/assets/vendor/chartjs/` |
| Inter typeface | SIL Open Font License 1.1 | `web/assets/fonts/` |
| Tabler Icons (inline SVG subset) | MIT | `web/assets/icons/LICENSE` |

## Contributing

See `docs/CONTRIBUTING.md`. Short version: branch `area/what`, open a PR, one review, keep `main` demo-ready.
