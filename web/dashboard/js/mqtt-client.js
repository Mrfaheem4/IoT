/* mqtt-client.js: MQTT over secure WebSockets with a broker fallback list, then the in-page simulator.
   Status events on the bus: 'conn' -> { status: 'connecting'|'live'|'offline', broker, reason }.
   Records arrive on the bus as 'wire-record' -> { record, via: 'mqtt'|'loopback', topic }.
   Privacy: fake data only, random topic prefix, retain is always false, no credentials. */
(function (root) {
  'use strict';
  var ECS = root.ECS;
  var cfg = ECS.config, bus = ECS.bus;

  var client = null, timer = null, retryTimer = null;
  var state = { status: 'connecting', broker: null, reason: null, forcedOffline: cfg.mode === 'sim', attempt: 0 };

  function setStatus(status, broker, reason) {
    state.status = status; state.broker = broker || null; state.reason = reason || null;
    bus.emit('conn', { status: status, broker: state.broker, reason: state.reason });
  }

  function cleanup() {
    clearTimeout(timer);
    if (client) {
      try { client.removeAllListeners && client.removeAllListeners(); client.end(true); } catch (e) { /* ignore */ }
      client = null;
    }
  }

  function scheduleRetry() {
    clearTimeout(retryTimer);
    if (state.forcedOffline) return;
    retryTimer = setTimeout(function () { if (state.status !== 'live') tryBroker(0, true); }, cfg.retryEveryMs);
  }

  function tryBroker(i, background) {
    if (state.forcedOffline) return;
    cleanup();
    if (typeof root.mqtt === 'undefined' || !root.mqtt.connect) {
      setStatus('offline', null, 'MQTT.js did not load');
      return;
    }
    if (i >= cfg.brokers.length) {
      setStatus('offline', null, 'no public broker reachable (network may block WebSockets)');
      scheduleRetry();
      return;
    }
    var b = cfg.brokers[i];
    if (!background) setStatus('connecting', b, null);
    var settled = false;
    try {
      client = root.mqtt.connect(b.url, {
        clientId: 'ecs-dash-' + ECS.util.randomHex(8),
        clean: true,
        connectTimeout: cfg.connectTimeoutMs,
        reconnectPeriod: 0,
        keepalive: 30,
        protocolVersion: 4
      });
    } catch (e) {
      tryBroker(i + 1, background);
      return;
    }
    var c = client;
    timer = setTimeout(function () {
      if (!settled) { settled = true; tryBroker(i + 1, background); }
    }, cfg.connectTimeoutMs + 300);

    c.on('connect', function () {
      if (settled && state.status === 'live') return;
      settled = true; clearTimeout(timer);
      c.subscribe(cfg.topicRoot + '/#', { qos: 0 }, function (err) {
        if (err) { tryBroker(i + 1, background); return; }
        setStatus('live', b, null);
        publish(cfg.topicRoot + '/scale/' + cfg.scales.hall + '/status', { online: true, fw: 'sim-0.1', note: 'simulated device' });
      });
    });
    c.on('message', function (topic, payload) {
      var text = typeof payload === 'string' ? payload : (root.TextDecoder ? new TextDecoder().decode(payload) : String(payload));
      var obj;
      try { obj = JSON.parse(text); } catch (e) { return; }
      if (/\/record$/.test(topic)) bus.emit('wire-record', { record: obj, via: 'mqtt', topic: topic });
      else if (/\/status$/.test(topic)) bus.emit('device-status', { status: obj, topic: topic });
    });
    c.on('error', function () {
      if (!settled) { settled = true; clearTimeout(timer); tryBroker(i + 1, background); }
    });
    c.on('close', function () {
      if (c !== client) return;
      if (state.status === 'live') { setStatus('offline', null, 'connection lost; retrying in the background'); scheduleRetry(); }
    });
  }

  function publish(topic, obj) {
    if (!client || state.status !== 'live') return false;
    client.publish(topic, JSON.stringify(obj), { qos: 0, retain: false });
    return true;
  }

  ECS.transport = {
    state: state,
    start: function () {
      if (state.forcedOffline) { setStatus('offline', null, cfg.mode === 'sim' ? 'offline mode chosen (?mode=sim)' : 'offline mode chosen'); return; }
      tryBroker(0, false);
    },
    goOffline: function () {
      state.forcedOffline = true; clearTimeout(retryTimer); cleanup();
      setStatus('offline', null, 'offline mode chosen');
    },
    goLive: function () {
      state.forcedOffline = false; tryBroker(0, false);
    },
    /* Send a record as the (simulated) device would. Live: through the broker (round trip proves
       the transport path). Offline: straight back through the bus. */
    sendRecord: function (rec) {
      var topic = cfg.topicRoot + '/scale/' + rec.scale_id + '/record';
      var sent = publish(topic, rec);
      bus.emit('sent', { record: rec, topic: topic, via: sent ? 'mqtt' : 'loopback' });
      if (!sent) setTimeout(function () { bus.emit('wire-record', { record: rec, via: 'loopback', topic: topic }); }, 60);
      return sent ? 'mqtt' : 'loopback';
    }
  };
})(typeof self !== 'undefined' ? self : this);
