// Sandboxed preloads must stay CommonJS: no ESM imports here.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (channel) => (callback) => {
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.off(channel, handler);
};

contextBridge.exposeInMainWorld('forge', {
  info: () => ipcRenderer.invoke('app:info'),
  refreshTools: () => ipcRenderer.invoke('tools:refresh'),

  pickFiles: (options) => ipcRenderer.invoke('files:pick', options || {}),
  analyze: (paths) => ipcRenderer.invoke('files:analyze', paths || []),
  thumb: (file) => ipcRenderer.invoke('files:thumb', file),
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },

  addConversion: (request) => ipcRenderer.invoke('queue:add', request),
  addMerge: (request) => ipcRenderer.invoke('queue:add-merge', request),
  addDeck: (request) => ipcRenderer.invoke('queue:add-deck', request),
  analyzeCover: (filePath) => ipcRenderer.invoke('deck:analyze-cover', filePath),
  addDeckStyle: (request) => ipcRenderer.invoke('queue:add-deck-style', request),
  detectDocument: (filePath) => ipcRenderer.invoke('scan:detect', filePath),
  scanPhoto: (filePath) => ipcRenderer.invoke('scan:photo', filePath),
  scanPreview: (request) => ipcRenderer.invoke('scan:preview', request),
  addScan: (request) => ipcRenderer.invoke('queue:add-scan', request),
  cancel: (id) => ipcRenderer.invoke('queue:cancel', id),
  cancelAll: () => ipcRenderer.invoke('queue:cancel-all'),
  listJobs: () => ipcRenderer.invoke('queue:list'),
  onJob: on('job:update'),

  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  pickOutputDir: () => ipcRenderer.invoke('settings:pick-output'),
  onSettings: on('settings:update'),
  onTools: on('tools:update'),

  reveal: (targetPath) => ipcRenderer.invoke('output:reveal', targetPath),
  openFolder: (dir) => ipcRenderer.invoke('output:open-folder', dir),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),

  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  },
});
