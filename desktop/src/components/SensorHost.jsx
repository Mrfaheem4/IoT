import { useCallback, useEffect, useRef, useState } from 'react';
import { X, Maximize2, GripHorizontal, RefreshCw, Settings, Cpu } from 'lucide-react';
import BuiltInSensor from './BuiltInSensor.jsx';
import { icon, Result, Count, fmtTime } from './ui.jsx';
import { useStore, setSensor, go, store } from '../lib/store.js';
import { isVelxio } from '../lib/core.js';
import { checkVelxio, setPanel, setView } from '../lib/velxio.js';
import { clampFloat, defaultFloat, floatHeight, bodyHeight, HEAD } from '../lib/float.js';

const viewport = () => ({ w: window.innerWidth, h: window.innerHeight });
const PARTITION = 'persist:velxio';

/* The Velxio <webview>. It is mounted once per address and never moves in the DOM: re-parenting or
   remounting it would reload Velxio and lose the running simulation. */
function VelxioView({ url, size, scale }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    setView(el);
    let broken = false;                             // a failed load still reports dom-ready for its error page
    const ready = () => { if (!broken) setPanel({ ready: true, status: 'up', error: null }); };
    const failed = (e) => { if (e.isMainFrame && e.errorCode !== -3) { broken = true; setPanel({ ready: false, status: 'down', error: e.errorDescription }); } };
    const gone = () => setPanel({ ready: false, status: 'down', error: 'the panel stopped' });
    el.addEventListener('dom-ready', ready);
    el.addEventListener('did-fail-load', failed);
    el.addEventListener('render-process-gone', gone);
    return () => {
      el.removeEventListener('dom-ready', ready); el.removeEventListener('did-fail-load', failed); el.removeEventListener('render-process-gone', gone);
      setView(null);
    };
  }, []);
  return (
    <webview ref={ref} src={url} partition={PARTITION} data-testid="velxio"
      style={{ position: 'absolute', left: 0, top: 0, width: size.w, height: size.h, transform: `scale(${scale})`, transformOrigin: '0 0' }} />
  );
}

function Unreachable({ panel, compact }) {
  const checking = panel.status === 'checking';
  const text = panel.status === 'none' ? 'Velxio opens here in the desktop app'
    : checking ? 'Looking for Velxio'
      : panel.status === 'other' ? 'Another program is running at this address'
        : panel.status === 'error' ? 'Velxio answered with an error' : 'Velxio is not running';
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-navy p-6 text-center" role="status" data-testid="velxio-state" data-state={panel.status}>
      <Cpu size={compact ? 24 : 32} strokeWidth={1.25} className="text-fg3" aria-hidden="true" />
      <div className="max-w-[46ch] space-y-1.5">
        <p className="text-base font-semibold">{text}</p>
        {panel.url && <p className="break-all text-fg2">{panel.url}{!checking && panel.error ? ` (${panel.error})` : ''}</p>}
        {!compact && !checking && panel.status !== 'none' && <p className="text-fg3">Start Velxio on this computer and it opens here by itself. You can also change the address, or use the built-in scale.</p>}
      </div>
      {!checking && (
        <div className="flex flex-wrap justify-center gap-2">
          {panel.status !== 'none' && <button className="btn" onClick={() => { setPanel({ status: 'checking' }); checkVelxio(); }}><RefreshCw {...icon} />Try again</button>}
          {!compact && panel.status !== 'none' && <button className="btn" onClick={() => go('settings')}><Settings {...icon} />Change address</button>}
          <button className="btn" onClick={() => setSensor({ source: 'builtin' })}>Use built-in scale</button>
        </div>
      )}
    </div>
  );
}

