// 通过 Windows 自身的 Shell API（WScript.Shell）生成快捷方式。
// 手写 Shell Link 二进制缺少 LinkTargetIDList，资源管理器不认，故走系统接口。
// 脚本以 UTF-16LE + BOM 写给 cscript，确保中文描述不乱码。
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function vbQuote(str) {
  // VBScript 字符串字面量：内部双引号需成对转义
  return str.replace(/"/g, '""');
}

function createShortcut({ target, args, workDir, icon, description, out, tmpLnk, tmpVbs }) {
  if (!fs.existsSync(target)) throw new Error('目标不存在：' + target);

  const lines = [
    'Set sh = CreateObject("WScript.Shell")',
    `Set lnk = sh.CreateShortcut("${vbQuote(tmpLnk)}")`,
    `lnk.TargetPath = "${vbQuote(target)}"`,
    `lnk.Arguments = "${vbQuote(args)}"`,
    `lnk.WorkingDirectory = "${vbQuote(workDir)}"`
  ];
  if (icon && fs.existsSync(icon)) lines.push(`lnk.IconLocation = "${vbQuote(icon + ',0')}"`);
  if (description) lines.push(`lnk.Description = "${vbQuote(description)}"`);
  lines.push('lnk.WindowStyle = 1', 'lnk.Save');

  const body = '\uFEFF' + lines.join('\r\n') + '\r\n';
  fs.writeFileSync(tmpVbs, Buffer.from(body, 'utf16le'));

  try {
    const stdout = execFileSync('cscript', ['//nologo', '//B', tmpVbs], { encoding: 'utf8' });
    if (stdout.trim()) console.log('cscript:', stdout.trim());
  } finally {
    try { fs.unlinkSync(tmpVbs); } catch (_) {}
  }

  if (!fs.existsSync(tmpLnk)) throw new Error('系统未生成快捷方式文件');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (fs.existsSync(out)) fs.unlinkSync(out);
  fs.renameSync(tmpLnk, out);         // 临时名保持 ASCII，最后再改成中文名
  return { out, bytes: fs.statSync(out).size };
}

module.exports = { createShortcut };
