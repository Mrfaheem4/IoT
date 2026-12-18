/* views/overview.js: the tile grid (scale + LCD + LEDs, handover chain, MQTT, auto traffic, weight slider,
   scale settings, weight chart with the sheet-mode ± band, chain integrity, scenarios, alerts). */
(function (root) {
  'use strict';
  var ECS = root.ECS, $ = ECS.util.$, esc = ECS.util.esc, bus = ECS.bus;
  var state, sim, rules;
  var gauge = null, usage = null;
  var STAGE_SHORT = { hall: 'Hall', office_in: 'Office', faculty: 'Faculty', office_out: 'Return' };

  function light() { return document.body.classList.contains('light'); }
  function pad16(s) { s = String(s || ''); return (s + '                ').slice(0, 16); }

  /* ---------- scale tile ---------- */
  function drawGauge(net) {
    var cap = sim.settings.capacity_g;
    var v = Math.max(0, Math.min(cap, net || 0));
    var el = $('#gauge');
    if (!el || typeof root.Chart === 'undefined') return;
    var colors = [light() ? '#0A5C54' : '#FFFFFF', light() ? '#E5E7EB' : 'rgba(255,255,255,.22)'];
    if (!gauge) {
      gauge = new root.Chart(el, {
        type: 'doughnut',
        data: { datasets: [{ data: [v, cap - v], backgroundColor: colors, borderWidth: 0, borderRadius: 6 }] },
        options: { rotation: -90, circumference: 180, cutout: '78%', responsive: false, animation: { duration: 250 },
          plugins: { legend: { display: false }, tooltip: { enabled: false } }, events: [] }
      });
    } else {
      gauge.data.datasets[0].data = [v, cap - v];
      gauge.data.datasets[0].backgroundColor = colors;
      gauge.update();
    }
  }

  var ICON_FOR = { OK: 'circle-check', WITHIN: 'circle-check', MISSING: 'circle-x', EXTRA: 'alert-triangle', CHECK: 'alert-triangle',
    RECAL: 'refresh', WAIT: 'clock', BAD_COUNT: 'keyboard' };

  function renderVerdict(v, fromRecord) {
    if (!v) return;
    $('#g-weight').textContent = ECS.util.fmtG(v.net_g);
    drawGauge(v.net_g);
    $('#lcd1').textContent = pad16(v.lcd[0]);
    $('#lcd2').textContent = pad16(v.lcd[1]);
    $('#lcd').setAttribute('aria-label', 'LCD shows: ' + v.lcd[0] + ' ' + (v.lcd[1] || ''));
    ['green', 'red', 'yellow'].forEach(function (c) { $('#led-' + c).classList.toggle('on', v.led === c); });
    var buzz = { one: 'one beep', long: 'long beep', two: 'two beeps', none: 'silent' }[v.beep] || 'silent';
    $('#buzz-text').textContent = buzz;
    var box = $('#verdict');
    box.setAttribute('data-result', v.result);
    $('#v-icon').innerHTML = ECS.icon(ICON_FOR[v.result] || 'info-circle');
    $('#v-text').textContent = rules.verdictText(v);
    var sub;
    if (v.mode === 'sheet') sub = v.reason ? v.reason : (v.est !== null ? 'estimate ' + v.est.toFixed(1) + ' sheets, 95 % ±' + v.u95.toFixed(1) : '');
    else if (v.result === 'OK' || v.result === 'MISSING' || v.result === 'EXTRA') sub = 'count ' + v.count + ' of ' + v.expected + ' · ' + ECS.util.fmtG(v.net_g) + ' ÷ ' + sim.settings.apw_g + ' g';
    else sub = v.reason || '';
    $('#v-sub').textContent = (fromRecord ? '' : 'preview · ') + sub;
    $('#scale-stage').textContent = ECS.schema.STAGE_LABELS[v.stage || sim.settings.stage];
    if (fromRecord) beep(v.beep);
  }

  /* Web Audio beep; browsers only allow sound after a user gesture, so it is opt-in. */
  var actx = null;
  function beep(kind) {
    if (!$('#sw-sound').checked || kind === 'none') return;
    try {
      actx = actx || new (root.AudioContext || root.webkitAudioContext)();
      var pattern = kind === 'one' ? [[0, .12]] : kind === 'two' ? [[0, .1], [.18, .1]] : [[0, .6]];
      pattern.forEach(function (p) {
        var o = actx.createOscillator(), g = actx.createGain();
        o.frequency.value = kind === 'long' ? 440 : 1200; g.gain.value = .06;
        o.connect(g); g.connect(actx.destination);
        o.start(actx.currentTime + p[0]); o.stop(actx.currentTime + p[0] + p[1]);
      });
    } catch (e) { /* no audio */ }
  }

  /* ---------- handover tile ---------- */
  function renderHandover() {
    var b = state.bundle();
    if (!b) return;
    var slots = state.stageSlots(b);
    var last = b.records[b.records.length - 1];
    $('#ho-count').textContent = last.count === null ? '—' : last.count;
    $('#ho-of').textContent = b.mode === 'sheet' ? 'sheets (est.)' : 'of ' + b.expected + ' booklets';
    $('#ho-title').textContent = b.id + (b.drop ? ' · ' + b.drop.n + ' lost at ' + STAGE_SHORT[b.drop.to] : ' · ' + (slots.filter(function (s) { return s.record; }).length) + ' of 4 handovers');
    var doneIdx = -1; slots.forEach(function (s, i) { if (s.record) doneIdx = i; });
    var track = '<span class="fill" style="width:' + (doneIdx <= 0 ? 0 : doneIdx / 3 * 100) + '%"></span>';
    slots.forEach(function (s, i) {
      var cls = !s.record ? 'todo' : (b.drop && b.drop.to === s.stage) || s.record.result === 'MISSING' ? 'bad' : '';
      track += '<span class="node ' + cls + '" style="left:' + (i / 3 * 100) + '%"></span>';
    });
    $('#ho-track').innerHTML = track;
    $('#ho-stages').innerHTML = slots.map(function (s) {
      var bad = b.drop && b.drop.to === s.stage;
      return '<span class="' + (bad ? 'bad' : '') + '">' + STAGE_SHORT[s.stage] + (s.record && s.record.count !== null ? ' ' + s.record.count : '') + '</span>';
    }).join('');
  }

  function cycle(dir) {
    if (!state.order.length) return;
    var i = state.order.indexOf(state.selected);
    i = (i + dir + state.order.length) % state.order.length;
    state.select(state.order[i]);
  }

  /* ---------- usage chart ---------- */
  function chartData() {
    var modeSel = $('#usage-mode').value;
    var b = state.bundle();
    var recs = modeSel === 'bundle' && b ? b.records : state.allRecords.slice(-12);
    $('#usage-meta').textContent = modeSel === 'bundle' && b ? b.id : 'last ' + recs.length + ' records';
    var labels = recs.map(function (r) { return (modeSel === 'bundle' ? STAGE_SHORT[r.stage] + ' ' : '') + ECS.util.fmtTime(r.ts).replace(' UTC', ''); });
    var sheet = modeSel === 'bundle' && b && b.mode === 'sheet';
    var datasets;
    var lineCol = light() ? '#0A5C54' : '#C4B5FD';
    if (sheet) {
      var est = recs.map(function (r) { return r.count; });
      datasets = [
        { label: 'Upper (est + u95)', data: recs.map(function (r) { return r.count + (r.u95 || 0); }), borderColor: 'transparent', pointRadius: 0, fill: '+1', backgroundColor: light() ? 'rgba(74,144,226,.25)' : 'rgba(147,197,253,.3)' },
        { label: 'Lower (est − u95)', data: recs.map(function (r) { return r.count - (r.u95 || 0); }), borderColor: 'transparent', pointRadius: 0, fill: false },
        { label: 'Estimated sheets', data: est, borderColor: lineCol, borderWidth: 3, tension: .4, pointRadius: 4, pointBackgroundColor: '#fff' }
      ];
    } else {
      datasets = [{ label: 'Net weight (g)', data: recs.map(function (r) { return r.net_g; }), borderWidth: 3, tension: .45,
        borderColor: function (ctx) {
          var c = ctx.chart, a = c.chartArea; if (!a) return lineCol;
          var g = c.ctx.createLinearGradient(a.left, 0, a.right, 0);
          if (light()) { g.addColorStop(0, '#4A90E2'); g.addColorStop(1, '#0A5C54'); }
          else { g.addColorStop(0, '#DDD6FE'); g.addColorStop(.6, '#8B5CF6'); g.addColorStop(1, '#1E1B4B'); }
          return g;
        },
        fill: true, backgroundColor: light() ? 'rgba(10,92,84,.06)' : 'rgba(196,181,253,.08)',
        pointRadius: 4, pointHoverRadius: 6, pointBackgroundColor: '#fff', pointBorderColor: '#1B1D22', pointBorderWidth: 2,
        _results: recs.map(function (r) { return r.result + ' · ' + r.bundle_id + ' · ' + ECS.schema.STAGE_LABELS[r.stage]; }) }];
    }
    return { labels: labels, datasets: datasets, yTitle: sheet ? 'sheets (estimate ± u95)' : 'net weight (g)' };
  }

  function renderUsage() {
    if (typeof root.Chart === 'undefined') return;
    var d = chartData();
    var tick = light() ? '#374151' : 'rgba(255,255,255,.8)';
    var grid = light() ? '#E5E7EB' : 'rgba(255,255,255,.12)';
    if (!usage) {
      usage = new root.Chart($('#usage-chart'), {
        type: 'line',
        data: { labels: d.labels, datasets: d.datasets },
        options: {
          responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: { backgroundColor: '#1B1D22', titleColor: '#fff', bodyColor: '#fff', padding: 10, cornerRadius: 10, displayColors: false,
              callbacks: { afterBody: function (items) { var ds = items[0].dataset; return ds._results ? ds._results[items[0].dataIndex] : ''; } } }
          },
          scales: {
            x: { ticks: { color: tick, maxRotation: 0, autoSkip: true, font: { size: 11 } }, grid: { display: false }, border: { display: false } },
            y: { ticks: { color: tick, font: { size: 11 } }, grid: { color: grid }, border: { display: false }, title: { display: true, text: d.yTitle, color: tick } }
          }
        }
      });
    } else {
      usage.data.labels = d.labels; usage.data.datasets = d.datasets;
      usage.options.scales.x.ticks.color = tick; usage.options.scales.y.ticks.color = tick;
      usage.options.scales.y.grid.color = grid; usage.options.scales.y.title.text = d.yTitle; usage.options.scales.y.title.color = tick;
      usage.update();
    }
  }

  /* ---------- integrity ---------- */
  var verifyTimer = null;
  function verifyAll(manual) {
    var ids = Object.keys(state.bundles);
    var total = 0, ok = 0;
    var p = Promise.resolve();
    ids.forEach(function (id) {
      p = p.then(function () {
        return ECS.hashchain.verifyChain(state.bundles[id].records, ECS.config.demoKey).then(function (res) {
          total += res.length; ok += res.filter(function (x) { return x.ok; }).length;
        });
      });
    });
    return p.then(function () {
      var pct = total ? Math.round(ok / total * 100) : 100;
      $('#int-pct').textContent = total ? pct + '%' : '—';
      $('#int-meter').style.height = pct + '%';
      $('#int-detail').textContent = ok + ' of ' + total + ' stored records verified (SHA-256 chain + demo HMAC)';
      $('#int-last').textContent = 'Last check: ' + new Date().toLocaleTimeString();
      $('#int-rejected').textContent = state.rejected.length;
      document.querySelector('.t-integrity').classList.toggle('broken', ok !== total);
      if (manual) ECS.toast('Verified ' + total + ' records in ' + ids.length + ' chains: ' + (ok === total ? 'all intact' : (total - ok) + ' broken'));
    });
  }

  /* ---------- alerts mini ---------- */
  function renderAlertsMini() {
    $('#am-open').textContent = state.openAlerts();
    var list = state.alerts.slice(0, 4);
    $('#alerts-mini').innerHTML = list.length ? list.map(function (a) {
      return '<li><b>' + esc(ECS.util.fmtTime(a.ts).replace(' UTC', '')) + '</b>' + esc(a.msg) + '</li>';
    }).join('') : '<li>No alerts</li>';
  }

  /* ---------- controls ---------- */
  function syncSettingsUI() {
    var s = sim.settings, sheet = s.mode === 'sheet';
    $('#sw-sheet').checked = sheet;
    $('#set-mode').textContent = sheet ? 'Sheets' : 'Booklets';
    $('#set-mode-sub').textContent = sheet ? 'extended: estimate ± uncertainty' : 'exact count (headline)';
    $('#lbl-apw').textContent = sheet ? 'Sheet weight' : 'Booklet weight';
    $('#set-apw').value = sheet ? sim.sheetCal.apw_g.toFixed(3) : s.apw_g;
    $('#set-expected').value = s.expected;
    $('#set-stage').value = s.stage;
    $('#set-stable').value = s.stable ? '1' : '0';
    $('#w-slider').value = Math.min(5500, Math.max(0, s.net_g));
    $('#w-num').textContent = ECS.util.fmtG(s.net_g);
  }
  function preview() { var v = sim.preview(); v.stage = sim.settings.stage; renderVerdict(v, false); }

  function init() {
    state = ECS.state; sim = ECS.sim; rules = ECS.rules;
    syncSettingsUI();
    preview();

    $('#w-slider').addEventListener('input', function (e) { sim.settings.net_g = +e.target.value; $('#w-num').textContent = ECS.util.fmtG(sim.settings.net_g); preview(); });
    $('#w-send').addEventListener('click', function () {
      var b = state.bundle();
      // A weighing at the exam hall starts a new bundle; later stages continue the selected bundle.
      var bundle = sim.settings.stage === 'hall' || !b ? sim.newBundleId() : b.id;
      sim.currentBundle = bundle;
      sim.weigh({ bundle_id: bundle }).then(function (r) { if (r) { state.select(bundle); } });
    });
    $('#sw-sheet').addEventListener('change', function (e) {
      sim.settings.mode = e.target.checked ? 'sheet' : 'booklet';
      if (e.target.checked) { sim.settings.expected = 500; sim.settings.net_g = 2495; }
      else { sim.settings.expected = 40; sim.settings.net_g = 1600; }
      syncSettingsUI(); preview();
    });
    $('#set-expected').addEventListener('change', function (e) { sim.settings.expected = parseInt(e.target.value, 10); preview(); });
    $('#set-apw').addEventListener('change', function (e) {
      var v = parseFloat(e.target.value);
      if (sim.settings.mode === 'sheet') sim.sheetCal.apw_g = v; else sim.settings.apw_g = v;
      preview();
    });
    $('#set-stage').addEventListener('change', function (e) { sim.settings.stage = e.target.value; preview(); });
    $('#set-stable').addEventListener('change', function (e) { sim.settings.stable = e.target.value === '1'; preview(); });

    $('#sw-live').addEventListener('change', function (e) { if (e.target.checked) ECS.transport.goLive(); else ECS.transport.goOffline(); });
    $('#sw-auto').addEventListener('change', function (e) { sim.setAuto(e.target.checked); ECS.toast(e.target.checked ? 'Auto traffic on: simulated bundles every few seconds' : 'Auto traffic off'); });
    $('#ho-play').addEventListener('click', function () { ECS.toast('Simulated: a new handover chain'); sim.playChain({ dropAt: sim.rnd() < 0.5 ? 'random' : null }); });
    $('#ho-prev').addEventListener('click', function () { cycle(1); });
    $('#ho-next').addEventListener('click', function () { cycle(-1); });
    $('#usage-mode').addEventListener('change', renderUsage);
    $('#int-verify').addEventListener('click', function () { verifyAll(true); });

    bus.on('verdict', function (v) { renderVerdict(v, true); });
    bus.on('settings', syncSettingsUI);
    bus.on('conn', function (c) {
      $('#sw-live').checked = c.status === 'live';
      $('#mqtt-state').textContent = c.status === 'live' ? 'LIVE' : c.status === 'offline' ? 'OFFLINE' : '…';
      $('#mqtt-broker').textContent = c.status === 'live' ? c.broker.url.replace('wss://', '') : (c.reason || 'trying public brokers');
    });
    bus.on('auto', function (on) { $('#sw-auto').checked = on; });
    bus.on('update', function () {
      $('#rec-count').textContent = state.counts.accepted;
      renderHandover(); renderUsage(); renderAlertsMini();
      clearTimeout(verifyTimer); verifyTimer = setTimeout(verifyAll, 400);
    });
    bus.on('select', function () { renderHandover(); renderUsage(); });
    bus.on('theme', function () { drawGauge(sim.settings.net_g); renderUsage(); });
    bus.on('route', function (v) { if (v === 'overview' && usage) setTimeout(function () { usage.resize(); }, 0); });
    renderAlertsMini();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof self !== 'undefined' ? self : this);
