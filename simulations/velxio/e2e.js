#!/usr/bin/env node
/* End-to-end test of the SIMULATED scale:
     Velxio ESP32 (local, 127.0.0.1) -> public MQTT broker -> desktop app (Electron).
   The script works in the simulator's own page with Playwright: Run, the HX711 load
   slider and the keypad keys. It reads the result in the desktop app's window and,
   as an independent witness, with its own MQTT subscriber.

     node simulations/velxio/e2e.js [--group booklet|handover|paper|security] [--runs 3]
                                    [--vlx file] [--desktop dir] [--out dir] [--headed]

   Without --group all four run, two at a time, each with its own app window, topic and
   simulated ESP32. Build the project first with build_sensor.py.

   Fake data only: the broker is public and the HMAC key is a public demo key. */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { execFileSync, spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const flag = (n) => process.argv.includes('--' + n);
const RUNS = Number(arg('runs', 1));
const DESKTOP = path.resolve(arg('desktop', path.join(ROOT, 'desktop')));
const OUT = path.resolve(arg('out', path.join(__dirname, 'out')));
const VELXIO = process.env.VELXIO_URL || 'http://127.0.0.1:3080';
const KEY = 'demo-only-not-secure-ecs-2026';

function findPlaywright() {
  const g = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim();
  const places = [process.env.PLAYWRIGHT_CORE, 'playwright-core', 'playwright', path.join(g, '@playwright/cli/node_modules/playwright-core'), path.join(g, 'playwright')];
  for (const p of places.filter(Boolean)) { try { return require(p); } catch { /* next */ } }
  throw new Error('Playwright not found: npm i -g @playwright/cli, or set PLAYWRIGHT_CORE');
}
const { chromium, _electron } = findPlaywright();
const mqtt = require(require.resolve('mqtt', { paths: [DESKTOP] }));
const hc = require(path.join(DESKTOP, '..', 'web', 'dashboard', 'js', 'hashchain.js'));
const schema = require(path.join(DESKTOP, '..', 'web', 'dashboard', 'js', 'schema.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, ms, fn) {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timeout: ' + what); await sleep(150); }
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`);
}

/* ---- desktop app: Vite dev server plus the real Electron shell, as in "npm run dev" ---- */
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
async function serve() {
  if (process.env.ECS_VITE_PORT) return { port: Number(process.env.ECS_VITE_PORT), close: () => {} };
  const port = await freePort();
  const proc = spawn(process.execPath, [path.join(DESKTOP, 'node_modules/vite/bin/vite.js'), '--port', String(port), '--logLevel', 'error'], { cwd: DESKTOP, stdio: 'inherit' });
  await until('Vite', 20000, () => fetch(`http://127.0.0.1:${port}/`).then((r) => r.ok).catch(() => false));
  return { port, close: () => proc.kill() };
}
async function openApp(profile) {
  const srv = await serve();
  // An unpackaged app always opens 127.0.0.1:5174. Another checkout may be using that
  // port, so this process alone is pointed at its own server.
  const app = await _electron.launch({
    executablePath: require(path.join(DESKTOP, 'node_modules', 'electron')),
    args: [DESKTOP, '--dev', `--user-data-dir=${profile}`, `--host-resolver-rules=MAP 127.0.0.1:5174 127.0.0.1:${srv.port}`]
  });
  const win = await app.firstWindow();
  // Two versions of the app are supported: the first one, and the redesign with an Integrity page.
  await win.getByText(/LIVE ·|^Connected$/).first().waitFor({ timeout: 15000 }).catch(async (e) => { await win.screenshot({ path: path.join(OUT, 'app-no-broker.png') }); const said = (await win.locator('body').innerText()).slice(0, 200); await app.close(); srv.close(); throw new Error('the app is not connected: ' + (said || 'blank window')); });
  const redesign = await win.getByRole('button', { name: 'Integrity', exact: true }).count() > 0;
  const view = (name) => win.getByRole('button', { name, exact: true }).click();
  const ui = redesign ? {
    row: (seq) => win.locator(`tr[data-seq="${seq}"]`), rows: () => win.locator('tr[data-seq]').count(),
    result: (row) => row.getAttribute('data-result'), chain: () => view('Integrity'), valid: 'Valid', rejected: 'li:has-text("sequence")', seq: 'sequence '
  } : {
    row: (seq) => win.locator('table.thin-table tbody tr', { hasText: String(seq) }), rows: () => win.locator('table.thin-table tbody tr').count(),
    result: async (row) => (await row.innerText()).toUpperCase(), chain: () => view('Chain'), valid: 'valid', rejected: 'li:has-text("via mqtt")', seq: 'seq '
  };
  return { app, win, srv, view, ui, redesign, prefix: await win.evaluate(() => localStorage.getItem('ecs-prefix')) };
}

