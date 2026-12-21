import { useEffect, useState } from 'react';
import { LayoutDashboard, Cpu, Route, Bell, Link2, Search, CircleHelp, User, FlaskConical } from 'lucide-react';
import { Backdrop } from './components/ui.jsx';
import { useStore, selectBundle } from './lib/store.js';
import { connect } from './lib/transport.js';
import Overview from './views/Overview.jsx';
import Sensor from './views/Sensor.jsx';
import { Timeline, Alerts, Chain } from './views/Records.jsx';

const VIEWS = [
  { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
  { id: 'sensor', label: 'Sensor (Velxio)', Icon: Cpu },
  { id: 'timeline', label: 'Timeline', Icon: Route },
  { id: 'alerts', label: 'Alerts', Icon: Bell },
  { id: 'chain', label: 'Chain', Icon: Link2 }
];

function Rail({ view, go, openAlerts }) {
  return (
    <nav aria-label="Views" className="flex flex-none flex-col items-center gap-1.5 self-center rounded-[30px] border border-white/20 bg-white/15 px-2 py-4 backdrop-blur-xl">
      {VIEWS.map(({ id, label, Icon }) => (
        <button key={id} onClick={() => go(id)} aria-current={view === id ? 'page' : undefined} title={label}
          className={`group relative flex size-12 items-center justify-center rounded-2xl transition ${view === id ? 'bg-white text-ink' : 'hover:bg-white/15'}`}>
          <Icon size={23} strokeWidth={2} />
          {id === 'alerts' && openAlerts > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose px-1 text-[0.62rem] font-bold text-ink">{openAlerts}</span>}
          <span className="pointer-events-none absolute left-14 z-20 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1 text-xs font-semibold text-white opacity-0 transition group-hover:opacity-100">{label}</span>
        </button>
      ))}
    </nav>
  );
}

function ConnBadge() {
  const conn = useStore((s) => s.conn);
  const map = {
    live: ['bg-sage', `LIVE · ${conn.broker}`],
    connecting: ['bg-sand', 'CONNECTING…'],
    offline: ['bg-sand', 'OFFLINE · SIMULATOR ONLY'],
    off: ['bg-white/50', 'MQTT OFF'],
    error: ['bg-rose', 'BROKER ERROR']
  };
  const [dot, text] = map[conn.status] || map.offline;
  return <span className="pill !py-1.5 text-xs"><span className={`size-2.5 rounded-full ${dot}`} />{text}</span>;
}

export default function App() {
  const [view, setView] = useState('overview');
  const [q, setQ] = useState('');
  const { order, bundles, selected, alerts } = useStore((s) => s);
  const openAlerts = alerts.filter((a) => a.status === 'open').length;

  useEffect(() => { connect(); }, []);

  const find = (e) => {
    e.preventDefault();
    const id = order.find((x) => x.toLowerCase().includes(q.trim().toLowerCase()));
    if (id) { selectBundle(id); setView('timeline'); setQ(''); }
  };

  return (
    <div className="flex h-full flex-col">
      <Backdrop />
      <div className="mx-auto mt-3 flex w-fit max-w-[calc(100%-24px)] items-center gap-2 rounded-full border border-clay/60 bg-[#14161B]/75 px-4 py-1.5 text-[0.82rem] backdrop-blur">
        <FlaskConical size={15} className="text-clay" />
        <b>Simulated sensor and records.</b>
        <span className="muted">Readings come from the Velxio simulator or the built-in simulator, not from real hardware.</span>
      </div>

      <div className="mx-auto flex min-h-0 w-full max-w-[1500px] flex-1 gap-5 px-5 pb-5 pt-3">
        <Rail view={view} go={setView} openAlerts={openAlerts} />
        <main className="glass-panel flex min-h-0 min-w-0 flex-1 flex-col rounded-[var(--radius-panel)] px-7 pb-5 pt-6">
          <header className="flex flex-wrap items-center gap-4">
            <h1 className="flex-1 text-[1.7rem] font-semibold tracking-tight">Welcome, Demo user</h1>
            <form onSubmit={find} className="relative w-72">
              <input value={q} onChange={(e) => setQ(e.target.value)} list="bundle-ids" placeholder="Find a bundle, e.g. VX-…"
                className="w-full rounded-xl border border-white/25 bg-white/25 py-2 pl-3.5 pr-10 text-sm placeholder:text-white/80" aria-label="Find a bundle" />
              <datalist id="bundle-ids">{order.map((id) => <option key={id} value={id} />)}</datalist>
              <button className="absolute right-2 top-1/2 -translate-y-1/2" aria-label="Search"><Search size={17} /></button>
            </form>
            <button className="round-btn" title="How to connect the sensor" onClick={() => setView('sensor')}><CircleHelp size={18} /></button>
            <button className="round-btn" title="Alerts" onClick={() => setView('alerts')}><Bell size={18} />
              {openAlerts > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose px-1 text-[0.62rem] font-bold text-ink">{openAlerts}</span>}</button>
            <span className="flex items-center gap-2"><span className="flex size-9 items-center justify-center rounded-full bg-gradient-to-br from-[#E9CFC4] to-[#B98F85] text-[#3A2A26]"><User size={18} /></span><b className="text-sm">Exam office</b></span>
          </header>

          <div className="mt-4 flex items-center gap-2">
            <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1">
              {order.slice(0, 8).map((id) => {
                const recs = bundles[id].records;
                const bad = recs.some((r) => r.result === 'MISSING');
                const warn = recs.some((r) => r.result === 'CHECK' || r.result === 'EXTRA');
                return (
                  <button key={id} className="pill flex-none" aria-pressed={selected === id} onClick={() => selectBundle(id)}>
                    <span className={`size-2 rounded-full ${bad ? 'bg-rose' : warn ? 'bg-sand' : 'bg-sage'}`} aria-hidden="true" />{id}
                    <span className="sr-only">{bad ? 'has a missing count' : warn ? 'needs a check' : 'all OK'}</span>
                  </button>
                );
              })}
              {!order.length && <span className="text-sm muted">No bundles yet: weigh one in Velxio or with the simulator.</span>}
            </div>
            <ConnBadge />
          </div>

          <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1">
            {view === 'overview' && <Overview go={setView} />}
            {view === 'sensor' && <Sensor />}
            {view === 'timeline' && <Timeline />}
            {view === 'alerts' && <Alerts go={setView} />}
            {view === 'chain' && <Chain />}
          </div>
        </main>
      </div>
    </div>
  );
}
