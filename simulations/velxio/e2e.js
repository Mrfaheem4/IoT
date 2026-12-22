#!/usr/bin/env node
/* End-to-end test of the SIMULATED scale:
     Velxio ESP32 (local, 127.0.0.1) -> public MQTT broker -> desktop app (Electron).
   The script works in the simulator's own page with Playwright: Run, the HX711 load
   slider and the keypad keys. It reads the result in the desktop app's window and,
   as an independent witness, with its own MQTT subscriber.

     node simulations/velxio/e2e.js [--runs 3] [--vlx file] [--desktop dir] [--out dir] [--headed]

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
    args: [DESKTOP, `--user-data-dir=${profile}`, `--host-resolver-rules=MAP 127.0.0.1:5174 127.0.0.1:${srv.port}`]
  });
  const win = await app.firstWindow();
  await win.getByText('LIVE ·').waitFor({ timeout: 15000 }).catch(async (e) => { await win.screenshot({ path: path.join(OUT, 'app-no-broker.png') }); throw new Error('app at ' + win.url() + ' is not connected: ' + (await win.locator('body').innerText()).slice(0, 200)); });
  return { app, win, srv, prefix: await win.evaluate(() => localStorage.getItem('ecs-prefix')) };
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
  await page.locator('[data-component-id="hx711"]').waitFor({ timeout: 30000 });
  // Velxio offers a new project a moment after an import; Cancel keeps the import.
  const cancel = page.locator('.new-project-overlay').getByRole('button', { name: 'Cancel' });
  await cancel.click({ timeout: 6000 }).catch(() => {});
  await page.getByRole('button', { name: 'Circuit', exact: true }).click();
  await sleep(800);
  return page;
}
async function press(page, keys) {
  for (const k of keys) {
    await page.locator(`wokwi-membrane-keypad [data-key-name="${k}"]`).hover();
    await page.mouse.down(); await sleep(120); await page.mouse.up(); await sleep(180);
  }
}
async function setLoad(page, grams) {
  const slider = page.locator('.sensor-control-panel .sensor-slider');
  if (!(await slider.isVisible().catch(() => false))) await page.locator('[data-component-id="hx711"]').click();
  await slider.fill(String(grams / 1000));
  await sleep(350);       // a few HX711 conversions at 10 per second
}

module.exports = { until, sleep, check, results, openApp, openVelxio, press, setLoad, chromium, mqtt, hc, schema, OUT, KEY, ROOT, crypto, os, fs, path, RUNS, arg, flag };
if (require.main === module) require('./e2e-scenarios.js').main().catch((e) => { console.error(e); process.exit(1); });
