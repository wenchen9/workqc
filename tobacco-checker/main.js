const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const path = require('path');

// 办公电脑常见的显卡驱动异常会让 GPU 进程反复崩溃（GPU process isn't usable），
// 表现为双击无窗口或白屏。本应用界面无 3D 内容，统一走软件渲染更稳。
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-software-rasterizer');
app.commandLine.appendSwitch('disable-dev-shm-usage');

const { analyzeSingle, analyzePair } = require('./core/pipeline');
const { builtinRules, loadConfigRules } = require('./core/rules');
const { exportReport } = require('./core/report');

const ROOT = __dirname;

// 校验结果与拼接后的数据留在主进程，导出时直接用，
// 不必把上千行乘上百列的数据再从渲染进程传回来
let last = null;

function createWindow() {
  const win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1024,
    minHeight: 700,
    title: '烟草零售客户基础信息智能校对系统',
    backgroundColor: '#f5f6f8',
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

ipcMain.handle('select-file', async (_event, opts) => {
  const o = opts || {};
  const res = await dialog.showOpenDialog({
    title: o.title || '选择 Excel 文件',
    properties: ['openFile'],
    filters: [{ name: 'Excel 文件', extensions: ['xlsx', 'xls'] }]
  });
  return res.canceled ? null : res.filePaths[0];
});

ipcMain.handle('validate-file', (_event, filePath) => {
  const { payload, internal } = analyzeSingle(filePath, ROOT);
  last = internal;
  return payload;
});

ipcMain.handle('validate-files', (_event, payload) => {
  const { mainPath, refPath } = payload || {};
  const { payload: out, internal } = analyzePair(mainPath, refPath, ROOT);
  last = internal;
  return out;
});

ipcMain.handle('export-report', async (_event, payload) => {
  if (!last) throw new Error('还没有可导出的校验结果');
  const layout = (payload && payload.layout) || 'narrow';

  const res = await dialog.showSaveDialog({
    title: '导出校验结果报告',
    defaultPath: `校验结果报告_${new Date().toISOString().slice(0, 10)}${layout === 'full' ? '_全量' : ''}.xlsx`,
    filters: [{ name: 'Excel 文件', extensions: ['xlsx'] }]
  });
  if (res.canceled) return null;

  const info = exportReport(
    {
      issues: last.issues,
      stats: last.stats,
      rules: last.rules,
      dataset: last.dataset,
      merge: last.merge
    },
    res.filePath,
    { layout }
  );
  return { ...info, layout };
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
