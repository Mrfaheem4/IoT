import { useEffect, useMemo, useState } from 'react';
import { Line } from 'react-chartjs-2';
import { Chart as ChartJS, LineElement, PointElement, LinearScale, CategoryScale, Tooltip } from 'chart.js';
import { FilePlus2, FileCheck2 } from 'lucide-react';
import ScaleModel from '../components/ScaleModel.jsx';
import BundlePicker from '../components/BundlePicker.jsx';
import Handover from '../components/Handover.jsx';
import { Card, Page, Leds, tone, icon, fmtG, fmtTime, resultText } from '../components/ui.jsx';
import { useStore, go, can, openForm, recordForReading, selectBundle, verifyBundle } from '../lib/store.js';
import { papers, rules, STAGE_LABELS, scaleName } from '../lib/core.js';

ChartJS.register(LineElement, PointElement, LinearScale, CategoryScale, Tooltip);

function ScaleCard() {
  const { verdict: v, lastRecord, records, types, role } = useStore();
  const t = tone(v ? v.result : 'none');
  const reading = v && lastRecord && v.seq === lastRecord.seq && v.scale_id === lastRecord.scale_id ? lastRecord : null;
  const saved = reading && recordForReading(records, reading);
  const type = v && papers.findType(types, v.paper_type || 'answer-booklet');
  return (
    <section className="card flex flex-col !p-0 overflow-hidden" aria-label="Scale">
      <div className="bg-deep px-6 pt-4">
        <div className="flex justify-between text-[13px] text-fg3"><span>{v ? scaleName(v.scale_id) : 'Scale'}</span><span>{v && v.stage ? STAGE_LABELS[v.stage] : ''}</span></div>
        <ScaleModel net={v ? v.net_g : 0} lcd={v ? v.lcd : ['Custody Scale', 'waiting']} loose={v && v.mode === 'sheet'} className="mx-auto h-[240px]" />
      </div>
      <div className="flex flex-1 flex-col gap-4 p-5" role="status" aria-live="polite">
        <div className="flex items-start gap-3">
          <t.Icon size={28} strokeWidth={1.5} className={`mt-1 flex-none ${t.fg}`} aria-hidden="true" />
          <div className="min-w-0">
            <p className={`text-[28px] font-semibold leading-9 ${t.fg}`} data-testid="verdict">{v ? resultText(v) : 'No reading yet'}</p>
            <p className="text-fg2">{v && v.count !== null && v.count !== undefined ? `${rules.countText(v)} of ${v.expected}, ${type ? type.label.toLowerCase() : 'custom paper'}, ${fmtG(v.net_g)}`
              : v ? v.reason || fmtG(v.net_g) : 'Weigh a bundle on the Sensor page'}</p>
          </div>
        </div>
        <Leds v={v} />
        <div className="mt-auto flex flex-wrap items-center gap-2">
          {saved ? <button className="btn" onClick={() => go('papers')}><FileCheck2 {...icon} />Saved as {saved.code}</button>
            : reading ? <button className="btn btn-primary" disabled={!can(role, 'record')} onClick={() => { openForm(papers.draftFromReading(reading, types)); go('papers'); }} data-testid="save-reading"><FilePlus2 {...icon} />Save as paper record</button>
              : <button className="btn btn-primary" onClick={() => go('sensor')}>Open the sensor</button>}
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value, note, onClick }) {
  return (
    <button className="card !p-4 text-left transition-colors hover:bg-raised" onClick={onClick}>
      <span className="block text-[13px] text-fg3">{label}</span>
      <span className="my-1 block text-[28px] font-semibold leading-9">{value}</span>
      <span className="block text-[13px] text-fg2">{note}</span>
    </button>
  );
}

function Stats() {
  const { bundles, records, alerts, rejected } = useStore();
  const [chain, setChain] = useState(null);
  useEffect(() => {
    let off = false;
    const t = setTimeout(async () => {
      let ok = 0, total = 0;
      for (const b of Object.values(bundles)) { const r = await verifyBundle(b.records); total += r.length; ok += r.filter((x) => x.ok).length; }
      if (!off) setChain({ ok, total });
    }, 250);
    return () => { off = true; clearTimeout(t); };
  }, [bundles]);
  const today = new Date().toDateString();
  const open = alerts.filter((a) => a.status === 'open').length;
  const saved = records.filter((r) => new Date(r.created_at).toDateString() === today).length;
  return (
    <div className="grid grid-cols-3 gap-5">
      <Stat label="Paper records today" value={saved} note={`${records.length} in total`} onClick={() => go('papers')} />
      <Stat label="Open alerts" value={open} note={open ? 'Waiting for a recount' : 'Nothing waiting'} onClick={() => go('alerts')} />
      <Stat label="Weighings verified" value={chain && chain.total ? `${chain.ok} of ${chain.total}` : '–'} note={chain && chain.total ? `${rejected.length} rejected` : 'No weighings yet'} onClick={() => go('integrity')} />
    </div>
  );
}

