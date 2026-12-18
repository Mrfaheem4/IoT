/* bus.js: tiny publish/subscribe used by every module. ECS.bus.on('record', fn) / emit */
(function (root) {
  'use strict';
  var handlers = {};
  root.ECS = root.ECS || {};
  root.ECS.bus = {
    on: function (evt, fn) { (handlers[evt] = handlers[evt] || []).push(fn); return fn; },
    off: function (evt, fn) { handlers[evt] = (handlers[evt] || []).filter(function (h) { return h !== fn; }); },
    emit: function (evt, data) {
      (handlers[evt] || []).slice().forEach(function (fn) {
        try { fn(data); } catch (e) { if (root.console) console.error('[bus]', evt, e); }
      });
    }
  };
})(typeof self !== 'undefined' ? self : this);
