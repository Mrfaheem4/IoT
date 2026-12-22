// The demonstration, run in the simulator:  node run-in-velxio.mjs <count|faults|network|calibrate|humidity|restart> [out dir]
// Each group starts its own ESP32 with its own topic, so the groups can run side by side.
// PREFIX=<the topic shown in the desktop app> sends the records to a running app.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { start, sleep } from './velxio-driver.mjs';

const group = process.argv[2], out = path.resolve(process.argv[3] || path.join(os.tmpdir(), 'ecs-scale-pro'));
const GROUPS = {
  async count(s, t) {
    t('self-test passes', /"ok":true,"failed":""/.test(s.serial()), s.serial().split('\n').find((l) => l.includes('self_test')));
    t('label 1 fills in the bundle', (await s.scan(1)).includes('[SCAN] VP-1001 answer-booklet x30'));
    await s.world({ g: 1200, mm: 27 });
    let l = await s.weigh(); let r = await s.record(0);
    t('30 booklets are OK', r.result === 'OK' && r.count === 30 && r.accepted, l); await s.shot('count-ok');
    await sleep(3500); await s.world({ g: 1160, mm: 26.1 }); l = await s.weigh(); r = await s.record(1);
    t('one booklet gone at the next handover', r.result === 'MISSING' && r.missing === 1 && r.stage === 'office_in' && r.accepted, l); await s.shot('count-missing');
    await sleep(3500); t('damaged label is refused', !(await s.scan(7)).includes('[SCAN]') && s.serial().includes('label_rejected')); await sleep(1500);
    await s.scan(3); await s.world({ g: 600, mm: 12.5 }); l = await s.weigh(); r = await s.record(2);
    t('120 loose sheets are an estimate', r.result === 'WITHIN' && r.mode === 'sheet' && r.u95 > 0 && r.accepted, l + ' u95=' + r.u95); await s.shot('count-sheets');
    await sleep(3500); await s.world({ g: 585, mm: 12.2 }); l = await s.weigh(); r = await s.record(3);
    t('three sheets gone since the hall', r.result === 'MISSING' && r.missing === 3 && r.accepted, l + ' u95=' + r.u95);
  },
  async faults(s, t) {
    const check = async (name, reason, world, count) => {
      if (world) await s.world(world); const n = s.records.length, l = await s.weigh(count), r = await s.record(n);
      t(name, r.result === 'CHECK' && l.includes(reason) && r.accepted, l); await s.shot('fault-' + reason.replace(/ /g, '-')); await sleep(3300);
    };
    await check('bundle hanging off the tray', 'off centre', { g: 1200, mm: 27, x: 90, y: 0 }, 30);
    await s.world({ x: 0 });
    await check('four booklets swapped for metal', 'weight and thickness differ', { mm: 23.4 });
    await s.keys('D1A#'); await sleep(400);        // operator picks "question paper" by mistake
    await check('wrong paper type selected', 'wrong paper type', { mm: 27 });
    await s.keys('D1AAAAA#'); await sleep(400);    // back to answer booklets
    await s.set('cut', 1); await sleep(900); await check('a load cell cable is cut', 'load cell fault');
    await s.set('cut', 0); await sleep(900);
    await s.set('case', 1); await s.until('tamper', () => s.serial().includes('[TAMPER] case opened')); await s.set('case', 0); await sleep(900);
    await check('case opened, then closed again', 'case opened');
    await s.keys('D51111#'); await sleep(1800); t('wrong supervisor code is refused', s.serial().includes('"tamper_clear","ok":false'));
    await s.keys('D52026#'); await sleep(1800); t('supervisor clears the tamper flag', s.serial().includes('"tamper_clear","ok":true'));
    const n = s.records.length, l = await s.weigh(), r = await s.record(n); t('normal again afterwards', r.result === 'OK' && r.count === 30, l);
  },
  async network(s, t) {
    await s.world({ g: 1200, mm: 27 }); let l = await s.weigh(30); let r = await s.record(0); t('online weighing arrives', r.accepted && r.result === 'OK', l); await sleep(3500);
    await s.relay.cut(); await sleep(1500);
    await s.weigh(); await sleep(3500); await s.world({ g: 1120, mm: 25.2 }); await s.weigh(); await sleep(3500); await s.shot('network-offline');
    t('nothing arrives while the network is cut', s.records.length === 1, s.records.length + ' record(s)');
    t('both weighings wait in flash', !/outbox write failed/i.test(s.serial()) && s.serial().includes('connection lost'));
    await s.relay.up(); await s.until('the backlog', () => s.records.length >= 3, 90000); await sleep(2500);
    const got = s.records.filter((x) => x.accepted);
    t('both arrive afterwards, in order and signed', got.length === 3 && got[1].stage === 'office_in' && got[2].stage === 'faculty' && got[2].missing === 2, got.map((x) => x.seq + ' ' + x.stage + ' ' + x.result).join(' | '));
    t('outbox is empty', /delivered, 0 left/.test(s.serial().slice(-3000)), s.records.length - got.length + ' repeat(s) refused as replay');
  },
  async humidity(s, t) {                         // +25 %RH adds up to 2 % water, but a stack takes it up slowly. The scale assumes half, give or take half.
    await s.world({ g: 2000, mm: 45 }); let l = await s.weigh(50), r = await s.record(0); t('50 booklets at 50 %RH', r.result === 'OK' && r.count === 50, l); await sleep(3500);
    await s.humidity(75); await sleep(11000); await s.world({ g: 1999, mm: 44.1 }); l = await s.weigh(); r = await s.record(1);
    t('49 fully damp booklets, as heavy as 50 dry ones, are not passed as 50', r.result === 'CHECK' && l.includes('between two counts') && r.accepted, l + ' unit_g=' + r.unit_g); await s.shot('humidity'); await sleep(3500);
    await s.world({ g: 1980 }); l = await s.weigh(); r = await s.record(2);
    t('49 half damp booklets are counted as 49', r.result === 'MISSING' && r.count === 49 && r.accepted, l + ' unit_g=' + r.unit_g);
    await s.until('the diagnostics', () => s.diags.filter((d) => d.event === 'weigh').length > 2); const rh = s.diags.filter((d) => d.event === 'weigh')[2].rh; t('humidity seen by the scale', rh === 75, 'rh=' + rh);
  },
  async restart(s, t) {
    await s.world({ g: 1200, mm: 27 }); await s.weigh(30); await s.record(0); await sleep(3500);
    await s.tilt(0.2); await s.until('the motion sensor', () => s.serial().includes('scale moved or tilted'));
    let l = await s.weigh(), r = await s.record(1); t('scale tilted by 11 degrees', r.result === 'CHECK' && l.includes('scale moved'), l); await s.shot('fault-tilted'); await sleep(3500);
    await s.tilt(0); await s.world({ g: 0, mm: 0 }); await sleep(3000); let at = s.serial().length; await s.key('*'); await s.until('the tare', () => s.serial().slice(at).includes('[SCALE] tare')); await sleep(1500);
    await s.relay.cut(); await s.world({ g: 1160, mm: 26.1 }); l = await s.weigh(); t('level and tared again, one booklet gone, offline', l.includes('MISSING'), l); await sleep(3500);
    await s.world({ g: 0, mm: 0 }); at = s.serial().length; await s.keys('D6');
    await s.until('the restart', () => s.serial().slice(at).includes('[SCALE] ready'), 120000); const boot = s.serial().slice(at);
    t('the waiting record survives a restart', /outbox holds 1 record/.test(boot), boot.split('\n').find((x) => x.includes('outbox holds')));
    const before = Date.now(); await s.relay.up(); r = await s.record(2);
    t('and arrives afterwards, signed, with the time it was weighed', r.accepted && r.result === 'MISSING' && before - Date.parse(r.ts) > 5000 && before - Date.parse(r.ts) < 180000, r.ts);
  },
  async calibrate(s, t) {
    const reads = async (list) => { const v = []; for (const [x, y] of list) { await s.world({ x, y }); const m = /net=([-\d.]+)/.exec(await s.weigh(25)); v.push(Number(m[1])); await sleep(3300); } return v; };
    const spots = [[-55, -38], [55, -38], [-55, 38], [55, 38]];
    await s.world({ g: 1000, mm: 0 }); const before = await reads(spots);
    await s.world({ g: 0 }); await sleep(800); await s.keys('D3'); await s.key('#'); await sleep(2500);
    for (const [x, y] of [[-90, -60], [90, -60], [-90, 60], [90, 60]]) { await s.world({ g: 1000, x, y }); await s.key('#'); await sleep(2500); }
    await sleep(2000); t('corner calibration accepted', s.serial().includes('"corner_cal","ok":true'), s.serial().split('\n').find((l) => l.includes('corner_cal')));
    const after = await reads(spots), worst = (v) => Math.max(...v.map((g) => Math.abs(g - 1000)));
    t('corner error shrinks', worst(after) < 1.0 && worst(after) < worst(before), `worst error at 1000 g: ${worst(before).toFixed(1)} g before, ${worst(after).toFixed(1)} g after`);
    await s.world({ g: 1230, mm: 27, x: 0, y: 0 }); await s.keys('D230#'); await sleep(4000);
    t('unit weight learnt from 30 counted booklets', /"unit_cal","ok":true.*"unit_g":4[01]\.\d/.test(s.serial()), s.serial().split('\n').find((l) => l.includes('unit_cal')));
  }
};
if (!GROUPS[group]) { console.error('group must be one of ' + Object.keys(GROUPS).join(', ')); process.exit(2); }
const dir = path.join(out, group); fs.mkdirSync(dir, { recursive: true });
const s = await start({ prefix: process.env.PREFIX || 'ecs-demo-' + randomBytes(5).toString('hex'), port: 18840 + Object.keys(GROUPS).indexOf(group), shots: dir });
let bad = 0; const t = (name, ok, note) => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note ? '\n      ' + String(note).trim().slice(0, 330) : ''}`); };
const t0 = Date.now();
try { await s.boot(); console.log(`booted after ${Math.round((Date.now() - t0) / 1000)} s`); await GROUPS[group](s, t); }
catch (e) { bad++; console.log('FAIL  ' + e.message); await s.shot('failure').catch(() => {}); }
fs.writeFileSync(path.join(dir, 'serial.txt'), s.serial()); fs.writeFileSync(path.join(dir, 'page.txt'), s.log.join('\n'));
fs.writeFileSync(path.join(dir, 'records.json'), JSON.stringify({ records: s.records, diags: s.diags }, null, 1));
await s.stop(); console.log(`${group}: ${bad ? bad + ' failed' : 'all passed'} in ${Math.round((Date.now() - t0) / 1000)} s`); process.exit(bad ? 1 : 0);
