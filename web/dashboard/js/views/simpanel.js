/* views/simpanel.js: the simulator control panel (inject weights and scenarios, paste records, sent log). */
(function (root) {
  'use strict';
  var ECS = root.ECS, $ = ECS.util.$, esc = ECS.util.esc, bus = ECS.bus;

  var GROUPS = [
    ['Tinkercad core tests (booklets, APW 40 g)', ['correct', '1-missing', 'empty']],
    ['Edge cases', ['extra', 'overload', 'unstable']],
    ['Custody chains', ['chain', 'chain-drop']],
    ['Security (rejected at ingest)', ['replay', 'spoof', 'unsigned']],
    ['Sheets, extended (20-sheet sample, 4.99 g)', ['sheet-100', 'sheet-ream', 'sheet-10m', 'sheet-2m', 'sheet-short']]
  ];

  function formValues() {
    return {
      bundle: $('#f-bundle').value, stage: $('#f-stage').value, mode: $('#f-mode').value,
      expected: parseInt($('#f-expected').value, 10), net_g: parseFloat($('#f-net').value), stable: $('#f-stable').value === '1'
    };
  }
  function previewForm() {
    var f = formValues();
    var v = ECS.sim.preview({ mode: f.mode, expected: f.expected, net_g: f.net_g, stable: f.stable });
    $('#f-preview').textContent = 'Preview: ' + ECS.rules.verdictText(v) + (v.reason ? ' (' + v.reason + ')' : '');
  }
  function fillBundles() {
    var sel = $('#f-bundle'), cur = sel.value;
    sel.innerHTML = '<option value="__new">New bundle</option>' + ECS.state.order.map(function (id) { return '<option value="' + esc(id) + '">' + esc(id) + '</option>'; }).join('');
    if (cur && (cur === '__new' || ECS.state.bundles[cur])) sel.value = cur;
  }

  function init() {
    $('#scen-groups').innerHTML = GROUPS.map(function (g) {
      return '<div><h4>' + esc(g[0]) + '</h4><div class="row">' + g[1].map(function (k) {
        var s = ECS.sim.scenarios[k];
        return '<button type="button" class="pill-btn" data-scenario="' + k + '">' + (s.test ? '<b>' + s.test + '</b> ' : '') + esc(s.label) + '</button>';
      }).join('') + '</div></div>';
    }).join('');

    $('#topic-line').textContent = ECS.config.topicRoot + '/scale/<scale_id>/record';
    ['#f-mode', '#f-expected', '#f-net', '#f-stable'].forEach(function (s) { $(s).addEventListener('input', previewForm); });
    $('#f-mode').addEventListener('change', function () {
      if ($('#f-mode').value === 'sheet') { $('#f-expected').value = 500; $('#f-net').value = 2495; }
      else { $('#f-expected').value = 30; $('#f-net').value = 1200; }
      previewForm();
    });
    $('#sim-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = formValues();
      var bundle = f.bundle === '__new' ? (f.mode === 'sheet' ? 'DEMO-R' + ('00' + (++ECS.sim.bundleN)).slice(-3) : ECS.sim.newBundleId()) : f.bundle;
      ECS.sim.currentBundle = bundle;
      Object.assign(ECS.sim.settings, { mode: f.mode, stage: f.stage, expected: f.expected, net_g: f.net_g, stable: f.stable });
      bus.emit('settings', ECS.sim.settings);
      ECS.sim.weigh({ bundle_id: bundle }).then(function (r) {
        ECS.toast(r ? 'Sent ' + bundle + ' at ' + ECS.schema.STAGE_LABELS[f.stage] : 'No record sent: ' + $('#f-preview').textContent.replace('Preview: ', ''));
        if (r) { ECS.state.select(bundle); $('#f-bundle').value = bundle; }
      });
    });
    $('#paste-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var lines = $('#paste').value.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
      var n = 0, bad = 0;
      lines.forEach(function (l) {
        var m = l.match(/\{.*\}/);
        try { var obj = JSON.parse(m ? m[0] : l); bus.emit('wire-record', { record: obj, via: 'paste', topic: 'pasted' }); n++; }
        catch (err) { bad++; }
      });
      $('#paste-msg').textContent = n + ' line(s) sent to ingest' + (bad ? ', ' + bad + ' not JSON' : '') + '. Check the alerts and rejected list.';
    });

    bus.on('sent', function (m) {
      var li = document.createElement('li');
      li.innerHTML = '<span class="via">' + (m.via === 'mqtt' ? 'MQTT →' : 'loopback →') + '</span>' + esc(m.topic) + '\n' + esc(JSON.stringify(m.record));
      var log = $('#sent-log');
      log.insertBefore(li, log.firstChild);
      while (log.children.length > 12) log.removeChild(log.lastChild);
    });
    bus.on('update', fillBundles);
    previewForm();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof self !== 'undefined' ? self : this);
