'use strict';
// Paper types on the wire: the optional fields are signed, and sheet counts never appear bare.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const js = (f) => require(path.join(__dirname, '..', 'web', 'dashboard', 'js', f));
const hc = js('hashchain.js');
const rules = js('rules.js');

const KEY = 'demo-only-not-secure-ecs-2026';
const base = {
  v: 1, scale_id: 'VELXIO-ESP32', seq: 10, ts: '2026-12-22T09:15:30Z', bundle_id: 'VX-1', stage: 'hall',
  expected: 30, net_g: 1200, count: 30, result: 'OK', missing: 0, mode: 'booklet', u95: null
};
const typed = { ...base, paper_type: 'answer-booklet', unit_g: 40 };
const sheet = { ...base, paper_type: 'answer-sheet', unit_g: 5, mode: 'sheet', expected: 500, net_g: 2495, count: 500, result: 'WITHIN', u95: 4.31 };

test('canonical JSON puts the new keys in sorted order', () => {
  assert.equal(hc.signingString(typed),
    '{"bundle_id":"VX-1","count":30,"expected":30,"missing":0,"mode":"booklet","net_g":1200,"paper_type":"answer-booklet",' +
    '"result":"OK","scale_id":"VELXIO-ESP32","seq":10,"stage":"hall","ts":"2026-12-22T09:15:30Z","u95":null,"unit_g":40,"v":1}');
});

test('a device-style record (hash null, HMAC over the canonical string) is accepted', async () => {
  const hmac = crypto.createHmac('sha256', KEY).update(hc.signingString(typed)).digest('hex');
  const res = await hc.ingest({ ...typed, hash: null, hmac }, { key: KEY });
  assert.equal(res.accepted, true, res.reason);
  assert.equal(res.record.paper_type, 'answer-booklet');
  assert.equal((await hc.verifyChain([res.record], KEY))[0].ok, true);
});

test('records linked at ingest still verify, and edits to them are still caught', async () => {
  const ctx = { key: KEY };
  const stored = [];
  for (const seq of [10, 11]) {
    const r = { ...typed, seq };
    const hmac = crypto.createHmac('sha256', KEY).update(hc.signingString(r)).digest('hex');
    stored.push((await hc.ingest({ ...r, hash: null, hmac }, ctx)).record);
  }
  assert.deepEqual((await hc.verifyChain(stored, KEY)).map((x) => x.ok), [true, true]);
  const edited = [{ ...stored[0], net_g: 1100 }, stored[1]];
  const res = await hc.verifyChain(edited, KEY);
  assert.deepEqual(res.map((x) => x.ok), [false, false]);
  assert.equal(res[0].hmacOk, false);
});

test('changing, adding or removing a paper field breaks the HMAC', async () => {
  const sealed = await hc.seal(typed, null, KEY);
  const { unit_g, ...without } = sealed;
  for (const r of [{ ...sealed, unit_g: 41 }, { ...sealed, paper_type: 'question-paper' }, without]) {
    const res = await hc.ingest(r, { key: KEY });
    assert.equal(res.accepted, false);
    assert.match(res.reason, /bad HMAC/);
  }
  const plain = await hc.seal(base, null, KEY);
  assert.match((await hc.ingest({ ...plain, unit_g: 40 }, { key: KEY })).reason, /bad HMAC/);
});

test('a sheet count is always shown with its uncertainty, or not at all', () => {
  assert.equal(rules.countText(typed), '30');
  assert.equal(rules.countText(sheet), 'EST 500 ±5');
  assert.doesNotMatch(rules.countText({ ...sheet, u95: null }), /\d/);
  assert.equal(rules.countText({ ...typed, count: null }), '—');
});

test('verdictFromRecord keeps the device verdict and never recomputes it with 40 g', () => {
  const qp = { ...typed, paper_type: 'question-paper', unit_g: 10, net_g: 290, count: 29, result: 'MISSING', missing: 1 };
  const v = rules.verdictFromRecord(qp);
  assert.equal(v.result, 'MISSING');
  assert.deepEqual(v.lcd, ['1 MISSING', 'Count 29/30']);
  assert.equal(rules.verdictText(v), '1 MISSING');
  assert.equal(rules.verdictText(rules.verdictFromRecord({ ...typed, count: 31, result: 'EXTRA' })), '1 EXTRA');
});

test('verdictFromRecord of sheets reads as an estimate everywhere', () => {
  const v = rules.verdictFromRecord(sheet);
  assert.equal(rules.verdictText(v), 'EST 500 ±5');
  assert.equal(v.lcd[0], 'EST 500 +/-5');
  const m = rules.verdictFromRecord({ ...sheet, count: 480, result: 'MISSING', missing: 20 });
  assert.equal(rules.verdictText(m), 'MISSING ~20 (EST 480 ±5)');
  assert.equal(m.lcd[1], 'EST 480 +/-5');
});

test('verdictFromRecord matches evaluateBooklet for the default booklet', () => {
  for (const [net, expected] of [[1200, 30], [1160, 30], [1240, 30]]) {
    const e = rules.evaluateBooklet({ net_g: net, expected });
    const v = rules.verdictFromRecord({ ...base, net_g: net, expected, count: e.count, result: e.result, missing: e.missing });
    for (const k of ['result', 'count', 'missing', 'extra', 'led', 'beep', 'lcd']) assert.deepEqual(v[k], e[k], k);
  }
});

test('handoverDrop: exact for booklets, only beyond the uncertainty for sheets', () => {
  assert.deepEqual(rules.handoverDrop(typed, { ...typed, count: 29 }), { n: 1, approx: false });
  assert.equal(rules.handoverDrop(typed, typed), null);
  assert.equal(rules.handoverDrop(sheet, { ...sheet, count: 497 }), null);
  assert.deepEqual(rules.handoverDrop(sheet, { ...sheet, count: 480 }), { n: 20, approx: true });
  assert.equal(rules.handoverDrop(typed, { ...typed, paper_type: 'question-paper', count: 3 }), null);
  assert.equal(rules.handoverDrop(typed, { ...typed, count: 0, result: 'CHECK' }), null);
});
