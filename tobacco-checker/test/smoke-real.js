// 真实入口冒烟：加载 main.js 自身创建的窗口，验证 loadFile 是否成功
const { app, BrowserWindow } = require('electron');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const NO_SANDBOX = process.argv.includes('--no-sandbox');

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
if (NO_SANDBOX) {
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-dev-shm-usage');
}

let done = false;
function finish(code) {
  if (done) return;
  done = true;
  setTimeout(() => app.exit(code), 200);
}

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('did-finish-load', async () => {
    console.log('LOAD_OK', win.webContents.getURL());
    try {
      const img = await win.webContents.capturePage();
      const out = path.join(ROOT, 'work', 'smoke-main.png');
      require('fs').writeFileSync(out, img.toPNG());
      console.log('CAPTURE_OK', out, img.getSize().width + 'x' + img.getSize().height);
    } catch (e) {
      console.log('CAPTURE_ERR', e.message);
    }
    finish(0);
  });
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    console.log('LOAD_FAIL', code, desc, url);
    finish(1);
  });
});

app.whenReady().then(() => {
  require(path.join(ROOT, 'main.js'));
});

setTimeout(() => {
  console.log('TIMEOUT');
  finish(2);
}, 20000);
