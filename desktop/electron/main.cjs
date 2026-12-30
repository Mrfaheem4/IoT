/* Electron main process: one window for the dashboard, the Velxio panel (a <webview> locked to the
   configured Velxio address), the data files, and the bridge that loads the simulated scale
   project into Velxio. */
'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, webContents, session, net } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { createStorage } = require('./storage.cjs');
const { DEFAULT_VELXIO_URL, parseVelxioUrl, sameOrigin } = require('./velxio-url.cjs');

const DEV_URL = 'http://127.0.0.1:5174';
const useDevServer = !app.isPackaged && process.argv.includes('--dev');
const VELXIO_PARTITION = 'persist:velxio';

const storage = createStorage(path.join(app.getPath('userData'), 'data'));
let velxio = parseVelxioUrl(DEFAULT_VELXIO_URL);

function velxioDir() {
  return !app.isPackaged ? path.join(__dirname, '..', '..', 'firmware', 'velxio') : path.join(process.resourcesPath, 'velxio');
}

// The two simulated scales in firmware/velxio.
const MODELS = {
  basic: { builder: 'make-vlx.js', file: 'ecs-scale-esp32.vlx' },
  advanced: { builder: path.join('ecs_scale_pro', 'make-vlx.js'), file: 'ecs-scale-pro.vlx' }
};
const modelOf = (name) => (Object.hasOwn(MODELS, name) ? MODELS[name] : MODELS.basic);

function writeVlx(prefix, name) {
  const model = modelOf(name);
  const { buildVlx } = require(path.join(velxioDir(), model.builder));
  const file = path.join(app.getPath('userData'), model.file);
  const project = buildVlx(prefix);
  fs.writeFileSync(file, JSON.stringify(project, null, 2));
  return { file, parts: project.components.map((c) => c.id) };
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1480, height: 940, minWidth: 1100, minHeight: 720,
    backgroundColor: '#242636',
    title: 'Custody Scale',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true
    }
  });

  // Links that leave the app open in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // This window only ever shows the app itself.
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  // The only <webview> allowed is Velxio at the configured address, with no preload and no Node.
  win.webContents.on('will-attach-webview', (event, prefs, params) => {
    if (!sameOrigin(params.src, velxio.origin) || params.partition !== VELXIO_PARTITION) { event.preventDefault(); return; }
    delete prefs.preload;
    prefs.nodeIntegration = false;
    prefs.nodeIntegrationInSubFrames = false;
    prefs.contextIsolation = true;
    prefs.sandbox = true;
    prefs.webSecurity = true;
    prefs.backgroundThrottling = false;   // the simulation keeps running behind other views
  });

  if (useDevServer) win.loadURL(DEV_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

function lockVelxioSession() {
  const s = session.fromPartition(VELXIO_PARTITION);
  s.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  s.setPermissionCheckHandler(() => false);
  // Whatever starts the navigation (a link, a script, a redirect), the panel stays on one origin.
  s.webRequest.onBeforeRequest((d, cb) => cb({ cancel: d.resourceType === 'mainFrame' && !sameOrigin(d.url, velxio.origin) }));
}

app.on('web-contents-created', (_e, contents) => {
  if (contents.getType() !== 'webview') return;
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  const stay = (event, url) => { if (!sameOrigin(url, velxio.origin)) event.preventDefault(); };
  contents.on('will-navigate', stay);
  contents.on('will-redirect', (event, url, _inPlace, isMainFrame) => { if (isMainFrame) stay(event, url); });
});

// ---------- data files ----------
ipcMain.handle('data:load', (_e, name) => storage.load(name));
ipcMain.handle('data:save', (_e, name, data) => {
  if (name === 'settings') data = { ...data, velxioUrl: velxio.url };
  storage.save(name, data);
  return { ok: true };
});
ipcMain.on('data:save-sync', (e, name, data) => {
  try {
    if (name === 'settings') data = { ...data, velxioUrl: velxio.url };
    storage.save(name, data);
    e.returnValue = true;
  } catch (err) { console.error(err); e.returnValue = false; }
});

ipcMain.handle('file:save', async (e, { name, text, filter }) => {
  const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), {
    defaultPath: path.join(app.getPath('documents'), path.basename(String(name))), filters: filter ? [filter] : []
  });
  if (canceled || !filePath) return { ok: false };
  fs.writeFileSync(filePath, text, 'utf8');
  return { ok: true, path: filePath };
});

ipcMain.handle('file:pdf', async (e, name) => {
  const pdf = await e.sender.printToPDF({ printBackground: true, pageSize: 'A4', landscape: true });
  const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), {
    defaultPath: path.join(app.getPath('documents'), path.basename(String(name))), filters: [{ name: 'PDF', extensions: ['pdf'] }]
  });
  if (canceled || !filePath) return { ok: false };
  fs.writeFileSync(filePath, pdf);
  return { ok: true, path: filePath };
});

// ---------- the Velxio address ----------
ipcMain.handle('velxio:get', () => ({ url: velxio.url, origin: velxio.origin, defaultUrl: DEFAULT_VELXIO_URL }));

ipcMain.handle('velxio:set', (_e, input) => {
  const next = parseVelxioUrl(input);
  if (!next.ok) return next;
  velxio = next;
  storage.save('settings', { ...(storage.load('settings').data || {}), velxioUrl: next.url });
  return next;
});

