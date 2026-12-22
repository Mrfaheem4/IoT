/* App state: custody records per bundle, alerts, rejected records, teacher records, paper types,
   settings and the connection. Records from a scale go through the same ingest checks as on the
   server in the proposed design (schema, replay, HMAC, chain). Everything except live state is
   kept in the app's data files. */
import { useSyncExternalStore } from 'react';
import { hashchain, papers, rules, DEMO_KEY, STAGES, STAGE_LABELS, isVelxio, loadPrefix } from './core.js';
import { loadData, saveData, saveDataNow } from './native.js';
import { ROLES } from './roles.js';

const MAX_BUNDLES = 400;
const listeners = new Set();
let state = {
  view: 'dashboard',
  role: 'demo',
  beep: false,
  prefix: loadPrefix(),
  conn: { status: 'connecting', broker: null, reason: null },
  bundles: {},          // bundle_id -> { id, records: [] }
  order: [],            // bundle ids, newest first
  selected: null,
  alerts: [],           // { id, ts, level, title, detail, bundle_id, status, by }
  rejected: [],         // { ts, reason, record, via }
  verdict: null,        // what the scale shows now
  lastRecord: null,
  sentLog: [],          // messages this app published (simulator)
  velxio: { lastSeen: null, count: 0 },
  types: papers.defaultTypes(),
  records: [],          // teacher records
  editing: null,        // open record form: { draft, id }
  sensor: { source: 'velxio', model: 'basic', started: false, open: true, float: null, slot: null },
  toast: null,
  saveError: null
};
const ctx = { key: DEMO_KEY, lastSeq: {}, lastHash: {} };
let queue = Promise.resolve();

function emit() { listeners.forEach((l) => l()); }
function set(patch) { state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }; emit(); }
export const store = { get: () => state, set, subscribe(l) { listeners.add(l); return () => listeners.delete(l); } };
export function useStore(selector = (s) => s) { return selector(useSyncExternalStore(store.subscribe, store.get)); }

/* ---------- data files ---------- */
const PARTS = {
  papers: () => ({ version: 1, types: state.types, records: state.records }),
  custody: () => ({ version: 1, bundles: state.order.map((id) => state.bundles[id]), alerts: state.alerts, rejected: state.rejected, selected: state.selected, lastSeq: ctx.lastSeq }),
  settings: () => ({ version: 1, role: state.role, beep: state.beep, sensor: { source: state.sensor.source, model: state.sensor.model, float: state.sensor.float } })
};
const timers = {};
function persist(name, now = false) {
  clearTimeout(timers[name]);
  timers[name] = setTimeout(async () => {
    delete timers[name];
    try { await saveData(name, PARTS[name]()); if (state.saveError) set({ saveError: null }); }
    catch (e) { console.error(e); set({ saveError: 'Changes could not be saved to this computer' }); }
  }, now ? 0 : 250);
}
function flush() {
  for (const name of Object.keys(timers)) { clearTimeout(timers[name]); delete timers[name]; saveDataNow(name, PARTS[name]()); }
}

export async function initStore() {
  const [p, c, s] = await Promise.all(['papers', 'custody', 'settings'].map(loadData));
  const patch = {};
  if (p.data) {
    const saved = p.data.types || [];
    const missing = papers.defaultTypes().filter((t) => !papers.findType(saved, t.slug));
    patch.types = [...saved, ...missing];
    patch.records = p.data.records || [];
  }
  if (c.data) {
    const list = c.data.bundles || [];
    patch.bundles = Object.fromEntries(list.map((b) => [b.id, b]));
    patch.order = list.map((b) => b.id);
    patch.selected = patch.bundles[c.data.selected] ? c.data.selected : patch.order[0] || null;
    patch.alerts = c.data.alerts || [];
    patch.rejected = c.data.rejected || [];
    // Replay protection and the chain heads carry over, so an old message is still refused.
    Object.assign(ctx.lastSeq, c.data.lastSeq || {});
    for (const b of list) if (b.records.length) ctx.lastHash[b.id] = b.records[b.records.length - 1].hash;
    const all = list.flatMap((b) => b.records).sort((x, y) => x.ts.localeCompare(y.ts));
    patch.lastRecord = all[all.length - 1] || null;
    patch.verdict = patch.lastRecord ? verdictFromRecord(patch.lastRecord) : null;
    alertId = patch.alerts.reduce((m, a) => Math.max(m, a.id), 0);
  }
  if (s.data) {
    patch.role = ROLES[s.data.role] ? s.data.role : 'demo';
    patch.beep = !!s.data.beep;
    patch.sensor = { ...state.sensor, ...(s.data.sensor || {}) };
  }
  if ([p, c, s].some((x) => x.recovered)) patch.toast = { id: 1, text: 'A data file was damaged. The previous version was restored' };
  set(patch);
  if (!ROLES[state.role].views.includes(state.view)) set({ view: ROLES[state.role].views[0] });
  window.addEventListener('pagehide', flush);
}

