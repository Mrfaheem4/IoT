/* views/map.js: schematic deployment map with GENERIC school labels (no real campus map, no logos).
   Each scale node shows the latest verdict of its simulated scale. Everything here is proposed (dashed). */
(function (root) {
  'use strict';
  var ECS = root.ECS, $ = ECS.util.$, esc = ECS.util.esc;

  var SCHOOLS = [
    { x: 40, y: 40, name: 'School A (engineering)', hall: 'DEMO-SCALE-H1', fac: 'DEMO-SCALE-F1' },
    { x: 40, y: 330, name: 'School B (computing)', hall: 'DEMO-SCALE-H2', fac: 'DEMO-SCALE-F2' },
    { x: 700, y: 40, name: 'School C (business)', hall: 'DEMO-SCALE-H3', fac: 'DEMO-SCALE-F3' },
    { x: 700, y: 330, name: 'School D (sciences)', hall: 'DEMO-SCALE-H4', fac: 'DEMO-SCALE-F4' }
  ];

  function latest(scale) {
    var r = null;
    ECS.state.allRecords.forEach(function (x) { if (x.scale_id === scale) r = x; });
    return r;
  }
  function col(r) {
    if (!r) return { fill: '#9CA3AF', label: 'no data' };
    if (r.result === 'OK' || r.result === 'WITHIN') return { fill: '#22C55E', label: 'OK' };
    if (r.result === 'MISSING') return { fill: '#EF4444', label: r.missing + ' MISSING' };
    return { fill: '#FACC15', label: r.result };
  }

  function node(x, y, scale, title) {
    var r = latest(scale), c = col(r);
    return '<g><rect x="' + x + '" y="' + y + '" width="230" height="58" rx="12" fill="rgba(0,0,0,.28)" stroke="#93C5FD" stroke-width="1.5" stroke-dasharray="6 4"/>' +
      '<circle cx="' + (x + 22) + '" cy="' + (y + 29) + '" r="9" fill="' + c.fill + '" stroke="#fff" stroke-width="2"/>' +
      '<text x="' + (x + 42) + '" y="' + (y + 24) + '" class="m-t">' + esc(title) + '</text>' +
      '<text x="' + (x + 42) + '" y="' + (y + 43) + '" class="m-s">' + esc(scale) + ' · ' + esc(c.label) + '</text></g>';
  }

  function render() {
    var box = $('#map'); if (!box) return;
    var light = document.body.classList.contains('light');
    var ink = light ? '#1F2937' : '#fff', sub = light ? '#4B5563' : 'rgba(255,255,255,.8)';
    var s = '<svg viewBox="0 0 1000 620" role="img" aria-labelledby="map-t map-d"><title id="map-t">Schematic deployment map (illustrative)</title>' +
      '<desc id="map-d">Four generic schools each have an exam-hall scale and a faculty scale. Bundles travel to a central exam office with its own scale. All scales send records over campus Wi-Fi to a broker and server, which feed the dashboard. Proposed design, not a real map.</desc>' +
      '<style>.m-t{font:600 14px Inter,system-ui,sans-serif;fill:' + ink + '}.m-s{font:12px Inter,system-ui,sans-serif;fill:' + sub + '}.m-h{font:600 13px Inter,system-ui,sans-serif;fill:' + sub + '}</style>';
    // network lines (dotted) from each school to the centre
    SCHOOLS.forEach(function (sc) {
      var cx = sc.x < 500 ? sc.x + 260 : sc.x, cy = sc.y + 115;
      s += '<path d="M' + cx + ' ' + cy + ' C 500 ' + cy + ', 500 ' + cy + ', 500 310" fill="none" stroke="' + sub + '" stroke-width="2.5" stroke-dasharray="0.1 7" stroke-linecap="round"/>';
    });
    SCHOOLS.forEach(function (sc) {
      s += '<g><rect x="' + sc.x + '" y="' + sc.y + '" width="260" height="230" rx="20" fill="none" stroke="' + sub + '" stroke-opacity=".5"/>' +
        '<text x="' + (sc.x + 16) + '" y="' + (sc.y + 26) + '" class="m-h">' + esc(sc.name) + '</text>' +
        node(sc.x + 15, sc.y + 50, sc.hall, 'Exam hall') + node(sc.x + 15, sc.y + 140, sc.fac, 'Faculty') + '</g>';
    });
    // centre: exam office + broker/server + dashboard
    s += '<g><rect x="385" y="230" width="230" height="160" rx="20" fill="none" stroke="' + sub + '" stroke-opacity=".5"/><text x="400" y="255" class="m-h">Central exam office</text>' +
      node(385, 270, 'DEMO-SCALE-OF', 'Office scale') + '</g>';
    s += '<g><rect x="385" y="440" width="230" height="58" rx="12" fill="rgba(0,0,0,.28)" stroke="#93C5FD" stroke-width="1.5" stroke-dasharray="6 4"/><text x="405" y="465" class="m-t">Broker + server</text><text x="405" y="484" class="m-s">MQTT/TLS · Node-RED · MySQL</text></g>';
    s += '<g><rect x="385" y="540" width="230" height="58" rx="12" fill="rgba(0,0,0,.28)" stroke="#93C5FD" stroke-width="1.5" stroke-dasharray="6 4"/><text x="405" y="565" class="m-t">Dashboard</text><text x="405" y="584" class="m-s">exam office, faculty, auditor</text></g>';
    s += '<path d="M500 390 L500 436" stroke="' + sub + '" stroke-width="2.5" stroke-dasharray="0.1 7" stroke-linecap="round"/><path d="M500 498 L500 536" stroke="' + sub + '" stroke-width="2.5" stroke-dasharray="0.1 7" stroke-linecap="round"/>';
    s += '<text x="20" y="610" class="m-s">Illustrative schematic with generic labels. Only School A and the office scale receive simulated records in this demo.</text></svg>';
    box.innerHTML = s;
  }

  function init() {
    ECS.bus.on('update', function () { if (ECS.router.current === 'map') render(); });
    ECS.bus.on('route', function (v) { if (v === 'map') render(); });
    ECS.bus.on('theme', render);
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof self !== 'undefined' ? self : this);
