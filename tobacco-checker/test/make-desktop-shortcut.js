// 在桌面生成启动快捷方式（路径由脚本位置推导，换机只需改 SHORTCUT_NAME）
const path = require('path');
const fs = require('fs');
const os = require('os');
const { createShortcut } = require('./make-shortcut');

const APP_DIR = path.join(__dirname, '..');
const EXE = path.join(APP_DIR, 'node_modules', 'electron', 'dist', 'electron.exe');
const ICON = path.join(APP_DIR, 'assets', 'icon.ico');
const SHORTCUT_NAME = '烟草客户档案校对.lnk';

const desktop = path.join(os.homedir(), 'Desktop');
const out = path.join(desktop, SHORTCUT_NAME);
const tmp = path.join(os.tmpdir(), 'qc-shortcut');

const r = createShortcut({
  target: EXE,
  args: `"${APP_DIR}"`,            // 传应用目录，Electron 会读取其中的 package.json
  workDir: APP_DIR,
  icon: ICON,
  description: '烟草零售客户基础信息智能校对系统',
  out,
  tmpLnk: tmp + '.lnk',
  tmpVbs: tmp + '.vbs'
});

console.log(`SHORTCUT_OK ${r.out}`);
console.log(`  target : ${EXE}`);
console.log(`  args   : "${APP_DIR}"`);
console.log(`  workdir: ${APP_DIR}`);
console.log(`  icon   : ${fs.existsSync(ICON) ? ICON : '(默认)'}`);
console.log(`  size   : ${r.bytes} bytes`);
