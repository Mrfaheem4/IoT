// Drives the scale inside Velxio's page with Playwright: loads the project, presses Run,
// turns the knobs, presses keypad keys, and watches the records that reach the broker.
// The ESP32 connects through a small TCP relay in the Velxio container, so the network can
// be cut for real by ending the relay.
import fs from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const repo = path.resolve(here, '../../../..');
const { buildVlx } = require('../make-vlx.js');
const hashchain = require(path.join(repo, 'web/dashboard/js/hashchain.js'));
const mqtt = createRequire(path.join(repo, 'desktop/package.json'))('mqtt');
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || path.join(repo, 'desktop/package.json'))('playwright');
const KEY = 'demo-only-not-secure-ecs-2026';
const BOX = process.env.VELXIO_CONTAINER || 'ecs-velxio';
const boxIp = () => execFileSync('docker', ['inspect', BOX, '--format', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}']).toString().trim();
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs inside the Velxio container and ends when its input closes.
const RELAY_PY = `
import asyncio, sys, os, threading
async def pipe(r, w):
    try:
        while (d := await r.read(4096)): w.write(d); await w.drain()
    except Exception: pass
    w.close()
async def on(r, w):
    r2, w2 = await asyncio.open_connection("broker.hivemq.com", 1883)
    await asyncio.gather(pipe(r, w2), pipe(r2, w))
async def main():
    s = await asyncio.start_server(on, "0.0.0.0", int(sys.argv[1]), reuse_address=True)
    print("up", flush=True)
    threading.Thread(target=lambda: (sys.stdin.read(), os._exit(0)), daemon=True).start()
    await s.serve_forever()
asyncio.run(main())`;
export class Relay {                             // ESP32 -> relay -> public broker
  constructor(port) { this.port = port; }
  async up() {
    this.p = spawn('docker', ['exec', '-i', BOX, 'python3', '-c', RELAY_PY, String(this.port)], { stdio: ['pipe', 'pipe', 'inherit'] });
    await new Promise((ok, no) => { this.p.stdout.once('data', ok); this.p.once('exit', () => no(new Error('relay did not start'))); });
  }
  async cut() { const p = this.p; this.p = null; if (p) { const gone = new Promise((r) => p.once('exit', r)); p.stdin.end(); await gone; } }
}

export async function start({ url = 'http://localhost:3080/editor', prefix, port, shots }) {
  const relay = new Relay(port); await relay.up();
  const records = [], diags = [], ctx = { key: KEY };
  const sub = await mqtt.connectAsync('mqtt://broker.hivemq.com:1883', { clientId: 'ecs-test-' + prefix.slice(-6) });
  let chain = Promise.resolve();
  sub.on('message', (t, p) => {
    const m = JSON.parse(p.toString());
    if (t.endsWith('/record')) chain = chain.then(async () => { const v = await hashchain.ingest(m, ctx); records.push({ ...m, accepted: v.accepted, why: v.reason }); });
    else if (t.endsWith('/diag')) diags.push(m.d);
  });
  await sub.subscribeAsync(prefix + '/v1/#');

  const vlx = path.join(shots, prefix + '.vlx');
  fs.writeFileSync(vlx, JSON.stringify(buildVlx(prefix, { broker: boxIp(), port })));
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const page = await browser.newPage({ viewport: { width: 1680, height: 1050 } });
  const log = []; let serial = '';
  page.on('console', (m) => log.push(m.type() + ' ' + m.text()));
  page.on('websocket', (ws) => ws.on('framereceived', (f) => {
    try { const m = JSON.parse(f.payload); if (m.type === 'serial_output') serial += m.data.data; else if (!/gpio|spi|ledc|pin/.test(m.type)) log.push('ws ' + JSON.stringify(m).slice(0, 300)); } catch { /* binary */ }
  }));
  const set = (id, v) => page.evaluate(([i, x]) => { const e = document.getElementById(i); e.value = x; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); }, [id, v]);
  const ROWS = ['123A', '456B', '789C', '*0#D'];
  const s = {
    page, relay, records, diags, log, vlx, set, serial: () => serial,
    shot: (name) => page.screenshot({ path: path.join(shots, name + '.png') }),
    async until(what, test, ms = 30000) { const t0 = Date.now(); for (;;) { const v = await test(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timed out: ' + what); await sleep(200); } },
    async load() {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      const input = page.locator('input[type=file][accept*=".vlx"]').first();
      await input.waitFor({ state: 'attached', timeout: 30000 });
      await input.setInputFiles(vlx);
      await page.locator('#tray').waitFor({ state: 'attached', timeout: 30000 });
      const cancel = page.getByRole('button', { name: 'Cancel' });      // "Start a new project" opens after an import
      await cancel.click({ timeout: 6000 }).catch(() => {});
    },
    run: () => page.locator('.tb-btn-run').first().click(),
    async world({ g, mm, x, y }) {               // what lies on the tray
      if (g !== undefined) await set('mass', g);
      if (mm !== undefined) await set('gauge', Math.round(mm * 10));
      if (x !== undefined) await set('posx', x + 200);
      if (y !== undefined) await set('posy', y + 200);
      await sleep(900);
    },
    async slider(part, index, value) {           // a slider in the part's own Velxio panel
      const panel = page.locator('.sensor-control-panel');
      if (!await panel.count()) {                // a click on the part, which may lie outside the visible canvas
        await page.evaluate(async (id) => {
          const e = document.querySelector(`[data-component-id="${id}"]`), o = { bubbles: true, cancelable: true, button: 0, clientX: 900, clientY: 600 };
          e.dispatchEvent(new MouseEvent('mousedown', { ...o, buttons: 1 })); await new Promise((r) => setTimeout(r, 80)); e.dispatchEvent(new MouseEvent('mouseup', o));
        }, part);
        await panel.waitFor({ timeout: 8000 });
      }
      await panel.locator('input[type=range]').nth(index).fill(String(value)); await sleep(1500);
    },
    tilt: (g) => s.slider('motion', 0, g),       // X axis of the MPU6050, in g
    humidity: (rh) => s.slider('climate', 1, rh),
    async key(k) {
      const row = ROWS.findIndex((r) => r.includes(k)), column = ROWS[row].indexOf(k), at = serial.length;
      const fire = (t) => page.evaluate(([type, d]) => document.getElementById('keypad').dispatchEvent(new CustomEvent(type, { detail: d, bubbles: true })), [t, { key: k, row, column }]);
      // Held until the scale answers, as a person would: a loaded simulator can miss a short press.
      await fire('button-press'); await sleep(200);
      try { await s.until('the scale to answer key ' + k, () => serial.slice(at).includes('[KEY]'), 15000); } finally { await fire('button-release'); }
      await sleep(900); return at;                // long enough for the release to be seen too
    },
    async keys(str) { for (const k of str) await s.key(k); },
    async weigh(count) {
      const at = serial.length; await s.keys(String(count ?? '') + '#');
      await s.until('a verdict', () => /-> (OK|MISSING|EXTRA|CHECK|WITHIN)|unstable/.test(serial.slice(at)), 25000);
      return serial.slice(at).split('\n').find((l) => l.includes('-> ')) || 'unstable';
    },
    async record(n) { await s.until('a record at the broker', () => records.length > n, 25000); return records[n]; },
    async scan(label) {                          // 1..7
      await set('label', label - 1); await sleep(700); const at = serial.length, b = page.locator('#scan');
      const push = (t) => b.evaluate((e, type) => { e.pressed = type === 'button-press'; e.dispatchEvent(new CustomEvent(type, { bubbles: true })); }, t);
      await push('button-press'); await sleep(700); await push('button-release'); await sleep(900); return serial.slice(at);
    },
    async boot() { await s.load(); await s.run(); await s.until('the scale to be ready', () => serial.includes('[SCALE] ready'), 420000); await s.until('MQTT', () => serial.includes('MQTT connected'), 60000); await s.until('network time', () => serial.includes('[TIME] network time'), 60000); },
    async stop() { await browser.close(); await sub.endAsync(); await relay.cut(); }
  };
  return s;
}
