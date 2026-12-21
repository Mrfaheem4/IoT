/* Built-in simulator: makes signed records like a scale would, for demos
   without Velxio. Its records carry scale ids SIM-* so they are never mixed
   up with the Velxio ESP32 (VELXIO-ESP32). */
import { hashchain, rules, DEMO_KEY, STAGES, randomHex } from './core.js';
import { store } from './store.js';
import { publishRecord } from './transport.js';

const SCALES = { hall: 'SIM-HALL', office_in: 'SIM-OFFICE', faculty: 'SIM-FACULTY', office_out: 'SIM-OFFICE' };
const lastHash = {};
const seqs = {};
let bundleNo = 0;
const tag = randomHex(3).toUpperCase();

export const settings = { expected: 32, net_g: 1280, stage: 'hall', stable: true, apw_g: 40 };
export let currentBundle = null;

export function newBundle() {
  bundleNo++;
  currentBundle = `SIM-${tag}-${bundleNo}`;
  return currentBundle;
}

function nextSeq(scale) {
  const base = Math.floor(Date.now() / 100);
  seqs[scale] = Math.max(base, (seqs[scale] || 0) + 1);
  return seqs[scale];
}

export function preview(o = settings) {
  return rules.evaluateBooklet({ net_g: o.net_g, expected: o.expected, apw_g: o.apw_g, stable: o.stable });
}

/* Weigh once and send a sealed record. Returns the record, or null when no record is sent (WAIT / bad count). */
export async function weigh(o = {}) {
  const s = { ...settings, ...o };
  const v = preview(s);
  const bundle = s.bundle_id || currentBundle || newBundle();
  store.set({ verdict: { ...v, bundle_id: bundle, stage: s.stage, scale_id: SCALES[s.stage] } });
  if (v.result === 'WAIT' || v.result === 'BAD_COUNT') return null;
  const scale = SCALES[s.stage];
  const rec = {
    v: 1, scale_id: scale, seq: nextSeq(scale), ts: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    bundle_id: bundle, stage: s.stage, expected: s.expected, net_g: Math.round(s.net_g * 10) / 10,
    count: v.count, result: v.result, missing: v.missing, mode: 'booklet', u95: null
  };
  const sealed = await hashchain.seal(rec, lastHash[bundle], DEMO_KEY);
  lastHash[bundle] = sealed.hash;
  publishRecord(sealed);
  return sealed;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* A whole custody chain: hall, office, faculty, return; optionally one booklet lost at a stage. */
export async function playChain({ expected = 32, dropAt = null, gap = 500 } = {}) {
  const b = newBundle();
  let count = expected;
  for (const st of STAGES) {
    if (st === dropAt) count -= 1;
    await weigh({ bundle_id: b, stage: st, expected, net_g: count * 40 + (Math.random() * 8 - 4), stable: true });
    await wait(gap);
  }
}

/* Security demos: an old record sent again, and a record made without the key. */
export function replay() {
  const r = store.get().lastRecord;
  if (r) publishRecord({ ...r });
  return !!r;
}

export function spoof() {
  const r = store.get().lastRecord;
  if (!r) return false;
  publishRecord({ ...r, seq: r.seq + 1000, net_g: r.expected * 40, count: r.expected, result: 'OK', missing: 0, hash: null,
    hmac: '0'.repeat(64) });
  return true;
}

export const SCENARIOS = [
  { id: 't1', label: 'T1 correct', icon: 'ok', run: () => { newBundle(); return weigh({ expected: 30, net_g: 1200, stage: 'hall', stable: true }); } },
  { id: 't2', label: 'T2 one missing', icon: 'bad', run: () => { newBundle(); return weigh({ expected: 30, net_g: 1160, stage: 'hall', stable: true }); } },
  { id: 't3', label: 'T3 empty tray', icon: 'warn', run: () => { newBundle(); return weigh({ expected: 30, net_g: 0, stage: 'hall', stable: true }); } },
  { id: 'chain', label: 'Chain with a drop', icon: 'chain', run: () => playChain({ dropAt: 'faculty' }) },
  { id: 'replay', label: 'Replay', icon: 'replay', run: replay },
  { id: 'spoof', label: 'Spoof', icon: 'spoof', run: spoof }
];
