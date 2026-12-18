/* views/timeline.js: custody timeline per bundle with the drop highlighted, records table, CSV export. */
(function (root) {
  'use strict';
  var ECS = root.ECS, $ = ECS.util.$, esc = ECS.util.esc, bus = ECS.bus;
  var ICONS = { hall: 'school', office_in: 'building', faculty: 'users', office_out: 'building' };

  function render() {
    var state = ECS.state, b = state.bundle(), box = $('#timeline');
    if (!box) return;
    if (!b) { box.innerHTML = '<p class="empty">No bundles yet. Run a scenario in the simulator.</p>'; $('#tl-table').innerHTML = ''; return; }
    var slots = state.stageSlots(b);
    var html = '<ol class="tl" aria-label="Custody timeline of ' + esc(b.id) + '">';
    slots.forEach(function (s, i) {
      var r = s.record, next = slots[i + 1];
      var cls = !r ? 'todo' : (b.drop && b.drop.to === s.stage) || r.result === 'MISSING' ? 'bad' : (r.result === 'OK' || r.result === 'WITHIN' ? '' : 'warn');
      var linkBad = next && b.drop && b.drop.from === s.stage && b.drop.to === next.stage;
      var linkTodo = next && !next.record;
      html += '<li class="tl-stage ' + cls + (linkBad ? ' link-bad' : '') + (linkTodo ? ' link-todo' : '') + '">';
      html += '<div class="tl-dot">' + ECS.icon(ICONS[s.stage]) + '</div>';
      html += '<div class="tl-name">' + esc(s.label) + '</div>';
      if (r) {
        html += '<div class="tl-count">' + (r.count === null ? '—' : r.count) + '<span class="tiny"> / ' + r.expected + '</span></div>';
        html += '<div class="tl-meta">' + ECS.util.fmtG(r.net_g) + ' · ' + esc(ECS.util.fmtTime(r.ts)) + ' · seq ' + r.seq + '</div>';
        html += '<span class="tl-verdict ' + esc(r.result) + '">' + esc(r.result === 'MISSING' ? r.missing + ' MISSING' : r.result === 'CHECK' ? 'CHECK BUNDLE' : r.result) + '</span>';
      } else {
        html += '<div class="tl-meta">not yet weighed</div>';
      }
      if (linkBad) html += '<span class="tl-drop">−' + b.drop.n + ' here</span>';
      html += '</li>';
    });
    html += '</ol>';
    if (b.drop) {
      html += '<p class="tl-summary bad">' + ECS.icon('alert-triangle') + '<span><strong>' + b.drop.n + ' booklet' + (b.drop.n === 1 ? '' : 's') + ' lost between ' +
        esc(ECS.schema.STAGE_LABELS[b.drop.from]) + ' and ' + esc(ECS.schema.STAGE_LABELS[b.drop.to]) + '.</strong> Recount by hand, then escalate. (Simulated records.)</span></p>';
    } else {
      var done = slots.filter(function (s) { return s.record; }).length;
      html += '<p class="tl-summary">' + ECS.icon('circle-check') + '<span>No count drop between handovers so far (' + done + ' of 4 stages recorded).</span></p>';
    }
    box.innerHTML = html;
    $('#tl-bundle').textContent = b.id + ' · ' + b.records.length + ' record' + (b.records.length === 1 ? '' : 's');

    var t = '<thead><tr><th scope="col">seq</th><th scope="col">Time</th><th scope="col">Stage</th><th scope="col">Scale</th><th scope="col">Net</th><th scope="col">Count</th><th scope="col">Result</th><th scope="col">prev_hash</th><th scope="col">hash</th></tr></thead><tbody>';
    b.records.forEach(function (r) {
      t += '<tr' + (r.result === 'MISSING' ? ' class="row-bad"' : '') + '><td>' + r.seq + '</td><td>' + esc(ECS.util.fmtDateTime(r.ts)) + '</td><td>' + esc(ECS.schema.STAGE_LABELS[r.stage]) +
        '</td><td class="mono">' + esc(r.scale_id) + '</td><td>' + ECS.util.fmtG(r.net_g) + '</td><td>' + (r.count === null ? '—' : r.count) + (r.u95 ? ' ±' + Math.ceil(r.u95) : '') + ' / ' + r.expected +
        '</td><td>' + esc(r.result) + '</td><td class="mono" title="' + esc(r.prev_hash) + '">' + ECS.util.shortHash(r.prev_hash) + '</td><td class="mono" title="' + esc(r.hash) + '">' + ECS.util.shortHash(r.hash) + '</td></tr>';
    });
    $('#tl-table').innerHTML = t + '</tbody>';
  }

  function download(name, text, type) {
    var blob = new Blob([text], { type: type });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function init() {
    $('#csv-btn').addEventListener('click', function () {
      var csv = '# Simulated records from the dashboard prototype. Not real data. Not connected to the Tinkercad circuit.\n' + ECS.state.toCSV();
      download('custody-audit-simulated.csv', csv, 'text/csv');
      ECS.toast('CSV exported: ' + ECS.state.allRecords.length + ' simulated records');
    });
    $('#print-btn').addEventListener('click', function () { root.print(); });
    bus.on('update', render);
    bus.on('select', render);
    render();
  }
  ECS.download = download;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof self !== 'undefined' ? self : this);
