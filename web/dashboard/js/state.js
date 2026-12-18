/* state.js: the single store. Every record from the wire passes the ingest checks
   (schema, HMAC with the demo key, replay by seq, chain link) before it is stored.
   In the proposed system this is the server's job (layer 4); here the browser plays that role. */
(function (root) {
  'use strict';
  var ECS = root.ECS;
  var bus = ECS.bus, hc = ECS.hashchain, cfg = ECS.config;
  var STAGES = ECS.schema.STAGES, LABEL = ECS.schema.STAGE_LABELS;

  var state = {
    bundles: {},        // id -> { id, records: [], mode, expected, drop: {from, to, n} | null }
    order: [],          // bundle ids, newest first
    alerts: [],         // newest first
    rejected: [],       // newest first
    allRecords: [],     // accepted, in arrival order
    selected: null,
    lastVerdict: null,
    ctx: { key: cfg.demoKey, lastSeq: {}, lastHash: {} },
    counts: { accepted: 0, rejected: 0, mqtt: 0, loopback: 0 }
  };

  var alertId = 0;
  function addAlert(a) {
    a.id = ++alertId;
    a.status = 'open';
    a.created = new Date().toISOString();
    a.history = [];
    state.alerts.unshift(a);
    bus.emit('alert', a);
  }

  function store(rec, via) {
    var b = state.bundles[rec.bundle_id];
    if (!b) {
      b = state.bundles[rec.bundle_id] = { id: rec.bundle_id, records: [], mode: rec.mode, expected: rec.expected, drop: null };
      state.order.unshift(rec.bundle_id);
    }
    var prev = b.records[b.records.length - 1];
    b.records.push(rec);
    b.expected = rec.expected;
    state.allRecords.push(rec);
    state.counts.accepted++;
    state.counts[via] = (state.counts[via] || 0) + 1;
    // Follow the bundle the simulator is working on (not during background auto traffic).
    var follow = !state.selected || (ECS.sim && !ECS.sim.auto && rec.bundle_id === ECS.sim.currentBundle && state.selected !== rec.bundle_id);
    if (follow) state.selected = rec.bundle_id;

    var where = LABEL[rec.stage] || rec.stage;
    // Alerts from the edge verdict
    if (rec.result === 'MISSING') {
      addAlert({ severity: 'high', type: 'missing', bundle: rec.bundle_id, stage: rec.stage, ts: rec.ts,
        msg: (rec.mode === 'sheet' ? 'About ' + rec.missing + ' sheets missing' : rec.missing + ' booklet' + (rec.missing === 1 ? '' : 's') + ' missing') + ' at ' + where + ' (count ' + rec.count + ' of ' + rec.expected + ')' });
    } else if (rec.result === 'EXTRA') {
      addAlert({ severity: 'medium', type: 'extra', bundle: rec.bundle_id, stage: rec.stage, ts: rec.ts,
        msg: 'More than expected at ' + where + ' (count ' + rec.count + ' of ' + rec.expected + '): possible bundle mix-up' });
    } else if (rec.result === 'CHECK' || rec.result === 'RECAL') {
      addAlert({ severity: 'medium', type: 'check', bundle: rec.bundle_id, stage: rec.stage, ts: rec.ts,
        msg: (rec.result === 'RECAL' ? 'Recalibrate: weight drifted' : 'Check bundle') + ' at ' + where + ' (' + ECS.util.fmtG(rec.net_g) + ')' });
    }
    // Custody alert: the count fell between two handovers
    if (prev && rec.mode === 'booklet' && typeof prev.count === 'number' && typeof rec.count === 'number' && rec.count < prev.count && prev.result !== 'CHECK') {
      var n = prev.count - rec.count;
      b.drop = { from: prev.stage, to: rec.stage, n: n };
      addAlert({ severity: 'high', type: 'drop', bundle: rec.bundle_id, stage: rec.stage, ts: rec.ts,
        msg: n + ' booklet' + (n === 1 ? '' : 's') + ' lost between ' + LABEL[prev.stage] + ' and ' + where });
    }
    if (follow) bus.emit('select', rec.bundle_id);
    bus.emit('record', { record: rec, via: via });
    bus.emit('update');
  }

  // Ingest one record at a time, in arrival order.
  var queue = Promise.resolve();
  bus.on('wire-record', function (m) {
    queue = queue.then(function () {
      return hc.ingest(m.record, state.ctx).then(function (res) {
        if (res.accepted) store(res.record, m.via);
        else {
          var r = { reason: res.reason, record: m.record, via: m.via, at: new Date().toISOString() };
          state.rejected.unshift(r);
          state.counts.rejected++;
          addAlert({ severity: 'security', type: 'rejected', bundle: m.record && m.record.bundle_id, stage: m.record && m.record.stage,
            ts: m.record && m.record.ts, msg: 'Rejected record: ' + res.reason });
          bus.emit('rejected', r);
          bus.emit('update');
        }
      });
    }).catch(function (e) { if (root.console) console.error(e); });
  });

  bus.on('verdict', function (v) { state.lastVerdict = v; });

  state.setAlertStatus = function (id, status, by) {
    state.alerts.forEach(function (a) {
      if (a.id === id) { a.status = status; a.history.push({ status: status, by: by, at: new Date().toISOString() }); }
    });
    bus.emit('update');
  };
  state.openAlerts = function () { return state.alerts.filter(function (a) { return a.status === 'open'; }).length; };
  state.bundle = function (id) { return state.bundles[id || state.selected] || null; };
  state.select = function (id) { state.selected = id; bus.emit('select', id); bus.emit('update'); };

  /* Stage view of one bundle: one slot per custody stage. */
  state.stageSlots = function (b) {
    return STAGES.map(function (st) {
      var recs = b ? b.records.filter(function (r) { return r.stage === st; }) : [];
      return { stage: st, label: LABEL[st], record: recs[recs.length - 1] || null };
    });
  };

  state.toCSV = function () {
    var cols = ECS.schema.FIELDS;
    var lines = [cols.join(',')];
    state.allRecords.forEach(function (r) {
      lines.push(cols.map(function (c) {
        var v = r[c]; if (v === null || v === undefined) return '';
        v = String(v);
        // Guard against spreadsheet formula injection, and quote when needed.
        if (/^[=+\-@]/.test(v) && !/^-?\d/.test(v)) v = "'" + v;
        return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
      }).join(','));
    });
    return lines.join('\n') + '\n';
  };

  ECS.state = state;
})(typeof self !== 'undefined' ? self : this);
