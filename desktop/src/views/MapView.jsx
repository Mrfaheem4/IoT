import { Page, Simulated, tone, resultText, fmtTime } from '../components/ui.jsx';
import { useStore } from '../lib/store.js';

/* Schematic only: generic school labels, no real campus map. Everything here is proposed, so boxes are dashed. */
const SCHOOLS = [
  { x: 24, y: 24, name: 'School A', hall: ['SIM-HALL', 'VELXIO-ESP32', 'VELXIO-PRO'], fac: ['SIM-FACULTY'] },
  { x: 24, y: 324, name: 'School B' }, { x: 716, y: 24, name: 'School C' }, { x: 716, y: 324, name: 'School D' }
];

function Node({ x, y, title, ids = [], recs }) {
  const r = recs.filter((q) => ids.includes(q.scale_id)).sort((a, b) => b.ts.localeCompare(a.ts))[0];
  const t = tone(r ? r.result : 'none');
  return (
    <g>
      <rect x={x} y={y} width="236" height="64" rx="8" fill="var(--ecs-navy-deep)" stroke="var(--ecs-info)" strokeOpacity=".6" strokeDasharray="6 4" />
      <t.Icon x={x + 14} y={y + 22} size={20} strokeWidth={1.5} style={{ color: `var(${t.v})` }} />
      <text x={x + 46} y={y + 28} fill="var(--ecs-text)" fontSize="14" fontWeight="600">{title}</text>
      <text x={x + 46} y={y + 47} fill="var(--ecs-text-2)" fontSize="13">{r ? `${resultText({ ...r, k: r.missing })}, ${fmtTime(r.ts)}` : ids.length ? 'No reading yet' : 'Not in this demo'}</text>
    </g>
  );
}

export default function MapView() {
  const bundles = useStore((s) => s.bundles);
  const recs = Object.values(bundles).flatMap((b) => b.records);
  const wire = { fill: 'none', stroke: 'var(--ecs-clay-3)', strokeWidth: 1.5 };
  const box = { fill: 'var(--ecs-surface)', stroke: 'var(--ecs-line)' };
  const head = { fill: 'var(--ecs-text-3)', fontSize: 13 };
  return (
    <Page title="Map" actions={<Simulated>Proposed layout, not a real map</Simulated>}>
      <section className="card">
        <svg viewBox="0 0 1000 596" className="mx-auto w-full max-w-[1100px]" role="img" aria-label="Four schools each have a hall scale and a faculty scale. All scales report to the central exam office">
          {SCHOOLS.map((s) => { const left = s.x < 500; const x = left ? s.x + 260 : s.x, y = s.y + 124; return <path key={s.name} d={`M${x} ${y} H${left ? 334 : 666} V${298} H${left ? 370 : 630}`} {...wire} />; })}
          <path d="M500 368 V424 M500 488 V516" {...wire} />
          {SCHOOLS.map((s) => (
            <g key={s.name}><rect x={s.x} y={s.y} width="260" height="248" rx="14" {...box} /><text x={s.x + 16} y={s.y + 30} {...head}>{s.name}</text>
              <Node x={s.x + 12} y={s.y + 48} title="Exam hall" ids={s.hall} recs={recs} /><Node x={s.x + 12} y={s.y + 148} title="Faculty" ids={s.fac} recs={recs} /></g>))}
          <rect x="370" y="228" width="260" height="140" rx="14" {...box} /><text x="386" y="256" {...head}>Central exam office</text>
          <Node x={382} y={280} title="Office scale" ids={['SIM-OFFICE']} recs={recs} />
          {[[424, 'Broker and server', 'MQTT, Node-RED, MySQL'], [516, 'This app', 'Exam office, faculty, auditor']].map(([y, a, b]) => (
            <g key={a}><rect x="382" y={y} width="236" height="64" rx="8" fill="var(--ecs-navy-deep)" stroke="var(--ecs-info)" strokeOpacity=".6" strokeDasharray="6 4" /><text x="398" y={y + 28} fill="var(--ecs-text)" fontSize="14" fontWeight="600">{a}</text><text x="398" y={y + 47} fill="var(--ecs-text-2)" fontSize="13">{b}</text></g>))}
        </svg>
      </section>
    </Page>
  );
}
