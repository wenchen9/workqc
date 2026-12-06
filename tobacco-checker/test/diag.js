// 诊断：详情面板空状态为何不可见
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { parseExcel } = require('../core/excel');
const { builtinRules, loadConfigRules, runRules } = require('../core/rules');

const ROOT = path.join(__dirname, '..');
const INPUT = 'C:\\Users\\adminchen\\Desktop\\qc\\国标维护情况查询(达川)20260610.xlsx';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fileUrl = p => 'file:///' + path.resolve(p).split(path.sep).join('/').replace(/^\//, '');

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu');

function validate(filePath) {
  const parsed = parseExcel(filePath);
  const rules = builtinRules().concat(loadConfigRules(path.join(ROOT, 'data', 'rules.json')));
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
}

app.whenReady().then(async () => {
  ipcMain.handle('select-file', () => null);
  ipcMain.handle('validate-file', (_e, p) => validate(p));
  ipcMain.handle('export-report', () => null);
  ipcMain.handle('load-rules', () => ({ rules: [] }));
  ipcMain.handle('list-rules', () => ({ builtins: [], custom: [] }));

  const win = new BrowserWindow({
    width: 1360,
    height: 880,
    show: true,
    webPreferences: {
      preload: path.join(ROOT, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.removeMenu();
  await win.loadURL(fileUrl(path.join(ROOT, 'renderer', 'index.html')));
  await sleep(600);

  await win.webContents.executeJavaScript(`state.filePath = ${JSON.stringify(INPUT)}; loadFile(${JSON.stringify(INPUT)})`);
  await sleep(2500);
  await win.webContents.executeJavaScript(`document.getElementById('runCheck').click()`);
  await sleep(2500);

  const info = await win.webContents.executeJavaScript(`(() => {
    const p = document.getElementById('detailPane');
    const idle = p.querySelector('.detail-idle');
    const pr = p.getBoundingClientRect();
    const out = {
      benchCols: getComputedStyle(document.getElementById('resultBody')).gridTemplateColumns,
      detailRect: { w: Math.round(pr.width), h: Math.round(pr.height), x: Math.round(pr.x), y: Math.round(pr.y) },
      htmlLen: p.innerHTML.length,
      htmlHead: p.innerHTML.slice(0, 90),
      hasIdle: !!idle,
      selected: state.selected
    };
    if (idle) {
      const r = idle.getBoundingClientRect();
      const s = getComputedStyle(idle);
      out.idleRect = { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) };
      out.idleStyle = { display: s.display, color: s.color, opacity: s.opacity, margin: s.margin, fontSize: s.fontSize, visibility: s.visibility };
    }
    // 列表首行客户名的省略号情况
    const cell = document.querySelector('#issueList .list-row .lr-shop');
    if (cell) {
      const cs = getComputedStyle(cell);
      out.shopCell = { scrollW: cell.scrollWidth, clientW: cell.clientWidth, overflow: cs.overflow, textOverflow: cs.textOverflow, whiteSpace: cs.whiteSpace };
    }
    return out;
  })()`);

  console.log(JSON.stringify(info, null, 2));
  app.exit(0);
});

app.on('window-all-closed', () => app.exit(0));
