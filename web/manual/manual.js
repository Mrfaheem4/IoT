/* manual.js: print button and icons for the build manual (no inline scripts, CSP-safe). */
(function () {
  'use strict';
  function boot() {
    if (window.ECS && window.ECS.icons) window.ECS.icons.hydrate();
    var btn = document.getElementById('print-btn');
    if (btn) btn.addEventListener('click', function () { window.print(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