/* ---- Velxio page ---- */
async function openVelxio(browser, vlx, log) {
  const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } });
  page.on('websocket', (ws) => ws.on('framereceived', (f) => {
    let m; try { m = JSON.parse(f.payload); } catch { return; }
    if (m.type === 'serial_output') log.serial += m.data && m.data.data || '';
  }));
  await page.goto(VELXIO + '/editor/');
  await page.locator('input[type=file][accept*=".vlx"]').first().setInputFiles(vlx, { timeout: 30000 });
  await page.locator('[data-component-id="keypad"]').waitFor({ timeout: 30000 });
  // Velxio offers a new project a moment after an import; Cancel keeps the import.
  const cancel = page.locator('.new-project-overlay').getByRole('button', { name: 'Cancel' });
  await cancel.click({ timeout: 6000 }).catch(() => {});
  await page.getByRole('button', { name: 'Circuit', exact: true }).click();
  await sleep(800);
  return page;
}
/* Hold each key until the sketch reports it, as a person watching the LCD would: the emulated
   LCD redraw takes a while, and a quick tap during it is lost. The longest hold is recorded. */
async function press(page, keys, log) {
  for (const k of keys) {
    const at = log.serial.length, t = Date.now();
    await page.locator(`wokwi-membrane-keypad [data-key-name="${k}"]`).hover({ timeout: 5000 });
    await page.mouse.down();
    await until(`key ${k} seen by the sketch`, 5000, () => log.serial.includes('[KEY] ' + k, at)).finally(() => page.mouse.up());
    log.slowestKey = Math.max(log.slowestKey || 0, Date.now() - t);
    await sleep(200);
  }
}
async function setLoad(page, grams) {
  await page.locator('wokwi-potentiometer#load').evaluate((el, g) => {
    el.value = g;
    for (const t of ['input', 'change']) el.dispatchEvent(new Event(t, { bubbles: true }));
  }, grams);
  await sleep(700);       // a few HX711 conversions at 10 per second
}

/* All groups: one shared Vite server, at most two simulated boards at once. */
async function runAll() {
  const srv = await serve(), jobs = [], done = [];
  const groups = ['booklet', 'handover', 'paper', 'security'];
  for (let n = 1; n <= RUNS; n++) for (const g of groups) jobs.push({ g, label: `run${n}-${g}` });
  const pass = process.argv.slice(2);
  const worker = async () => {
    for (let j; (j = jobs.shift());) {
      let text = '';
      const code = await new Promise((r) => {
        const c = spawn(process.execPath, [__filename, ...pass, '--group', j.g, '--label', j.label], { env: { ...process.env, ECS_VITE_PORT: String(srv.port) } });
        c.stdout.on('data', (d) => { text += d; }); c.stderr.on('data', (d) => { text += d; }); c.on('close', r);
      });
      done.push({ ...j, code }); console.log(`== ${j.label}\n${text}`);
    }
  };
  const t = Date.now();
  await Promise.all([worker(), sleep(3000).then(worker)]);
  srv.close();
  const bad = done.filter((d) => d.code).map((d) => d.label);
  console.log(`${done.length - bad.length} of ${done.length} groups passed in ${Math.round((Date.now() - t) / 1000)} s${bad.length ? ', failed: ' + bad.join(', ') : ''}`);
  process.exitCode = bad.length ? 1 : 0;
}

module.exports = { until, sleep, check, results, openApp, openVelxio, press, setLoad, chromium, mqtt, hc, schema, OUT, KEY, ROOT, crypto, os, fs, path, RUNS, arg, flag };
if (require.main === module) (arg('group') ? require('./e2e-scenarios.js').main() : runAll()).catch((e) => { console.error(e); process.exit(1); });
