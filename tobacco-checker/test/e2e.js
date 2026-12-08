// 端到端：两表拼接 → 校验 → 导出两种底稿 → 回读校验标黄
// 用法: node test/e2e.js [主表] [国标表]
const { join } = require('path');
const fs = require('fs');
const XLSX = require('xlsx-js-style');
const { analyzePair } = require('../core/pipeline');
const { exportReport } = require('../core/report');

const ROOT = join(__dirname, '..');
const MAIN = process.argv[2] || 'C:\\Users\\adminchen\\Desktop\\qc\\省标维护情况查询(达川)20260610.xlsx';
const REF = process.argv[3] || 'C:\\Users\\adminchen\\Desktop\\qc\\国标维护情况查询(达川)20260610.xlsx';

const outDir = join(ROOT, 'work');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

function countYellow(filePath) {
  const wb = XLSX.readFile(filePath, { cellStyles: true, cellDates: false });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
  let n = 0;
  for (let r = range.s.r; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (!cell || !cell.s) continue;
      const s = cell.s || {};
      const rgb = (s.fgColor && s.fgColor.rgb) || (s.fgColor && s.fgColor.fgColor) || '';
      if (String(rgb).toUpperCase().includes('FFFF00')) n++;
    }
  }
  return n;
}

function main() {
  console.log('=== E2E: 两表拼接 → 校验 → 导出底稿 ===');
  const t0 = Date.now();

  const { payload, internal } = analyzePair(MAIN, REF, ROOT);
  const m = payload.merge;
  console.log('主表:', MAIN.split(/[\\/]/).pop());
  console.log('国标:', REF.split(/[\\/]/).pop());
  console.log(
    '拼接: 主表 %d 行 + 国标 %d 行 → %d 户（匹配 %d，仅主表 %d，仅国标 %d，主表空号 %d，国标空号 %d）',
    m.mainRows, m.refRows, m.mergedRows, m.matched,
    m.onlyMainCount, m.onlyRefCount, m.mainNoKeyRows, m.refNoKeyRows
  );
  console.log('列数: 全量 %d / 业务版 %d', m.totalColumns, m.narrowColumns);
  console.log(
    '校验: 总 %d 户，通过 %d，问题户 %d，问题 %d 条',
    payload.stats.total, payload.stats.passed, payload.stats.problemRows, payload.stats.issues
  );
  console.log('级别:', JSON.stringify(payload.stats.byLevel));
  console.log('跳过规则:', (payload.skippedRules || []).length);

  const base = {
    issues: internal.issues,
    stats: internal.stats,
    rules: internal.rules,
    dataset: internal.dataset,
    merge: internal.merge
  };

  let ok = true;
  for (const layout of ['narrow', 'full']) {
    const out = join(outDir, `e2e-${layout}.xlsx`);
    const info = exportReport(base, out, { layout });
    const yellow = countYellow(out);
    const size = (fs.statSync(out).size / 1024 / 1024).toFixed(1);
    console.log(
      '导出 %s: %d 列，标黄 %d 格（回读 %d），未标黄问题 %d，%s MB',
      layout, info.columns, info.marked, yellow, info.missed, size
    );
    // 回读黄色数与标记数对不上，说明样式没落到单元格上
    if (Math.abs(yellow - info.marked) > 5) {
      console.error('  ✗ 标黄回读不符，预期 %d 实际 %d', info.marked, yellow);
      ok = false;
    }
  }

  console.log('耗时: %d ms', Date.now() - t0);
  console.log(ok ? 'E2E_OK' : 'E2E_FAIL');
  if (!ok) process.exitCode = 1;
}

main();
