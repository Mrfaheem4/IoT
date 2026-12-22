/* The scenarios behind e2e.js. Each group is one process with its own desktop app
   profile, topic prefix and simulated ESP32, so groups can run side by side:
     node simulations/velxio/e2e.js --group booklet|handover|paper|security|all */
'use strict';
const T = require('./e2e.js');
const { until, sleep, check, results, press, setLoad, hc, schema, fs, path, crypto } = T;

const mac = (rec) => crypto.createHmac('sha256', T.KEY).update(hc.signingString(rec)).digest('hex');

async function main() {
  const group = T.arg('group', 'all');
  const wants = (g) => group === 'all' || group === g;
  const label = T.arg('label', group);
  const out = path.join(T.OUT, label);
  fs.mkdirSync(out, { recursive: true });
  const profile = fs.mkdtempSync(path.join(T.os.tmpdir(), 'ecs-e2e-'));
  const log = { serial: '' }, wire = [], t0 = Date.now();
  let A, browser, sub, page;
  try {
    // 1. The desktop app, and a second subscriber that only watches the wire.
    A = await T.openApp(profile);
    const topic = `${A.prefix}/v1/scale/VELXIO-ESP32/record`;
    check('desktop app is connected to the broker', true, (await A.win.getByText('LIVE ·').innerText()).trim());
    sub = T.mqtt.connect('wss://broker.hivemq.com:8884/mqtt', { clientId: 'ecs-e2e-' + crypto.randomBytes(4).toString('hex') });
    await new Promise((r, j) => { sub.once('connect', r); sub.once('error', j); });
    await sub.subscribeAsync(`${A.prefix}/v1/#`);
    sub.on('message', (t, p, k) => wire.push({ topic: t, retained: k.retain, raw: p.toString(), rec: JSON.parse(p.toString()) }));

    // 2. The project built through MCP, with this app's topic in the sketch.
    const src = T.arg('vlx', path.join(__dirname, 'out', 'ecs-scale-mcp.vlx'));
    const vlx = path.join(out, 'project.vlx');
    const text = fs.readFileSync(src, 'utf8');
    if (!text.includes('ecs-demo-0000000000')) throw new Error('the project must be built with the default prefix');
    fs.writeFileSync(vlx, text.replaceAll('ecs-demo-0000000000', A.prefix));
    browser = await T.chromium.launch({ channel: 'chrome', headless: !T.flag('headed') });
    page = await T.openVelxio(browser, vlx, log);
    await page.locator('.tb-btn-run').click();
    await until('ESP32 joined Wi-Fi and MQTT', Number(T.arg('boot', 240)) * 1000, () => /MQTT connected/.test(log.serial));
    check('simulated ESP32 booted and reached the broker', true, `${Math.round((Date.now() - t0) / 1000)} s from start`);
    await page.locator('[data-component-id="hx711"]').click();
    await sleep(1000);

    const view = (name) => A.win.getByRole('button', { name, exact: true }).click();
    await view('Timeline');

    /* One weighing: load, keys, then the same record on the wire and in the app. */
    async function weigh(name, grams, keys, want) {
      await setLoad(page, grams);
      const n = wire.length;
      await press(page, keys + '#');
      const m = await until('record for ' + name, 20000, () => wire[n]);
      const r = m.rec, bad = [];
      for (const [k, v] of Object.entries(want)) if (r[k] !== v) bad.push(`${k}=${JSON.stringify(r[k])}, expected ${JSON.stringify(v)}`);
      if (Math.abs(r.net_g - grams) > 0.5) bad.push(`net ${r.net_g} g for a load of ${grams} g`);
      const v = schema.validate(r); if (!v.ok) bad.push('schema: ' + v.errors);
      if (mac(r) !== r.hmac) bad.push('HMAC');
      if (m.retained) bad.push('retained');
      const row = A.win.locator('table.thin-table tbody tr', { hasText: String(r.seq) });
      const shown = await row.first().waitFor({ timeout: 8000 }).then(() => row.first().innerText()).catch(() => null);
      if (!shown) bad.push('not shown in the app');
      else if (!shown.toUpperCase().includes(r.result)) bad.push('app shows ' + shown);
      check(name, !bad.length, bad.join('; ') || `${r.net_g} g, count ${r.count}${r.u95 === null ? '' : ' ±' + r.u95}, ${r.result}, seq ${r.seq}`);
      await sleep(3300);        // the sketch holds the verdict on its LCD for 2.5 s
      return r;
    }

    if (wants('booklet')) {
      await weigh('OK: 30 booklets of 30', 1200, 'B30', { result: 'OK', count: 30, missing: 0, stage: 'hall' });
      await weigh('missing: 29 of 30', 1160, 'B30', { result: 'MISSING', count: 29, missing: 1 });
      await weigh('extra: 31 of 30', 1240, 'B30', { result: 'EXTRA', count: 31, missing: 0 });
      await weigh('empty tray', 0, 'B30', { result: 'CHECK', count: 0 });
      await weigh('overload: 5.2 kg on a 5 kg cell', 5200, 'B30', { result: 'CHECK', count: null });
      await A.win.screenshot({ path: path.join(out, 'app-booklet.png') });
    }
    if (wants('handover')) {
      const ids = [];
      for (const [stage, g, want] of [['hall', 1600, { result: 'OK', count: 40 }], ['office_in', 1600, { result: 'OK', count: 40 }],
        ['faculty', 1520, { result: 'MISSING', count: 38, missing: 2 }], ['office_out', 1520, { result: 'MISSING', count: 38, missing: 2 }]]) {
        const r = await weigh(`handover ${stage}`, g, stage === 'hall' ? 'B40' : '', { ...want, stage, expected: 40 });
        ids.push(r.bundle_id);
        if (stage === 'office_out') {
          const said = await A.win.getByText(/lost between Exam office \(in\) and Faculty/).count();
          check('the app places the loss between office (in) and faculty', said > 0 && new Set(ids).size === 1, ids[0]);
          await A.win.screenshot({ path: path.join(out, 'app-handover.png') });
          await page.screenshot({ path: path.join(out, 'velxio-handover.png') });
          await view('Chain'); await sleep(500);
          const valid = await A.win.locator('table.thin-table tbody').getByText('valid', { exact: true }).count();
          check('hash chain of the four records verifies in the app', valid === 4, `${valid} of 4 links valid`);
          await A.win.screenshot({ path: path.join(out, 'app-chain.png') });
          await view('Timeline');
        }
      }
    }
    if (wants('paper')) {
      const P = (paper_type, unit_g, mode, more) => ({ paper_type, unit_g, mode, ...more });
      await weigh('question papers: 50 of 50, counted', 500, '3D50', P('question-paper', 10, 'booklet', { result: 'OK', count: 50, u95: null }));
      const s = await weigh('answer sheets: 100 of 100, estimated', 500, '2D100', P('answer-sheet', 5, 'sheet', { result: 'WITHIN', count: 100 }));
      check('the sheet estimate carries its uncertainty', typeof s.u95 === 'number' && s.u95 >= 1, `±${s.u95} sheets`);
      await weigh('answer sheets: 1 of 100 gone is not claimed', 490, '2D100', P('answer-sheet', 5, 'sheet', { count: 98 }));
      await weigh('MCQ sheets: about 20 of 100 gone', 500, '4D100', P('mcq-sheet', 6.2, 'sheet', { result: 'MISSING', count: 81 }));
      await A.win.screenshot({ path: path.join(out, 'app-paper.png') });
    }
    if (wants('security')) {
      const real = await weigh('a genuine record first', 1200, 'B30', { result: 'OK' });
      const forged = { ...real, seq: real.seq + 5, net_g: 1160, count: 29 };                      // old HMAC, new content
      const later = { ...real, seq: real.seq + 6 }; later.hmac = 'f'.repeat(64);                    // made-up HMAC
      for (const r of [real, forged, later]) await sub.publishAsync(topic, JSON.stringify(r), { qos: 0, retain: false });
      await sleep(2000);
      const rows = await A.win.locator('table.thin-table tbody tr').count();
      await view('Chain'); await sleep(500);
      const t = await A.win.locator('li', { hasText: 'via mqtt' }).allInnerTexts();
      check('a replayed record is rejected', t.some((x) => /replay/i.test(x)), t.find((x) => /replay/i.test(x))?.split('\n')[0]);
      check('an edited record with the old HMAC is rejected', t.some((x) => /HMAC/i.test(x) && x.includes('seq ' + forged.seq)));
      check('a record with a made-up HMAC is rejected', t.some((x) => /HMAC/i.test(x) && x.includes('seq ' + later.seq)));
      check('none of them entered the bundle', rows === 1, `${rows} record stored`);
      await A.win.screenshot({ path: path.join(out, 'app-rejected.png') });
      await view('Timeline');
      await weigh('the scale still works afterwards', 1200, '', { result: 'OK' });
    }
  } catch (e) {
    check('run completed', false, e.message.split('\n')[0]);
    if (page) await page.screenshot({ path: path.join(out, 'velxio-failure.png') }).catch(() => {});
    if (A) await A.win.screenshot({ path: path.join(out, 'app-failure.png') }).catch(() => {});
  } finally {
    const failed = results.filter((r) => !r.ok).length;
    fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ simulated: true, group, when: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), failed, results, wire: wire.map((w) => w.rec) }, null, 2) + '\n');
    fs.writeFileSync(path.join(out, 'serial.txt'), log.serial);
    if (page) await page.locator('.tb-btn-stop').click({ timeout: 3000 }).catch(() => {});
    if (browser) await browser.close();
    if (sub) sub.end(true);
    if (A) { await A.app.close(); A.srv.close(); }
    fs.rmSync(profile, { recursive: true, force: true });
    console.log(`${results.length - failed} passed, ${failed} failed, ${Math.round((Date.now() - t0) / 1000)} s`);
    process.exitCode = failed ? 1 : 0;
  }
}
module.exports = { main };
