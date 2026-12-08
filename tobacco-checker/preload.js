const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  selectFile: (opts) => ipcRenderer.invoke('select-file', opts),
  validateFile: (filePath) => ipcRenderer.invoke('validate-file', filePath),
  validateFiles: (payload) => ipcRenderer.invoke('validate-files', payload),
  exportReport: (payload) => ipcRenderer.invoke('export-report', payload),
  loadRules: () => ipcRenderer.invoke('load-rules'),
  listRules: () => ipcRenderer.invoke('list-rules'),
  getPathForFile: (file) => webUtils.getPathForFile(file)
});
