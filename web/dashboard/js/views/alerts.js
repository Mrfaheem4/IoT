/* views/alerts.js: alert feed with open / acknowledged / escalated states (UI demo only). */
(function (root) {
  'use strict';
  var ECS = root.ECS, $ = ECS.util.$, $$ = ECS.util.$$, esc = ECS.util.esc, bus = ECS.bus;
  var filter = 'open';
  var ICON = { high: 'circle-x', medium: 'alert-triangle', security: 'shield-lock' };
  var STATUS = { open: 'Open', ack: 'Acknowledged', escalated: 'Escalated' };

  function render() {
    var list = ECS.state.alerts.filter(function (a) { return filter === 'all' || a.status === filter; });
    var feed = $('#alert-feed');
    if (!feed) return;
    feed.innerHTML = list.length ? list.map(function (a) {
      var last = a.history[a.history.length - 1];
      return '<li class="alert-item ' + esc(a.severity) + '">' +
        '<span class="a-ic">' + ECS.icon(ICON[a.severity] || 'bell', '', a.severity === 'security' ? 'Security alert' : a.severity + ' severity') + '</span>' +
        '<div><div class="a-msg">' + esc(a.msg) + '</div><div class="a-meta">' + esc(a.bundle || '—') + ' · ' + esc(ECS.util.fmtDateTime(a.ts)) +
        ' · <span class="a-status">' + STATUS[a.status] + '</span>' + (last ? ' by ' + esc(last.by) : '') + '</div></div>' +
        '<div class="a-actions">' +
        (a.bundle && ECS.state.bundles[a.bundle] ? '<button class="pill-btn" data-open-bundle="' + esc(a.bundle) + '">View</button>' : '') +
        (a.status === 'open' ? '<button class="pill-btn ctl-ack" data-ack="' + a.id + '">Acknowledge</button>' : '') +
        (a.status !== 'escalated' ? '<button class="pill-btn ctl-escalate" data-esc="' + a.id + '">Escalate</button>' : '') +
        '</div></li>';
    }).join('') : '<li class="empty">No ' + (filter === 'all' ? '' : STATUS[filter].toLowerCase() + ' ') + 'alerts.</li>';
    ECS.router.applyRole(feed);
  }

  function init() {
    $$('[data-alert-filter]').forEach(function (b) {
      b.addEventListener('click', function () {
        filter = b.getAttribute('data-alert-filter');
        $$('[data-alert-filter]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        render();
      });
    });
    $('#alert-feed').addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t) return;
      var who = ECS.router.ROLES[ECS.router.role].name;
      if (t.hasAttribute('data-ack')) { ECS.state.setAlertStatus(+t.getAttribute('data-ack'), 'ack', who); ECS.toast('Alert acknowledged'); }
      else if (t.hasAttribute('data-esc')) { ECS.state.setAlertStatus(+t.getAttribute('data-esc'), 'escalated', who); ECS.toast('Alert escalated (demo)'); }
      else if (t.hasAttribute('data-open-bundle')) { ECS.state.select(t.getAttribute('data-open-bundle')); ECS.router.go(ECS.router.ROLES[ECS.router.role].views.indexOf('timeline') >= 0 ? 'timeline' : 'overview'); }
    });
    bus.on('update', render);
    bus.on('role', render);
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof self !== 'undefined' ? self : this);
