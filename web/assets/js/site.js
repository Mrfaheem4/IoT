/* site.js: landing page helpers (render the 7-layer table from layers.js). */
(function () {
  'use strict';
  function boot() {
    var rows = document.getElementById('layer-rows');
    if (rows && window.ECS && window.ECS.renderLayerTable) window.ECS.renderLayerTable(rows);
    if (window.ECS && window.ECS.icons) window.ECS.icons.hydrate();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
