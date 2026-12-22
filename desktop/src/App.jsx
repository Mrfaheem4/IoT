import { useEffect, useRef, useState } from 'react';
import { FlaskConical, PictureInPicture2, Settings as Gear } from 'lucide-react';
import { useStore, go, setRole, setSensor } from './lib/store.js';
import { ROLES } from './lib/roles.js';
import { connect } from './lib/transport.js';
import { icon } from './components/ui.jsx';
import SensorHost from './components/SensorHost.jsx';
import Dashboard from './views/Dashboard.jsx';
import Sensor from './views/Sensor.jsx';
import Papers from './views/Papers.jsx';
import { Timeline, Alerts, Integrity } from './views/Custody.jsx';
import Calibration from './views/Calibration.jsx';
import MapView from './views/MapView.jsx';
import Settings from './views/Settings.jsx';

const NAV = [['dashboard', 'Dashboard', Dashboard], ['sensor', 'Sensor', Sensor], ['papers', 'Papers', Papers], ['timeline', 'Timeline', Timeline], ['alerts', 'Alerts', Alerts],
  ['integrity', 'Integrity', Integrity], ['calibration', 'Calibration', Calibration], ['map', 'Map', MapView], ['settings', 'Settings', Settings]];

function Connection() {
  const conn = useStore((s) => s.conn);
  const [bg, text] = { live: ['bg-ok', 'Connected'], connecting: ['border border-fg3', 'Connecting'], off: ['border border-fg3', 'MQTT off'] }[conn.status] || ['bg-check', 'Offline'];
  return <button className="btn btn-quiet !px-2 !font-normal" onClick={() => go('settings')} title="Message broker settings" data-testid="connection"><span className={`size-2 rounded-full ${bg}`} aria-hidden="true" />{text}</button>;
}

function Toast() {
  const toast = useStore((s) => s.toast);
  const saveError = useStore((s) => s.saveError);
  const [gone, setGone] = useState(null);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setGone(toast.id), 4000); return () => clearTimeout(t); }, [toast]);
  const text = saveError || (toast && toast.id !== gone ? toast.text : null);
  return <div className="no-print pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-6" role="status" aria-live="polite">{text && <p className={`max-w-[80ch] truncate rounded-control border bg-raised px-4 py-2.5 ${saveError ? 'border-missing' : 'border-line-strong'}`}>{text}</p>}</div>;
}

export default function App() {
  const { view, role, alerts, sensor } = useStore();
  const main = useRef(null);
  const open = alerts.filter((a) => a.status === 'open').length;
  const views = ROLES[role].views;
  const View = NAV.find(([id]) => id === view)[2];
  useEffect(() => { connect(); }, []);
  useEffect(() => { main.current.scrollTop = 0; }, [view]);
  const floating = sensor.started && sensor.open;

  return (
    <div className="print-flow flex h-full flex-col">
      <header className="no-print flex h-14 flex-none items-center gap-1 border-b border-line bg-deep px-4">
        <span className="mr-4 flex flex-none items-center gap-2 font-semibold">
          <svg viewBox="0 0 20 20" className="size-5 text-accent" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true"><path d="M5 9.5h10M5.5 6.5h9M6 3.5h8M2.5 12.5h15v4h-15z" strokeLinecap="round" /></svg>Custody Scale
        </span>
        <nav aria-label="Views" className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto">
          {NAV.filter(([id]) => views.includes(id) && id !== 'settings').map(([id, label]) => (
            <button key={id} onClick={() => go(id)} aria-current={view === id ? 'page' : undefined} className={`flex h-9 flex-none items-center gap-1.5 rounded-control px-3 transition-colors ${view === id ? 'bg-raised font-semibold text-fg' : 'text-fg2 hover:bg-surface hover:text-fg'}`}>
              {label}{id === 'alerts' && open > 0 && <span className="text-accent" aria-label={`${open} open`}>{open}</span>}
            </button>
          ))}
        </nav>
        <Connection />
        {view !== 'sensor' && views.includes('sensor') && <button className="icon-btn !size-9" aria-pressed={floating} onClick={() => setSensor(floating ? { open: false } : { started: true, open: true })} data-testid="toggle-float" aria-label={floating ? 'Close the sensor window' : 'Show the sensor window'} title={floating ? 'Close the sensor window' : 'Show the sensor window'}><PictureInPicture2 {...icon} size={18} className={floating ? 'text-accent' : ''} /></button>}
        <button className={`icon-btn !size-9 ${view === 'settings' ? 'bg-raised text-fg' : ''}`} onClick={() => go('settings')} aria-current={view === 'settings' ? 'page' : undefined} aria-label="Settings" title="Settings"><Gear {...icon} size={18} /></button>
        <select className="input ml-1 !w-36 flex-none" aria-label="Role view. This is not a sign-in" title="Role view. This is not a sign-in" value={role} onChange={(e) => setRole(e.target.value)}>{Object.entries(ROLES).map(([k, r]) => <option key={k} value={k}>{r.name}</option>)}</select>
      </header>
      <p className="flex h-8 flex-none items-center justify-center gap-2 border-b border-line bg-surface px-4 text-[13px] text-fg2"><FlaskConical {...icon} className="flex-none" /><span className="truncate"><b className="text-fg">Simulated data.</b> Readings come from the Velxio or built-in simulator, not from real hardware</span></p>
      <main ref={main} className="print-flow min-h-0 flex-1 overflow-y-auto"><View key={view} /></main>
      <SensorHost />
      <Toast />
    </div>
  );
}
