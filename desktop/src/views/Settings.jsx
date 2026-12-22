import { useEffect, useState } from 'react';
import { CircleCheck, CircleX, TriangleAlert, RefreshCw } from 'lucide-react';
import { Page, Field, icon } from '../components/ui.jsx';
import { useStore, setBeep, store, toast } from '../lib/store.js';
import { appInfo, velxioApi } from '../lib/native.js';
import { checkVelxio, setVelxioUrl, VELXIO_PUBLIC } from '../lib/velxio.js';
import { reconnectNow, turnOff } from '../lib/transport.js';
import { newPrefix } from '../lib/core.js';

function Row({ title, text, children }) {
  return <section className="grid grid-cols-[minmax(200px,280px)_minmax(0,1fr)] gap-8 border-b border-line py-6 first:pt-0 last:border-0 last:pb-0"><div><h2 className="text-base">{title}</h2><p className="mt-1 text-[13px] text-fg3">{text}</p></div><div className="min-w-0 max-w-[560px]">{children}</div></section>;
}

const STATE = { up: [CircleCheck, 'text-ok', 'Velxio is running at this address'], down: [CircleX, 'text-missing', 'Velxio is not running at this address'], error: [TriangleAlert, 'text-check', 'Velxio answered with an error'],
  other: [TriangleAlert, 'text-check', 'Another program is running at this address'], checking: [RefreshCw, 'text-fg3', 'Checking'], none: [TriangleAlert, 'text-check', 'Available in the desktop app only'] };

function VelxioAddress() {
  const panel = useStore((s) => s.panel);
  const [url, setUrl] = useState(panel.url || '');
  const [err, setErr] = useState(null);
  useEffect(() => { checkVelxio(); }, []);
  useEffect(() => { setUrl(panel.url || ''); }, [panel.url]);
  const [I, color, text] = STATE[panel.status] || STATE.checking;
  const save = async (value) => { const r = await setVelxioUrl(value); setErr(r.ok ? null : r.error); if (r.ok) toast('Velxio address saved'); };
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(url); }}>
      <Field label="Address" id="v-url" error={err}><div className="flex gap-2"><input id="v-url" className="input" value={url} disabled={!velxioApi} spellCheck={false} onChange={(e) => { setUrl(e.target.value); setErr(null); }} aria-invalid={!!err} /><button className="btn btn-primary" disabled={!velxioApi || url === panel.url}>Save</button></div></Field>
      <p className="mt-3 flex items-center gap-2" role="status" data-testid="velxio-status"><I {...icon} className={color} />{text}{!['up', 'checking', 'none'].includes(panel.status) && panel.error ? ` (${panel.error})` : ''}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn" disabled={!velxioApi} onClick={() => checkVelxio()}>Check again</button>
        {panel.defaultUrl && panel.url !== panel.defaultUrl && <button type="button" className="btn" onClick={() => save(panel.defaultUrl)}>Use this computer</button>}
        {panel.url && panel.url !== VELXIO_PUBLIC && <button type="button" className="btn" onClick={() => save(VELXIO_PUBLIC)}>Use velxio.dev</button>}
      </div>
    </form>
  );
}

export default function Settings() {
  const { conn, prefix, beep } = useStore();
  const [info, setInfo] = useState(null);
  const [sure, setSure] = useState(false);
  useEffect(() => { appInfo().then(setInfo); }, []);
  const on = conn.status !== 'off';
  return (
    <Page title="Settings">
      <div className="card !p-6">
        <Row title="Velxio" text="The simulator that runs the ESP32 scale. The panel can only open pages from this address. Changing it stops a running simulation"><VelxioAddress /></Row>
        <Row title="Message broker" text="Carries the readings from the simulated ESP32 to this app. It is public, so it only ever gets simulated data">
          <label className="flex items-center gap-2"><input type="checkbox" checked={on} onChange={(e) => (e.target.checked ? reconnectNow() : turnOff())} />Receive readings over MQTT</label>
          <p className="mt-3 text-fg2">{conn.status === 'live' ? `Connected to ${conn.broker}` : conn.status === 'connecting' ? `Connecting to ${conn.broker}` : on ? 'Not connected. The app keeps trying. The built-in scale still works' : 'Turned off. The built-in scale still works'}</p>
          <p className="mt-3 flex flex-wrap items-center gap-2 text-fg2">Topic <code className="code">{prefix}</code>
            {sure ? <><button className="btn" onClick={() => { store.set({ prefix: newPrefix() }); if (on) reconnectNow(); setSure(false); }}>Make a new topic</button><span className="text-[13px] text-fg3">Load the scale into Velxio again afterwards</span></> : <button className="btn btn-quiet" onClick={() => setSure(true)}>Change</button>}</p>
        </Row>
        <Row title="Sound" text="The same beeps the scale would make"><label className="flex items-center gap-2"><input type="checkbox" checked={beep} onChange={(e) => setBeep(e.target.checked)} />Beep when a reading arrives</label></Row>
        <Row title="Saved data" text="Records, paper types, weighings and alerts stay on this computer. Copy this folder to back them up">{info && <p className="break-all text-fg2"><code className="code !bg-deep">{info.dataDir}</code></p>}</Row>
      </div>
      {info && <p className="hint">Version {info.version}. Coursework prototype, not an official university system</p>}
    </Page>
  );
}
