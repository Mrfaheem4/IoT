/* rules.js: the ONE counting rule (booklets exact, sheets estimated).
   UMD: a classic browser script (window.ECS.rules) and a CommonJS module for `node --test`.
   Must match firmware/shared/counting_rule.md and tests/vectors/counting.json. */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) { module.exports = mod; }
  else { root.ECS = root.ECS || {}; root.ECS.rules = mod; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULTS = {
    apw_g: 40.0,          // average booklet weight (grams)
    capacity_g: 5000,     // 5 kg bar load cell
    max_expected: 99,
    sheet_cv: 0.015,      // c: within-ream sheet-to-sheet coefficient of variation [assumed]
    scale_noise_g: 0.3,   // s: scale noise after averaging [estimated]
    min_sample: 10,       // never calibrate from fewer than 10 sheets
    drift_limit: 0.01,    // 1 % weight drift from baseline -> recalibrate
    ream_sizes: [480, 500, 516]
  };

  function num(x) { return typeof x === 'number' && isFinite(x); }

  /* Booklet mode. Returns a verdict object used by the gauge, the LCD look-alike and the records.
     result: OK | MISSING | EXTRA | CHECK | BAD_COUNT | WAIT */
  function evaluateBooklet(input) {
    var o = input || {};
    var apw = num(o.apw_g) ? o.apw_g : DEFAULTS.apw_g;
    var cap = num(o.capacity_g) ? o.capacity_g : DEFAULTS.capacity_g;
    var maxE = num(o.max_expected) ? o.max_expected : DEFAULTS.max_expected;
    var net = o.net_g;
    var exp = o.expected;

    function out(result, count, reason, lcd2) {
      var r = {
        mode: 'booklet', result: result, count: count, expected: exp, net_g: net,
        missing: 0, extra: 0, reason: reason || null, led: 'none', beep: 'none',
        lcd: ['', lcd2 || '']
      };
      if (result === 'OK') { r.led = 'green'; r.beep = 'one'; r.lcd = ['Count ' + count + ' OK', 'Exp ' + exp]; }
      else if (result === 'MISSING') { r.missing = exp - count; r.led = 'red'; r.beep = 'long'; r.lcd = [r.missing + ' MISSING', 'Count ' + count + '/' + exp]; }
      else if (result === 'EXTRA') { r.extra = count - exp; r.led = 'yellow'; r.beep = 'two'; r.lcd = [r.extra + ' EXTRA', 'Count ' + count + '/' + exp]; }
      else if (result === 'CHECK') { r.led = 'yellow'; r.beep = 'two'; r.lcd = ['check bundle', lcd2 || '']; }
      else if (result === 'BAD_COUNT') { r.lcd = ['Bad count', 'Enter 1-' + maxE]; }
      else if (result === 'WAIT') { r.lcd = ['Hold still...', '']; }
      return r;
    }

    if (!num(exp) || Math.floor(exp) !== exp || exp < 1 || exp > maxE) return out('BAD_COUNT', null, 'expected count out of range');
    if (!num(apw) || apw <= 0) return out('CHECK', null, 'not calibrated', 'not calibrated');
    if (!num(net)) return out('CHECK', null, 'no reading', 'no reading');
    if (o.stable === false) return out('WAIT', null, 'unstable reading');
    if (net < 0) return out('CHECK', null, 'negative', 're-tare');
    if (net > cap) return out('CHECK', null, 'overload', 'OVERLOAD');
    if (net < 0.5 * apw) return out('CHECK', 0, 'empty', 'empty tray');

    var count = Math.round(net / apw);
    if (count === exp) return out('OK', count);
    if (count < exp) return out('MISSING', count);
    return out('EXTRA', count);
  }

  /* Sheet mode, step 1: calibration from a hand-counted sample from the same ream. */
  function calibrateSample(sample_g, n, opts) {
    var min = (opts && opts.min_sample) || DEFAULTS.min_sample;
    if (!num(n) || n < min) return { ok: false, reason: 'need >= ' + min + ' sheets', lcd: ['Need >=' + min, 'sheets'] };
    if (!num(sample_g) || sample_g <= 0) return { ok: false, reason: 'no sample weight', lcd: ['check sample', ''] };
    var apw = sample_g / n;
    return { ok: true, n_sample: n, sample_g: sample_g, apw_g: apw,
             lcd: ['Sample ' + n + ' OK', 'APW ' + apw.toFixed(2) + ' g'] };
  }

  /* 95 % half-width (in sheets) for a stack estimated at N sheets.
     sigma_rel = sqrt( c^2 (1/n - 1/N) + (s/(n w))^2 + (s/(N w))^2 ),  u95 = 1.96 N sigma_rel */
  function sheetU95(N, n, w, c, s) {
    if (!(N > 0) || !(n > 0) || !(w > 0)) return null;
    var cc = num(c) ? c : DEFAULTS.sheet_cv;
    var ss = num(s) ? s : DEFAULTS.scale_noise_g;
    var term1 = cc * cc * Math.max(0, 1 / n - 1 / N);
    var term2 = Math.pow(ss / (n * w), 2);
    var term3 = Math.pow(ss / (N * w), 2);
    return 1.96 * N * Math.sqrt(term1 + term2 + term3);
  }

  /* Sheet mode, step 2: estimate with uncertainty, and an honest verdict.
     result: WITHIN (cannot confirm exactly) | MISSING | EXTRA | CHECK (ream label / range) | RECAL */
  function estimateSheets(input) {
    var o = input || {};
    var net = o.net_g, apw = o.apw_g, n = o.n_sample, exp = o.expected;
    var cap = num(o.capacity_g) ? o.capacity_g : DEFAULTS.capacity_g;
    var r = { mode: 'sheet', net_g: net, expected: num(exp) ? exp : null, est: null, count: null,
              u95: null, u95_display: null, result: 'CHECK', k: 0, missing: 0, reason: null,
              led: 'yellow', beep: 'two', lcd: ['check stack', ''] };

    if (!num(apw) || apw <= 0 || !num(n) || n < DEFAULTS.min_sample) { r.reason = 'not calibrated'; r.lcd = ['Calibrate first', 'press A']; return r; }
    if (!num(net) || net < 0) { r.reason = 'negative'; r.lcd = ['check stack', 're-tare']; return r; }
    if (net > cap) { r.reason = 'overload'; r.lcd = ['check stack', 'OVERLOAD']; return r; }
    if (net < 0.5 * apw) { r.reason = 'empty'; r.lcd = ['check stack', 'empty tray']; return r; }

    var est = net / apw;
    var u95 = sheetU95(est, n, apw, o.c, o.s);
    var ud = Math.max(1, Math.ceil(u95 - 1e-9));
    r.est = est; r.count = Math.round(est); r.u95 = u95; r.u95_display = ud;
    var label = 'EST ' + r.count + ' +/-' + ud;
    r.display = 'EST ' + r.count + ' ±' + ud;

    if (num(o.baseline_g) && o.baseline_g > 0) {
      var drift = (net - o.baseline_g) / o.baseline_g;
      r.drift = drift;
      if (Math.abs(drift) > (num(o.drift_limit) ? o.drift_limit : DEFAULTS.drift_limit)) {
        r.result = 'RECAL'; r.reason = 'drift ' + (drift * 100).toFixed(1) + '% since baseline';
        r.lcd = ['Re-sample', label]; return r;
      }
    }

    if (!num(exp)) { r.result = 'WITHIN'; r.led = 'green'; r.beep = 'one'; r.lcd = [label, 'sheets (estimate)']; return r; }

    var diff = est - exp;
    if (Math.abs(diff) <= u95) {
      r.result = 'WITHIN'; r.led = 'green'; r.beep = 'one';
      r.reason = 'within uncertainty, cannot confirm exactly';
      r.lcd = [label, 'within tol.'];
      return r;
    }
    // A short (480) or long (516) ream looks like a shortage or surplus: ask for the label first.
    if (exp === 500) {
      var sizes = DEFAULTS.ream_sizes;
      for (var i = 0; i < sizes.length; i++) {
        if (sizes[i] !== 500 && Math.abs(est - sizes[i]) <= u95) {
          r.result = 'CHECK'; r.reason = 'matches ' + sizes[i] + '-sheet ream'; r.lcd = ['check ream', label]; return r;
        }
      }
    }
    if (diff < 0) {
      r.result = 'MISSING'; r.k = Math.round(-diff); r.missing = r.k; r.led = 'red'; r.beep = 'long';
      r.lcd = ['-' + r.k + ' SHEETS', label];
    } else {
      r.result = 'EXTRA'; r.k = Math.round(diff); r.led = 'yellow'; r.beep = 'two';
      r.lcd = ['+' + r.k + ' SHEETS', label];
    }
    return r;
  }

  /* Short human verdict, as on the dashboard: OK / N MISSING / CHECK BUNDLE / EST n ± u */
  function verdictText(v) {
    if (!v) return '';
    if (v.mode === 'sheet') {
      if (v.result === 'MISSING') return 'MISSING ~' + v.k + ' (' + v.display + ')';
      if (v.result === 'EXTRA') return 'EXTRA ~' + v.k + ' (' + v.display + ')';
      if (v.result === 'RECAL') return 'RECALIBRATE';
      if (v.result === 'CHECK') return v.display ? 'CHECK REAM (' + v.display + ')' : 'CHECK STACK';
      return v.display || 'EST';
    }
    switch (v.result) {
      case 'OK': return 'OK';
      case 'MISSING': return v.missing + ' MISSING';
      case 'EXTRA': return v.extra + ' EXTRA';
      case 'CHECK': return 'CHECK BUNDLE';
      case 'BAD_COUNT': return 'BAD COUNT';
      case 'WAIT': return 'HOLD STILL';
    }
    return v.result;
  }

  /* ---- Reading a record that a scale already judged ---- */

  function recU95(r) { return num(r.u95) ? Math.max(1, Math.ceil(r.u95 - 1e-9)) : null; }

  /* The count a record carries, as text. Sheet mode always reads "EST n ±u"; without an
     uncertainty no number is shown at all. */
  function countText(r) {
    if (!r || !num(r.count)) return '—';
    if (r.mode !== 'sheet') return String(r.count);
    var u = recU95(r);
    return u === null ? 'EST (no uncertainty)' : 'EST ' + r.count + ' ±' + u;
  }

  /* Rebuild the scale's display from a signed record. The verdict is the device's own: it is
     not recomputed, because the device knows its calibration and the record does not. */
  function verdictFromRecord(r) {
    var sheet = r.mode === 'sheet';
    var diff = num(r.count) && num(r.expected) ? r.count - r.expected : 0;
    var v = { mode: r.mode, result: r.result, count: num(r.count) ? r.count : null, expected: r.expected, net_g: r.net_g,
              missing: r.result === 'MISSING' ? (r.missing || Math.max(0, -diff)) : 0,
              extra: r.result === 'EXTRA' ? Math.max(0, diff) : 0,
              paper_type: r.paper_type || null, unit_g: num(r.unit_g) ? r.unit_g : null,
              reason: null, led: 'yellow', beep: 'two', lcd: ['check ' + (sheet ? 'stack' : 'bundle'), ''] };
    var txt = countText(r);
    if (sheet) { v.u95 = num(r.u95) ? r.u95 : null; v.u95_display = recU95(r); v.display = txt; v.k = v.missing || v.extra; }
    var lcdEst = txt.replace('±', '+/-');
    if (r.result === 'OK' || r.result === 'WITHIN') {
      v.led = 'green'; v.beep = 'one';
      v.lcd = sheet ? [lcdEst, 'within tol.'] : ['Count ' + txt + ' OK', 'Exp ' + r.expected];
    } else if (r.result === 'MISSING') {
      v.led = 'red'; v.beep = 'long';
      v.lcd = sheet ? ['-' + v.k + ' SHEETS', lcdEst] : [v.missing + ' MISSING', 'Count ' + txt + '/' + r.expected];
    } else if (r.result === 'EXTRA') {
      v.lcd = sheet ? ['+' + v.k + ' SHEETS', lcdEst] : [v.extra + ' EXTRA', 'Count ' + txt + '/' + r.expected];
    } else if (r.result === 'RECAL') v.lcd = ['Re-sample', sheet ? lcdEst : ''];
    return v;
  }

  /* Did papers go missing between two weighings of the same paper? Booklets compare exactly.
     Sheet estimates only count as a drop when it is larger than both uncertainties combined. */
  function handoverDrop(prev, rec) {
    if (!prev || !rec || prev.result === 'CHECK' || rec.result === 'CHECK') return null;
    if (!num(prev.count) || !num(rec.count) || prev.mode !== rec.mode) return null;
    if ((prev.paper_type || null) !== (rec.paper_type || null)) return null;
    var n = prev.count - rec.count;
    if (n <= 0) return null;
    if (rec.mode !== 'sheet') return { n: n, approx: false };
    if (!num(prev.u95) || !num(rec.u95)) return null;
    return n > Math.sqrt(prev.u95 * prev.u95 + rec.u95 * rec.u95) ? { n: n, approx: true } : null;
  }

  return {
    DEFAULTS: DEFAULTS,
    countText: countText,
    verdictFromRecord: verdictFromRecord,
    handoverDrop: handoverDrop,
    evaluateBooklet: evaluateBooklet,
    calibrateSample: calibrateSample,
    sheetU95: sheetU95,
    estimateSheets: estimateSheets,
    verdictText: verdictText
  };
});
