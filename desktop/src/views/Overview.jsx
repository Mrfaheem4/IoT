import { useEffect, useMemo, useState } from 'react';
import { Line } from 'react-chartjs-2';
import { Chart as ChartJS, LineElement, PointElement, LinearScale, CategoryScale, Filler, Tooltip } from 'chart.js';
import { Route, Play, ChevronLeft, ChevronRight, Radio, Scale, ShieldCheck, Hash, Bell, Cpu, Volume2,
  CircleCheck, CircleX, TriangleAlert, Link2, Repeat, Ghost } from 'lucide-react';
import { Tile, Switch, SimBadge, tone, fmtG, fmtTime } from '../components/ui.jsx';
import { useStore, store, stageSlots, verifyBundle, selectBundle } from '../lib/store.js';
import { STAGE_LABELS, STAGES } from '../lib/core.js';
import * as sim from '../lib/sim.js';
import { reconnectNow, disconnect } from '../lib/transport.js';

export const SHORT = { hall: 'Hall', office_in: 'Office', faculty: 'Faculty', office_out: 'Return' };

ChartJS.register(LineElement, PointElement, LinearScale, CategoryScale, Filler, Tooltip);

/* ---------- Scale: gauge, LCD, LEDs, verdict ---------- */
function Gauge({ value, max = 5000, hex = '#FFFFFF' }) {
  const frac = Math.max(0, Math.min(1, (value || 0) / max));
  const r = 80, c = Math.PI * r;
  return (
    <svg viewBox="0 0 200 116" className="mx-auto w-full max-w-[250px]" role="img" aria-label={`Net weight ${fmtG(value)} of ${max} g capacity`}>
      <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="rgb(255 255 255 / .22)" strokeWidth="20" strokeLinecap="round" />
      <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke={hex} strokeWidth="20" strokeLinecap="round"
        strokeDasharray={`${c * frac} ${c}`} opacity={frac > 0 ? 1 : 0} style={{ transition: 'stroke-dasharray .5s ease' }} />
      <text x="100" y="86" textAnchor="middle" fill="#fff" fontSize="22" fontWeight="700">{fmtG(value)}</text>
      <text x="100" y="104" textAnchor="middle" fill="rgb(255 255 255 / .75)" fontSize="10">net weight</text>
    </svg>
  );
}

function Led({ on, color, label }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
      <span className="size-3 rounded-full border border-black/30" style={{ background: on ? color : 'rgb(255 255 255 / .2)', boxShadow: on ? `0 0 10px ${color}` : 'none' }} />
      <span className={on ? 'text-white' : 'muted'}>{label}</span>
    </span>
  );
}

function ScaleTile() {
  const v = useStore((s) => s.verdict);
  const t = tone(v ? v.result : 'WAIT');
  const lcd = v && v.lcd ? v.lcd : ['Ready', 'Key in count'];
  const led = v ? v.led : 'none';
  const scale = v && v.scale_id ? v.scale_id : null;
  return (
    <Tile className="col-span-12 lg:col-span-4 lg:row-span-2" title="Scale"
      right={<div className="flex items-center gap-2">{scale && <span className="label-s">{scale.startsWith('VELXIO') ? 'Velxio ESP32' : 'built-in simulator'}</span>}
        {v && v.stage && <span className="rounded-lg bg-white/25 px-2 py-0.5 text-xs font-semibold">{STAGE_LABELS[v.stage]}</span>}</div>}>
      <div className="rounded-2xl bg-white/10 p-3">
        <Gauge value={v ? v.net_g : 0} hex={v ? t.hex : '#FFFFFF'} />
        <div className="lcd mt-2 rounded-md px-3 py-2 text-[1.05rem] leading-snug" aria-label="LCD">
          <div>{(lcd[0] || '').padEnd(16, ' ').slice(0, 16)}</div>
          <div>{(lcd[1] || '').padEnd(16, ' ').slice(0, 16)}</div>
        </div>
        <div className="mt-2.5 flex items-center gap-4">
          <Led on={led === 'green'} color="#9DBFA6" label="OK" />
          <Led on={led === 'red'} color="#D3A19C" label="Missing" />
          <Led on={led === 'yellow'} color="#DCC08F" label="Check" />
          <span className="ml-auto inline-flex items-center gap-1 text-xs muted"><Volume2 size={13} />{v && v.beep !== 'none' ? `${v.beep} beep` : 'quiet'}</span>
        </div>
      </div>
      <div className={`mt-3 flex items-center gap-3 rounded-2xl border-l-4 bg-ink px-4 py-3 ${t.border}`} role="status" aria-live="polite">
        <t.Icon className={t.fg} size={26} />
        <div className="min-w-0">
          <div className="text-xl font-bold">{v ? (v.result === 'MISSING' ? `${v.missing} MISSING` : v.result === 'EXTRA' ? `${v.extra} EXTRA` : v.result) : 'No reading yet'}</div>
          <div className="truncate text-sm muted">{v && v.count !== null && v.count !== undefined ? `count ${v.count} of ${v.expected} · ${fmtG(v.net_g)} ÷ 40 g` : (v && v.reason) || 'Weigh a bundle in Velxio or with the simulator'}</div>
        </div>
      </div>
    </Tile>
  );
}

