const { join } = require('path');
const fs = require('fs');
const { parseExcel } = require('../core/excel');
const { builtinRules, runRules } = require('../core/rules');
const { exportReport } = require('../core/report');

const file = process.argv[2] || 'C:\\Users\\adminchen\\Desktop\\qc\\国标维护情况查询(达川)20260610.xlsx';
const outDir = join(__dirname, '..', 'work');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, 'e2e-report.xlsx');

console.log('=== E2E: 导入 -> 校验 -> 导出报告 ===');
console.log('输入:', file);
const parsed = parseExcel(file);
console.log('解析: sheet=%s, 行数=%d, 列数=%d, 类型=%s', parsed.sheetName, parsed.totalRows, parsed.headers.length, parsed.fileKind);

const result = runRules(parsed.rows, {
  rules: builtinRules(),
  headers: parsed.headerNorm,
  rawHeaders: parsed.rawHeaders,
  fileKind: parsed.fileKind
});
console.log('校验: 总=%d 通过=%d 问题商户=%d 问题数=%d', result.stats.total, result.stats.passed, result.stats.problemRows, result.stats.issues);
console.log('级别分布:', JSON.stringify(result.stats.byLevel));

const issues = result.issues.map(i => ({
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
}));

const reportPath = exportReport({
  issues,
  stats: result.stats,
  rules: result.rules.map(r => ({ id: r.id, name: r.name }))
}, outPath);
console.log('报告已导出:', reportPath, '大小', fs.statSync(reportPath).size, '字节');

// 校验报告可重新读取
const XLSX = require('xlsx');
const wb = XLSX.readFile(reportPath);
console.log('报告 sheets:', wb.SheetNames.join(', '));
