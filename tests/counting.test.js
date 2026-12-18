'use strict';
// Counting rule: booklets (exact) and sheets (estimate ± uncertainty).
// Runs the production file web/dashboard/js/rules.js against tests/vectors/counting.json.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const rules = require(path.join(__dirname, '..', 'web', 'dashboard', 'js', 'rules.js'));
const vectors = require('./vectors/counting.json');

test.describe('booklet mode', () => {
  for (const v of vectors.booklet) {
    test(`${v.id}: ${v.desc}`, () => {
      const input = { net_g: v.net_g, expected: v.expected };
      if ('stable' in v) input.stable = v.stable;
      if ('apw_g' in v) input.apw_g = v.apw_g;
      const r = rules.evaluateBooklet(input);
      assert.equal(r.result, v.result);
      assert.equal(r.count, v.count);
      assert.equal(r.missing, v.missing);
      assert.equal(r.led, v.led);
      assert.equal(rules.verdictText(r), v.text);
      if (v.reason) assert.equal(r.reason, v.reason);
    });
  }

  test('the three core Tinkercad tests give the LCD text in the test plan', () => {
    assert.equal(rules.evaluateBooklet({ net_g: 1200, expected: 30 }).lcd[0], 'Count 30 OK');
    assert.equal(rules.evaluateBooklet({ net_g: 1160, expected: 30 }).lcd[0], '1 MISSING');
    assert.equal(rules.evaluateBooklet({ net_g: 0, expected: 30 }).lcd[0], 'check bundle');
  });

  test('every count from 1 to 99 is exact for an ideal bundle, and one missing is detected', () => {
    for (let n = 1; n <= 99; n++) {
      assert.equal(rules.evaluateBooklet({ net_g: n * 40, expected: n }).result, 'OK', `n=${n}`);
      if (n > 1) {
        const r = rules.evaluateBooklet({ net_g: (n - 1) * 40, expected: n });
        assert.equal(r.result, 'MISSING');
        assert.equal(r.missing, 1);
      }
    }
  });

  test('a custom APW is used', () => {
    const r = rules.evaluateBooklet({ net_g: 25 * 32, expected: 25, apw_g: 32 });
    assert.equal(r.result, 'OK');
    assert.equal(r.count, 25);
  });
});

test.describe('sheet calibration', () => {
  for (const v of vectors.calibration) {
    test(`${v.id}: ${v.desc}`, () => {
      const c = rules.calibrateSample(v.sample_g, v.n);
      assert.equal(c.ok, v.ok);
      if (v.ok) assert.ok(Math.abs(c.apw_g - v.apw_g) < 1e-9);
    });
  }
});

test.describe('sheet mode (estimate ± uncertainty)', () => {
  for (const v of vectors.sheet) {
    test(`${v.id}: ${v.desc}`, () => {
      const r = rules.estimateSheets(v);
      assert.equal(r.result, v.result);
      if ('count' in v) assert.equal(r.count, v.count);
      if ('u95_display' in v) assert.equal(r.u95_display, v.u95_display);
      if ('u95_min' in v) assert.ok(r.u95 >= v.u95_min && r.u95 <= v.u95_max, `u95=${r.u95}`);
      if ('display' in v) assert.equal(r.display, v.display);
      if ('k' in v) assert.equal(r.k, v.k);
    });
  }

  test('a ream is never shown as a bare number', () => {
    const r = rules.estimateSheets({ net_g: 2495, apw_g: 4.99, n_sample: 20 });
    assert.match(r.display, /^EST \d+ ±\d+$/);
    assert.match(r.lcd[0], /^EST 500 \+\/-5$/);
    assert.match(rules.verdictText(r), /^EST /);
  });

  test('uncertainty grows with stack size and shrinks with sample size', () => {
    const u = (N, n) => rules.sheetU95(N, n, 4.99);
    assert.ok(u(500, 20) > u(100, 20));
    assert.ok(u(500, 50) < u(500, 20));
    assert.ok(u(500, 10) > u(500, 20));
  });

  test('error budget matches the research table (dossier 12.3) within rounding', () => {
    const sigma = (N, n) => rules.sheetU95(N, n, 4.99) / 1.96;
    assert.ok(Math.abs(sigma(500, 20) - 2.2) < 0.15);
    assert.ok(Math.abs(sigma(500, 50) - 1.2) < 0.15);
    assert.ok(Math.abs(sigma(100, 20) - 0.43) < 0.05);
    assert.ok(Math.abs(sigma(50, 20) - 0.21) < 0.05);
  });

  test('a single missing sheet in a full ream cannot be confirmed', () => {
    const r = rules.estimateSheets({ net_g: 499 * 4.99, apw_g: 4.99, n_sample: 20, expected: 500 });
    assert.equal(r.result, 'WITHIN');
  });
});
