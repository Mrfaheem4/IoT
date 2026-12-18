/* app.js: boot. Wires header, pills, connection badge, role switcher and theme; starts the transport,
   then seeds simulated data and runs ?scenario= if given. */
(function (root) {
  'use strict';
  var ECS = root.ECS, $ = ECS.util.$, esc = ECS.util.esc, bus = ECS.bus, state = ECS.state, cfg = ECS.config;

  var toastTimer;
  ECS.toast = function (msg) {
    var t = $('#toast'); if (!t) return;
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 3200);
    ECS.util.announce(msg);
  };

  function bundleMark(b) {
    if (b.drop || b.records.some(function (r) { return r.result === 'MISSING'; })) return 'bad';
    if (b.records.some(function (r) { return r.result !== 'OK' && r.result !== 'WITHIN'; })) return 'warn';
    return '';
  }

  function renderPills() {
    var box = $('#bundle-pills'); if (!box) return;
    var ids = state.order.slice(0, 7);
    if (!ids.length) { box.innerHTML = '<span class="tiny">No bundles yet</span>'; return; }
    box.innerHTML = ids.map(function (id) {
      var b = state.bundles[id];
      return '<button type="button" data-bundle="' + esc(id) + '" aria-pressed="' + (id === state.selected) + '">' +
        '<span class="mark ' + bundleMark(b) + '" aria-hidden="true"></span>' + esc(id) +
        (bundleMark(b) === 'bad' ? '<span class="visually-hidden"> (count dropped)</span>' : '') + '</button>';
    }).join('');
    var dl = $('#bundle-list');
    if (dl) dl.innerHTML = state.order.map(function (id) { return '<option value="' + esc(id) + '">'; }).join('');
    var n = state.openAlerts();
    ECS.util.$$('[data-alert-count]').forEach(function (el) { el.textContent = n; el.hidden = n === 0; });
  }

  function renderConn(c) {
    var badge = $('#conn .conn-badge'); if (!badge) return;
    badge.setAttribute('data-status', c.status);
    var text = c.status === 'live' ? 'LIVE (public broker)' : c.status === 'offline' ? 'OFFLINE SIMULATOR' : 'CONNECTING…';
    badge.querySelector('.conn-text').textContent = text;
    badge.title = c.status === 'live' ? 'Simulated records travel through ' + c.broker.url + ' (fake data only)' : (c.reason || '');
  }

  function boot() {
    if (ECS.icons) ECS.icons.hydrate();
    // Theme: ?theme=light, and white automatically while printing.
    if (cfg.params.theme === 'light') document.body.classList.add('light');
    var wasLight = false;
    root.addEventListener('beforeprint', function () { wasLight = document.body.classList.contains('light'); document.body.classList.add('light'); bus.emit('theme'); });
    root.addEventListener('afterprint', function () { if (!wasLight) document.body.classList.remove('light'); bus.emit('theme'); });

    $('#foot-prefix').textContent = cfg.prefix;
    $('#foot-engine').textContent = ECS.hashchain.activeEngine() === 'subtle' ? 'Web Crypto (crypto.subtle)' : 'pure-JS fallback';

    $('#bundle-pills').addEventListener('click', function (e) {
      var b = e.target.closest('[data-bundle]'); if (b) state.select(b.getAttribute('data-bundle'));
    });
    $('#search-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var q = $('#search').value.trim().toUpperCase();
      if (!q) return;
      var hit = state.order.filter(function (id) { return id.indexOf(q) >= 0; })[0];
      if (hit) { state.select(hit); ECS.toast('Showing ' + hit); if (ECS.router.current === 'overview') ECS.router.go('timeline'); }
      else ECS.toast('No bundle matches "' + q + '"');
    });
    $('#role').addEventListener('change', function (e) { ECS.router.setRole(e.target.value); ECS.toast('Role view: ' + ECS.router.ROLES[e.target.value].name + ' (UI demo, not real sign-in)'); });

    // Any [data-scenario] button anywhere runs a simulator scenario.
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-scenario]');
      if (!b || b.disabled) return;
      var s = ECS.sim.scenarios[b.getAttribute('data-scenario')];
      if (!s) return;
      if (!ECS.sim.lastSent && /^(replay|spoof|unsigned)$/.test(b.getAttribute('data-scenario'))) { ECS.toast('Send a normal record first'); return; }
      ECS.toast('Simulated: ' + s.label + (s.test ? ' (' + s.test + ')' : ''));
      s.run();
    });

    bus.on('update', renderPills);
    bus.on('select', renderPills);
    bus.on('conn', renderConn);

    ECS.router.setRole(cfg.role || 'demo');
    ECS.router.start();

    // Start the transport; seed the data once the first connection attempt settles.
    var seeded = false;
    bus.on('conn', function (c) {
      if (seeded || c.status === 'connecting') return;
      seeded = true;
      var p = cfg.noSeedData ? Promise.resolve() : ECS.sim.seedData();
      p.then(function () {
        if (!cfg.scenario) return null;
        // ?scenario=1-missing plays a whole chain with one booklet lost at the faculty handover.
        if (cfg.scenario === '1-missing') return ECS.sim.playChain({ dropAt: 'faculty', dropN: 1, expected: 40, gapMs: 300 });
        var s = ECS.sim.scenarios[cfg.scenario];
        return s ? s.run() : null;
      }).then(function () {
        setTimeout(function () { if (state.order.length) state.select(state.order[0]); }, 600);
      });
    });
    ECS.transport.start();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(typeof self !== 'undefined' ? self : this);
