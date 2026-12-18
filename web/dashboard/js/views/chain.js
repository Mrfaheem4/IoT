/* views/chain.js: hash-chain verifier. Edits change a WORKING COPY only; the stored records stay intact.
   Also lists records rejected at ingest (replay, spoof, unsigned, broken link). */
(function (root) {
  'use strict';
  var ECS = root.ECS, $ = ECS.util.$, esc = ECS.util.esc, bus = ECS.bus, hc = ECS.hashchain;
  var work = null, workId = null, seq = 0;

  function resetWork() {
    var b = ECS.state.bundle();
    workId = b ? b.id : null;
    work = b ? b.records.map(function (r) { return Object.assign({}, r); }) : [];
  }

  function verifyAndRender() {
    var my = ++seq;
    var key = $('#chain-hmac').checked ? ECS.config.demoKey : null;
    hc.verifyChain(work, key).then(function (res) { if (my === seq) render(res); });
  }

  function statusCell(x) {
    if (x.ok) return '<span class="status-ok">' + ECS.icon('circle-check') + ' valid</span>';
    if (x.afterBreak && x.selfOk) return '<span class="status-warn">' + ECS.icon('alert-triangle') + ' after a broken link</span>';
    return '<span class="status-bad">' + ECS.icon('circle-x') + ' ' + esc(x.reason) + '</span>';
  }

  function render(res) {
    var blocks = $('#chain-blocks'), table = $('#chain-table');
    if (!work.length) { blocks.innerHTML = '<p class="empty">No bundle selected.</p>'; table.innerHTML = ''; return; }
    var edited = work.some(function (r, i) { var s = ECS.state.bundles[workId].records[i]; return s && (s.net_g !== r.net_g || s.count !== r.count); });
    blocks.innerHTML = work.map(function (r, i) {
      var x = res[i], cls = x.ok ? '' : (x.afterBreak && x.selfOk ? 'after' : 'bad');
      return '<div class="cblock ' + cls + '"><b>#' + (i + 1) + ' ' + esc(ECS.schema.STAGE_LABELS[r.stage]) + '</b>' +
        '<span class="mono">prev ' + ECS.util.shortHash(r.prev_hash) + '</span><span class="mono">hash ' + ECS.util.shortHash(r.hash) + '</span>' +
        (x.hashOk ? '' : '<span class="mono">recomputed ' + ECS.util.shortHash(x.expectedHash) + '</span>') + '</div>';
    }).join('');
    var bad = res.filter(function (x) { return !x.ok; }).length;
    ECS.util.announce(bad ? bad + ' of ' + res.length + ' records fail verification' : 'All ' + res.length + ' records verify');

    var t = '<caption class="visually-hidden">Chain of ' + esc(workId) + (edited ? ' (edited copy)' : '') + '</caption><thead><tr><th scope="col">#</th><th scope="col">Stage</th><th scope="col">seq</th><th scope="col">Net (g)</th><th scope="col">Count</th><th scope="col">prev_hash</th><th scope="col">hash (stored)</th><th scope="col">Status</th></tr></thead><tbody>';
    work.forEach(function (r, i) {
      var x = res[i];
      t += '<tr class="' + (x.ok ? '' : (x.afterBreak && x.selfOk ? 'row-after' : 'row-bad')) + '"><td>' + (i + 1) + '</td><td>' + esc(ECS.schema.STAGE_LABELS[r.stage]) + '</td><td>' + r.seq + '</td>' +
        '<td><label class="visually-hidden" for="ce-net-' + i + '">Net weight of record ' + (i + 1) + '</label><input class="ctl-tamper" id="ce-net-' + i + '" data-i="' + i + '" data-f="net_g" type="number" step="0.1" value="' + r.net_g + '"></td>' +
        '<td><label class="visually-hidden" for="ce-cnt-' + i + '">Count of record ' + (i + 1) + '</label><input class="ctl-tamper" id="ce-cnt-' + i + '" data-i="' + i + '" data-f="count" type="number" step="1" value="' + (r.count === null ? '' : r.count) + '"></td>' +
        '<td class="mono" title="' + esc(r.prev_hash) + '">' + ECS.util.shortHash(r.prev_hash) + '</td><td class="mono" title="' + esc(r.hash) + '">' + ECS.util.shortHash(r.hash) + '</td><td>' + statusCell(x) + '</td></tr>';
    });
    table.innerHTML = t + '</tbody>';
    ECS.router.applyRole(table);
  }

  function renderRejected() {
    var list = ECS.state.rejected;
    $('#reject-list').innerHTML = list.length ? list.slice(0, 20).map(function (r) {
      var rec = r.record || {};
      return '<li><strong>' + esc(r.reason) + '</strong><div class="tiny">' + esc(rec.bundle_id || '—') + ' · seq ' + esc(rec.seq) + ' · ' + esc(ECS.schema.STAGE_LABELS[rec.stage] || rec.stage || '') +
        ' · via ' + esc(r.via) + ' · ' + esc(new Date(r.at).toLocaleTimeString()) + '</div></li>';
    }).join('') : '<li class="empty">Nothing rejected yet. Try “Send replay” or “Send spoof”.</li>';
  }

  function init() {
    $('#chain-engine').textContent = hc.activeEngine() === 'subtle' ? 'Web Crypto (crypto.subtle)' : 'pure-JS SHA-256 (no secure context)';
    $('#chain-table').addEventListener('input', function (e) {
      var el = e.target; if (!el.hasAttribute('data-i')) return;
      var i = +el.getAttribute('data-i'), f = el.getAttribute('data-f');
      var v = el.value === '' ? null : (f === 'count' ? parseInt(el.value, 10) : parseFloat(el.value));
      work[i][f] = v;
      clearTimeout(init.t); init.t = setTimeout(verifyAndRender, 120);
    });
    $('#chain-hmac').addEventListener('change', verifyAndRender);
    $('#chain-restore').addEventListener('click', function () { resetWork(); verifyAndRender(); ECS.toast('Working copy restored from the stored records'); });
    bus.on('select', function () { resetWork(); verifyAndRender(); });
    bus.on('update', function () {
      var b = ECS.state.bundle();
      // Refresh the copy when new records arrive for this bundle, unless the user is mid-edit.
      if (!b || b.id !== workId || b.records.length !== work.length) { resetWork(); verifyAndRender(); }
      renderRejected();
    });
    bus.on('route', function (v) { if (v === 'chain') { resetWork(); verifyAndRender(); renderRejected(); } });
    resetWork(); verifyAndRender(); renderRejected();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof self !== 'undefined' ? self : this);
