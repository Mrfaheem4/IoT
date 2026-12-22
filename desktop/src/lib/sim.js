/* Built-in simulator: makes signed records like a scale would, for demos without Velxio. Its
   records carry scale ids SIM-*, so they are never mixed up with the Velxio ESP32. */
import { useSyncExternalStore } from 'react';
import { hashchain, papers, DEMO_KEY, STAGES, randomHex } from './core.js';
import { store, chainHead, lastSeqOf } from './store.js';
import { publishRecord } from './transport.js';

export const SCALES = { hall: 'SIM-HALL', office_in: 'SIM-OFFICE', faculty: 'SIM-FACULTY', office_out: 'SIM-OFFICE' };
const tag = randomHex(4).toUpperCase();
const lastHash = {};
const seqs = {};
let bundleNo = 0;

let sim = { paper_type: 'answer-booklet', expected: 30, net_g: 1200, stage: 'hall', stable: true, bundle: null, auto: false, sending: false };
const listeners = new Set();
export function setSim(patch) { sim = { ...sim, ...patch }; listeners.forEach((l) => l()); }
export const getSim = () => sim;
export const useSim = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, getSim);

const typeOf = (slug) => papers.findType(store.get().types, slug) || store.get().types[0];
export const round1 = (x) => Math.round(x * 10) / 10;

export function pickType(slug) {
  const t = typeOf(slug);
  setSim({ paper_type: t.slug, expected: t.expected, net_g: round1(t.expected * t.unit_g) });
}
export function newBundle() {
  bundleNo++;
  setSim({ bundle: `SIM-${tag}-${bundleNo}`, stage: 'hall' });
  return sim.bundle;
}

export function preview(o = sim) { return papers.evaluate(typeOf(o.paper_type), o.net_g, o.expected, { stable: o.stable }); }

function nextSeq(scale) {
  seqs[scale] = Math.max(Math.floor(Date.now() / 100), (seqs[scale] || 0) + 1, lastSeqOf(scale) + 1);
  return seqs[scale];
}

/* Weigh once and send a sealed record. No record is sent for an unstable reading or a bad count. */
export async function weigh(o = {}) {
  const s = { ...sim, ...o };
  const t = typeOf(s.paper_type);
  const bundle = s.bundle || newBundle();
  const scale = SCALES[s.stage];
  const v = preview(s);
  if (v.result === 'WAIT' || v.result === 'BAD_COUNT' || v.reason === 'not calibrated') {
    store.set({ verdict: { ...v, bundle_id: bundle, stage: s.stage, scale_id: scale, paper_type: t.slug } });
    return null;
  }
  const rec = {
    v: 1, scale_id: scale, seq: nextSeq(scale), ts: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    bundle_id: bundle, stage: s.stage, expected: s.expected, net_g: round1(s.net_g),
    count: v.count, result: v.result, missing: v.mode === 'sheet' ? (v.result === 'MISSING' ? v.k : 0) : v.missing,
    mode: v.mode, u95: v.mode === 'sheet' && v.u95 !== null ? Math.round(v.u95 * 100) / 100 : null,
    paper_type: t.slug, unit_g: Math.max(0.1, round1(t.unit_g))
  };
  setSim({ sending: true });
  const sealed = await hashchain.seal(rec, lastHash[bundle] || chainHead(bundle), DEMO_KEY);
  lastHash[bundle] = sealed.hash;
  publishRecord(sealed);
  setSim({ sending: false });
  return sealed;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (a) => (Math.random() - 0.5) * 2 * a;

/* A whole custody chain: hall, office, faculty, return; optionally one paper lost on the way. */
export async function playChain({ dropAt = null, gap = 700 } = {}) {
  const t = typeOf('answer-booklet');
  newBundle();
  const bundle = sim.bundle;
  let count = t.expected;
  for (const stage of STAGES) {
    if (stage === dropAt) count -= 1;
    const net_g = round1(count * t.unit_g + jitter(t.unit_g * 0.12));
    setSim({ paper_type: t.slug, expected: t.expected, stage, net_g, stable: true });
    await weigh({ bundle });
    await wait(gap);
  }
}

let autoTimer = null;
export function setAuto(on) {
  clearTimeout(autoTimer);
  setSim({ auto: on });
  const loop = async () => {
    if (!sim.auto) return;
    await playChain({ dropAt: Math.random() < 0.35 ? STAGES[1 + Math.floor(Math.random() * 3)] : null, gap: 1200 });
    if (sim.auto) autoTimer = setTimeout(loop, 3000);
  };
  if (on) loop();
}

function one(paper_type, expected, net_g, extra = {}) {
  newBundle();
  setSim({ paper_type, expected, net_g, stable: true, ...extra });
  return weigh();
}
const units = (slug, n) => round1(n * typeOf(slug).unit_g);
const booklets = (expected, onTray, extra) => one('answer-booklet', expected, units('answer-booklet', onTray), extra);
const sheets = (expected, onTray) => one('answer-sheet', expected, units('answer-sheet', onTray));

/* Security checks: an old message again, a message made without the key, a message with no signature. */
const last = () => store.get().lastRecord;
export function replay() { if (last()) publishRecord({ ...last() }); }
function spoof() { const r = last(); if (r) publishRecord({ ...r, seq: r.seq + 1000, result: 'OK', missing: 0, hash: null, hmac: '0'.repeat(64) }); }
function unsigned() { const r = last(); if (r) publishRecord({ ...r, seq: r.seq + 1000, hash: null, hmac: null }); }

export const SCENARIOS = [
  { group: 'Booklets', items: [
    { id: 't1', label: 'Correct count', run: () => booklets(30, 30) },
    { id: 't2', label: 'One missing', run: () => booklets(30, 29) },
    { id: 'extra', label: 'One extra', run: () => booklets(30, 31) },
    { id: 't3', label: 'Empty tray', run: () => booklets(30, 0) },
    { id: 'overload', label: 'Overload', run: () => one('answer-booklet', 30, 5200) },
    { id: 'unstable', label: 'Hand on the tray', run: () => booklets(30, 30, { stable: false }) }
  ] },
  { group: 'Loose sheets', items: [
    { id: 's100', label: 'Stack of 100', run: () => sheets(100, 100) },
    { id: 's500', label: 'Full ream', run: () => sheets(500, 500) },
    { id: 's490', label: 'Ream, 10 missing', run: () => sheets(500, 490) },
    { id: 's480', label: 'Short 480 ream', run: () => sheets(500, 480) }
  ] },
  { group: 'Handovers', items: [
    { id: 'clean', label: 'All four, none lost', run: () => playChain() },
    { id: 'chain', label: 'One lost at faculty', run: () => playChain({ dropAt: 'faculty' }) }
  ] },
  { group: 'Security', needsRecord: true, items: [
    { id: 'replay', label: 'Replay', run: replay },
    { id: 'spoof', label: 'Forged signature', run: spoof },
    { id: 'unsigned', label: 'No signature', run: unsigned }
  ] }
];