export default function SensorHost() {
  const { sensor, panel, lastRecord, conn } = useStore();
  const { source, started, open, slot } = sensor;
  const mode = slot ? 'page' : started && open ? 'float' : 'hidden';
  const [vp, setVp] = useState(viewport);
  const [drag, setDrag] = useState(null);           // live position while dragging or resizing
  const [pageSize, setPageSize] = useState({ w: 1100, h: 680 });
  const [sent, setSent] = useState(false);
  const start = useRef(null);

  useEffect(() => {
    const f = () => setVp(viewport());
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);

  // Velxio keeps the size it had on the Sensor page and is scaled down in the window, so its own
  // layout never changes under a running simulation.
  useEffect(() => { if (slot && slot.w > 0) setPageSize((p) => (p.w === slot.w && p.h === slot.h ? p : { w: slot.w, h: slot.h })); }, [slot]);

  // Look for Velxio until it answers.
  const waiting = started && source === 'velxio' && !panel.ready && panel.status !== 'none';
  useEffect(() => {
    if (!waiting) return undefined;
    checkVelxio();
    const t = setInterval(checkVelxio, 5000);
    return () => clearInterval(t);
  }, [waiting, panel.url]);

  // Outline the sensor for a moment when one of its records arrives.
  const fromHere = lastRecord && isVelxio(lastRecord.scale_id) === (source === 'velxio') ? lastRecord : null;
  const key = fromHere ? fromHere.scale_id + fromHere.seq : null;
  const seen = useRef(key);
  useEffect(() => {
    if (!key || seen.current === key) return undefined;
    seen.current = key;
    setSent(true);
    const t = setTimeout(() => setSent(false), 900);
    return () => clearTimeout(t);
  }, [key]);

  const float = clampFloat(drag || sensor.float || defaultFloat(vp), vp);
  const box = mode === 'page' ? { left: slot.x, top: slot.y, width: slot.w, height: slot.h }
    : { left: float.x, top: float.y, width: float.w, height: floatHeight(float.w) };
  const innerW = box.width - 2;
  const scale = mode === 'page' ? 1 : Math.min(innerW / pageSize.w, bodyHeight(float.w) / pageSize.h);

  const begin = (kind) => (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { kind, px: e.clientX, py: e.clientY, f: float };
    setDrag(float);
  };
  const move = (e) => {
    const s = start.current;
    if (!s) return;
    const dx = e.clientX - s.px, dy = e.clientY - s.py;
    setDrag(clampFloat(s.kind === 'move' ? { ...s.f, x: s.f.x + dx, y: s.f.y + dy } : { ...s.f, w: Math.min(s.f.w + dx, vp.w - s.f.x - 12) }, vp));
  };
  const end = () => {
    if (!start.current) return;
    start.current = null;
    if (drag) setSensor({ float: drag });
    setDrag(null);
  };
  const nudge = useCallback((e) => {
    const step = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key];
    if (!step || e.target !== e.currentTarget) return;
    e.preventDefault();
    const size = viewport();
    const f = clampFloat(store.get().sensor.float || defaultFloat(size), size);
    setSensor({ float: clampFloat({ ...f, x: f.x + step[0], y: f.y + step[1] }, size) });
  }, []);

  const showVelxio = started && panel.url && (panel.status === 'up' || panel.ready);
  const compact = mode !== 'page';
  const name = source === 'velxio' ? 'Velxio ESP32' : 'Built-in scale';

  return (
    <section className="sensor-host no-print" data-testid="sensor-host" data-mode={mode} data-dragging={!!drag} data-sent={sent} style={box}
      aria-label={compact ? 'Sensor window' : 'Sensor'} inert={mode === 'hidden'}>
      <div className="drag-bar flex flex-none items-center gap-2 border-b border-line pl-3 pr-1" style={{ height: HEAD - 1, display: compact ? undefined : 'none' }}
        tabIndex={0} role="group" aria-label="Sensor window. Drag, or use the arrow keys, to move it" data-testid="drag-bar"
        onPointerDown={begin('move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onKeyDown={nudge}>
        <GripHorizontal {...icon} className="text-fg3" />
        <span className="font-semibold">{name}</span><span className="text-[13px] text-fg3">simulated</span>
        <button className="icon-btn ml-auto" onClick={() => go('sensor')} aria-label="Open the Sensor page" title="Open the Sensor page"><Maximize2 {...icon} /></button>
        <button className="icon-btn" onClick={() => setSensor({ open: false })} aria-label="Close the sensor window" title="Close. The sensor keeps running"><X {...icon} /></button>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden bg-deep">
        <div className="absolute inset-0" style={{ visibility: source === 'velxio' ? undefined : 'hidden' }}>
          {showVelxio && (
            <div className="absolute" style={{ left: compact ? Math.max(0, (innerW - pageSize.w * scale) / 2) : 0, top: 0 }}>
              <VelxioView key={panel.url} url={panel.url} size={pageSize} scale={scale} />
            </div>
          )}
          {started && !panel.ready && <Unreachable panel={showVelxio ? { ...panel, status: 'checking' } : panel} compact={compact} />}
        </div>
        {source === 'builtin' && started && <div className="absolute inset-0"><BuiltInSensor compact={compact} /></div>}
      </div>

      <div className="relative flex flex-none items-center gap-3 border-t border-line pl-3 pr-6" style={{ height: 51, display: compact ? undefined : 'none' }} data-testid="sensor-status" aria-live="polite">
        {fromHere ? (
          <div className="min-w-0 flex-1 text-[13px] leading-5">
            <div className="flex justify-between gap-3"><span className="truncate">{fromHere.bundle_id}</span><Result v={{ ...fromHere, k: fromHere.missing }} /></div>
            <div className="flex justify-between gap-3 text-fg3"><span>On the dashboard since {fmtTime(fromHere.ts)}</span><Count r={fromHere} /></div>
          </div>
        ) : <span className="text-[13px] text-fg3">{conn.status === 'live' ? 'Connected. No reading sent yet' : source === 'velxio' ? 'Broker not connected' : 'No reading sent yet'}</span>}
        <div className="absolute bottom-0 right-0 size-5 cursor-nwse-resize touch-none" title="Resize" data-testid="resize" onPointerDown={begin('size')} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
          <svg viewBox="0 0 20 20" className="size-5 text-fg3" aria-hidden="true"><path d="M15 7 7 15M15 12l-3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
        </div>
      </div>
    </section>
  );
}