/* ---------- Handover chain (the "now playing" tile) ---------- */
function HandoverTile() {
  const { bundles, order, selected } = useStore((s) => s);
  const b = selected ? bundles[selected] : null;
  const slots = stageSlots(b);
  const done = slots.filter((x) => x.record).length;
  const latest = b ? b.records[b.records.length - 1] : null;
  const first = slots.find((x) => x.record);
  let dropAt = -1;
  for (let i = 1; i < slots.length; i++) {
    const a = slots[i - 1].record, c = slots[i].record;
    if (a && c && c.count < a.count) { dropAt = i; break; }
  }
  const idx = order.indexOf(selected);
  return (
    <Tile className="col-span-12 md:col-span-6 lg:col-span-4" title="Handover chain" right={<Route size={20} />}>
      <div className="flex gap-4">
        <div className="flex size-24 flex-none flex-col items-center justify-center rounded-2xl text-center shadow-lg" style={{ background: 'linear-gradient(140deg,#9A7FA8,#5C4A73 60%,#3B3350)' }}>
          <span className="text-3xl font-bold">{latest ? latest.count ?? '–' : '–'}</span>
          <span className="text-[0.7rem] muted">of {latest ? latest.expected : '–'} booklets</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{b ? b.id : 'No bundle yet'}</div>
          <div className="text-sm muted">{b ? (dropAt > 0 ? `count fell at ${slots[dropAt].label}` : `${done} of 4 handovers`) : 'start a weighing'}</div>
          <div className="relative mt-3 flex justify-between">
            <div className="absolute left-1.5 right-1.5 top-[5px] h-0.5 bg-white/25" />
            {slots.map((sl, i) => (
              <div key={sl.stage} className="relative z-10 flex flex-col items-center gap-1">
                <span className={`size-3 rounded-full border-2 ${sl.record ? (i === dropAt ? 'border-rose bg-rose' : 'border-white bg-ink') : 'border-white/40 bg-white/30'}`} />
                <span className={`text-[0.65rem] ${i === dropAt ? 'text-rose font-semibold' : 'muted'}`}>{SHORT[sl.stage]}{sl.record ? ` ${sl.record.count ?? ''}` : ''}</span>
              </div>
            ))}
          </div>
          <div className="mt-2 flex items-center justify-center gap-3">
            <button className="round-btn !size-7 !bg-transparent" disabled={idx >= order.length - 1} onClick={() => selectBundle(order[idx + 1])} aria-label="Older bundle"><ChevronLeft size={16} /></button>
            <span className="text-xs muted">{first ? fmtTime(first.record.ts) : ''}</span>
            <button className="round-btn !size-7 !bg-transparent" disabled={idx <= 0} onClick={() => selectBundle(order[idx - 1])} aria-label="Newer bundle"><ChevronRight size={16} /></button>
          </div>
        </div>
      </div>
    </Tile>
  );
}

