'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// The only native features the dashboard can reach.
contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  saveVelxioProject: (prefix) => ipcRenderer.invoke('velxio:save', prefix),
  loadIntoVelxio: (webContentsId, prefix) => ipcRenderer.invoke('velxio:load', { webContentsId, prefix }),
  info: () => ipcRenderer.invoke('app:info')
});
