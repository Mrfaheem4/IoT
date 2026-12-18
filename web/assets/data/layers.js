/* layers.js: the 7-layer architecture table as data (single source for the website).
   Same text as docs/ARCHITECTURE.md and the report. sp: S = simulated in Tinkercad, P = proposed only. */
(function (root) {
  'use strict';
  root.ECS = root.ECS || {};
  root.ECS.data = root.ECS.data || {};
  root.ECS.data.layers = [
    {
      n: 1, name: 'Perception', optional: false, icon: 'scale',
      purpose: 'Measure the weight of a bundle on the platform, and take the human inputs.',
      components: 'Load cell (5 kg bar) + HX711 amplifier; 4x4 keypad for expected count and PIN; tamper switch.',
      data: 'Raw weight signal; expected count; PIN.',
      decisions: 'None. Only senses.',
      sp: [['FSR (stand-in for the load cell)', 'S'], ['4x4 keypad', 'S'], ['Load cell + HX711', 'P'], ['Tamper switch', 'P']]
    },
    {
      n: 2, name: 'Transport', optional: false, icon: 'wifi',
      purpose: 'Carry each record from the scale to the server.',
      components: 'ESP32 Wi-Fi, MQTT over TLS (port 8883) to a broker; HTTPS as fallback. In Tinkercad the Serial Monitor stands in for the network.',
      data: 'One JSON record per weighing: v, scale_id, seq, ts, bundle_id, stage, expected, net_g, count, result, missing, prev_hash, hash, hmac (+ mode, u95 in sheet mode).',
      decisions: 'Retry and queue if the link is down (QoS 1).',
      sp: [['Serial Monitor output', 'S'], ['Wi-Fi / MQTT over TLS', 'P']]
    },
    {
      n: 3, name: 'Edge', optional: false, icon: 'cpu',
      purpose: 'Decide locally, with no network needed.',
      components: 'Arduino Uno (simulated) / ESP32 (proposed): tare, convert to grams, count = round((weight − tare) / per-booklet weight), compare with expected.',
      data: 'Net weight, count, expected count.',
      decisions: 'OK (green LED, one beep); "N MISSING" (red LED, long beep); "check bundle" (yellow LED, two beeps) on the 16x2 LCD. Offline buffer of results.',
      sp: [['Counting logic, LCD, LEDs, buzzer', 'S'], ['ESP32, offline buffer', 'P']]
    },
    {
      n: 4, name: 'Processing', optional: false, icon: 'server',
      purpose: 'Store, clean and analyse the records.',
      components: 'MQTT broker (Mosquitto or HiveMQ Cloud) → Node-RED → MySQL. Server checks HMAC, seq and the hash chain; removes duplicates; links the handovers of each bundle.',
      data: 'Stored custody records; per-bundle history; alerts.',
      decisions: 'Flag a count drop between handovers; reject replayed or tampered records.',
      sp: [['Broker, Node-RED, MySQL', 'P']]
    },
    {
      n: 5, name: 'Application', optional: false, icon: 'layout-dashboard',
      purpose: 'What users view and control.',
      components: 'Web dashboard: bundle list, custody timeline (hall → office → faculty → office), alert panel, device health; roles for invigilator, exam office, faculty, auditor.',
      data: 'Records from layer 4.',
      decisions: 'Acknowledge or escalate an alert; record a hand recount; export an audit report.',
      sp: [['Dashboard (website prototype runs on simulated records)', 'P']]
    },
    {
      n: 6, name: 'Business', optional: true, icon: 'building',
      purpose: 'Value and process.',
      components: 'Fewer re-exams from lost scripts; low cost per scale (about Rs 5,400–5,850); fits the existing handover steps.',
      data: 'Cost, incident counts.',
      decisions: 'Not required for this report.',
      sp: [['Business case', 'P']]
    },
    {
      n: 7, name: 'Security', optional: true, icon: 'shield-lock', band: true,
      purpose: 'Protect every layer (shown as a band across the block diagram).',
      components: 'Tamper switch; PIN (RFID later); TLS; per-device HMAC and seq against replay; hash-chained log; role-based access.',
      data: 'Keys, hashes, user IDs.',
      decisions: 'Reject bad or replayed records; lock out after 3 wrong PINs.',
      sp: [['PIN / keypad check', 'S'], ['TLS, HMAC, hash chain, roles, tamper', 'P']]
    }
  ];

  /* Render the table into a <tbody>. Used by the landing page and the manual. */
  root.ECS.renderLayerTable = function (tbody, opts) {
    var compact = opts && opts.compact;
    var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    tbody.innerHTML = root.ECS.data.layers.map(function (L) {
      var sp = L.sp.map(function (x) {
        return '<li><span class="badge badge-' + x[1].toLowerCase() + '" aria-hidden="true">' + x[1] + '</span> ' + esc(x[0]) +
               '<span class="visually-hidden"> (' + (x[1] === 'S' ? 'simulated' : 'proposed') + ')</span></li>';
      }).join('');
      return '<tr class="' + (L.optional ? 'opt' : '') + (L.band ? ' sec-row' : '') + '">' +
        '<th scope="row"><span class="pill' + (L.band ? ' pill-sec' : '') + '">L' + L.n + ' ' + esc(L.name) + '</span>' +
        (L.optional ? '<div class="small muted">optional</div>' : '') + '</th>' +
        (compact ? '' : '<td>' + esc(L.purpose) + '</td>') +
        '<td>' + esc(L.components) + '</td>' +
        (compact ? '' : '<td>' + esc(L.data) + '</td>') +
        '<td>' + esc(L.decisions) + '</td>' +
        '<td><ul class="sp-list">' + sp + '</ul></td></tr>';
    }).join('');
  };
})(typeof self !== 'undefined' ? self : this);
