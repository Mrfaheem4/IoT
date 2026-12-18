/* router.js: hash routes (#/overview, #/timeline, ...). Works on file:// and on any static host.
   Also holds the role views (a UI demo only: there is no real sign-in). */
(function (root) {
  'use strict';
  var ECS = root.ECS, $$ = ECS.util.$$, bus = ECS.bus;

  var VIEWS = ['overview', 'timeline', 'alerts', 'chain', 'sim', 'calibrate', 'map'];
  var ROLES = {
    demo:        { name: 'Demo user',   views: VIEWS, ctl: ['sim', 'ack', 'escalate', 'tamper', 'export'] },
    invigilator: { name: 'Invigilator', views: ['overview', 'alerts', 'sim', 'calibrate'], ctl: ['sim', 'ack'] },
    office:      { name: 'Exam office', views: ['overview', 'timeline', 'alerts', 'chain', 'map'], ctl: ['ack', 'escalate', 'export'] },
    faculty:     { name: 'Faculty',     views: ['overview', 'timeline', 'alerts'], ctl: [] },
    auditor:     { name: 'Auditor',     views: ['timeline', 'chain', 'alerts', 'map'], ctl: ['tamper', 'export'] }
  };
  var CTL = ['sim', 'ack', 'escalate', 'tamper', 'export'];

  var router = { current: null, role: 'demo', ROLES: ROLES };

  /* Hide or disable controls the current role may not use. */
  router.applyRole = function (scope) {
    var r = ROLES[router.role];
    CTL.forEach(function (c) {
      var allowed = r.ctl.indexOf(c) >= 0;
      $$('.ctl-' + c, scope).forEach(function (el) {
        var tag = el.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'TEXTAREA') {
          el.disabled = !allowed;
          if (!allowed) el.setAttribute('title', 'Not available for the ' + r.name + ' role');
          else if (el.getAttribute('title') && /^Not available/.test(el.getAttribute('title'))) el.removeAttribute('title');
        } else if (allowed) el.removeAttribute('data-denied');
        else el.setAttribute('data-denied', '');
      });
    });
  };

  router.setRole = function (role) {
    if (!ROLES[role]) role = 'demo';
    router.role = role;
    document.body.setAttribute('data-role', role);
    var nameEl = document.getElementById('role-name');
    if (nameEl) nameEl.textContent = ROLES[role].name;
    var sel = document.getElementById('role');
    if (sel) sel.value = role;
    $$('[data-view-link]').forEach(function (a) { a.hidden = ROLES[role].views.indexOf(a.getAttribute('data-view-link')) < 0; });
    router.applyRole(document);
    bus.emit('role', role);
    if (router.current) router.go(router.current, true);
  };

  router.go = function (view, quiet) {
    var allowed = ROLES[router.role].views;
    if (VIEWS.indexOf(view) < 0) view = 'overview';
    if (allowed.indexOf(view) < 0) view = allowed[0];
    var changed = view !== router.current;
    router.current = view;
    $$('.view').forEach(function (s) { s.hidden = s.getAttribute('data-view') !== view; });
    $$('[data-view-link]').forEach(function (a) {
      if (a.getAttribute('data-view-link') === view) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    var want = '#/' + view;
    if (root.location.hash !== want) { try { history.replaceState(null, '', want); } catch (e) { root.location.hash = want; } }
    if (changed) {
      bus.emit('route', view);
      if (!quiet) { var m = document.getElementById('main'); if (m) m.focus({ preventScroll: true }); }
    }
  };

  function fromHash() {
    var h = (root.location.hash || '').replace(/^#\/?/, '');
    router.go(h || 'overview');
  }
  root.addEventListener('hashchange', fromHash);
  router.start = fromHash;

  ECS.router = router;
})(typeof self !== 'undefined' ? self : this);