/* ---------- Simulator weight (the "lamp" tile) ---------- */
function WeightTile() {
  const [w, setW] = useState(sim.settings.net_g);
  const [busy, setBusy] = useState(false);
  useEffect(() => { sim.settings.net_g = w; }, [w]);
  return (
    <Tile className="col-span-6 md:col-span-3 lg:col-span-2 lg:row-span-2 flex flex-col">
      <div className="flex-1">
        <svg viewBox="0 0 120 120" className="mx-auto h-28" aria-hidden="true">
          <line x1="60" y1="0" x2="60" y2="38" stroke="rgb(255 255 255 / .6)" strokeWidth="2" />
          <path d="M28 66 Q60 20 92 66 Z" fill="#B9875A" /><rect x="26" y="64" width="68" height="5" rx="2" fill="#8E6640" />
          <path d="M30 69 L18 112 L102 112 L90 69 Z" fill="rgb(255 255 255 / .12)" />
        </svg>
      </div>
      <div className="flex items-center gap-2 font-semibold"><Scale size={18} /> Weight</div>
      <div className="mb-2 text-2xl font-bold">{fmtG(w)}</div>
      <input type="range" min="0" max="5200" step="1" value={w} onChange={(e) => setW(Number(e.target.value))} aria-label="Simulated net weight in grams" />
      <button className="btn-dark mt-3" disabled={busy} onClick={async () => { setBusy(true); await sim.weigh({ net_g: w }); setBusy(false); }}>
        <Play size={15} /> Weigh &amp; send
      </button>
      <p className="mt-2 text-[0.7rem] muted">Built-in simulator. For the Velxio sensor open Sensor.</p>
    </Tile>
  );
}

function SettingsTile() {
  const [s, setS] = useState({ ...sim.settings });
  const upd = (k, v) => { sim.settings[k] = v; setS({ ...sim.settings }); };
  return (
    <Tile className="col-span-6 md:col-span-3 lg:col-span-2 lg:row-span-2" title="Settings">
      <div className="text-2xl font-bold leading-tight">Booklets</div>
      <div className="mb-3 text-xs muted">exact count (headline)</div>
      <div className="space-y-2.5 text-sm font-semibold">
        <label className="flex items-center justify-between gap-2">Expected<input className="field w-20" type="number" min="1" max="99" value={s.expected} onChange={(e) => upd('expected', Number(e.target.value))} /></label>
        <label className="flex items-center justify-between gap-2">Booklet g<input className="field w-20" type="number" min="1" value={s.apw_g} onChange={(e) => upd('apw_g', Number(e.target.value))} /></label>
        <label className="flex items-center justify-between gap-2">Stage
          <select className="field w-28" value={s.stage} onChange={(e) => upd('stage', e.target.value)}>{STAGES.map((x) => <option key={x} value={x}>{SHORT[x]}</option>)}</select>
        </label>
        <label className="flex items-center justify-between gap-2">Stable
          <select className="field w-20" value={s.stable ? 'y' : 'n'} onChange={(e) => upd('stable', e.target.value === 'y')}><option value="y">Yes</option><option value="n">No</option></select>
        </label>
        <button className="pill mt-1 w-full justify-center" onClick={() => { sim.newBundle(); upd('stage', 'hall'); }}>New bundle</button>
      </div>
    </Tile>
  );
}

function MqttTile() {
  const conn = useStore((s) => s.conn);
  const live = conn.status === 'live';
  return (
    <Tile className="col-span-6 md:col-span-3 lg:col-span-2" title="MQTT" right={<Switch checked={live || conn.status === 'connecting'} onChange={(on) => (on ? reconnectNow() : (disconnect(), store.set((s) => ({ conn: { ...s.conn, status: 'off', reason: 'turned off' } }))))} label="MQTT connection" />}>
      <div className="flex items-center gap-2 text-xl font-bold"><Radio size={20} />{live ? 'LIVE' : conn.status === 'connecting' ? 'CONNECTING' : 'OFFLINE'}</div>
      <div className="mt-1 text-xs muted">{live ? `${conn.broker} public broker, wss` : conn.reason || 'simulator records stay in the app'}</div>
    </Tile>
  );
}

