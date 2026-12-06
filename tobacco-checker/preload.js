const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  selectFile: () => ipcRenderer.invoke('select-file'),
  validateFile: (filePath) => ipcRenderer.invoke('validate-file', filePath),
  exportReport: (payload) => ipcRenderer.invoke('export-report', payload),
  loadRules: () => ipcRenderer.invoke('load-rules'),
  listRules: () => ipcRenderer.invoke('list-rules'),
  getPathForFile: (file) => webUtils.getPathForFile(file)
});
