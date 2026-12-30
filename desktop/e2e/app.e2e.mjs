/* End-to-end check of the real Electron app: npm run test:e2e. Two independent parts, the sensor
   window and the paper records, run side by side, each with its own temporary data folder.
   Run one with: node e2e/app.e2e.mjs sensor (or records), after npm run build. A small stand-in page plays the part of Velxio: it has a load id
   and a running counter, so the test can prove the panel is never reloaded and never paused.
     SHOTS=<folder>      also save screenshots
     NO_SANDBOX=1        for Linux machines where Electron's sandbox helper is not set up */
import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.env.SHOTS;
if (shots) fs.mkdirSync(shots, { recursive: true });

/* ---------- the stand-in for Velxio ---------- */
let loads = 0;
const page = () => `<!doctype html><title>Velxio stand-in</title><body style="margin:0;background:#15161f;color:#c4c5c9;font:18px sans-serif">
<div style="padding:32px"><h1>Velxio stand-in for tests</h1><p>load <b id=l>${++loads}</b>, tick <b id=n>0</b>, frame <b id=f>0</b></p><input id=i placeholder="type here"><a id=out href="http://127.0.0.1:9/">out</a><input type=file accept=".vlx" id=imp hidden><p id=parts></p></div>
<script>window.cancelled=0;imp.onchange=async()=>{const p=JSON.parse(await imp.files[0].text());parts.innerHTML=p.components.map(c=>'<i data-component-id="'+c.id+'"></i>').join('');
setTimeout(()=>{const d=document.createElement('div');d.className='new-project-overlay';d.innerHTML='<button>Blank</button><button>Cancel</button>';d.children[0].onclick=()=>{parts.innerHTML='';d.remove()};d.children[1].onclick=()=>{window.cancelled++;d.remove()};document.body.append(d)},1500)};</script>
<script>window.loadId=${loads};window.n=0;window.frames_=0;setInterval(()=>{n.textContent=++window.n},100);(function r(){f.textContent=++window.frames_;requestAnimationFrame(r)})()</script>`;
const stub = () => new Promise((ok) => { const s = http.createServer((_q, r) => { r.setHeader('content-type', 'text/html'); r.end(page()); }); s.listen(0, '127.0.0.1', () => ok(s)); });

async function launch(userData) {
  const args = [root, `--user-data-dir=${userData}`];
  if (process.env.NO_SANDBOX) args.unshift('--no-sandbox');
  const app = await electron.launch({ timeout: 15000, executablePath: path.join(root, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : process.platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : 'electron'), args });
  const win = await app.firstWindow();
  const errors = [];
  win.on('console', (m) => { if (m.type() === 'error' && !/WebSocket|ERR_|net::/.test(m.text())) errors.push(m.text()); });
  win.on('pageerror', (e) => errors.push(String(e)));
  win.setDefaultTimeout(12000);
  await win.waitForSelector('nav');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900));
  await win.waitForFunction(() => window.innerWidth >= 1400, null, { polling: 50 });
  return { app, win, errors };
}
const nav = (win, name) => win.getByRole('navigation').getByRole('button', { name }).click();
const host = (win) => win.getByTestId('sensor-host');
const mode = (win) => host(win).getAttribute('data-mode');
const guest = (win) => win.evaluate(() => document.querySelector('webview').executeJavaScript('({ id: window.loadId, n: window.n, frames: window.frames_, text: document.getElementById("i").value })'));
const shot = async (win, name) => { if (shots) { await win.waitForTimeout(350); await win.screenshot({ path: path.join(shots, name + '.png') }); } };
const inBounds = async (win) => {
  const b = await host(win).boundingBox(), v = await win.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  assert.ok(b.x >= 0 && b.y >= 88 && b.x + b.width <= v.w && b.y + b.height <= v.h, `window outside the app: ${JSON.stringify(b)} in ${JSON.stringify(v)}`);
  return b;
};
const dragTo = async (win, x, y) => {
  const b = await win.getByTestId('drag-bar').boundingBox();
  await win.mouse.move(b.x + 120, b.y + 20); await win.mouse.down();
  await win.mouse.move(b.x + 160, b.y + 60, { steps: 4 }); await win.mouse.move(x, y, { steps: 12 }); await win.mouse.up();
};