function SensorTile({ onOpenSensor }) {
  const velxio = useStore((s) => s.velxio);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(t); }, []);
  const ago = velxio.lastSeen ? Math.round((now - velxio.lastSeen) / 1000) : null;
  return (
    <Tile className="col-span-6 md:col-span-3 lg:col-span-2" title="Sensor" right={<Cpu size={18} />}>
      <div className="flex items-baseline gap-2"><span className="text-2xl font-bold">{velxio.count}</span><span className="text-sm muted">from Velxio</span></div>
      <div className="mt-1 text-xs muted">{ago === null ? 'no reading yet' : `last ${ago < 60 ? ago + ' s' : Math.round(ago / 60) + ' min'} ago`}</div>
      <button className="pill mt-2" onClick={onOpenSensor}>Open sensor</button>
    </Tile>
  );
}

/* ---------- Weight per handover (line chart) ---------- */
function UsageTile() {
  const { bundles, order } = useStore((s) => s);
  const [which, setWhich] = useState('all');
  const recs = useMemo(() => {
    const ids = which === 'all' ? order : [which];
    return ids.flatMap((id) => (bundles[id] ? bundles[id].records : [])).sort((a, b) => a.ts.localeCompare(b.ts) || a.seq - b.seq).slice(-12);
  }, [bundles, order, which]);
  const data = {
    labels: recs.map((r) => fmtTime(r.ts)),
    datasets: [{
      data: recs.map((r) => r.net_g), tension: 0.42, borderColor: '#ABA0D6', borderWidth: 3, fill: true,
      backgroundColor: (c) => { const g = c.chart.ctx.createLinearGradient(0, 0, 0, c.chart.height); g.addColorStop(0, 'rgba(171,160,214,.35)'); g.addColorStop(1, 'rgba(171,160,214,0)'); return g; },
      pointBackgroundColor: '#fff', pointBorderColor: '#1B1D22', pointRadius: 4, pointHoverRadius: 6
    }]
  };
  const options = {
    responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
    plugins: { legend: { display: false }, tooltip: { backgroundColor: '#1B1D22', padding: 10, displayColors: false,
      callbacks: { title: (i) => recs[i[0].dataIndex].bundle_id, label: (i) => `${fmtG(i.raw)} · ${STAGE_LABELS[recs[i.dataIndex].stage]} · ${recs[i.dataIndex].result}` } } },
    scales: {
      x: { ticks: { color: 'rgba(255,255,255,.75)', font: { size: 11 } }, grid: { display: false } },
      y: { ticks: { color: 'rgba(255,255,255,.75)', font: { size: 11 } }, grid: { color: 'rgba(255,255,255,.1)' }, title: { display: true, text: 'net weight (g)', color: 'rgba(255,255,255,.7)' } }
    }
  };
  return (
    <Tile className="col-span-12 lg:col-span-5" title="Weight per handover"
      right={<div className="flex items-center gap-2"><span className="text-xs muted">last {recs.length} records</span>
        <select className="field !w-36 !py-1" value={which} onChange={(e) => setWhich(e.target.value)}><option value="all">All bundles</option>{order.map((id) => <option key={id} value={id}>{id}</option>)}</select></div>}>
      <div className="h-60">{recs.length ? <Line data={data} options={options} /> : <div className="flex h-full items-center justify-center text-sm muted">No records yet</div>}</div>
    </Tile>
  );
}

