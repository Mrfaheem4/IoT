/* config.js: brokers, topic prefix, URL flags, demo key, small utilities. */
(function (root) {
  'use strict';
  var ECS = root.ECS = root.ECS || {};

  var params = {};
  try {
    var sp = new URLSearchParams(root.location.search);
    sp.forEach(function (v, k) { params[k] = v; });
  } catch (e) { /* very old browser: no URL flags */ }

  function randomHex(n) {
    var bytes = new Uint8Array(Math.ceil(n / 2));
    if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.prototype.map.call(bytes, function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('').slice(0, n);
  }

  // One prefix per browser tab session; never contains names or "NUST".
  var prefix;
  try {
    prefix = root.sessionStorage.getItem('ecs-prefix');
    if (!prefix) { prefix = 'ecs-demo-' + randomHex(10); root.sessionStorage.setItem('ecs-prefix', prefix); }
  } catch (e) { prefix = 'ecs-demo-' + randomHex(10); }
  if (params.prefix && /^ecs-demo-[0-9a-f]{10}$/.test(params.prefix)) prefix = params.prefix;

  ECS.config = {
    // Browser pages must use MQTT over secure WebSockets. Port 8883 (TLS TCP) is for devices only.
    brokers: [
      { name: 'HiveMQ public broker', url: 'wss://broker.hivemq.com:8884/mqtt' },
      { name: 'EMQX public broker', url: 'wss://broker.emqx.io:8084/mqtt' }
    ],
    connectTimeoutMs: 4000,
    retryEveryMs: 30000,
    prefix: prefix,
    topicRoot: prefix + '/v1',
    // DEMO ONLY, NOT SECURE: this key is public in the page source and protects nothing.
    demoKey: 'demo-only-not-secure-ecs-2026',
    mode: params.mode === 'sim' ? 'sim' : 'auto',     // ?mode=sim skips MQTT
    seed: params.seed !== undefined && /^\d+$/.test(params.seed) ? parseInt(params.seed, 10) : null,
    scenario: params.scenario || null,               // e.g. 1-missing, correct, empty, chain, sheet
    role: params.role || null,
    noSeedData: params.empty === '1',
    scales: {
      hall: 'DEMO-SCALE-H1',
      office_in: 'DEMO-SCALE-OF',
      faculty: 'DEMO-SCALE-F1',
      office_out: 'DEMO-SCALE-OF'
    },
    params: params
  };

  // ---- utilities ----
  ECS.util = {
    esc: function (s) {
      return String(s === null || s === undefined ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },
    $: function (sel, scope) { return (scope || document).querySelector(sel); },
    $$: function (sel, scope) { return Array.prototype.slice.call((scope || document).querySelectorAll(sel)); },
    shortHash: function (h) { return h ? h.slice(0, 8) + '…' + h.slice(-4) : '—'; },
    fmtTime: function (iso) {
      if (!iso) return '';
      var d = new Date(iso);
      if (isNaN(d)) return iso;
      return d.toISOString().slice(11, 16) + ' UTC';
    },
    fmtDateTime: function (iso) {
      var d = new Date(iso);
      if (isNaN(d)) return iso || '';
      return d.toISOString().slice(0, 10) + ' ' + d.toISOString().slice(11, 19) + ' UTC';
    },
    fmtG: function (g) { return (typeof g === 'number' && isFinite(g)) ? (Math.round(g * 10) / 10).toLocaleString('en-GB') + ' g' : '—'; },
    randomHex: randomHex,
    announce: function (msg) {
      var live = document.getElementById('sr-live');
      if (live) { live.textContent = ''; setTimeout(function () { live.textContent = msg; }, 30); }
    }
  };
})(typeof self !== 'undefined' ? self : this);