async function sensorWindow(ctx, step) {
  let { app, win, errors } = await open(ctx);
  
  await shot(win, '01-dashboard-empty');
  // Nothing listens on port 9, so this address is always unreachable.
  await win.getByRole('button', { name: 'Settings', exact: true }).click();
  await win.getByLabel('Address').fill('http://velxio.example.com');
  await win.getByRole('button', { name: 'Save', exact: true }).click();
  await win.getByText('Use https for addresses outside this network').waitFor();
  await win.getByLabel('Address').fill('127.0.0.1:9');
  await win.getByRole('button', { name: 'Save', exact: true }).click();
  await nav(win, 'Sensor');
  await win.locator('[data-testid=velxio-state][data-state=down]').waitFor();
  await shot(win, '02-velxio-unreachable');
  step('a public http address is refused; an address that does not answer shows "not running"');

  ctx.server = await stub();
  const url = `http://127.0.0.1:${ctx.server.address().port}/editor`;
  await win.evaluate((u) => window.desktop.velxioSet(u), url);
  await win.waitForFunction(() => document.querySelector('webview'), null, { timeout: 15000 });
  await win.waitForFunction(() => !document.querySelector('[data-testid=velxio-state]'), null, { timeout: 15000 });
  step('the panel opens by itself once the address answers');

  // Like Velxio, the stand-in opens its "new project" box a moment after the scale is already shown.
  await win.getByRole('button', { name: 'Load the scale' }).click();
  await win.getByText('Loaded. Press Run in Velxio').waitFor({ timeout: 15000 });
  const box = await win.evaluate(() => document.querySelector('webview').executeJavaScript('({ open: !!document.querySelector(".new-project-overlay"), cancelled: window.cancelled, parts: document.querySelectorAll("[data-component-id]").length })'));
  assert.ok(!box.open && box.cancelled === 1 && box.parts > 0, 'Velxio dialog left open: ' + JSON.stringify(box));
  step('Load the scale also cancels the "new project" box Velxio opens late');

  await win.evaluate(() => { document.querySelector('webview').executeJavaScript('document.getElementById("i").value = "kept"'); document.querySelector('webview').dataset.mark = 'same'; });
  await win.waitForTimeout(400);
  const before = await guest(win);
  assert.equal(await mode(win), 'page');
  await shot(win, '03-sensor-velxio-standin');
  await nav(win, 'Dashboard');
  assert.equal(await mode(win), 'float');
  await win.waitForTimeout(600);
  const after = await guest(win);
  assert.equal(after.id, before.id); assert.equal(after.text, 'kept'); assert.ok(after.n > before.n + 3); assert.ok(after.frames > before.frames);
  assert.equal(await win.evaluate(() => document.querySelector('webview').dataset.mark), 'same');
  await inBounds(win);
  await shot(win, '04-dashboard-floating-velxio');
  step('Sensor to Dashboard: same <webview>, not reloaded, still running');

  await dragTo(win, 200, 300);
  const a = await inBounds(win);
  assert.ok(a.x < 200, 'the window did not follow the pointer');
  await dragTo(win, -400, -400); await inBounds(win);
  await dragTo(win, 5000, 5000); await inBounds(win);
  await dragTo(win, 420, 330);
  const placed = await inBounds(win);
  await win.getByTestId('drag-bar').focus(); await win.keyboard.press('ArrowRight');
  assert.equal((await inBounds(win)).x, placed.x + 16);
  step('dragging follows the pointer and stops at the edges; arrow keys move it too');

  const g = await win.getByTestId('resize').boundingBox();
  await win.mouse.move(g.x + 8, g.y + 8); await win.mouse.down(); await win.mouse.move(g.x + 128, g.y + 60, { steps: 6 }); await win.mouse.up();
  const big = await inBounds(win);
  assert.ok(big.width > placed.width + 80);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1100, 720));
  await win.waitForFunction(() => window.innerWidth < 1200, null, { polling: 50 });
  await win.waitForTimeout(200); await inBounds(win); await shot(win, '05-small-window');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900));
  await win.waitForFunction(() => window.innerWidth >= 1400, null, { polling: 50 });
  step('resizing works, and shrinking the app keeps the window inside');

  const c0 = await guest(win);
  await win.getByRole('button', { name: 'Close the sensor window' }).last().click();
  assert.equal(await mode(win), 'hidden');
  await win.waitForTimeout(800);
  const c1 = await guest(win);
  assert.equal(c1.id, c0.id); assert.ok(c1.n > c0.n + 4, 'the simulation paused while closed');
  await win.getByTestId('toggle-float').click();
  assert.equal(await mode(win), 'float');
  const kept = await inBounds(win);
  assert.deepEqual([kept.x, kept.width], [big.x, big.width]);
  await nav(win, 'Sensor'); assert.equal(await mode(win), 'page');
  const back = await guest(win);
  assert.equal(back.id, before.id); assert.equal(back.text, 'kept');
  step('close keeps the sensor running, reopen restores the place, and going back does not reload');

  await win.evaluate(() => document.querySelector('webview').executeJavaScript('location.href = "http://127.0.0.1:9/"; 1'));
  await win.evaluate(() => document.querySelector('webview').executeJavaScript('window.open("http://127.0.0.1:9/"); 1'));
  await win.waitForTimeout(400);
  assert.equal(await win.evaluate(() => document.querySelector('webview').getURL()), url);
  assert.equal((await guest(win)).id, before.id);
  const attached = await win.evaluate(() => new Promise((r) => { const w = document.createElement('webview'); w.src = 'https://example.com/'; w.partition = 'persist:velxio'; w.addEventListener('did-attach', () => r(true)); document.body.append(w); setTimeout(() => { w.remove(); r(false); }, 1500); }));
  assert.equal(attached, false);
  step('the panel cannot leave its origin, and a panel for another origin is refused');

  const place = await win.evaluate(() => { const f = JSON.parse(JSON.stringify(document.querySelector('[data-testid=sensor-host]').dataset)); return f.mode; });
  assert.equal(place, 'page');
  await nav(win, 'Dashboard');
  const last = await inBounds(win);
  assert.deepEqual(errors, []);
  await app.close();
  ({ app, win, errors } = await open(ctx));
  await win.getByTestId('toggle-float').click();
  const again = await inBounds(win);
  assert.deepEqual([again.x, again.y, again.width], [last.x, last.y, last.width]);
  assert.equal(await win.evaluate(() => window.desktop.velxioGet().then((v) => v.url)), url);
  assert.deepEqual(errors, []);
  step('the window place and the Velxio address survive a restart');
}

