'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// The only native features the dashboard can reach.
contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  info: () => ipcRenderer.invoke('app:info'),
  loadData: (name) => ipcRenderer.invoke('data:load', name),
  saveData: (name, data) => ipcRenderer.invoke('data:save', name, data),
  saveDataNow: (name, data) => ipcRenderer.sendSync('data:save-sync', name, data),   // when the window closes
  saveFile: (opts) => ipcRenderer.invoke('file:save', opts),
  savePdf: (name) => ipcRenderer.invoke('file:pdf', name),
  velxioGet: () => ipcRenderer.invoke('velxio:get'),
  velxioSet: (url) => ipcRenderer.invoke('velxio:set', url),
  velxioProbe: (url) => ipcRenderer.invoke('velxio:probe', url),
  saveVelxioProject: (prefix, model) => ipcRenderer.invoke('velxio:save', prefix, model),
  loadIntoVelxio: (webContentsId, prefix, model) => ipcRenderer.invoke('velxio:load', { webContentsId, prefix, model })
});
