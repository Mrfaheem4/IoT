import { useRef, useState } from 'react';
import { Cpu, Upload, Download, RotateCw, Radio, KeyRound, Info } from 'lucide-react';
import { Tile, ResultChip, fmtG, fmtTime } from '../components/ui.jsx';
import { useStore, store } from '../lib/store.js';
import { STAGE_LABELS, VELXIO_SCALE, newPrefix } from '../lib/core.js';
import { reconnectNow } from '../lib/transport.js';

const VELXIO_URL = 'https://velxio.dev/editor/';
const hasDesktop = typeof window !== 'undefined' && window.desktop && window.desktop.isDesktop;

/* Velxio runs inside the app. The simulated ESP32 joins Velxio's Wi-Fi, then
   publishes each weighing to the public broker under this app's prefix; the app
   is subscribed to the same prefix, so the reading lands on the dashboard. */
export default function Sensor() {
  const view = useRef(null);
  const [msg, setMsg] = useState(null);
  const { prefix, conn, bundles, order, verdict } = useStore((s) => s);


  const velxioRecs = order.flatMap((id) => bundles[id].records).filter((r) => r.scale_id === VELXIO_SCALE)
    .sort((a, b) => b.seq - a.seq).slice(0, 8);
  const vVerdict = verdict && verdict.scale_id === VELXIO_SCALE ? verdict : null;

  async function load() {
    if (view.current.isLoading()) { setMsg({ kind: 'info', text: 'Velxio is still loading. Press Load again in a moment.' }); return; }
    setMsg({ kind: 'info', text: 'Loading the scale project into Velxio…' });
    if (!view.current.getURL().startsWith('https://velxio.dev/editor')) {
      view.current.loadURL(VELXIO_URL);
      setMsg({ kind: 'info', text: 'Opening the Velxio editor first. Press Load again once it has opened.' });
      return;
    }
    const res = await window.desktop.loadIntoVelxio(view.current.getWebContentsId(), prefix);
    setMsg(res.ok
      ? { kind: 'ok', text: 'Loaded. Now press Run (▶) in Velxio.' }
      : { kind: 'bad', text: res.error || 'Could not load the project.' });
  }

  async function save() {
    const res = await window.desktop.saveVelxioProject(prefix);
    if (res.ok) setMsg({ kind: 'ok', text: `Saved to ${res.path}. In Velxio use File → Import project.` });
  }

  function changePrefix() {
    if (!confirm('Make a new private topic? The ESP32 project must then be loaded into Velxio again.')) return;
    store.set({ prefix: newPrefix() });
    reconnectNow();
  }

  return (
    <div className="grid h-full min-h-0 grid-cols-12 gap-4">
      <section className="tile col-span-12 flex min-h-[520px] flex-col !p-2 xl:col-span-8">
        <div className="flex items-center gap-2 px-2 pb-2 pt-1">
          <Cpu size={18} /><h2 className="tile-title">Velxio simulator</h2>
          <span className="label-s ml-1">simulated ESP32 · velxio.dev</span>
          <button className="round-btn ml-auto !size-8" onClick={() => view.current && view.current.reload()} aria-label="Reload Velxio"><RotateCw size={15} /></button>
        </div>
        {hasDesktop ? (
          <webview ref={view} src={VELXIO_URL} partition="persist:velxio" className="min-h-0 flex-1 overflow-hidden rounded-2xl bg-ink" />
        ) : (
          <div className="flex flex-1 items-center justify-center rounded-2xl bg-ink/70 p-8 text-center text-sm muted">
            Velxio opens here in the desktop app (run <code className="mx-1 rounded bg-black/30 px-1">npm run dev</code> in <code className="mx-1 rounded bg-black/30 px-1">desktop/</code>).
          </div>
        )}
      </section>

      <div className="col-span-12 flex min-h-0 flex-col gap-4 overflow-y-auto xl:col-span-4">
        <Tile title="Connect the sensor" right={<span className={`label-s ${conn.status === 'live' ? 'text-sage' : 'text-sand'}`}><Radio size={12} />{conn.status === 'live' ? `listening · ${conn.broker}` : conn.status}</span>}>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm">
            <li>Press <b>Load scale into Velxio</b>. It adds the ESP32, HX711 load cell, keypad, LCD and LEDs, with the sketch already set to this app's topic.</li>
            <li>Press <b>Run</b> (▶) in Velxio and wait for the LCD to show the stage.</li>
            <li>Click the HX711 load cell and set the weight in grams (40 g per booklet).</li>
            <li>On the keypad: type the expected count, then <b>#</b> to weigh and send. <b>*</b> tares, <b>A</b> next stage, <b>B</b> new bundle.</li>
          </ol>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-light" disabled={!hasDesktop} onClick={load}><Upload size={15} />Load scale into Velxio</button>
            <button className="btn-dark" disabled={!hasDesktop} onClick={save}><Download size={15} />Save .vlx</button>
          </div>
          {msg && <p className={`mt-2 rounded-lg bg-ink px-3 py-2 text-xs ${msg.kind === 'ok' ? 'text-sage' : msg.kind === 'bad' ? 'text-rose' : 'muted'}`} role="status">{msg.text}</p>}
          <div className="mt-3 flex items-center gap-2 text-xs muted">
            <KeyRound size={13} />Topic <code className="rounded bg-black/30 px-1.5 py-0.5 text-white">{prefix}</code>
            <button className="underline decoration-white/40 hover:text-white" onClick={changePrefix}>new</button>
          </div>
        </Tile>

        <Tile title="Latest from the ESP32">
          {vVerdict ? (
            <div className="flex items-center gap-3">
              <div className="lcd rounded-md px-3 py-2 text-sm"><div>{vVerdict.lcd[0]}</div><div>{vVerdict.lcd[1]}</div></div>
              <div className="text-sm"><ResultChip result={vVerdict.result} /><div className="mt-1 muted">{fmtG(vVerdict.net_g)} · {STAGE_LABELS[vVerdict.stage]}</div></div>
            </div>
          ) : <p className="text-sm muted">Waiting for the first weighing from Velxio.</p>}
          <ul className="mt-3 divide-y divide-white/10 text-sm">
            {velxioRecs.map((r) => (
              <li key={r.scale_id + r.seq} className="flex items-center gap-2 py-1.5">
                <span className="w-12 muted">{fmtTime(r.ts)}</span>
                <span className="min-w-0 flex-1 truncate">{r.bundle_id} · {STAGE_LABELS[r.stage]}</span>
                <span className="w-16 text-right">{fmtG(r.net_g)}</span>
                <ResultChip result={r.result} />
              </li>
            ))}
          </ul>
        </Tile>

        <p className="flex gap-2 px-1 text-xs muted"><Info size={14} className="mt-0.5 flex-none" />Velxio's ESP32 runs on Velxio's servers, so its readings reach the app through the public broker. The HMAC key in the sketch is a public demo key.</p>
      </div>
    </div>
  );
}