/* ---------- small actions ---------- */
let toastId = 1;
export function toast(text) { set({ toast: { id: ++toastId, text } }); }
export function go(view) { if (ROLES[state.role].views.includes(view)) set({ view }); }
export function setRole(role) {
  const views = ROLES[role].views;
  set({ role, view: views.includes(state.view) ? state.view : views[0] });
  persist('settings');
}
export const can = (role, what) => ROLES[role].can.includes(what);
export function setBeep(beep) { set({ beep }); persist('settings'); }
export function setSensor(patch) {
  set((s) => ({ sensor: { ...s.sensor, ...patch } }));
  if ('float' in patch || 'source' in patch) persist('settings');
}
export function selectBundle(id) { set({ selected: id }); persist('custody'); }

/* ---------- alerts ---------- */
let alertId = 0;
function addAlert(a) {
  const alert = { id: ++alertId, ts: new Date().toISOString(), status: 'open', by: null, ...a };
  set((s) => ({ alerts: [alert, ...s.alerts].slice(0, 300) }));
}
export function setAlertStatus(id, status) {
  const by = ROLES[state.role].name;
  set((s) => ({ alerts: s.alerts.map((a) => (a.id === id ? { ...a, status, by } : a)) }));
  persist('custody');
}

export function verdictFromRecord(r) {
  return { ...rules.verdictFromRecord(r), bundle_id: r.bundle_id, stage: r.stage, scale_id: r.scale_id, seq: r.seq, ts: r.ts };
}

function raiseAlerts(rec, bundle) {
  const where = STAGE_LABELS[rec.stage];
  const name = (n) => papers.noun(state.types, rec.paper_type, n, rec.mode);
  const about = rec.mode === 'sheet' ? 'about ' : '';
  const count = `${rules.countText(rec)} of ${rec.expected}`;
  if (rec.result === 'MISSING') addAlert({ level: 'bad', title: `${about}${rec.missing} ${name(rec.missing)} missing at ${where}`, detail: count, bundle_id: rec.bundle_id });
  else if (rec.result === 'EXTRA') addAlert({ level: 'warn', title: `${about}${rec.count - rec.expected} extra at ${where}`, detail: `${count}, possible bundle mix-up`, bundle_id: rec.bundle_id });
  else if (rec.result === 'CHECK') addAlert({ level: 'warn', title: `Check the bundle at ${where}`, detail: `${rec.net_g} g on the scale`, bundle_id: rec.bundle_id });
  else if (rec.result === 'RECAL') addAlert({ level: 'warn', title: `Weigh a new sample at ${where}`, detail: 'the sheet weight has drifted', bundle_id: rec.bundle_id });
  const drop = rules.handoverDrop(bundle.records[bundle.records.length - 2], rec);
  if (drop) {
    const prev = bundle.records[bundle.records.length - 2];
    addAlert({ level: 'bad', title: `${drop.approx ? 'about ' : ''}${drop.n} ${name(drop.n)} lost between ${STAGE_LABELS[prev.stage]} and ${where}`, detail: 'recount by hand, then escalate', bundle_id: rec.bundle_id });
  }
}

/* ---------- ingest ---------- */
function beep(v) {
  if (!state.beep || !v || v.beep === 'none') return;
  const ac = new AudioContext();
  const plan = v.beep === 'long' ? [[0, 0.6]] : v.beep === 'two' ? [[0, 0.12], [0.2, 0.12]] : [[0, 0.12]];
  for (const [at, len] of plan) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = v.beep === 'long' ? 440 : 880; g.gain.value = 0.08;
    o.connect(g).connect(ac.destination); o.start(ac.currentTime + at); o.stop(ac.currentTime + at + len);
  }
  setTimeout(() => ac.close(), 1200);
}

