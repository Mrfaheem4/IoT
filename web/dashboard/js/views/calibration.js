/* views/calibration.js: calibration wizard (proposed procedure, simulated HX711 readings).
   Tare -> known weight -> calibration factor -> per-piece weight (booklets or a sheet sample) -> ready. */
(function (root) {
  'use strict';
  var ECS = root.ECS, $ = ECS.util.$, esc = ECS.util.esc;
  var STEPS = ['Tare', 'Known weight', 'Per-piece weight', 'Ready'];
  var w = { step: 0, offset: null, factor: null, pieceMode: 'booklet', apw: null, n: null, sample_g: null, err: null };
  var TRUE_FACTOR = 420.7, TRUE_OFFSET = 8421337; // what the simulated HX711 really does

  function noise(a) { return (ECS.sim.rnd() - 0.5) * 2 * a; }
  function rawFor(grams) { return Math.round(TRUE_OFFSET + grams * TRUE_FACTOR + noise(60)); }
  function avgRaw(grams, n) { var s = 0; for (var i = 0; i < n; i++) s += rawFor(grams); return Math.round(s / n); }

  function render() {
    $('#wiz-steps').innerHTML = STEPS.map(function (s, i) {
      return '<li class="' + (i < w.step ? 'done' : i === w.step ? 'cur' : '') + '"' + (i === w.step ? ' aria-current="step"' : '') + '>' + (i + 1) + '. ' + s + '</li>';
    }).join('');
    var h = '';
    if (w.step === 0) {
      h = '<h3>1. Tare the empty tray</h3><p class="tiny">Warm up for 5–10 minutes, remove everything from the tray, then average 20 readings as the zero offset. Re-tare at the start of every handover.</p>' +
        '<div class="readout">raw ' + rawFor(0) + '</div><div class="row"><button class="pill-btn primary" data-w="tare">' + ECS.icon('refresh') + ' Tare (average 20 readings)</button></div>';
    } else if (w.step === 1) {
      h = '<h3>2. Place a known weight</h3><p class="tiny">A 1 kg calibration weight, or a 500 g bottle weighed on a good kitchen scale. Factor = (raw with load − offset) ÷ grams.</p>' +
        '<p class="tiny">Offset stored: <code>' + w.offset + '</code></p>' +
        '<div class="row"><div class="field"><label for="w-known">Known mass (g)</label><input id="w-known" type="number" value="1000" min="100" max="5000"></div>' +
        '<button class="pill-btn primary" data-w="factor">' + ECS.icon('scale') + ' Read and compute factor</button></div>';
    } else if (w.step === 2) {
      h = '<h3>3. Per-piece weight</h3><p class="tiny">Booklets: weigh 10 or more booklets from the actual exam stock. Sheets (extended): a hand-counted sample of at least 10 sheets from the same ream; 20 is the default.</p>' +
        '<p class="tiny">Calibration factor: <code>' + w.factor.toFixed(2) + ' counts/g</code></p>' +
        '<div class="row"><div class="field"><label for="w-mode">Piece</label><select id="w-mode"><option value="booklet"' + (w.pieceMode === 'booklet' ? ' selected' : '') + '>Booklets (~40 g)</option><option value="sheet"' + (w.pieceMode === 'sheet' ? ' selected' : '') + '>Sheets, 80 gsm A4 (~4.99 g)</option></select></div>' +
        '<div class="field"><label for="w-n">Pieces on the tray</label><input id="w-n" type="number" min="1" max="200" value="' + (w.pieceMode === 'sheet' ? 20 : 10) + '"></div>' +
        '<button class="pill-btn primary" data-w="sample">' + ECS.icon('scale') + ' Weigh sample</button></div>' +
        (w.err ? '<p class="status-bad">' + esc(w.err) + '</p>' : '');
    } else {
      h = '<h3>4. Ready</h3><div class="readout">' + (w.pieceMode === 'sheet' ? 'Sample ' + w.n + ' OK  APW ' + w.apw.toFixed(3) + ' g' : 'APW ' + w.apw.toFixed(2) + ' g  (' + w.n + ' booklets)') + '</div>' +
        '<p class="tiny">Offset <code>' + w.offset + '</code>, factor <code>' + w.factor.toFixed(2) + '</code>. ' +
        (w.pieceMode === 'sheet' ? 'A full ream will read about EST 500 ±' + Math.ceil(ECS.rules.sheetU95(500, w.n, w.apw)) + ' with this sample.' : 'One booklet changes the weight by ' + w.apw.toFixed(1) + ' g.') + '</p>' +
        '<div class="row"><button class="pill-btn primary" data-w="apply">' + ECS.icon('circle-check') + ' Use these values in the simulator</button><button class="pill-btn" data-w="restart">Start again</button></div>';
    }
    $('#wizard').innerHTML = h;
    ECS.router.applyRole($('#wizard'));
  }

  function act(kind) {
    w.err = null;
    if (kind === 'tare') { w.offset = avgRaw(0, 20); w.step = 1; }
    else if (kind === 'factor') {
      var g = parseFloat($('#w-known').value) || 1000;
      w.factor = (avgRaw(g, 20) - w.offset) / g; w.step = 2;
    } else if (kind === 'sample') {
      w.pieceMode = $('#w-mode').value;
      var n = parseInt($('#w-n').value, 10);
      var unit = w.pieceMode === 'sheet' ? 4.99 : 40, sd = w.pieceMode === 'sheet' ? 0.075 : 2;
      var trueG = 0; for (var i = 0; i < n; i++) trueG += unit + noise(sd * 1.7);
      var grams = (avgRaw(trueG, 20) - w.offset) / w.factor;
      if (w.pieceMode === 'sheet') {
        var c = ECS.rules.calibrateSample(grams, n);
        if (!c.ok) { w.err = 'Rejected: ' + c.reason + ' (LCD: ' + c.lcd.join(' ') + ')'; render(); return; }
        w.apw = c.apw_g;
      } else {
        if (n < 10) { w.err = 'Rejected: weigh at least 10 booklets for the average weight.'; render(); return; }
        w.apw = grams / n;
      }
      w.n = n; w.sample_g = grams; w.step = 3;
    } else if (kind === 'apply') {
      if (w.pieceMode === 'sheet') { ECS.sim.calibrateSheets(w.sample_g, w.n); ECS.toast('Sheet sample applied: APW ' + w.apw.toFixed(3) + ' g'); }
      else { ECS.sim.settings.apw_g = Math.round(w.apw * 100) / 100; ECS.bus.emit('settings', ECS.sim.settings); ECS.toast('Booklet weight applied: ' + ECS.sim.settings.apw_g + ' g'); }
    } else if (kind === 'restart') { w.step = 0; }
    render();
  }

  function init() {
    $('#wizard').addEventListener('click', function (e) { var b = e.target.closest('[data-w]'); if (b && !b.disabled) act(b.getAttribute('data-w')); });
    ECS.bus.on('role', render);
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof self !== 'undefined' ? self : this);