/* ---------- Chain integrity ---------- */
function IntegrityTile() {
  const { bundles, counts } = useStore((s) => s);
  const [res, setRes] = useState({ ok: 0, total: 0, at: null });
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      let ok = 0, total = 0;
      for (const b of Object.values(bundles)) {
        const r = await verifyBundle(b.records);
        total += r.length; ok += r.filter((x) => x.ok).length;
      }
      if (!cancelled) setRes({ ok, total, at: new Date() });
    }, 250);
    return () => { cancelled = true; clearTimeout(t); };
  }, [bundles]);
  const pct = res.total ? Math.round((100 * res.ok) / res.total) : 100;
  return (
    <Tile className="col-span-12 md:col-span-6 lg:col-span-4" title="Chain integrity" right={<span className="round-btn !bg-ink"><ShieldCheck size={17} /></span>}>
      <div className="-mt-2 mb-2 text-xs muted">Last check {res.at ? res.at.toLocaleTimeString('en-GB') : '—'}</div>
      <div className="flex gap-4">
        <div className="relative w-2 flex-none rounded-full bg-white/20"><div className="absolute bottom-0 w-2 rounded-full bg-white" style={{ height: `${pct}%` }} /></div>
        <div className="flex-1 text-center">
          <div className="flex items-center justify-center gap-2 text-4xl font-bold"><ShieldCheck size={26} />{pct}%</div>
          <div className="text-sm muted">{res.ok} of {res.total} stored records verified<br />(SHA-256 chain + demo HMAC)</div>
          <div className="mx-auto my-3 flex size-20 items-center justify-center rounded-full bg-gradient-to-b from-white to-white/70 text-ink shadow-xl"><Hash size={34} /></div>
          <div className="text-sm muted">{counts.rejected} rejected (replay, spoof, unsigned)</div>
        </div>
      </div>
    </Tile>
  );
}

const SC_ICON = { ok: CircleCheck, bad: CircleX, warn: TriangleAlert, chain: Link2, replay: Repeat, spoof: Ghost };
const SC_TONE = { ok: 'text-sage-deep', bad: 'text-rose-deep', warn: 'text-sand-deep', chain: 'text-mist-deep', replay: 'text-sand-deep', spoof: 'text-sand-deep' };

function ScenariosTile() {
  return (
    <Tile className="col-span-12 md:col-span-6 lg:col-span-3" title="Scenarios" right={<span className="text-xs muted">test IDs</span>}>
      <div className="grid grid-cols-3 gap-2.5">
        {sim.SCENARIOS.map((sc) => {
          const I = SC_ICON[sc.icon];
          return (
            <button key={sc.id} onClick={() => sc.run()} className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-2xl bg-white p-1 text-center text-[0.72rem] font-semibold leading-tight text-ink shadow hover:bg-white/90">
              <I size={22} className={SC_TONE[sc.icon]} />{sc.label}
            </button>
          );
        })}
      </div>
    </Tile>
  );
}

function AlertsTile({ onOpen }) {
  const alerts = useStore((s) => s.alerts);
  const open = alerts.filter((a) => a.status === 'open');
  return (
    <Tile className="col-span-12 md:col-span-6 lg:col-span-3">
      <div className="mb-2 flex items-center gap-3">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-sand text-ink"><Bell size={22} /></span>
        <div><div className="text-2xl font-bold leading-none">{open.length} <span className="text-sm font-normal muted">open</span></div><div className="text-sm">Alerts</div></div>
        <button className="pill ml-auto !px-2.5 !py-1 text-xs" onClick={onOpen}>View</button>
      </div>
      <ul className="space-y-1 text-sm">
        {open.slice(0, 3).map((a) => (
          <li key={a.id} className="flex gap-2"><span className="font-semibold">{fmtTime(a.ts)}</span><span className="truncate">{a.title}</span></li>
        ))}
        {!open.length && <li className="muted">Nothing open</li>}
      </ul>
    </Tile>
  );
}

export default function Overview({ go }) {
  return (
    <div className="grid grid-cols-12 gap-4">
      <ScaleTile />
      <HandoverTile />
      <WeightTile />
      <SettingsTile />
      <MqttTile />
      <SensorTile onOpenSensor={() => go('sensor')} />
      <UsageTile />
      <IntegrityTile />
      <div className="col-span-12 grid gap-4 lg:col-span-3"><ScenariosTile /><AlertsTile onOpen={() => go('alerts')} /></div>
    </div>
  );
}

export { SimBadge };
