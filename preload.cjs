const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  loadSettings: () => ipcRenderer.invoke('settings:load'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  openMusic: () => ipcRenderer.invoke('music:open'),
  listSampleTracks: () => ipcRenderer.invoke('music:samples'),
  openCompare: (role) => ipcRenderer.invoke('music:openCompare', role),
  registerCompareFile: (role, filePath) => ipcRenderer.invoke('music:registerCompareFile', role, filePath),
  getDroppedFilePath: (file) => webUtils.getPathForFile(file),
  importCompareZip: (role) => ipcRenderer.invoke('music:importCompareZip', role),
  importCompareZipFile: (role, filePath) => ipcRenderer.invoke('music:importCompareZipFile', role, filePath),
  openHrtf: () => ipcRenderer.invoke('hrtf:open'),
  defaultHrtf: () => ipcRenderer.invoke('hrtf:default'),
  hrtfPreset: (preset) => ipcRenderer.invoke('hrtf:preset', preset),
  inspectHrtf: (filePath) => ipcRenderer.invoke('hrtf:inspect', filePath),
  loadHrtf: (filePath, azimuth, elevation, mix) => ipcRenderer.invoke('hrtf:load', filePath, azimuth, elevation, mix),
  systemStatus: () => ipcRenderer.invoke('system:status'),
  toggleSystem: (enabled) => ipcRenderer.invoke('system:toggle', enabled),
  applySystem: (render) => ipcRenderer.invoke('system:apply', render),
  openSystemSetup: (action) => ipcRenderer.invoke('system:setup', action),
  onHidden: (handler) => ipcRenderer.on('window:hidden', () => handler()),
});
