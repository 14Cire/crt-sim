/*! CRT Sim Desktop — preload bridge. MIT License. */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => { const h = (_e, v) => cb(v); ipcRenderer.on(channel, h); return () => ipcRenderer.removeListener(channel, h); };

contextBridge.exposeInMainWorld('crt', {
  init: () => ipcRenderer.invoke('crt:init'),
  setState: (state) => ipcRenderer.send('crt:setState', state),
  sources: () => ipcRenderer.invoke('crt:sources'),
  start: (spec) => ipcRenderer.invoke('crt:start', spec),
  stop: (id) => ipcRenderer.send('crt:stop', id),
  stopAll: () => ipcRenderer.send('crt:stopAll'),
  toggleEdit: (id) => ipcRenderer.send('crt:toggleEdit', id),
  exitEdit: () => ipcRenderer.send('crt:exitEdit'),
  setClickThrough: (id, on) => ipcRenderer.send('crt:setClickThrough', { id, on }),
  setAlwaysOnTop: (id, on) => ipcRenderer.send('crt:setAlwaysOnTop', { id, on }),
  status: (s) => ipcRenderer.send('crt:status', s),
  resizeToSource: (w, h) => ipcRenderer.send('crt:resizeToSource', { w, h }),
  lut: (id) => ipcRenderer.invoke('crt:lut', id),
  addLut: (name, b64, size) => ipcRenderer.invoke('crt:addLut', { name, b64, size }),
  deleteLut: (id) => ipcRenderer.invoke('crt:deleteLut', id),
  addPreset: (name, params) => ipcRenderer.invoke('crt:addPreset', { name, params }),
  deletePreset: (id) => ipcRenderer.invoke('crt:deletePreset', id),
  openScreenPrefs: () => ipcRenderer.send('crt:openScreenPrefs'),
  openUrl: (url) => ipcRenderer.send('crt:openUrl', url),
  onState: on('state'),
  onExtras: on('extras'),
  onOutputs: on('outputs'),
  onCrop: on('crop'),
  onEdit: on('edit'),
  onClickThrough: on('clickthrough')
});
