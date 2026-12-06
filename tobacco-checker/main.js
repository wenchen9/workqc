const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const path = require('path');

// 办公电脑常见的显卡驱动异常会让 GPU 进程反复崩溃（GPU process isn't usable），
// 表现为双击无窗口或白屏。本应用界面无 3D 内容，统一走软件渲染更稳。
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-software-rasterizer');
app.commandLine.appendSwitch('disable-dev-shm-usage');
const { parseExcel } = require('./core/excel');
const { builtinRules, loadConfigRules, runRules } = require('./core/rules');
const { exportReport } = require('./core/report');

function createWindow() {
  const win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1024,
    minHeight: 700,
    title: '烟草零售客户基础信息智能校对系统',
    backgroundColor: '#f2f4f8',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  return win;
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('select-file', async () => {
  const res = await dialog.showOpenDialog({
    title: '选择国标维护情况 Excel 文件',
    properties: ['openFile'],
    filters: [{ name: 'Excel 文件', extensions: ['xlsx', 'xls'] }]
  });
  return res.canceled ? null : res.filePaths[0];
});

ipcMain.handle('validate-file', (_event, filePath) => {
  const parsed = parseExcel(filePath);
  const rules = builtinRules().concat(loadConfigRules(path.join(__dirname, 'data', 'rules.json')));
  const result = runRules(parsed.rows, {
    rules,
    headers: parsed.headerNorm,
    rawHeaders: parsed.rawHeaders,
    fileKind: parsed.fileKind
  });
  return {
    fileName: path.basename(filePath),
    headers: parsed.headers,
    totalRows: parsed.totalRows,
    fileKind: parsed.fileKind,
    preview: parsed.rows.slice(0, 20),
    issues: result.issues.map(i => ({
      row: i.row,
      ruleId: i.ruleId,
      ruleName: i.ruleName,
      group: i.group,
      field: i.field,
      value: i.value,
      level: i.level,
      message: i.message,
      suggestion: i.suggestion,
      license: i.rowData['零售户许可证号'] || i.rowData['许可证号'] || '',
      customer: i.rowData['客户名称'] || ''
    })),
    stats: result.stats,
    rules: result.rules.map(r => ({ id: r.id, name: r.name, group: r.group, level: r.level })),
    skippedRules: result.skipped || []
  };
});

ipcMain.handle('export-report', async (_event, payload) => {
  const res = await dialog.showSaveDialog({
    title: '导出校验结果报告',
    defaultPath: `校验结果报告_${new Date().toISOString().slice(0, 10)}.xlsx`,
    filters: [{ name: 'Excel 文件', extensions: ['xlsx'] }]
  });
  if (res.canceled) return null;
  exportReport(payload.result, res.filePath);
  return res.filePath;
});

ipcMain.handle('load-rules', () => {
  const p = path.join(__dirname, 'data', 'rules.json');
  try {
    return JSON.parse(require('fs').readFileSync(p, 'utf8'));
  } catch {
    return { rules: [] };
  }
});

ipcMain.handle('list-rules', () => {
  const builtins = builtinRules().map(r => ({
    id: r.id, name: r.name, group: r.group, level: r.level, fields: r.fields || []
  }));
  const custom = loadConfigRules(path.join(__dirname, 'data', 'rules.json')).map(r => ({
    id: r.id, name: r.name, group: r.group, level: r.level, source: '可配置'
  }));
  return { builtins, custom };
});