async function paperRecords(ctx, step) {
  let { app, win, errors } = await open(ctx);
  await nav(win, 'Sensor');
  await win.getByRole('button', { name: 'Built-in scale', exact: true }).click();
  await win.getByLabel('Expected count').fill('30');
  await win.getByLabel('Weight in grams', { exact: true }).fill('1160');
  await shot(win, '06-sensor-builtin');
  await win.getByTestId('weigh').click();
  await nav(win, 'Dashboard');
  await win.getByTestId('verdict').getByText('1 missing').waitFor({ timeout: 10000 });
  assert.match(await win.getByTestId('sensor-status').innerText(), /1 missing/);
  await win.getByLabel('Weight on the tray in grams').fill('1200');
  await win.getByTestId('weigh').click();
  await win.getByTestId('verdict').getByText('OK', { exact: true }).waitFor({ timeout: 10000 });
  step('a weighing on the Sensor page, and one from the floating window, both reach the dashboard');
  await nav(win, 'Sensor'); await win.getByTestId('case-chain').click(); await nav(win, 'Dashboard');
  await win.getByTestId('handover-summary').getByText(/1 booklet lost between Exam office \(in\) and Faculty/).waitFor({ timeout: 20000 });
  await win.waitForTimeout(1800);
  await shot(win, '07-dashboard-drop');
  step('a lost booklet is shown at the handover where it happened');

  await win.getByTestId('save-reading').click();
  await win.getByRole('button', { name: 'Save record' }).click();
  await win.getByRole('cell', { name: 'PR-0001', exact: true }).waitFor();
  await win.getByTestId('new-record').click();
  await win.getByLabel('Paper type', { exact: true }).last().selectOption('answer-sheet');
  await win.getByLabel('Bundle ID').fill('DEMO-0042');
  await win.getByLabel('Expected count').fill('500');
  await win.getByLabel('Weight (g)').fill('2495');
  await win.getByLabel('Note').fill('roll 412345');
  await win.getByRole('button', { name: 'Save record' }).click();
  await win.getByText('This looks like a roll number').waitFor();
  await win.getByLabel('Note').fill('Second pack');
  assert.match(await win.getByTestId('form-verdict').innerText(), /EST 500 ±5/);
  await shot(win, '08-record-form');
  await win.getByRole('button', { name: 'Save record' }).click();
  const row = win.getByRole('row', { name: /PR-0002/ });
  await row.waitFor(); assert.match(await row.innerText(), /EST 500 ±5/);
  step('records from a reading and by hand; loose sheets read "EST 500 ±5"; a roll number is refused');

  await win.getByRole('button', { name: 'Paper types' }).click();
  await win.getByTestId('new-type').click();
  await win.getByLabel('Name').fill('Map sheet'); await win.getByLabel('Weight of one (g)').fill('12.5');
  await shot(win, '09-type-form');
  await win.getByRole('button', { name: 'Save type' }).click();
  await win.getByRole('cell', { name: /Map sheet/ }).first().waitFor();
  await shot(win, '10-paper-types');
  await win.getByRole('button', { name: 'Records', exact: true }).click();
  await win.getByLabel('Search records').fill('second');
  await win.waitForFunction(() => document.querySelectorAll('[data-testid=records] tbody tr').length === 1);
  const csvFile = path.join(ctx.dir, 'out.csv');
  await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, csvFile);
  await win.getByTestId('export').click();
  await win.getByText('1 record saved to').waitFor();
  const csv = fs.readFileSync(csvFile, 'utf8');
  assert.match(csv, /about 500,5/); assert.match(csv, /DEMO-0042/); assert.doesNotMatch(csv, /PR-0001/);
  await win.getByLabel('Search records').fill('');
  await shot(win, '11-records');
  step('custom type, search and filtered CSV export');

  for (const [name, file] of [['Timeline', '12-timeline'], ['Alerts', '13-alerts'], ['Integrity', '14-integrity'], ['Calibration', '15-calibration'], ['Map', '16-map']]) {
    await nav(win, new RegExp('^' + name)); await win.getByRole('heading', { level: 1, name }).waitFor(); await shot(win, file);
  }
  await nav(win, 'Timeline');
  const pdfFile = path.join(ctx.dir, 'out.pdf');
  await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, pdfFile);
  await win.getByRole('button', { name: 'Save PDF' }).click();
  await win.getByText(/out\.pdf$/).waitFor();
  assert.equal(fs.readFileSync(pdfFile).subarray(0, 5).toString(), '%PDF-');
  if (shots) fs.copyFileSync(pdfFile, path.join(shots, 'timeline.pdf'));
  await nav(win, 'Calibration');
  await win.getByRole('button', { name: 'Set zero' }).click(); await win.getByRole('button', { name: 'Read the weight' }).click();
  await win.getByLabel('Paper type').selectOption('graph-paper'); await win.getByRole('button', { name: 'Weigh the sample' }).click();
  await win.getByRole('button', { name: 'Use for graph paper' }).click(); await win.getByText('Graph paper saved').waitFor();
  await nav(win, 'Integrity');
  await win.getByLabel('Weight of weighing 1').fill('1'); await win.getByText('Content was changed').waitFor();
  await win.getByLabel(/Role view/).selectOption('auditor');
  assert.equal(await win.getByRole('navigation').getByRole('button', { name: 'Sensor' }).count(), 0);
  await nav(win, 'Papers'); assert.ok(await win.getByTestId('new-record').isDisabled());
  await win.getByLabel(/Role view/).selectOption('demo');
  await win.getByRole('button', { name: 'Settings', exact: true }).click(); await shot(win, '17-settings');
  step('timeline PDF, calibration, tamper check and role views');

  assert.deepEqual(errors, []);
  await app.close();
  ({ app, win, errors } = await open(ctx));
  await nav(win, 'Papers');
  await win.getByRole('row', { name: /PR-0002/ }).waitFor();
  assert.equal(await win.locator('[data-testid=records] tbody tr').count(), 2);
  await win.getByRole('button', { name: 'Paper types' }).click(); await win.getByRole('cell', { name: /Map sheet/ }).first().waitFor();
  await nav(win, 'Dashboard'); await win.getByTestId('handover-summary').getByText(/lost between/).waitFor();
  await win.getByRole("button", { name: /Weighings verified (\d+) of \1 / }).waitFor();
  assert.deepEqual(errors, []);
  step('records, custom types and weighings survive a restart, and every stored weighing still verifies');
}

