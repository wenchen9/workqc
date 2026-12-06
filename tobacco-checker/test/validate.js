const XLSX = require('xlsx');
const { join } = require('path');
const { parseExcel, normKey } = require('../core/excel');
const { builtinRules, runRules } = require('../core/rules');

const yellowPath = 'C:\\Users\\adminchen\\Desktop\\qc\\客户档案逻辑错误汇总（全市）.xlsx';

function readYellowCells(filePath) {
  const wb = XLSX.readFile(filePath, { cellStyles: true, cellDates: false });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');

  // 表头在第2行（A2许可证号）
  const header = {};
  const cols = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    const col = XLSX.utils.encode_col(c);
    const cell = ws[col + 2];
    const label = cell ? normKey(String(cell.v == null ? '' : cell.v)) : '';
    if (label) {
      header[col] = label;
      cols.push(col);
    }
  }

  const yellow = [];
  for (let r = range.s.r + 1; r <= range.e.r; r++) {
    for (const col of cols) {
      const cell = ws[col + r];
      if (!cell || !cell.s) continue;
      const fg = cell.s.fgColor || {};
      const rgb = fg.rgb || '';
      if (String(rgb).toUpperCase().includes('FFFF00')) {
        yellow.push({ row: r, field: header[col], value: cell.v });
      }
    }
  }
  return yellow;
}

function main() {
  const parsed = parseExcel(yellowPath);
  const result = runRules(parsed.rows, {
    rules: builtinRules(),
    headers: parsed.headerNorm,
    rawHeaders: parsed.rawHeaders,
    fileKind: parsed.fileKind
  });

  const yellow = readYellowCells(yellowPath);
  const yellowSet = new Set(yellow.map(y => `${y.row}|${y.field}`));
  const issueSet = new Set(result.issues.map(i => `${i.row}|${i.field}`));

  let hit = 0;
  for (const key of issueSet) {
    if (yellowSet.has(key)) hit++;
  }
  let covered = 0;
  for (const key of yellowSet) {
    if (issueSet.has(key)) covered++;
  }

  const byFieldYellow = {};
  for (const y of yellow) {
    byFieldYellow[y.field] = (byFieldYellow[y.field] || 0) + 1;
  }
  const byFieldHit = {};
  for (const key of yellowSet) {
    const field = key.split('|')[1];
    if (issueSet.has(key)) byFieldHit[field] = (byFieldHit[field] || 0) + 1;
  }

  console.log('=== 黄色文件回归验证 ===');
  console.log(`黄色单元格总数: ${yellow.length}`);
  console.log(`引擎问题总数: ${result.issues.length}`);
  console.log(`命中黄色单元格: ${hit}`);
  console.log(`黄色覆盖率: ${(covered / yellow.length * 100).toFixed(1)}%`);
  console.log(`精确率(引擎问题中命中黄色的比例): ${(hit / result.issues.length * 100).toFixed(1)}%`);
  console.log('');
  console.log('按字段命中:');
  for (const [f, n] of Object.entries(byFieldYellow).sort((a, b) => b[1] - a[1])) {
    const h = byFieldHit[f] || 0;
    console.log(`  ${f}: 黄色${n}, 命中${h}, ${(h / n * 100).toFixed(1)}%`);
  }
}

main();
