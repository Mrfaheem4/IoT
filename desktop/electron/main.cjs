/* Electron main process: one window for the dashboard, plus the Velxio panel
   (a <webview> locked to velxio.dev) and the bridge that loads the simulated
   scale project into Velxio. */
'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, webContents, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const DEV_URL = 'http://127.0.0.1:5174';
const isDev = !app.isPackaged;
const VELXIO_ORIGIN = 'https://velxio.dev';

function velxioDir() {
  return isDev ? path.join(__dirname, '..', '..', 'firmware', 'velxio') : path.join(process.resourcesPath, 'velxio');
}

function writeVlx(prefix) {
  const { buildVlx } = require(path.join(velxioDir(), 'make-vlx.js'));
  const file = path.join(app.getPath('userData'), 'ecs-scale-esp32.vlx');
  fs.writeFileSync(file, JSON.stringify(buildVlx(prefix), null, 2));
  return file;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1480, height: 940, minWidth: 1100, minHeight: 720,
    backgroundColor: '#23272F',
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

  // The only <webview> allowed is Velxio, with no preload and no Node.
  win.webContents.on('will-attach-webview', (event, prefs, params) => {
    if (!params.src || !params.src.startsWith(VELXIO_ORIGIN + '/')) { event.preventDefault(); return; }
    delete prefs.preload;
    prefs.nodeIntegration = false;
    prefs.contextIsolation = true;
    prefs.sandbox = true;
  });

  if (isDev) win.loadURL(DEV_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

app.on('web-contents-created', (_e, contents) => {
  if (contents.getType() === 'webview') {
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
  }
});

// Save the Velxio project with this app's topic prefix, for a manual import.
ipcMain.handle('velxio:save', async (_e, prefix) => {
  const src = writeVlx(prefix);
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Save the scale project for Velxio',
    defaultPath: path.join(app.getPath('documents'), 'ecs-scale-esp32.vlx'),
    filters: [{ name: 'Velxio project', extensions: ['vlx'] }]
  });
  if (canceled || !filePath) return { ok: false };
  fs.copyFileSync(src, filePath);
  return { ok: true, path: filePath };
});

// Load the project straight into the Velxio panel: set the file on Velxio's own
// "Import project" input through the DevTools protocol (the same as picking it
// in the file dialog).
ipcMain.handle('velxio:load', async (_e, { webContentsId, prefix }) => {
  const wc = webContents.fromId(webContentsId);
  if (!wc || !wc.getURL().startsWith(VELXIO_ORIGIN)) return { ok: false, error: 'Velxio panel not ready' };
  const file = writeVlx(prefix);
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
    // Stay attached until Velxio shows the sketch, and close the "Start a new
    // project" box it opens after an import (its Cancel keeps the import).
    const check = `(() => {
      const ov = document.querySelector('.new-project-overlay');
      if (ov) { const c = [...ov.querySelectorAll('button')].find(b => b.textContent.trim() === 'Cancel'); if (c) c.click(); }
      const t = document.body.innerText;
      return t.includes('HX711') && t.includes('Membrane Keypad') && t.includes('sketch.ino') && !document.querySelector('.new-project-overlay');
    })()`;
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 400));
      const { result } = await dbg.sendCommand('Runtime.evaluate', { expression: check, returnByValue: true });
      if (result.value === true) return { ok: true, path: file };
    }
    return { ok: false, error: 'Velxio did not show the project. Try again, or use Save .vlx and File → Import project.' };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  } finally {
    if (attached) { try { dbg.detach(); } catch (e) { /* already gone */ } }
  }
});

ipcMain.handle('app:info', () => ({ version: app.getVersion(), electron: process.versions.electron }));

app.whenReady().then(() => {
  // Deny camera, microphone, location and the like for every page in the app.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
