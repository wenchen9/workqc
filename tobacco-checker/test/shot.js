// 界面截图脚本：以真实数据驱动渲染层，逐屏截图，用于视觉回归对比
// 用法: npx electron test/shot.js [主表] [国标表] [输出目录名] [1360x880]
//   只给一个文件时按单表校验截图
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { analyzeSingle, analyzePair } = require('../core/pipeline');
const { builtinRules, loadConfigRules } = require('../core/rules');

const ROOT = path.join(__dirname, '..');
const MAIN = process.argv[2] || '';
const REF = process.argv[3] || '';
const TAG = process.argv[4] || '';
const SIZE = (process.argv[5] || '1360x880').split('x').map(Number);
const OUTDIR = path.join(ROOT, 'work', 'shots' + (TAG ? '-' + TAG : ''));
const DUAL = !!(MAIN && REF);

const sleep = ms => new Promise(r => setTimeout(r, ms));

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-software-rasterizer');
app.commandLine.appendSwitch('disable-dev-shm-usage');

const fileUrl = p => 'file:///' + path.resolve(p).split(path.sep).join('/').replace(/^\//, '');

async function shot(win, name) {
  const img = await win.webContents.capturePage();
  const p = path.join(OUTDIR, name + '.png');
  fs.writeFileSync(p, img.toPNG());
  console.log('shot:', name, img.getSize().width + 'x' + img.getSize().height);
}

app.whenReady().then(async () => {
  fs.mkdirSync(OUTDIR, { recursive: true });

  ipcMain.handle('select-file', () => null);
  ipcMain.handle('validate-file', (_e, p) => analyzeSingle(p, ROOT).payload);
  ipcMain.handle('validate-files', (_e, payload) =>
    analyzePair(payload.mainPath, payload.refPath, ROOT).payload
  );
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
    backgroundColor: '#f5f6f8',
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

    if (MAIN && fs.existsSync(MAIN)) {
      if (DUAL) {
        await win.webContents.executeJavaScript(
          `state.mainPath = ${JSON.stringify(MAIN)}; state.refPath = ${JSON.stringify(REF)};` +
            `markSlot('main', state.mainPath); markSlot('ref', state.refPath); refreshMerge()`
        );
        await sleep(4200);
      } else {
        await win.webContents.executeJavaScript(
          `state.mainPath = ${JSON.stringify(MAIN)}; markSlot('main', state.mainPath); refreshMerge()`
        );
        await sleep(2600);
      }
      await shot(win, '02-import-loaded');

      await win.webContents.executeJavaScript(`document.getElementById('runCheck').click()`);
      await sleep(3200);
      await shot(win, '03-result');

      await win.webContents.executeJavaScript(
        `(function(){var r=document.querySelector('#issueList .list-row'); if(r) r.click();})()`
      );
      await sleep(700);
      await shot(win, '04-detail');

      await win.webContents.executeJavaScript(
        `document.querySelector('#viewSeg .seg-btn[data-mode="shop"]').click()`
      );
      await sleep(700);
      await shot(win, '05-shop');

      await win.webContents.executeJavaScript(`switchView('rules')`);
      await sleep(500);
      await shot(win, '06-rules');
    } else {
      console.log('跳过数据态截图，文件不存在:', MAIN);
    }
  } catch (e) {
    console.error('SHOT_ERR', e);
  }

  app.exit(0);
});

app.on('window-all-closed', () => app.exit(0));
