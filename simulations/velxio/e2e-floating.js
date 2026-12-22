#!/usr/bin/env node
/* The main flow with the real local Velxio, for the basic and then the advanced scale, in one app
   window: load and run the scale on the Sensor page, change to the Dashboard, and keep weighing in
   the floating window. The panel must not reload, and each record has to reach the dashboard over
   the broker. The knobs and keys are driven by scripted events. SIMULATED data.
     node simulations/velxio/e2e-floating.js [--desktop dir] [--out dir] */
'use strict';
const T = require('./e2e.js');
const { until, sleep, check, results, fs, path } = T;

const MODELS = {
  basic: { button: 'Basic', id: 'VELXIO-ESP32', pause: 300, load: (n) => ({ load: n * 40 }) },
  advanced: { button: 'Advanced', id: 'VELXIO-PRO', pause: 900, load: (n) => ({ mass: n * 40, gauge: n * 9 }) }
};

(async () => {
  const profile = fs.mkdtempSync(path.join(T.os.tmpdir(), 'ecs-e2e-')), out = path.join(T.OUT, 'floating');
  fs.mkdirSync(out, { recursive: true });
  let A; const t0 = Date.now(), seen = [];
  const sub = T.mqtt.connect('wss://broker.hivemq.com:8884/mqtt', { clientId: 'ecs-test-' + T.crypto.randomBytes(4).toString('hex') });
  const guest = (code) => A.win.evaluate((c) => document.querySelector('webview').executeJavaScript(c), code);
  const text = () => guest('document.body.innerText');
  const shot = (n) => A.win.screenshot({ path: path.join(out, n + '.png') });
  const mode = () => A.win.getByTestId('sensor-host').getAttribute('data-mode');
  const knobs = (o) => guest(`(() => { for (const [id, v] of Object.entries(${JSON.stringify(o)})) { const e = document.querySelector('wokwi-potentiometer#' + id); e.value = v; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); } })()`);
  async function key(k, m) {
    const rows = ['123A', '456B', '789C', '*0#D'], row = rows.findIndex((r) => r.includes(k)), column = rows[row].indexOf(k);
    const count = async () => (await text()).split('[KEY] ' + k).length, before = await count();
    const fire = (t) => guest(`document.querySelector('wokwi-membrane-keypad').dispatchEvent(new CustomEvent('${t}', { bubbles: true, detail: { key: '${k}', row: ${row}, column: ${column} } }))`);
    await fire('button-press');
    await until('key ' + k, 15000, async () => (await count()) > before).finally(() => fire('button-release'));
    await sleep(m.pause);
  }
  async function weigh(m, booklets, keys) {
    const n = seen.length;
    await knobs(m.load(booklets)); await sleep(1200);
    for (const k of keys) await key(k, m);
    await until('a record at the broker', 30000, () => seen.length > n);
    await sleep(4000);                               // the scale moves on to the next handover
    return seen[n];
  }
  try {
    A = await T.openApp(profile);
    sub.on('message', (t, p) => { if (t.endsWith('/record')) seen.push(JSON.parse(p.toString())); });
    await new Promise((ok, no) => sub.subscribe(A.prefix + '/v1/#', (e) => (e ? no(e) : ok())));
    for (const [name, m] of Object.entries(MODELS)) {
      await A.view('Sensor');
      await A.win.getByRole('group', { name: 'Scale model' }).getByRole('button', { name: m.button }).click();
      const load = A.win.getByRole('button', { name: 'Load the scale' });
      await until('the Load button', 30000, () => load.isEnabled().catch(() => false));
      await load.click();
      await A.win.getByText(/Loaded\. Press Run/).waitFor({ timeout: 45000 });
      const parts = await guest("[...document.querySelectorAll('[data-component-id]')].map((e) => e.dataset.componentId)");
      check(`${name}: Load the scale opens this scale, and only this one`, parts.includes('hx711') === (name === 'basic') && parts.includes('tray') === (name === 'advanced'), `${parts.length} parts`);
      await guest(`window.__mark = '${name}'; [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Circuit').click()`);
      const t = Date.now();
      await guest("document.querySelector('.tb-btn-run').click()");
      await until('the board to be ready', 420000, async () => { const s = await text(); return /MQTT connected/.test(s) && (name === 'basic' || (/\[SCALE\] ready/.test(s) && /\[TIME\] network time/.test(s))); });
      check(`${name}: runs in the app and reaches the broker`, true, `${Math.round((Date.now() - t) / 1000)} s after Run`);
      await sleep(1500); await shot(name + '-1-sensor');

      await A.view('Dashboard'); await sleep(600);
      check(`${name}: Dashboard keeps the sensor in the floating window`, await mode() === 'float');
      let r = await weigh(m, 30, 'B30#');
      check(`${name}: 30 of 30 booklets, weighed in the floating window`, r.scale_id === m.id && r.result === 'OK' && r.count === 30, `${r.net_g} g, ${r.result}`);
      await A.win.getByTestId('sensor-host').getByText(r.bundle_id).waitFor({ timeout: 10000 });
      await A.win.getByText('30 of 30, answer booklet').waitFor({ timeout: 10000 });     // the large result on the dashboard
      const bundle = r.bundle_id;

      const b = await A.win.getByTestId('drag-bar').boundingBox();
      await A.win.mouse.move(b.x + 120, b.y + 20); await A.win.mouse.down(); await A.win.mouse.move(b.x - 300, b.y - 120, { steps: 10 }); await A.win.mouse.up();
      const moved = await A.win.getByTestId('drag-bar').boundingBox();
      await A.win.getByTestId('sensor-host').getByRole('button', { name: 'Close the sensor window' }).click();
      const hidden = await mode() === 'hidden';
      r = await weigh(m, 28, '#');
      check(`${name}: dragged and closed, the sensor still sends`, moved.x < b.x - 100 && hidden && r.bundle_id === bundle && r.stage === 'office_in' && r.result === 'MISSING' && r.missing === 2, `${r.stage}, ${r.missing} missing`);
      await A.win.getByTestId('toggle-float').click();
      check(`${name}: reopened, and Velxio was never reloaded`, await mode() === 'float' && await guest('window.__mark') === name);
      await A.win.getByTestId('sensor-host').getByText('2 missing').waitFor({ timeout: 10000 });
      await sleep(500); await shot(name + '-2-dashboard');

      await A.view('Timeline');
      const row = A.win.locator(`tr[data-seq="${r.seq}"]`);
      await row.waitFor({ timeout: 15000 });
      check(`${name}: both weighings are in the app's timeline`, await row.getAttribute('data-result') === 'MISSING', (await row.innerText()).replace(/\s+/g, ' '));
      await shot(name + '-3-timeline');
    }
  } catch (e) {
    check('run completed', false, e.message.split('\n')[0]);
    if (A) { await shot('failure').catch(() => {}); fs.writeFileSync(path.join(out, 'failure.txt'), await text().catch(() => '')); }
  } finally {
    sub.end(true);
    if (A) { await A.app.close(); A.srv.close(); }
    fs.rmSync(profile, { recursive: true, force: true });
    const failed = results.filter((r) => !r.ok).length;
    fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ simulated: true, when: new Date().toISOString(), failed, results }, null, 2) + '\n');
    console.log(`${results.length - failed} passed, ${failed} failed, ${Math.round((Date.now() - t0) / 1000)} s`);
    process.exitCode = failed ? 1 : 0;
  }
})();