/* Every record from the wire passes through here, one at a time (the chain needs order). */
export function ingestRecord(rec, via) {
  queue = queue.then(() => hashchain.ingest(rec, ctx)).then((res) => {
    if (!res.accepted) {
      set((s) => ({ rejected: [{ ts: new Date().toISOString(), reason: res.reason, record: rec, via }, ...s.rejected].slice(0, 100) }));
      addAlert({ level: 'sec', title: 'Record rejected', detail: res.reason, bundle_id: rec && typeof rec.bundle_id === 'string' ? rec.bundle_id : null });
      persist('custody');
      return res;
    }
    const r = res.record, fromVelxio = isVelxio(r.scale_id), v = verdictFromRecord(r);
    set((s) => {
      const b = s.bundles[r.bundle_id] || { id: r.bundle_id, records: [] };
      const order = [r.bundle_id, ...s.order.filter((x) => x !== r.bundle_id)].slice(0, MAX_BUNDLES);
      const bundles = Object.fromEntries(order.map((id) => [id, id === r.bundle_id ? { ...b, records: [...b.records, r] } : s.bundles[id]]));
      return { bundles, order, selected: r.bundle_id, verdict: v, lastRecord: r,
        velxio: fromVelxio ? { lastSeen: Date.now(), count: s.velxio.count + 1 } : s.velxio };
    });
    raiseAlerts(r, state.bundles[r.bundle_id]);
    beep(v);
    persist('custody');
    return res;
  }).catch((e) => { console.error('ingest failed', e); });
  return queue;
}

/* Chain head of a bundle, so the simulator can continue one after a restart. */
export const chainHead = (bundleId) => ctx.lastHash[bundleId];
export const lastSeqOf = (scaleId) => ctx.lastSeq[scaleId] || 0;

/* ---------- teacher records and paper types ---------- */
const uid = () => crypto.randomUUID();

export function blankDraft() {
  const t = state.types[0];
  return { paper_type: t.slug, bundle_id: '', stage: 'hall', expected: t.expected, net_g: null, note: '', reading: null };
}
export function openForm(draft = blankDraft(), id = null) { set({ editing: { draft, id } }); }
export function closeForm() { set({ editing: null }); }

export function saveRecord(draft, id) {
  const previous = id ? state.records.find((r) => r.id === id) : null;
  const rec = papers.buildRecord(draft, state.types, { previous, id: uid(), code: papers.nextCode(state.records), now: new Date().toISOString() });
  set((s) => ({ records: previous ? s.records.map((r) => (r.id === id ? rec : r)) : [rec, ...s.records], editing: null }));
  persist('papers', true);
  toast(previous ? `${rec.code} updated` : `${rec.code} saved`);
  return rec;
}
export function deleteRecord(id) {
  const rec = state.records.find((r) => r.id === id);
  set((s) => ({ records: s.records.filter((r) => r.id !== id), editing: null }));
  persist('papers', true);
  if (rec) toast(`${rec.code} deleted`);
}
export const recordForReading = (records, reading) => records.find((r) => papers.sameReading(r.reading, reading)) || null;

export function saveType(t, slug) {
  const next = { ...t, label: t.label.trim(), slug: slug || papers.slugify(t.label) };
  set((s) => ({ types: slug ? s.types.map((x) => (x.slug === slug ? next : x)) : [...s.types, next] }));
  persist('papers', true);
  toast(`${next.label} saved`);
}
export function deleteType(slug) {
  set((s) => ({ types: s.types.filter((t) => t.slug !== slug) }));
  persist('papers', true);
}

/* ---------- derived ---------- */
export const verifyBundle = (records) => hashchain.verifyChain(records, DEMO_KEY);

/* One slot per handover, with the drop (if any) measured from the last weighed handover before it. */
export function stageSlots(bundle) {
  const recs = bundle ? bundle.records : [];
  let prev = null;
  return STAGES.map((st) => {
    const record = [...recs].reverse().find((r) => r.stage === st) || null;
    const drop = record && prev ? rules.handoverDrop(prev.record, record) : null;
    const slot = { stage: st, label: STAGE_LABELS[st], record, drop, from: drop ? prev.label : null };
    if (record) prev = slot;
    return slot;
  });
}

export function custodyCSV(records) {
  const cols = ['seq', 'ts', 'scale_id', 'bundle_id', 'stage', 'paper_type', 'unit_g', 'expected', 'net_g', 'mode', 'count_text', 'result', 'missing', 'u95', 'prev_hash', 'hash'];
  const rows = records.map((r) => cols.map((c) => papers.csvCell(c === 'count_text' ? rules.countText(r) : r[c])).join(','));
  return ['# Simulated records. Not real data and not from real hardware.', cols.join(','), ...rows].join('\r\n') + '\r\n';
}
