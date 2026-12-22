#!/usr/bin/env node
/* The whole path inside the desktop app: the app's own "Load" button puts make-vlx.js into the
   real local Velxio in the app's panel, then Run, the load knob and the keypad are worked in
   that panel, and the record has to come back to the app over the broker. SIMULATED data.
     node simulations/velxio/e2e-in-app.js --desktop dir      (needs the redesigned app) */
'use strict';
const T = require('./e2e.js');
const { until, sleep, check, results, fs, path } = T;

(async () => {
  const profile = fs.mkdtempSync(path.join(T.os.tmpdir(), 'ecs-e2e-')), out = path.join(T.OUT, 'in-app');
  fs.mkdirSync(out, { recursive: true });
  let A; const t0 = Date.now();
  const guest = (code) => A.win.evaluate((c) => document.querySelector('webview').executeJavaScript(c), code);
  const text = () => guest('document.body.innerText');
  try {
    A = await T.openApp(profile);
    await A.view('Sensor');
    const load = A.win.getByRole('button', { name: /^Load/ }).first();
    await until('the Load button', 30000, () => load.isEnabled().catch(() => false));
    await load.click();
    await A.win.getByText(/Loaded\. Press Run/).waitFor({ timeout: 45000 });
    check("the app's Load button puts the scale into the real Velxio", true);
    // Velxio offers a new project over the loaded one. A person has to press Cancel first.
    const cancel = "[...document.querySelectorAll('.new-project-overlay button')].find((b) => b.textContent.trim() === 'Cancel')";
    const covered = await until('dialog', 8000, () => guest(`!!${cancel}`)).catch(() => false);
    if (covered) { await A.win.screenshot({ path: path.join(out, 'app-new-project-dialog.png') }); await guest(`${cancel}.click()`); await sleep(500); }
    check('the board is free to use', await guest("!document.querySelector('.new-project-overlay')"), covered ? "after Cancel in Velxio's new-project dialog" : 'no dialog');
    await guest("document.querySelector('.tb-btn-run').click()");
    await until('ESP32 on the broker', 120000, async () => /MQTT connected/.test(await text()));
    check('the ESP32 runs in the panel and reaches the broker', true, `${Math.round((Date.now() - t0) / 1000)} s from start`);
    await guest("(() => { const e = document.querySelector('wokwi-potentiometer#load'); e.value = 1160; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); })()");
    await sleep(800);
    for (const k of 'B30#') {
      const row = ['123A', '456B', '789C', '*0#D'].findIndex((r) => r.includes(k)), column = ['123A', '456B', '789C', '*0#D'][row].indexOf(k);
      const count = async () => (await text()).split('[KEY] ' + k).length, before = await count();
      const fire = (t) => guest(`document.querySelector('wokwi-membrane-keypad').dispatchEvent(new CustomEvent('${t}', { bubbles: true, detail: { key: '${k}', row: ${row}, column: ${column} } }))`);
      await fire('button-press');
      await until('key ' + k, 5000, async () => (await count()) > before).finally(() => fire('button-release'));
      await sleep(200);
    }
    await until('the verdict in the serial log', 15000, async () => /MISSING/.test(await text())).catch(() => {});
    await A.win.screenshot({ path: path.join(out, 'app-with-velxio.png') });
    await A.view('Timeline');
    const row = A.win.locator('tr[data-seq]').first();
    await row.waitFor({ timeout: 20000 });
    check('29 of 30 booklets arrive in the app as MISSING', await row.getAttribute('data-result') === 'MISSING', (await row.innerText()).replace(/\s+/g, ' '));
    await A.win.screenshot({ path: path.join(out, 'app-timeline.png') });
  } catch (e) {
    check('run completed', false, e.message.split('\n')[0]);
    if (A) await A.win.screenshot({ path: path.join(out, 'app-failure.png') }).catch(() => {});
  } finally {
    if (A) { await A.app.close(); A.srv.close(); }
    fs.rmSync(profile, { recursive: true, force: true });
    const failed = results.filter((r) => !r.ok).length;
    fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ simulated: true, when: new Date().toISOString(), failed, results }, null, 2) + '\n');
    console.log(`${results.length - failed} passed, ${failed} failed, ${Math.round((Date.now() - t0) / 1000)} s`);
    process.exitCode = failed ? 1 : 0;
  }
})();
