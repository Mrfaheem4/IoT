/* MQTT over secure WebSockets to a public broker, the same one the sketch uses.
   The app subscribes to <prefix>/v1/#. The Velxio ESP32 publishes to the same
   prefix over plain MQTT; the broker connects the two. Nothing is retained. */
import mqtt from 'mqtt';
import { BROKER, randomHex } from './core.js';
import { store, ingestRecord } from './store.js';

let client = null;
let retryTimer = null;

// HiveMQ's public broker often needs 6 to 8 seconds to accept a connection.
const CONNECT_TIMEOUT = 20000;
const RETRY_DELAY = 3000;

function setConn(conn) { store.set((s) => ({ conn: { ...s.conn, ...conn } })); }

export function topicFor(scaleId) { return `${store.get().prefix}/v1/scale/${scaleId}/record`; }

export function connect() {
  disconnect();
  setConn({ status: 'connecting', broker: BROKER.name, reason: null });
  const c = mqtt.connect(BROKER.url, {
    clientId: 'ecs-desktop-' + randomHex(8),
    connectTimeout: CONNECT_TIMEOUT,
    reconnectPeriod: 0,
    clean: true
  });
  client = c;
  const giveUp = setTimeout(() => { if (c === client && !c.connected) fail('timeout'); }, CONNECT_TIMEOUT + 1000);

  c.on('connect', () => {
    clearTimeout(giveUp);
    c.subscribe(`${store.get().prefix}/v1/#`, { qos: 0 }, (err) => {
      if (c !== client) return;
      if (err) fail(err.message);
      else setConn({ status: 'live', broker: BROKER.name, url: BROKER.url });
    });
  });
  c.on('message', (topic, payload) => {
    if (!/\/record$/.test(topic)) return;
    let rec;
    try { rec = JSON.parse(payload.toString()); } catch { return; }
    ingestRecord(rec, 'mqtt');
  });
  c.on('error', (e) => { if (c === client) fail(e.message); });
  c.on('close', () => { if (c === client) fail('connection closed'); });

  function fail(reason) {
    clearTimeout(giveUp);
    try { c.end(true); } catch { /* ignore */ }
    if (c !== client) return;
    client = null;
    setConn({ status: 'offline', reason });
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, RETRY_DELAY);
  }
}

export function disconnect() {
  clearTimeout(retryTimer);
  if (client) { const c = client; client = null; try { c.end(true); } catch { /* ignore */ } }
}

/* Publish a record (simulator). Without a broker it is handed to ingest directly ("loopback"). */
export function publishRecord(rec) {
  const topic = topicFor(rec.scale_id);
  const entry = { ts: new Date().toISOString(), topic, record: rec, via: client && client.connected ? 'mqtt' : 'loopback' };
  store.set((s) => ({ sentLog: [entry, ...s.sentLog].slice(0, 60) }));
  if (client && client.connected) client.publish(topic, JSON.stringify(rec), { qos: 0, retain: false });
  else setTimeout(() => ingestRecord(rec, 'loopback'), 50);
}

export function turnOff() { disconnect(); setConn({ status: 'off', reason: 'turned off' }); }

export function reconnectNow() { connect(); }