async function open(ctx) { Object.assign(ctx, await launch(ctx.dir)); return ctx; }

async function run(name, part) {
  const ctx = { dir: fs.mkdtempSync(path.join(os.tmpdir(), 'custody-e2e-')) };
  const log = [];
  try {
    await part(ctx, (t) => log.push('  ok  ' + t));
    console.log(`${name}\n${log.join('\n')}`);
  } catch (e) {
    const file = path.join(shots || os.tmpdir(), `failure-${name.replaceAll(' ', '-')}.png`);
    if (ctx.win) await ctx.win.screenshot({ path: file, timeout: 5000 }).catch(() => {});
    console.log(`${name}\n${log.join('\n')}\n  FAILED ${e.stack}\n  screenshot: ${file}\n  console errors: ${JSON.stringify(ctx.errors)}`);
    process.exitCode = 1;
  } finally {
    if (ctx.app) await ctx.app.close().catch(() => {});
    if (ctx.server) { ctx.server.closeAllConnections(); ctx.server.close(); }
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
}

const parts = { sensor: ['Sensor window', sensorWindow], records: ['Paper records', paperRecords] };
const chosen = process.argv[2] ? [parts[process.argv[2]]] : Object.values(parts);
await Promise.all(chosen.map((p) => run(...p)));
if (!process.exitCode) console.log('All checks passed');
