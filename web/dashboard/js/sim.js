/* sim.js: the in-page SIMULATED scale. It plays the role of the proposed ESP32: it applies the counting
   rule, builds the JSON record, chains and signs it with the DEMO key, and sends it through the transport
   (MQTT when live, a local loopback when offline). Nothing here talks to Tinkercad or real hardware.
   ?seed=N makes weights, IDs and timestamps deterministic for reproducible screenshots. */
(function (root) {
  'use strict';
  var ECS = root.ECS;
  var cfg = ECS.config, bus = ECS.bus, rules = ECS.rules, hc = ECS.hashchain;

  // mulberry32 PRNG
  function prng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var rnd = cfg.seed !== null ? prng(cfg.seed) : Math.random;
  var clock = cfg.seed !== null ? Date.parse('2026-12-28T08:30:00Z') : null;

  var STAGES = ECS.schema.STAGES;

  var sim = {
    settings: {
      mode: 'booklet', apw_g: 40.0, expected: 40, capacity_g: 5000, stage: 'hall', stable: true,
      net_g: 1600, noise_g: 0
    },
    sheetCal: { apw_g: 4.99, n_sample: 20, sample_g: 99.8, baseline_g: null, calibrated: true },
    seq: {},            // per scale_id
    lastHash: {},       // device-side chain head per bundle
    bundleN: 0,
    lastSent: null,
    auto: false,
    rnd: rnd
  };

  sim.now = function (stepMin) {
    if (clock === null) return new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    clock += Math.round((stepMin || 1) * 60000);
    return new Date(clock).toISOString().replace(/\.\d+Z$/, 'Z');
  };
  sim.newBundleId = function () { sim.bundleN += 1; return 'DEMO-' + ('000' + sim.bundleN).slice(-4); };
  sim.nextSeq = function (scale) {
    if (!(scale in sim.seq)) sim.seq[scale] = 1000 + Math.floor(rnd() * 200);
    sim.seq[scale] += 1;
    return sim.seq[scale];
  };

  /* Evaluate only (for the gauge while the user drags the weight slider). No record is sent. */
  sim.preview = function (o) {
    var s = Object.assign({}, sim.settings, o || {});
    if (s.mode === 'sheet') {
      return rules.estimateSheets({ net_g: s.net_g, apw_g: sim.sheetCal.calibrated ? sim.sheetCal.apw_g : null,
        n_sample: sim.sheetCal.calibrated ? sim.sheetCal.n_sample : null, expected: s.expected, baseline_g: sim.sheetCal.baseline_g });
    }
    return rules.evaluateBooklet({ net_g: s.net_g, expected: s.expected, apw_g: s.apw_g, capacity_g: s.capacity_g, stable: s.stable });
  };

  /* One weighing on the simulated scale: verdict + record + chain + HMAC + send. */
  sim.weigh = function (o) {
    var s = Object.assign({}, sim.settings, o || {});
    var bundle = s.bundle_id || sim.currentBundle || (sim.currentBundle = sim.newBundleId());
    var v = sim.preview(s);
    v.bundle_id = bundle; v.stage = s.stage;
    bus.emit('verdict', v);
    if (v.result === 'WAIT' || v.result === 'BAD_COUNT' || (v.mode === 'sheet' && v.reason === 'not calibrated')) return Promise.resolve(null);
    var scale = cfg.scales[s.stage];
    var rec = {
      v: 1, scale_id: scale, seq: sim.nextSeq(scale), ts: sim.now(s.stepMin || 9 + Math.floor(rnd() * 20)),
      bundle_id: bundle, stage: s.stage, expected: s.expected,
      net_g: Math.round(s.net_g * 10) / 10,
      count: v.count, result: v.result,
      missing: v.mode === 'sheet' ? (v.result === 'MISSING' ? v.k : 0) : v.missing,
      mode: v.mode, u95: v.mode === 'sheet' && v.u95 !== null ? Math.round(v.u95 * 100) / 100 : null
    };
    return hc.seal(rec, sim.lastHash[bundle], cfg.demoKey).then(function (sealed) {
      sim.lastHash[bundle] = sealed.hash;
      sim.lastSent = sealed;
      ECS.transport.sendRecord(sealed);
      return sealed;
    });
  };

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* A whole custody chain for a new bundle: hall -> office_in -> faculty -> office_out.
     dropAt: a stage where booklets go missing (or null for a clean chain). */
  sim.playChain = function (opts) {
    var o = opts || {};
    var expected = o.expected || 30 + Math.floor(rnd() * 21);
    var apw = sim.settings.apw_g;
    var dropAt = o.dropAt === 'random' ? STAGES[1 + Math.floor(rnd() * 3)] : (o.dropAt || null);
    var dropN = o.dropN || 1;
    var bundle = sim.newBundleId();
    sim.currentBundle = bundle;
    var count = expected, p = Promise.resolve();
    STAGES.forEach(function (stage, i) {
      p = p.then(function () {
        if (stage === dropAt) count -= dropN;
        var jitter = (rnd() - 0.5) * apw * 0.3;           // paper and sensor variation, well under half a booklet
        sim.settings.stage = stage;
        return sim.weigh({ bundle_id: bundle, stage: stage, expected: expected, net_g: count * apw + jitter, mode: 'booklet', stable: true });
      }).then(function () { bus.emit('sim-step', { bundle: bundle, stage: stage, i: i }); return wait(o.gapMs === undefined ? 650 : o.gapMs); });
    });
    return p.then(function () { return bundle; });
  };

  /* Attacks, for the security demo. They do not move the device's own chain head. */
  sim.replay = function () {
    if (!sim.lastSent) return Promise.resolve(null);
    var r = Object.assign({}, sim.lastSent);
    bus.emit('attack', { kind: 'replay', record: r });
    ECS.transport.sendRecord(r);
    return Promise.resolve(r);
  };
  sim.spoof = function () {
    var base = sim.lastSent;
    if (!base) return Promise.resolve(null);
    // An attacker without the key: makes a record that says "all present", with a fresh seq,
    // a correct-looking hash, but cannot compute a valid HMAC.
    var r = Object.assign({}, base, { seq: base.seq + 50, ts: sim.now(1), net_g: base.expected * sim.settings.apw_g,
      count: base.expected, result: 'OK', missing: 0 });
    delete r.hmac; delete r.hash;
    return hc.computeHash(r).then(function (h) {
      r.hash = h;
      r.hmac = ECS.util.randomHex(64);
      bus.emit('attack', { kind: 'spoof', record: r });
      ECS.transport.sendRecord(r);
      return r;
    });
  };
  sim.unsigned = function () {
    var base = sim.lastSent;
    if (!base) return Promise.resolve(null);
    var r = Object.assign({}, base, { seq: base.seq + 60, ts: sim.now(1) });
    delete r.hmac;
    bus.emit('attack', { kind: 'unsigned', record: r });
    ECS.transport.sendRecord(r);
    return Promise.resolve(r);
  };

  /* Named scenarios (buttons and ?scenario=). */
  sim.scenarios = {
    'correct':  { label: 'Correct count', test: 'T1', run: function () { return sim.single(30, 1200); } },
    '1-missing':{ label: '1 missing', test: 'T2', run: function () { return sim.single(30, 1160); } },
    'empty':    { label: 'Empty tray', test: 'T3', run: function () { return sim.single(30, 0); } },
    'extra':    { label: '1 extra', test: 'E1', run: function () { return sim.single(30, 1240); } },
    'overload': { label: 'Overload', test: 'E2', run: function () { return sim.single(30, 5200); } },
    'unstable': { label: 'Unstable', test: 'E3', run: function () { return sim.single(30, 1200, { stable: false }); } },
    'chain':    { label: 'Clean handover chain', run: function () { return sim.playChain({ dropAt: null }); } },
    'chain-drop': { label: 'Chain with a drop', run: function () { return sim.playChain({ dropAt: 'random' }); } },
    'replay':   { label: 'Send replay', run: function () { return sim.replay(); } },
    'spoof':    { label: 'Send spoof (bad HMAC)', run: function () { return sim.spoof(); } },
    'unsigned': { label: 'Send unsigned', run: function () { return sim.unsigned(); } },
    'sheet-100':{ label: '100-sheet stack', test: 'S2', run: function () { return sim.sheet(499.0, 100); } },
    'sheet-ream':{ label: 'Full ream', test: 'S3', run: function () { return sim.sheet(2495.0, 500); } },
    'sheet-10m':{ label: 'Ream, 10 missing', test: 'S4a', run: function () { return sim.sheet(2445.1, 500); } },
    'sheet-2m': { label: 'Ream, 2 missing', test: 'S4b', run: function () { return sim.sheet(2485.0, 500); } },
    'sheet-short':{ label: 'Short 480 ream', test: 'S7', run: function () { return sim.sheet(2395.7, 500); } }
  };

  /* A single weighing of a fresh bundle at the exam hall, as in the Tinkercad tests. */
  sim.single = function (expected, net, extra) {
    var bundle = sim.newBundleId();
    sim.currentBundle = bundle;
    Object.assign(sim.settings, { mode: 'booklet', expected: expected, net_g: net, stage: 'hall', stable: true }, extra || {});
    bus.emit('settings', sim.settings);
    return sim.weigh(Object.assign({ bundle_id: bundle }, extra || {}));
  };
  sim.sheet = function (net, expected) {
    var bundle = 'DEMO-R' + ('00' + (++sim.bundleN)).slice(-3);
    sim.currentBundle = bundle;
    Object.assign(sim.settings, { mode: 'sheet', expected: expected, net_g: net, stage: 'hall', stable: true });
    bus.emit('settings', sim.settings);
    return sim.weigh({ bundle_id: bundle });
  };
  sim.calibrateSheets = function (sample_g, n) {
    var c = rules.calibrateSample(sample_g, n);
    if (c.ok) Object.assign(sim.sheetCal, { apw_g: c.apw_g, n_sample: n, sample_g: sample_g, calibrated: true });
    bus.emit('calibrated', c);
    return c;
  };

  /* Background traffic: a new bundle chain every few seconds, some with drops. */
  var autoTimer = null;
  sim.setAuto = function (on) {
    sim.auto = !!on;
    clearTimeout(autoTimer);
    bus.emit('auto', sim.auto);
    (function loop() {
      if (!sim.auto) return;
      sim.playChain({ dropAt: rnd() < 0.35 ? 'random' : null, gapMs: 900 }).then(function () {
        autoTimer = setTimeout(loop, 2500);
      });
    })();
  };

  /* Starting data so the views are not empty: two finished chains (one with a drop) and one in transit. */
  sim.seedData = function () {
    return sim.playChain({ dropAt: null, gapMs: 0, expected: 36 })
      .then(function () { return sim.playChain({ dropAt: 'faculty', dropN: 1, gapMs: 0, expected: 40 }); })
      .then(function () {
        var b = sim.newBundleId(); sim.currentBundle = b;
        return sim.weigh({ bundle_id: b, stage: 'hall', expected: 32, net_g: 32 * 40 + 6 })
          .then(function () { return sim.weigh({ bundle_id: b, stage: 'office_in', expected: 32, net_g: 32 * 40 - 4 }); });
      });
  };

  ECS.sim = sim;
})(typeof self !== 'undefined' ? self : this);
