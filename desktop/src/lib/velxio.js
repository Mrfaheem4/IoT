/* The Velxio panel: its address, whether it answers, and the one <webview> element. */
import { store, toast, setSensor, go } from './store.js';
import { velxioApi, appInfo } from './native.js';

let view = null;           // the mounted <webview>, set by SensorHost
export const setView = (el) => { view = el; };
export const VELXIO_PUBLIC = 'https://velxio.dev/editor/';

/* status: checking | up | down | error | other | none (no desktop bridge) */
const base = { status: velxioApi ? 'checking' : 'none', url: null, origin: null, defaultUrl: null, error: null, ready: false, loading: false, message: null };
store.set({ panel: base });
const setPanel = (p) => store.set((s) => ({ panel: { ...s.panel, ...p } }));
export { setPanel };

let running = null;
export async function checkVelxio() {
  if (!velxioApi) return;
  if (running) return running;
  running = (async () => {
    const { url, origin, defaultUrl } = await velxioApi.velxioGet();
    const res = await velxioApi.velxioProbe();
    const now = store.get().panel;
    // A loaded panel is left alone: a slow check must never throw away a running simulation.
    if (now.ready && now.url === url) { running = null; return; }
    setPanel({ url, origin, defaultUrl, status: res.state, error: res.error || null });
    running = null;
  })();
  return running;
}

export async function setVelxioUrl(input) {
  const res = await velxioApi.velxioSet(input);
  if (!res.ok) return res;
  setPanel({ url: res.url, origin: res.origin, status: 'checking', error: null, ready: false, message: null });
  running = null;
  await checkVelxio();
  return res;
}

export function reloadVelxio() {
  if (view && store.get().panel.ready) view.reload();
  else { setPanel({ status: 'checking' }); checkVelxio(); }
}

export async function loadProject() {
  const { prefix, panel, sensor } = store.get();
  if (!view || !panel.ready) return;
  setPanel({ loading: true, message: { kind: 'info', text: 'Loading the scale into Velxio' } });
  const res = await velxioApi.loadIntoVelxio(view.getWebContentsId(), prefix, sensor.model);
  setPanel({ loading: false, message: res.ok ? { kind: 'ok', text: 'Loaded. Press Run in Velxio' } : { kind: 'bad', text: res.error || 'The project could not be loaded' } });
  return res.ok;
}

/* ./run starts the app with --start-sensor: open the Sensor page, load the scale once Velxio
   answers, and press Velxio's own Run button. */
export async function autoStart() {
  if (!velxioApi || !(await appInfo()).startSensor) return;
  setSensor({ source: 'velxio', started: true });
  go('sensor');
  await new Promise((done) => {
    const check = () => { if (view && store.get().panel.ready) { stop(); done(); } };
    const stop = store.subscribe(check);
    check();
  });
  if (!(await loadProject())) return;
  const pressed = await view.executeJavaScript("(() => { const b = document.querySelector('.tb-btn-run'); if (b) b.click(); return !!b; })()").catch(() => false);
  if (pressed) setPanel({ message: { kind: 'ok', text: 'Loaded and started. Wait until the display shows the handover' } });
}

export async function saveProject() {
  const res = await velxioApi.saveVelxioProject(store.get().prefix, store.get().sensor.model);
  if (res.ok) toast(`Saved to ${res.path}`);
}
