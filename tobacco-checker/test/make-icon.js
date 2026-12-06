// 生成应用图标 assets/icon.ico
// 用 Electron 的 canvas 渲染多尺寸 PNG，再手工封装成 ICO（Vista+ 支持 PNG 负载）
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

app.commandLine.appendSwitch('no-sandbox');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'assets', 'icon.ico');
const SIZES = [256, 128, 64, 48, 32, 24, 16];

// 在渲染进程里按给定尺寸画出图标，返回 PNG dataURL
const DRAW = `(function (s) {
  const c = document.createElement('canvas');
  c.width = s; c.height = s;
  const g = c.getContext('2d');
  const k = s / 256;                 // 以 256 为设计基准缩放

  // 底：深海蓝圆角方块
  const r = 56 * k;
  const grad = g.createLinearGradient(0, 0, s, s);
  grad.addColorStop(0, '#1b3a56');
  grad.addColorStop(1, '#0f2233');
  g.beginPath();
  g.moveTo(r, 0);
  g.lineTo(s - r, 0); g.quadraticCurveTo(s, 0, s, r);
  g.lineTo(s, s - r); g.quadraticCurveTo(s, s, s - r, s);
  g.lineTo(r, s);     g.quadraticCurveTo(0, s, 0, s - r);
  g.lineTo(0, r);     g.quadraticCurveTo(0, 0, r, 0);
  g.closePath();
  g.fillStyle = grad;
  g.fill();

  // 主体：金色对勾，代表“校对通过”。坐标以 256 画布中心对称
  const gold = g.createLinearGradient(70 * k, 200 * k, 200 * k, 60 * k);
  gold.addColorStop(0, '#c9a227');
  gold.addColorStop(1, '#f0d074');
  g.strokeStyle = gold;
  g.lineWidth = 30 * k;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(78 * k, 130 * k);
  g.lineTo(115 * k, 171 * k);
  g.lineTo(180 * k, 87 * k);
  g.stroke();

  return c.toDataURL('image/png');
})`;

function pngToBuffer(dataUrl) {
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

function buildIco(entries) {
  // entries: [{ size, buf }]，按 ICO 规范拼接
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);          // 1 = ICO
  head.writeUInt16LE(entries.length, 4);

  const dir = Buffer.alloc(16 * entries.length);
  let offset = 6 + dir.length;
  entries.forEach((e, i) => {
    const p = i * 16;
    dir.writeUInt8(e.size >= 256 ? 0 : e.size, p + 0);   // 0 表示 256
    dir.writeUInt8(e.size >= 256 ? 0 : e.size, p + 1);
    dir.writeUInt8(0, p + 2);        // 调色板数
    dir.writeUInt8(0, p + 3);        // 保留
    dir.writeUInt16LE(1, p + 4);     // planes
    dir.writeUInt16LE(32, p + 6);    // 位深
    dir.writeUInt32LE(e.buf.length, p + 8);
    dir.writeUInt32LE(offset, p + 12);
    offset += e.buf.length;
  });

  return Buffer.concat([head, dir, ...entries.map(e => e.buf)]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 320, height: 320 });
  await win.loadURL('data:text/html,<html><body></body></html>');

  const entries = [];
  for (const size of SIZES) {
    const url = await win.webContents.executeJavaScript(`${DRAW}(${size})`);
    entries.push({ size, buf: pngToBuffer(url) });
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, buildIco(entries));
  console.log(`ICON_OK ${OUT} ${fs.statSync(OUT).size} bytes sizes=${SIZES.join(',')}`);
  app.quit();
}).catch(err => {
  console.log('ICON_FAIL', err && err.message);
  app.quit();
});
