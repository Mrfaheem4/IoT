import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Upload, Download, RotateCw } from 'lucide-react';
import { Page, Segment, Result, Count, Simulated, icon, fmtG, fmtTime, tone } from '../components/ui.jsx';
import { useStore, setSensor, can } from '../lib/store.js';
import { STAGE_LABELS, isVelxio } from '../lib/core.js';
import { appInfo } from '../lib/native.js';
import { loadProject, saveProject, reloadVelxio, setPanel } from '../lib/velxio.js';
import * as sim from '../lib/sim.js';

/* Reserves the space for the sensor. The sensor itself lives in SensorHost, which covers this box
   while the page is open and turns into the floating window when it is not. */
function Slot() {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const next = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
      setSensor({ slot: next });
    };
    setSensor({ started: true });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el); ro.observe(document.body);
    window.addEventListener('resize', measure);
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); setSensor({ slot: null }); };
  }, []);
  return <div ref={ref} className="min-h-0 min-w-0" data-testid="sensor-slot" />;
}

function AdvancedSteps() {
  return (
    <ol className="list-decimal space-y-2 pl-5 text-fg2 marker:text-fg3">
      <li>Load the scale. This replaces the project open in Velxio</li>
      <li>Press Run in Velxio and wait until the display shows the handover</li>
      <li>Set both the mass and thickness knobs. 30 answer booklets are 1,200 g and 27 mm</li>
      <li>Turn the label knob and press the blue button to scan a bundle label, or type the count yourself</li>
      <li>Press <kbd className="code">#</kbd> to weigh and send. The next handover follows by itself. <kbd className="code">D</kbd> then <kbd className="code">1</kbd> changes the paper type, <kbd className="code">B</kbd> starts a new bundle. Hold each key until the display changes</li>
    </ol>
  );
}

function VelxioSteps() {
  const { panel, prefix, role, sensor } = useStore();
  const m = panel.message, advanced = sensor.model === 'advanced';
  const [has, setHas] = useState({});
  useEffect(() => { appInfo().then((i) => setHas(i.controls || {})); }, []);
  return (
    <section>
      <h2 className="mb-3 text-base">Use the Velxio sensor</h2>
      <div className="mb-4"><Segment label="Scale model" value={sensor.model} onChange={(v) => { setSensor({ model: v }); setPanel({ message: null }); }} options={[['basic', 'Basic'], ['advanced', 'Advanced']]} /></div>
      {advanced ? <AdvancedSteps /> : <ol className="list-decimal space-y-2 pl-5 text-fg2 marker:text-fg3">
        <li>Load the scale. This adds the ESP32, load cell, keypad and display with this app's topic</li>
        <li>Press Run in Velxio and wait until the display shows the handover</li>
        <li>{has.knob ? 'Turn the load knob to set the weight, from 0 to 6,000 g' : 'Click the load cell and set the weight'}</li>
        {has.paperKeys && <li>On the keypad, choose the paper type: <kbd className="code">1</kbd> to <kbd className="code">6</kbd>, then <kbd className="code">D</kbd></li>}
        <li>Type the expected count on the keypad, then <kbd className="code">#</kbd> to weigh and send. <kbd className="code">*</kbd> tares, <kbd className="code">A</kbd> is the next handover, <kbd className="code">B</kbd> a new bundle. Hold each key until the display changes</li>
      </ol>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={!panel.ready || panel.loading || !can(role, 'sim')} onClick={loadProject}><Upload {...icon} />Load the scale</button>
        <button className="btn" disabled={panel.status === 'none'} onClick={saveProject}><Download {...icon} />Save .vlx</button>
        <button className="icon-btn !size-9" disabled={!panel.ready} onClick={reloadVelxio} aria-label="Reload Velxio. This stops the simulation" title="Reload Velxio. This stops the simulation"><RotateCw {...icon} /></button>
      </div>
      {m && <p className={`mt-3 ${m.kind === 'ok' ? 'text-ok' : m.kind === 'bad' ? 'text-missing' : 'text-fg2'}`} role="status">{m.text}</p>}
      <p className="hint mt-4">Choose Circuit in Velxio's toolbar to see only the board in the small window</p>
      <p className="hint mt-2">Topic <code className="code">{prefix}</code></p>
    </section>
  );
}

function BuiltInExtras() {
  const s = sim.useSim();
  const { role, lastRecord } = useStore();
  const allowed = can(role, 'sim');
  return (
    <section>
      <h2 className="mb-3 text-base">Try a case</h2>
      <div className="space-y-4">
        {sim.SCENARIOS.map((g) => (
          <div key={g.group}><h3 className="mb-2 text-[13px] !font-normal text-fg3">{g.group}</h3>
            <div className="flex flex-wrap gap-2">{g.items.map((c) => <button key={c.id} className="btn !h-8 !px-3 !font-normal" data-testid={`case-${c.id}`} disabled={!allowed || s.auto || (g.needsRecord && !lastRecord)} onClick={c.run}>{c.label}</button>)}</div></div>
        ))}
      </div>
      <label className="mt-5 flex items-center gap-2"><input type="checkbox" checked={s.auto} disabled={!allowed} onChange={(e) => sim.setAuto(e.target.checked)} />Keep sending example bundles</label>
    </section>
  );
}

function Latest({ source }) {
  const { bundles, order } = useStore();
  const recs = order.flatMap((id) => bundles[id].records).filter((r) => isVelxio(r.scale_id) === (source === 'velxio')).sort((a, b) => b.ts.localeCompare(a.ts) || b.seq - a.seq).slice(0, 8);
  return (
    <section>
      <h2 className="mb-2 text-base">Latest readings</h2>
      {!recs.length && <p className="text-fg3">Nothing from this sensor yet</p>}
      <ul className="divide-y divide-line">
        {recs.map((r) => { const T = tone(r.result); return (
          <li key={r.scale_id + r.seq} className="flex items-start gap-3 py-3"><T.Icon {...icon} className={`mt-0.5 flex-none ${T.fg}`} />
            <div className="min-w-0 flex-1"><div className="flex justify-between gap-2"><span className="truncate">{r.bundle_id}</span><Count r={r} /></div>
              <div className="flex justify-between gap-2 text-[13px] text-fg3"><span className="truncate">{STAGE_LABELS[r.stage]}, {fmtG(r.net_g)}</span><span>{fmtTime(r.ts)}</span></div><span className="sr-only"><Result v={{ ...r, k: r.missing }} /></span></div></li>); })}
      </ul>
    </section>
  );
}

export default function Sensor() {
  const source = useStore((s) => s.sensor.source);
  return (
    <Page title="Sensor" fill actions={<><Simulated>Simulated sensor</Simulated>
      <Segment label="Sensor source" value={source} onChange={(v) => setSensor({ source: v })} options={[['velxio', 'Velxio ESP32'], ['builtin', 'Built-in scale']]} /></>}>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_320px] gap-6">
        <Slot />
        <div className="flex min-h-0 flex-col gap-8 overflow-y-auto pr-2">
          {source === 'velxio' ? <VelxioSteps /> : <BuiltInExtras />}
          <Latest source={source} />
        </div>
      </div>
    </Page>
  );
}