const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

function WeightChart() {
  const { bundles, order, selected } = useStore();
  const [which, setWhich] = useState('all');
  const recs = useMemo(() => (which === 'all' ? order : [selected]).flatMap((id) => (bundles[id] ? bundles[id].records : []))
    .sort((a, b) => a.ts.localeCompare(b.ts) || a.seq - b.seq).slice(-16), [bundles, order, selected, which]);
  const C = useMemo(() => ({ line: css('--ecs-accent'), grid: 'rgba(236,236,239,.08)', text: css('--ecs-text-3'), deep: css('--ecs-navy-deep'), fg: css('--ecs-text') }), []);
  const bad = (r) => r.result !== 'OK' && r.result !== 'WITHIN';
  const data = {
    labels: recs.map((r) => fmtTime(r.ts)),
    datasets: [{ data: recs.map((r) => r.net_g), borderColor: C.line, borderWidth: 2, tension: 0,
      pointStyle: recs.map((r) => (bad(r) ? 'rectRot' : 'circle')), pointRadius: recs.map((r) => (bad(r) ? 7 : 3.5)), pointHoverRadius: 7,
      pointBackgroundColor: recs.map((r) => (bad(r) ? css(tone(r.result).v) : C.line)), pointBorderColor: css('--ecs-surface'), pointBorderWidth: 1.5 }]
  };
  const font = { family: 'Inter', size: 12 };
  const options = {
    responsive: true, maintainAspectRatio: false, animation: { duration: 240 },
    plugins: { legend: { display: false }, tooltip: { backgroundColor: C.deep, titleColor: C.fg, bodyColor: C.fg, padding: 12, displayColors: false, titleFont: { ...font, weight: 600 }, bodyFont: font,
      callbacks: { title: (i) => recs[i[0].dataIndex].bundle_id, label: (i) => { const r = recs[i.dataIndex]; return [`${fmtG(r.net_g)} at ${STAGE_LABELS[r.stage]}`, `${rules.countText(r)} of ${r.expected}: ${resultText({ ...r, k: r.missing })}`]; } } } },
    scales: { x: { ticks: { color: C.text, font, maxRotation: 0 }, grid: { display: false }, border: { display: false } },
      y: { beginAtZero: true, ticks: { color: C.text, font, maxTicksLimit: 6, callback: (x) => `${x.toLocaleString('en-GB')} g` }, grid: { color: C.grid }, border: { display: false } } }
  };
  return (
    <Card title="Weight at each handover" className="xl:col-span-2" right={<select className="input !w-44" aria-label="Which bundles" value={which} onChange={(e) => setWhich(e.target.value)}><option value="all">All bundles</option><option value="one">Selected bundle</option></select>}>
      <div className="h-[280px]">{recs.length ? <Line data={data} options={options} aria-label="Line chart of net weight per weighing" role="img" />
        : <p className="flex h-full items-center justify-center text-fg3">Weighings appear here as they arrive</p>}</div>
      {recs.some(bad) && <p className="hint mt-3">Diamonds mark a weighing that did not match the expected count</p>}
    </Card>
  );
}

function OpenAlerts() {
  const alerts = useStore((s) => s.alerts).filter((a) => a.status === 'open');
  return (
    <Card title="Open alerts" right={<button className="btn btn-quiet" onClick={() => go('alerts')}>View all</button>}>
      <ul className="-mx-2">
        {alerts.slice(0, 5).map((a) => {
          const t = tone(a.level);
          return (
            <li key={a.id}><button className="flex w-full items-start gap-2.5 rounded-control px-2 py-2 text-left hover:bg-raised" onClick={() => { if (a.bundle_id) selectBundle(a.bundle_id); go(a.level === 'sec' ? 'integrity' : 'timeline'); }}>
              <t.Icon {...icon} className={`mt-0.5 flex-none ${t.fg}`} /><span className="min-w-0"><span className="block first-letter:uppercase">{a.title}</span><span className="block truncate text-[13px] text-fg3">{fmtTime(a.ts)}{a.bundle_id ? `, ${a.bundle_id}` : ''}</span></span></button></li>
          );
        })}
        {!alerts.length && <li className="px-2 text-fg3">No open alerts</li>}
      </ul>
    </Card>
  );
}

export default function Dashboard() {
  const { bundles, selected } = useStore();
  const b = selected ? bundles[selected] : null;
  return (
    <Page title="Dashboard" actions={<BundlePicker />}>
      <div className="grid grid-cols-[minmax(340px,2fr)_minmax(0,3fr)] gap-5">
        <ScaleCard />
        <div className="flex min-w-0 flex-col gap-5">
          <Card title="Handovers" right={b && <span className="text-fg3">{b.id}</span>} className="flex-1"><Handover bundle={b} /></Card>
          <Stats />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3"><WeightChart /><OpenAlerts /></div>
    </Page>
  );
}
