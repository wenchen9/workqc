// 界面截图脚本：以真实数据驱动渲染层，逐屏截图，用于视觉回归对比
// 用法: npx electron test/shot.js [Excel路径] [输出目录名]
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { parseExcel } = require('../core/excel');
const { builtinRules, loadConfigRules, runRules } = require('../core/rules');

const ROOT = path.join(__dirname, '..');
const INPUT = process.argv[2] || 'C:\\Users\\adminchen\\Desktop\\qc\\国标维护情况查询(达川)20260610.xlsx';
const TAG = process.argv[3] || '';
const SIZE = (process.argv[4] || '1360x880').split('x').map(Number);
const OUTDIR = path.join(ROOT, 'work', 'shots' + (TAG ? '-' + TAG : ''));

const sleep = ms => new Promise(r => setTimeout(r, ms));

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-software-rasterizer');
app.commandLine.appendSwitch('disable-dev-shm-usage');

const fileUrl = p => 'file:///' + path.resolve(p).split(path.sep).join('/').replace(/^\//, '');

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

async function shot(win, name) {
  const img = await win.webContents.capturePage();
  const p = path.join(OUTDIR, name + '.png');
  fs.writeFileSync(p, img.toPNG());
  console.log('shot:', name, img.getSize().width + 'x' + img.getSize().height);
}

app.whenReady().then(async () => {
  fs.mkdirSync(OUTDIR, { recursive: true });

  ipcMain.handle('select-file', () => null);
  ipcMain.handle('validate-file', (_e, p) => validate(p));
  ipcMain.handle('export-report', () => null);
  ipcMain.handle('load-rules', () => {
    try {
      return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'rules.json'), 'utf8'));
    } catch {
      return { rules: [] };
    }
  });
  ipcMain.handle('list-rules', () => ({
    builtins: builtinRules().map(r => ({
      id: r.id, name: r.name, group: r.group, level: r.level, fields: r.fields || []
    })),
    custom: loadConfigRules(path.join(ROOT, 'data', 'rules.json')).map(r => ({
      id: r.id, name: r.name, group: r.group, level: r.level, source: '可配置'
    }))
  }));

  const win = new BrowserWindow({
    width: SIZE[0],
    height: SIZE[1],
    show: true,
    backgroundColor: '#f2f4f8',
    webPreferences: {
      preload: path.join(ROOT, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.removeMenu();

  try {
    await win.loadURL(fileUrl(path.join(ROOT, 'renderer', 'index.html')));
    await sleep(900);
    await shot(win, '01-import-empty');

    if (fs.existsSync(INPUT)) {
      await win.webContents.executeJavaScript(`state.filePath = ${JSON.stringify(INPUT)}; loadFile(${JSON.stringify(INPUT)})`);
      await sleep(2600);
      await shot(win, '02-import-loaded');

      await win.webContents.executeJavaScript(`document.getElementById('runCheck').click()`);
      await sleep(3200);
      await shot(win, '03-result');

      // 选中第一条问题，展开详情面板
      await win.webContents.executeJavaScript(
        `(function(){var r=document.querySelector('#issueList .list-row'); if(r) r.click();})()`
      );
      await sleep(700);
      await shot(win, '04-detail');

      // 切换为按商户聚合
      await win.webContents.executeJavaScript(
        `document.querySelector('#viewSeg .seg-btn[data-mode="shop"]').click()`
      );
      await sleep(700);
      await shot(win, '05-shop');

      await win.webContents.executeJavaScript(`switchView('rules')`);
      await sleep(500);
      await shot(win, '06-rules');
    } else {
      console.log('跳过数据态截图，文件不存在:', INPUT);
    }
  } catch (e) {
    console.error('SHOT_ERR', e);
  }

  app.exit(0);
});

app.on('window-all-closed', () => app.exit(0));
