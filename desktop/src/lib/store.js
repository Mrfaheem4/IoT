/* App state: accepted records per bundle, alerts, rejected records, connection
   state and the latest verdict. Records from MQTT go through the same ingest
   checks as on the server in the proposed design (schema, replay, HMAC, chain). */
import { useSyncExternalStore } from 'react';
import { hashchain, rules, DEMO_KEY, STAGES, STAGE_LABELS, VELXIO_SCALE, loadPrefix } from './core.js';

const listeners = new Set();
let state = {
  prefix: loadPrefix(),
  conn: { status: 'connecting', broker: null, reason: null },
  bundles: {},          // bundle_id -> { id, records: [], source }
  order: [],            // bundle ids, newest first
  selected: null,
  alerts: [],           // { id, ts, level, title, detail, bundle_id, status }
  rejected: [],         // { ts, reason, record }
  verdict: null,        // last verdict shown on the scale tile
  lastRecord: null,
  sentLog: [],          // messages this app published (simulator)
  velxio: { lastSeen: null, count: 0 },
  counts: { accepted: 0, rejected: 0 }
};
const ctx = { key: DEMO_KEY, lastSeq: {}, lastHash: {} };
let queue = Promise.resolve();

function emit() { listeners.forEach((l) => l()); }
function set(patch) { state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }; emit(); }

export const store = {
  get: () => state,
  set,
  subscribe(l) { listeners.add(l); return () => listeners.delete(l); }
};

export function useStore(selector = (s) => s) {
  return selector(useSyncExternalStore(store.subscribe, store.get));
}

let alertId = 0;
function addAlert(a) {
  const alert = { id: ++alertId, ts: new Date().toISOString(), status: 'open', ...a };
  set((s) => ({ alerts: [alert, ...s.alerts].slice(0, 200) }));
}

/* The verdict a record carries, in the shape the scale tile shows. */
export function verdictFromRecord(r) {
  if (r.mode === 'booklet') {
    const v = rules.evaluateBooklet({ net_g: r.net_g, expected: r.expected, stable: true });
    return { ...v, bundle_id: r.bundle_id, stage: r.stage, scale_id: r.scale_id };
  }
  return { mode: r.mode, result: r.result, count: r.count, expected: r.expected, net_g: r.net_g, missing: r.missing,
    lcd: [r.result, 'Exp ' + r.expected], bundle_id: r.bundle_id, stage: r.stage, scale_id: r.scale_id };
}

function raiseAlerts(rec, bundle) {
  const where = STAGE_LABELS[rec.stage];
  if (rec.result === 'MISSING') {
    addAlert({ level: 'bad', title: `${rec.missing} booklet${rec.missing === 1 ? '' : 's'} missing at ${where}`,
      detail: `count ${rec.count} of ${rec.expected}`, bundle_id: rec.bundle_id });
  } else if (rec.result === 'EXTRA') {
    addAlert({ level: 'warn', title: `${rec.count - rec.expected} extra at ${where}`, detail: 'possible bundle mix-up', bundle_id: rec.bundle_id });
  } else if (rec.result === 'CHECK' || rec.result === 'RECAL') {
    addAlert({ level: 'warn', title: `Check bundle at ${where}`, detail: `net ${rec.net_g} g`, bundle_id: rec.bundle_id });
  }
  const prev = bundle.records[bundle.records.length - 2];
  if (prev && typeof prev.count === 'number' && typeof rec.count === 'number' && rec.count < prev.count) {
    addAlert({ level: 'bad', title: `${prev.count - rec.count} lost between ${STAGE_LABELS[prev.stage]} and ${where}`,
      detail: 'recount by hand, then escalate', bundle_id: rec.bundle_id });
  }
}

/* Every record from the wire passes through here, one at a time (the chain needs order). */
export function ingestRecord(rec, via) {
  queue = queue.then(() => hashchain.ingest(rec, ctx)).then((res) => {
    if (!res.accepted) {
      set((s) => ({ rejected: [{ ts: new Date().toISOString(), reason: res.reason, record: rec, via }, ...s.rejected].slice(0, 100),
        counts: { ...s.counts, rejected: s.counts.rejected + 1 } }));
      addAlert({ level: 'sec', title: 'Record rejected', detail: res.reason, bundle_id: rec && rec.bundle_id });
      return;
    }
    const r = res.record;
    const fromVelxio = r.scale_id === VELXIO_SCALE;
    set((s) => {
      const b = s.bundles[r.bundle_id] || { id: r.bundle_id, records: [], source: fromVelxio ? 'velxio' : 'sim' };
      const nb = { ...b, records: [...b.records, r] };
      const order = s.order.includes(r.bundle_id) ? s.order : [r.bundle_id, ...s.order];
      return {
        bundles: { ...s.bundles, [r.bundle_id]: nb },
        order,
        selected: fromVelxio || !s.selected ? r.bundle_id : s.selected,
        verdict: verdictFromRecord(r),
        lastRecord: r,
        velxio: fromVelxio ? { lastSeen: Date.now(), count: s.velxio.count + 1 } : s.velxio,
        counts: { ...s.counts, accepted: s.counts.accepted + 1 }
      };
    });
    raiseAlerts(r, state.bundles[r.bundle_id]);
  }).catch((e) => console.error('ingest failed', e));
  return queue;
}

export function setAlertStatus(id, status) {
  set((s) => ({ alerts: s.alerts.map((a) => (a.id === id ? { ...a, status } : a)) }));
}

export function selectBundle(id) { set({ selected: id }); }

/* Recompute the chain of one bundle from content, optionally with edited copies (what-if). */
export function verifyBundle(records) {
  return hashchain.verifyChain(records, DEMO_KEY);
}

export function stageSlots(bundle) {
  const recs = bundle ? bundle.records : [];
  return STAGES.map((st) => ({ stage: st, label: STAGE_LABELS[st], record: [...recs].reverse().find((r) => r.stage === st) || null }));
}

export function toCSV(records) {
  const cols = ['seq', 'ts', 'scale_id', 'bundle_id', 'stage', 'expected', 'net_g', 'count', 'result', 'missing', 'mode', 'prev_hash', 'hash'];
  const cell = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@]/.test(s)) s = "'" + s;           // stop spreadsheet formulas
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return [cols.join(','), ...records.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
}