// Is Velxio answering? With no argument this checks the saved address.
ipcMain.handle('velxio:probe', async (_e, input) => {
  const target = input ? parseVelxioUrl(input) : velxio;
  if (!target.ok) return { state: 'invalid', error: target.error };
  try {
    const res = await net.fetch(target.url, { signal: AbortSignal.timeout(6000), credentials: 'omit', cache: 'no-store' });
    if (!res.ok) return { state: 'error', url: target.url, error: `answered with status ${res.status}` };
    const isVelxio = /velxio/i.test(await res.text());
    return isVelxio ? { state: 'up', url: target.url } : { state: 'other', url: target.url, error: 'something else is running there' };
  } catch (err) {
    return { state: 'down', url: target.url, error: err && err.name === 'TimeoutError' ? 'no answer in 6 seconds' : 'connection refused or no network' };
  }
});

// Save the Velxio project with this app's topic prefix, for a manual import.
ipcMain.handle('velxio:save', async (_e, prefix, model) => {
  const { file: src } = writeVlx(prefix, model);
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Save the scale project for Velxio',
    defaultPath: path.join(app.getPath('documents'), modelOf(model).file),
    filters: [{ name: 'Velxio project', extensions: ['vlx'] }]
  });
  if (canceled || !filePath) return { ok: false };
  fs.copyFileSync(src, filePath);
  return { ok: true, path: filePath };
});

// Load the project straight into the Velxio panel: set the file on Velxio's own
// "Import project" input through the DevTools protocol (the same as picking it
// in the file dialog).
ipcMain.handle('velxio:load', async (_e, { webContentsId, prefix, model }) => {
  const wc = webContents.fromId(webContentsId);
  if (!wc || wc.getType() !== 'webview' || !sameOrigin(wc.getURL(), velxio.origin)) return { ok: false, error: 'Velxio panel not ready' };
  const { file, parts } = writeVlx(prefix, model);
  const dbg = wc.debugger;
  let attached = false;
  try {
    if (!dbg.isAttached()) { dbg.attach('1.3'); attached = true; }
    // Velxio draws its editor a moment after the page loads: wait for the input.
    let target = null;
    for (let tries = 0; tries < 30 && !target; tries++) {
      if (tries) await new Promise((r) => setTimeout(r, 500));
      const { root } = await dbg.sendCommand('DOM.getDocument', { depth: -1 });
      const { nodeIds } = await dbg.sendCommand('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'input[type=file]' });
      for (const id of nodeIds) {
        const { attributes } = await dbg.sendCommand('DOM.getAttributes', { nodeId: id });
        const i = attributes.indexOf('accept');
        if (i >= 0 && attributes[i + 1].includes('.vlx')) { target = id; break; }
      }
    }
    if (!target) return { ok: false, error: 'Import button not found. Open the Velxio editor first.' };
    await dbg.sendCommand('DOM.setFileInputFiles', { nodeId: target, files: [file] });
    // Velxio opens its "Start a new project" box once per page load, up to 2.5 s after the editor
    // starts, so it can land on top of the imported scale. Any choice but Cancel replaces the scale.
    // Report success only once that box was cancelled, or is too late to still appear.
    const check = `(() => {
      const w = window, ov = document.querySelector('.new-project-overlay');
      if (ov) {
        const c = [...ov.querySelectorAll('button')].find(b => b.textContent.trim() === 'Cancel');
        if (c) { c.click(); w.__ecsStarterClosed = true; }
        return false;
      }
      const shown = new Set([...document.querySelectorAll('[data-component-id]')].map(e => e.dataset.componentId));
      return ${JSON.stringify(parts)}.every(id => shown.has(id)) && (w.__ecsStarterClosed ? 'closed' : 'open');
    })()`;
    let shownAt = 0;
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const { result } = await dbg.sendCommand('Runtime.evaluate', { expression: check, returnByValue: true });
      if (!result.value) continue;
      shownAt = shownAt || Date.now();
      if (result.value === 'closed' || Date.now() - shownAt > 4000) return { ok: true, path: file };
    }
    return { ok: false, error: 'Velxio did not show the project. Try again, or use Save .vlx and File → Import project.' };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  } finally {
    if (attached) { try { dbg.detach(); } catch (e) { /* already gone */ } }
  }
});

// What the project in firmware/velxio offers. The Sensor page only explains controls that exist.
function projectControls() {
  try {
    const { buildVlx } = require(path.join(velxioDir(), 'make-vlx.js'));
    const p = buildVlx('ecs-demo-0000000000');
    return { knob: p.components.some((c) => c.id === 'load'), paperKeys: JSON.stringify(p.fileGroups).includes('paper_type') };
  } catch { return { knob: false, paperKeys: false }; }
}
ipcMain.handle('app:info', () => ({ version: app.getVersion(), electron: process.versions.electron, dataDir: storage.dir, controls: projectControls(), startSensor: process.argv.includes('--start-sensor') }));

app.whenReady().then(() => {
  // Deny camera, microphone, location and the like for every page in the app.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  const saved = storage.load('settings').data;
  const address = parseVelxioUrl(saved && saved.velxioUrl);
  // The run scripts start Velxio at the default address, so an old saved one must not hide it.
  if (address.ok && !process.argv.includes('--start-sensor')) velxio = address;
  lockVelxioSession();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
